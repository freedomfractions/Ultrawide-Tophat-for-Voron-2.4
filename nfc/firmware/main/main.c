// Tophat NFC reader: a PN5180 on a XIAO ESP32-S3.
//
// Reads every tag held against the reader and reports it to the Pi as one line of JSON over USB.
// The firmware does not decide what a tag means: it sends the tag's NDEF message as it is, and the
// Pi works out the spool. So a new tag format only needs a change on the Pi.
//
// The USB port is the ESP32-S3's own USB serial (the one that also flashes it). It carries nothing
// but the JSON lines described in nfc/firmware/README.md; log messages go to UART0 (D6/D7) instead.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cJSON.h"
#include "driver/gpio.h"
#include "driver/usb_serial_jtag.h"
#include "esp_app_desc.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "pn5180-14443.h"
#include "pn5180-15693.h"
#include "pn5180-ndef.h"
#include "pn5180.h"

static const char *TAG = "nfc";

// Wiring: see nfc/README.md. D8/D9/D10 are the XIAO's SPI pins; D2 (GPIO3) is a strapping pin, so unused.
#define PIN_SCK  GPIO_NUM_7  // D8
#define PIN_MISO GPIO_NUM_8  // D9
#define PIN_MOSI GPIO_NUM_9  // D10
#define PIN_NSS  GPIO_NUM_1  // D0
#define PIN_BUSY GPIO_NUM_2  // D1
#define PIN_RST  GPIO_NUM_4  // D3
#define PIN_LED  GPIO_NUM_21 // the XIAO's own LED, lit when low
#define SPI_HZ   7000000

#define PASS_MS         150  // one look for tags of both kinds, then this pause
#define GONE_PASSES     3    // a tag missing from this many passes in a row has been taken away
#define MAX_PRESENT     4    // tags followed at once
#define CMD_LINE_MAX    4096 // longest command line; fits the hex NDEF message of any NTAG or SLIX2
#define WRITE_DEFAULT_S 15   // how long a write waits for a tag when the command gives no timeout

// ---------------------------------------------------------------------------------------------------
// Output: one JSON object per line on the USB port.

static SemaphoreHandle_t out_lock;

static void send_json(cJSON *obj) {
    char *s = cJSON_PrintUnformatted(obj);
    cJSON_Delete(obj);
    if (s == NULL) {
        return;
    }
    xSemaphoreTake(out_lock, portMAX_DELAY);
    // With no host listening, writes give up quickly instead of holding up the reader.
    usb_serial_jtag_write_bytes(s, strlen(s), pdMS_TO_TICKS(50));
    usb_serial_jtag_write_bytes("\n", 1, pdMS_TO_TICKS(50));
    xSemaphoreGive(out_lock);
    free(s);
}

static void add_hex(cJSON *obj, const char *key, const uint8_t *b, size_t n) {
    static const char d[] = "0123456789ABCDEF";
    char *h = malloc(2 * n + 1);
    if (h == NULL) {
        return;
    }
    for (size_t i = 0; i < n; i++) {
        h[2 * i] = d[b[i] >> 4];
        h[2 * i + 1] = d[b[i] & 15];
    }
    h[2 * n] = 0;
    cJSON_AddStringToObject(obj, key, h);
    free(h);
}

// Returns the number of bytes, or -1 when the text is not whole hex bytes or does not fit.
static int bytes_of(const char *hex, uint8_t *out, size_t cap) {
    size_t n = strlen(hex);
    if (n % 2 || n / 2 > cap) {
        return -1;
    }
    for (size_t i = 0; i < n / 2; i++) {
        int v = 0;
        for (int k = 0; k < 2; k++) {
            char c = hex[2 * i + k];
            v <<= 4;
            if (c >= '0' && c <= '9') {
                v |= c - '0';
            } else if (c >= 'a' && c <= 'f') {
                v |= c - 'a' + 10;
            } else if (c >= 'A' && c <= 'F') {
                v |= c - 'A' + 10;
            } else {
                return -1;
            }
        }
        out[i] = v;
    }
    return n / 2;
}

static cJSON *event(const char *name) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "event", name);
    return o;
}

static void send_error(const char *what, const char *detail) {
    cJSON *o = event("error");
    cJSON_AddStringToObject(o, "error", what);
    if (detail) {
        cJSON_AddStringToObject(o, "detail", detail);
    }
    send_json(o);
}

static void reply(int id, bool ok, const char *error) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddNumberToObject(o, "reply", id);
    cJSON_AddBoolToObject(o, "ok", ok);
    if (error) {
        cJSON_AddStringToObject(o, "error", error);
    }
    send_json(o);
}

// ---------------------------------------------------------------------------------------------------
// The LED: a short flash for every tag read, so the reader answers even when nobody looks at the screen.

static int64_t led_off_at;

static void led_flash(int ms) {
    gpio_set_level(PIN_LED, 0);
    led_off_at = esp_timer_get_time() + ms * 1000LL;
}

static void led_tick(void) {
    if (led_off_at && esp_timer_get_time() >= led_off_at) {
        gpio_set_level(PIN_LED, 1);
        led_off_at = 0;
    }
}

// ---------------------------------------------------------------------------------------------------
// The reader.

static pn5180_t *reader;
static pn5180_proto_t *nfc_a; // ISO 14443A: NTAG and the like
static pn5180_proto_t *nfc_v; // ISO 15693: ICODE SLIX2 (OpenPrintTag)

static bool reader_start(void) {
    pn5180_spi_t *spi = pn5180_spi_init(SPI3_HOST, PIN_SCK, PIN_MISO, PIN_MOSI, SPI_HZ);
    if (spi == NULL) {
        return false;
    }
    reader = pn5180_init(spi, PIN_NSS, PIN_BUSY, PIN_RST);
    if (reader == NULL) {
        pn5180_spi_deinit(spi, true);
        return false;
    }
    nfc_a = pn5180_14443_init(reader, 0);
    nfc_v = pn5180_15693_init(reader, PN5180_15693_26KASK100);
    if (nfc_a == NULL || nfc_v == NULL) {
        free(nfc_a);
        free(nfc_v);
        nfc_a = nfc_v = NULL;
        pn5180_deinit(reader, true);
        reader = NULL;
        return false;
    }
    return true;
}

// A fresh field for one protocol: every tag in it is back in its idle state and answers.
static bool fresh_field(pn5180_proto_t *p) {
    pn5180_set_rf_off(reader);
    pn5180_delay_us(PN5180_RF_OFF_TIME_US);
    return p->setup_rf(p);
}

static const char *type_name(pn5180_card_type_t t) {
    switch (t) {
    case PN5180_MIFARE_CLASSIC_1K: return "mifare_classic_1k";
    case PN5180_MIFARE_CLASSIC_MINI: return "mifare_classic_mini";
    case PN5180_MIFARE_CLASSIC_4K: return "mifare_classic_4k";
    case PN5180_MIFARE_ULTRALIGHT: return "ultralight";
    case PN5180_MIFARE_ULTRALIGHT_C: return "ultralight_c";
    case PN5180_MIFARE_ULTRALIGHT_EV1: return "ultralight_ev1";
    case PN5180_MIFARE_NTAG210: return "ntag210";
    case PN5180_MIFARE_NTAG212: return "ntag212";
    case PN5180_MIFARE_NTAG213: return "ntag213";
    case PN5180_MIFARE_NTAG215: return "ntag215";
    case PN5180_MIFARE_NTAG216: return "ntag216";
    case PN5180_MIFARE_PLUS_2K: return "mifare_plus_2k";
    case PN5180_MIFARE_PLUS_4K: return "mifare_plus_4k";
    case PN5180_MIFARE_DESFIRE: return "iso14443_4";
    case PN5180_15693: return "iso15693";
    default: return "unknown";
    }
}

static const char *ndef_name(pn5180_ndef_result_t r) {
    switch (r) {
    case PN5180_NDEF_OK: return "ok";
    case PN5180_NDEF_ERR_NO_NDEF: return "no_ndef";
    case PN5180_NDEF_ERR_UNSUPPORTED: return "unsupported";
    case PN5180_NDEF_ERR_ACCESS_DENIED: return "access_denied";
    case PN5180_NDEF_ERR_PARSE_FAILED: return "parse_failed";
    case PN5180_NDEF_ERR_READ_FAILED: return "read_failed";
    case PN5180_NDEF_ERR_READ_ONLY: return "read_only";
    case PN5180_NDEF_ERR_CARD_FULL: return "card_full";
    case PN5180_NDEF_ERR_WRITE_FAILED: return "write_failed";
    case PN5180_NDEF_ERR_NO_MEMORY: return "no_memory";
    default: return "error";
    }
}

// A fresh field, then selects the tag and works out its type, as the NDEF functions need.
// False when the tag has left.
static bool tag_ready(pn5180_proto_t *p, pn5180_uid_t *u) {
    if (!fresh_field(p) || !p->select_by_uid(p, u)) {
        return false;
    }
    int blocks = 0, size = 0;
    if (p->detect_card_type_and_capacity(p->pn5180, u, &blocks, &size)) {
        return p->select_by_uid(p, u); // the Ultralight family has to be selected again
    }
    return true;
}

// ---------------------------------------------------------------------------------------------------
// Tags in the field. Each is reported once when it arrives and once when it leaves.

typedef struct {
    pn5180_uid_t uid;
    bool v; // ISO 15693
    int missing;
    bool unread; // its contents could not be read yet; every pass tries again
} present_t;

static present_t present[MAX_PRESENT];
static int present_count;

static bool same_uid(const pn5180_uid_t *a, const pn5180_uid_t *b) {
    return a->uid_length == b->uid_length && memcmp(a->uid, b->uid, a->uid_length) == 0;
}

static present_t *find_present(const pn5180_uid_t *u) {
    for (int i = 0; i < present_count; i++) {
        if (same_uid(&present[i].uid, u)) {
            return &present[i];
        }
    }
    return NULL;
}

static void remember(const pn5180_uid_t *u, bool v) {
    if (!find_present(u) && present_count < MAX_PRESENT) {
        present[present_count++] = (present_t){.uid = *u, .v = v};
    }
}

// Reads a tag and reports it. A tag at the edge of the field often gives its UID but not its contents.
// It is reported at once all the same, as the UID can be enough to know the spool. `again` is a later try
// at the contents of such a tag, and says something only when they could be read.
static void report_tag(pn5180_proto_t *p, pn5180_uid_t *u, bool v, bool again) {
    cJSON *o = event("tag");
    add_hex(o, "uid", u->uid, u->uid_length);
    cJSON_AddStringToObject(o, "tech", v ? "nfc-v" : "nfc-a");
    pn5180_ndef_message_parsed_t *msg = NULL;
    pn5180_ndef_result_t r = PN5180_NDEF_ERR_READ_FAILED;
    if (tag_ready(p, u)) {
        cJSON_AddStringToObject(o, "type", type_name(u->subtype));
        cJSON_AddNumberToObject(o, "size", u->blocks_count * u->block_size);
        cJSON_AddNumberToObject(o, "agc", u->agc);
        r = pn5180_ndef_read_card_auto(p, u, &msg);
        p->halt(p);
    } else {
        cJSON_AddStringToObject(o, "type", "unknown");
    }
    present_t *known = find_present(u);
    if (known) {
        known->unread = r == PN5180_NDEF_ERR_READ_FAILED;
    }
    if (again) {
        cJSON_AddBoolToObject(o, "again", true);
    }
    cJSON_AddStringToObject(o, "ndef_status", ndef_name(r));
    if (r == PN5180_NDEF_OK && msg != NULL) {
        add_hex(o, "ndef", msg->raw_data, msg->raw_data_len);
    } else {
        cJSON_AddNullToObject(o, "ndef");
    }
    if (msg != NULL) {
        pn5180_ndef_free_parsed_message(msg);
    }
    if (again && r == PN5180_NDEF_ERR_READ_FAILED) {
        cJSON_Delete(o);
        return;
    }
    send_json(o);
    led_flash(120);
}

// ---------------------------------------------------------------------------------------------------
// Commands from the Pi, one JSON object per line. Read on their own task, carried out by the reader loop.

typedef enum { CMD_HELLO, CMD_WRITE, CMD_CANCEL, CMD_RESCAN } cmd_kind_t;

typedef struct {
    cmd_kind_t kind;
    int id;
    uint8_t *ndef; // CMD_WRITE: the encoded NDEF message, owned by the command
    size_t ndef_len;
    pn5180_uid_t only; // CMD_WRITE: write only this tag when uid_length > 0
    int timeout_s;
} cmd_t;

static QueueHandle_t commands;

static void handle_line(const char *line) {
    cJSON *j = cJSON_Parse(line);
    if (j == NULL) {
        send_error("bad_command", "not JSON");
        return;
    }
    const cJSON *c = cJSON_GetObjectItem(j, "cmd");
    const cJSON *id = cJSON_GetObjectItem(j, "id");
    cmd_t cmd = {.id = cJSON_IsNumber(id) ? id->valueint : 0};
    const char *name = cJSON_IsString(c) ? c->valuestring : "";
    const char *bad = NULL;
    if (!strcmp(name, "hello")) {
        cmd.kind = CMD_HELLO;
    } else if (!strcmp(name, "cancel")) {
        cmd.kind = CMD_CANCEL;
    } else if (!strcmp(name, "rescan")) {
        cmd.kind = CMD_RESCAN;
    } else if (!strcmp(name, "write")) {
        cmd.kind = CMD_WRITE;
        const cJSON *nd = cJSON_GetObjectItem(j, "ndef");
        const cJSON *uid = cJSON_GetObjectItem(j, "uid");
        const cJSON *to = cJSON_GetObjectItem(j, "timeout");
        size_t cap = cJSON_IsString(nd) ? strlen(nd->valuestring) / 2 : 0;
        int n = -1;
        if (cap && (cmd.ndef = malloc(cap)) != NULL) {
            n = bytes_of(nd->valuestring, cmd.ndef, cap);
        }
        cmd.ndef_len = n > 0 ? n : 0;
        if (n <= 0) {
            bad = "bad_ndef";
        } else if (cJSON_IsString(uid)) {
            int m = bytes_of(uid->valuestring, cmd.only.uid, sizeof(cmd.only.uid));
            if (m <= 0) {
                bad = "bad_uid";
            }
            cmd.only.uid_length = m > 0 ? m : 0;
        }
        cmd.timeout_s = cJSON_IsNumber(to) && to->valueint > 0 ? to->valueint : WRITE_DEFAULT_S;
    } else {
        bad = "unknown_command";
    }
    cJSON_Delete(j);
    if (!bad && xQueueSend(commands, &cmd, pdMS_TO_TICKS(100)) != pdTRUE) {
        bad = "busy";
    }
    if (bad) {
        free(cmd.ndef);
        reply(cmd.id, false, bad);
    }
}

static void usb_task(void *arg) {
    static char line[CMD_LINE_MAX];
    size_t len = 0;
    bool too_long = false;
    uint8_t buf[256];
    for (;;) {
        int n = usb_serial_jtag_read_bytes(buf, sizeof(buf), portMAX_DELAY);
        for (int i = 0; i < n; i++) {
            char ch = buf[i];
            if (ch == '\n' || ch == '\r') {
                if (too_long) {
                    send_error("bad_command", "line too long");
                } else if (len) {
                    line[len] = 0;
                    handle_line(line);
                }
                len = 0;
                too_long = false;
            } else if (len < CMD_LINE_MAX - 1) {
                line[len++] = ch;
            } else {
                too_long = true;
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------------
// Writing. A write waits for exactly one tag in the field (or the tag it names), writes it, and reads
// the tag back so the Pi sees what is on it now.

static cmd_t pending;
static bool write_waiting;
static int64_t write_until;

static void end_write(bool ok, const char *error, const pn5180_uid_t *u) {
    cJSON *o = event("written");
    cJSON_AddNumberToObject(o, "id", pending.id);
    cJSON_AddBoolToObject(o, "ok", ok);
    if (u) {
        add_hex(o, "uid", u->uid, u->uid_length);
    }
    if (error) {
        cJSON_AddStringToObject(o, "error", error);
    }
    send_json(o);
    free(pending.ndef);
    pending.ndef = NULL;
    write_waiting = false;
}

static void try_write(pn5180_uid_t *u, bool v) {
    pn5180_proto_t *p = v ? nfc_v : nfc_a;
    pn5180_ndef_record_t recs[8];
    size_t n = pn5180_ndef_decode_message(pending.ndef, pending.ndef_len, recs, 8);
    if (n == 0) {
        end_write(false, "bad_ndef", NULL);
        return;
    }
    pn5180_ndef_message_t msg = {.records = recs, .record_count = n, .capacity = 8};
    if (!tag_ready(p, u)) {
        return; // it moved; the next pass tries again until the timeout
    }
    pn5180_ndef_result_t r = pn5180_ndef_write_card_auto(p, u, &msg);
    if (r != PN5180_NDEF_OK) {
        end_write(false, ndef_name(r), u);
        return;
    }
    end_write(true, NULL, u);
    led_flash(400);
    remember(u, v);
    report_tag(p, u, v, false); // what is on the tag now, read back from it
}

// ---------------------------------------------------------------------------------------------------
// One pass: a fresh field for each kind of tag, so every tag in it answers.

typedef struct {
    pn5180_uid_t uid;
    bool v;
} seen_t;

static int poll_one(bool v, seen_t *seen, int count, bool *fault) {
    pn5180_proto_t *p = v ? nfc_v : nfc_a;
    if (!fresh_field(p)) {
        *fault = true;
        return count;
    }
    pn5180_poll_status_t st;
    pn5180_uids_array_t *a = v ? pn5180_15693_get_all_uids_ex(p, &st) : pn5180_14443_get_all_uids_ex(p, &st);
    if (st == PN5180_POLL_TRANSPORT_ERROR) {
        *fault = true;
    }
    if (a == NULL) {
        return count;
    }
    for (int i = 0; i < a->uids_count && count < MAX_PRESENT; i++) {
        seen[count++] = (seen_t){.uid = a->uids[i], .v = v};
    }
    free(a);
    return count;
}

static int last_count;

static void pass(void) {
    seen_t seen[MAX_PRESENT];
    bool fault = false;
    int n = poll_one(false, seen, 0, &fault);
    n = poll_one(true, seen, n, &fault);
    if (fault) {
        send_error("reader_fault", "resetting the PN5180");
        pn5180_recover(reader);
        return;
    }

    // Tags that left.
    for (int i = 0; i < present_count; i++) {
        bool here = false;
        for (int k = 0; k < n; k++) {
            here |= same_uid(&seen[k].uid, &present[i].uid);
        }
        present[i].missing = here ? 0 : present[i].missing + 1;
        if (present[i].missing >= GONE_PASSES) {
            cJSON *o = event("gone");
            add_hex(o, "uid", present[i].uid.uid, present[i].uid.uid_length);
            send_json(o);
            present[i--] = present[--present_count];
        }
    }

    // A waiting write goes to the tag it names, or to the only tag in the field. With two spools
    // against the reader and no tag named, it waits rather than guess.
    if (write_waiting) {
        if (esp_timer_get_time() > write_until) {
            end_write(false, n > 1 ? "several_tags" : "timeout", NULL);
        } else if (pending.only.uid_length) {
            for (int k = 0; k < n; k++) {
                if (same_uid(&seen[k].uid, &pending.only)) {
                    try_write(&seen[k].uid, seen[k].v);
                    break;
                }
            }
        } else if (n == 1) {
            try_write(&seen[0].uid, seen[0].v);
        }
    }

    // Tags that arrived, and tags still here whose contents could not be read yet.
    for (int k = 0; k < n; k++) {
        present_t *known = find_present(&seen[k].uid);
        if (known ? !known->unread : present_count >= MAX_PRESENT) {
            continue;
        }
        remember(&seen[k].uid, seen[k].v);
        report_tag(seen[k].v ? nfc_v : nfc_a, &seen[k].uid, seen[k].v, known != NULL);
    }

    if (n != last_count && (n > 1 || last_count > 1)) {
        cJSON *o = event("several");
        cJSON_AddNumberToObject(o, "count", n);
        send_json(o);
    }
    last_count = n;
}

// ---------------------------------------------------------------------------------------------------

static void send_hello(int id) {
    cJSON *o = event("hello");
    if (id) {
        cJSON_AddNumberToObject(o, "id", id);
    }
    cJSON_AddStringToObject(o, "device", "tophat-nfc");
    cJSON_AddStringToObject(o, "firmware", esp_app_get_description()->version);
    cJSON_AddBoolToObject(o, "reader", reader != NULL);
    if (reader) {
        char v[8];
        snprintf(v, sizeof(v), "%d.%d", reader->firmware_version >> 8, reader->firmware_version & 0xff);
        cJSON_AddStringToObject(o, "reader_firmware", v);
    }
    send_json(o);
}

static void handle_command(cmd_t *c) {
    switch (c->kind) {
    case CMD_HELLO:
        send_hello(c->id);
        break;
    case CMD_RESCAN:
        present_count = 0; // tags still in the field are reported again on the next pass
        reply(c->id, true, NULL);
        break;
    case CMD_CANCEL:
        if (write_waiting) {
            end_write(false, "cancelled", NULL);
        }
        reply(c->id, true, NULL);
        break;
    case CMD_WRITE:
        if (reader == NULL || write_waiting) {
            free(c->ndef);
            reply(c->id, false, reader == NULL ? "no_reader" : "write_waiting");
        } else {
            pending = *c;
            write_waiting = true;
            write_until = esp_timer_get_time() + c->timeout_s * 1000000LL;
            reply(c->id, true, NULL); // accepted; a "written" event follows
        }
        break;
    }
}

void app_main(void) {
    gpio_config_t led = {.pin_bit_mask = 1ULL << PIN_LED, .mode = GPIO_MODE_OUTPUT};
    gpio_config(&led);
    gpio_set_level(PIN_LED, 1);

    out_lock = xSemaphoreCreateMutex();
    commands = xQueueCreate(4, sizeof(cmd_t));
    usb_serial_jtag_driver_config_t usb = {.rx_buffer_size = 1024, .tx_buffer_size = 4096};
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&usb));
    xTaskCreate(usb_task, "usb", 6144, NULL, 5, NULL);

    int64_t next_try = 0;
    for (;;) {
        if (reader == NULL && esp_timer_get_time() >= next_try) {
            if (reader_start()) {
                ESP_LOGI(TAG, "PN5180 firmware %04x", reader->firmware_version);
            } else {
                ESP_LOGW(TAG, "no PN5180; trying again in 5 s");
                next_try = esp_timer_get_time() + 5000000LL;
            }
            send_hello(0);
        }
        cmd_t c;
        while (xQueueReceive(commands, &c, 0) == pdTRUE) {
            handle_command(&c);
        }
        if (reader) {
            pass();
        }
        led_tick();
        vTaskDelay(pdMS_TO_TICKS(PASS_MS));
    }
}
