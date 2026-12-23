#!/bin/bash
# Installs the NFC spool reader service on the printer's board. Run it as your normal user:
#   ./install.sh
# Running it again is safe. ./uninstall.sh takes it off again; your settings file stays.
set -e
D=$(cd "$(dirname "$0")" && pwd); U=$(id -un); UNIT=/etc/systemd/system/tophat-nfc.service
say(){ printf '\n\033[1m%s\033[0m\n' "$*"; }; die(){ printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" != 0 ] || die "Run this as your normal user, without sudo. It asks for the password itself."
command -v systemctl >/dev/null || die "This needs systemd, as on Raspberry Pi OS, Armbian or MainsailOS."
command -v python3 >/dev/null || die "python3 is missing: sudo apt install python3"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' || die "This needs Python 3.9 or newer."
CFG=; for d in "$HOME"/printer_data/config "$HOME"/*_data/config; do [ -d "$d" ] && { CFG=$d; break; }; done
[ -n "$CFG" ] || die "No printer_data/config folder found in $HOME."
STATE=$(python3 - <<'PY'
import json, urllib.request as u
try:
    r = json.load(u.urlopen("http://127.0.0.1:7125/printer/objects/query?print_stats=state", timeout=5))
    print(r["result"]["status"]["print_stats"]["state"])
except Exception:
    print("unknown")
PY
)
case $STATE in printing|paused) die "A print is running. Run this again when it is done.";; esac

say "1. Settings"
if [ -f "$CFG/tophat-nfc.conf" ]; then echo "Keeping $CFG/tophat-nfc.conf"
else
  cp "$D/tophat-nfc.conf.example" "$CFG/tophat-nfc.conf"
  # another data folder (several printers on one board): Moonraker's socket is in there too
  [ "$CFG" = "$HOME/printer_data/config" ] ||
    sed -i "s|^#moonraker_socket:.*|moonraker_socket: $(dirname "$CFG")/comms/moonraker.sock|" "$CFG/tophat-nfc.conf"
  echo "Wrote $CFG/tophat-nfc.conf (edit it in Mainsail or Fluidd)"
fi

say "2. The service (this may ask for your password)"
id -nG "$U" | grep -qw dialout || { sudo usermod -aG dialout "$U"; echo "Added $U to the dialout group, for the USB port"; }
PART=; systemctl cat ultrawide-dash.service >/dev/null 2>&1 && PART="PartOf=ultrawide-dash.service"
sudo tee "$UNIT" >/dev/null <<S
[Unit]
Description=Tophat NFC spool reader
After=moonraker.service
$PART

[Service]
User=$U
SupplementaryGroups=dialout
ExecStart=/usr/bin/python3 $D/tophat_nfc.py --config $CFG/tophat-nfc.conf
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
S
sudo systemctl daemon-reload
sudo systemctl enable --now tophat-nfc.service
sudo systemctl restart tophat-nfc.service
# Lets Mainsail and Fluidd restart it, and Moonraker restart it after an update.
A="$(dirname "$CFG")/moonraker.asvc"; [ -f "$A" ] && { grep -qx tophat-nfc "$A" || echo tophat-nfc >> "$A"; }

say "Done."
[ -n "$PART" ] && echo "It restarts with the dashboard, so updating the dashboard in Mainsail updates it too."
echo "Plug the reader in, then watch it:   journalctl -u tophat-nfc -f"
