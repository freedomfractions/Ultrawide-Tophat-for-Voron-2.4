#!/bin/bash
# Takes the dashboard off this board's screen and puts back what was there: the desktop, KlipperScreen, the startup text.
# Your settings stay: ~/.config/ultrawide-dash here, dashboard.conf on the printer.
[ "$(id -u)" != 0 ] || { echo "Run this as your normal user, without sudo."; exit 1; }
D=$(cd "$(dirname "$0")" && pwd)
sudo bash -s <<'S'
ST=/var/lib/ultrawide-dash
systemctl disable --now ultrawide-dash-screen ultrawide-dash
rm -f /etc/systemd/system/ultrawide-dash.service /etc/systemd/system/ultrawide-dash-screen.service /etc/udev/rules.d/99-ultrawide-dash-touch.rules
udevadm control --reload; udevadm trigger --settle --action=change --subsystem-match=input; systemctl daemon-reload  # the trigger makes it forget the turned touch
if [ -s $ST/cmdline.path ]; then F=$(cat $ST/cmdline.path); N=$(tr -d '\r\n' < "$F" | sed -E 's/ video=[^ ]*:panel_orientation=[a-z_]+ fbcon=rotate:[0-3]$//'); [ -n "$N" ] && echo "$N" > "$F"; fi
[ -s $ST/target ] && systemctl set-default "$(cat $ST/target)"
# Bring the old screen back right away, where that works without a restart.
if [ -e $ST/klipperscreen ]; then systemctl enable --now KlipperScreen
elif [ "$(systemctl get-default)" = graphical.target ] && systemctl cat display-manager >/dev/null 2>&1; then systemctl start display-manager
else systemctl start getty@tty1; fi
W=/etc/X11/Xwrapper.config; [ -f $W.before-ultrawide-dash ] && mv $W.before-ultrawide-dash $W
rm -rf $ST
S
for f in "$HOME"/printer_data/config/moonraker.conf "$HOME"/*_data/config/moonraker.conf "$HOME"/klipper_config/moonraker.conf; do grep -qs '^\[update_manager ultrawide-dash\]' "$f" && echo "Remove the [update_manager ultrawide-dash] section from $f yourself, then restart Moonraker when the printer is idle."; done
echo "Done. If the old screen isn't back yet, or the startup text is still turned, restart this board when the printer is idle."
echo "The browser stays installed. To remove it too: sudo apt remove cog"
echo "To remove the program: rm -r '$D'"
