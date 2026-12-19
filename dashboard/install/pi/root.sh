#!/bin/bash
# The part of install.sh that needs root. Remembers what it changes in $ST, for uninstall.sh.
set -e
[ "$(id -u)" = 0 ] && [ -n "$D$C$U" ] || { echo "This is started by install.sh"; exit 1; }
# Earlier versions were called voron-dash: their services go, and what they remembered moves over.
if [ -e /etc/systemd/system/voron-dash.service ] || [ -e /etc/systemd/system/voron-dash-screen.service ]; then
 systemctl disable --now voron-dash-screen voron-dash >/dev/null 2>&1 || true
 rm -f /etc/systemd/system/voron-dash.service /etc/systemd/system/voron-dash-screen.service /etc/udev/rules.d/99-voron-dash-touch.rules
fi
[ -d /var/lib/voron-dash ] && [ ! -e "$ST" ] && mv /var/lib/voron-dash "$ST"
W=/etc/X11/Xwrapper.config; [ -f $W.before-voron-dash ] && [ ! -e $W.before-ultrawide-dash ] && mv $W.before-voron-dash $W.before-ultrawide-dash
mkdir -p "$ST"; [ -e "$ST/target" ] || systemctl get-default > "$ST/target"
case $R in 90) M="0 -1 1 1 0 0"; O=left_side_up; B=3;; 180) M="-1 0 1 0 -1 1"; O=upside_down; B=2;; 270) M="0 1 0 -1 0 1"; O=right_side_up; B=1;; *) M="1 0 0 0 1 0"; O=; B=;; esac
echo "ACTION!=\"remove\", KERNEL==\"event*\", ENV{ID_INPUT_TOUCHSCREEN}==\"1\", ENV{LIBINPUT_CALIBRATION_MATRIX}=\"$M\"" > /etc/udev/rules.d/99-ultrawide-dash-touch.rules
udevadm control --reload
G=; for g in video render input; do getent group $g >/dev/null && G="$G $g"; done
cat > /etc/systemd/system/ultrawide-dash.service <<S
[Unit]
Description=Printer dashboard: page server

[Service]
User=$U
ExecStart=/usr/bin/python3 "$D/server.py" "$C"
Restart=always
RestartSec=2
Nice=10

[Install]
WantedBy=multi-user.target
S
cat > /etc/systemd/system/ultrawide-dash-screen.service <<S
[Unit]
Description=Printer dashboard: the screen, no desktop
After=ultrawide-dash.service systemd-user-sessions.service plymouth-quit.service getty@tty1.service
# Restarted along with the page server, so an update from Mainsail reaches the screen too.
PartOf=ultrawide-dash.service
Wants=ultrawide-dash.service
Conflicts=getty@tty1.service display-manager.service

[Service]
User=$U
SupplementaryGroups=$G
PAMName=login
TTYPath=/dev/tty1
TTYReset=yes
TTYVHangup=yes
StandardInput=tty
StandardOutput=journal
StandardError=journal
ExecStartPre=+/usr/bin/udevadm trigger --settle --action=change --subsystem-match=input
ExecStart=/bin/bash "$D/pi/screen.sh" "$C"
Restart=always
RestartSec=2
# Klipper on the same board always goes first.
Nice=10
IOSchedulingClass=idle

[Install]
WantedBy=multi-user.target
S
if [ "$KS" = yes ]; then touch "$ST/klipperscreen"; systemctl disable --now KlipperScreen; fi
# Boot line: ours is always at the end and always replaced as a whole. Everything must stay on one line.
if [ -n "$F" ]; then
 OLD=$(tr -d '\r\n' < "$F"); NEW=$(echo "$OLD" | sed -E 's/ video=[^ ]*:panel_orientation=[a-z_]+ fbcon=rotate:[0-3]$//')
 if [ "$BOOT" = yes ]; then if echo "$NEW" | grep -qE '(^| )(video=|fbcon=rotate)'; then echo "The boot line already has its own screen settings, so it was left alone"; else NEW="$NEW video=$CON:panel_orientation=$O fbcon=rotate:$B"; fi; fi
 if [ -n "$NEW" ] && [ "$NEW" != "$OLD" ]; then [ -e "$ST/cmdline.txt" ] || cp "$F" "$ST/cmdline.txt"; echo "$F" > "$ST/cmdline.path"; echo "$NEW" > "$F"; fi
fi
systemctl daemon-reload; systemctl set-default multi-user.target >/dev/null 2>&1
systemctl enable ultrawide-dash ultrawide-dash-screen >/dev/null 2>&1; rm -f /run/user/"$(id -u "$U")"/ultrawide-dash-fails
systemctl restart ultrawide-dash; systemctl restart ultrawide-dash-screen
