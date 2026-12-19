#!/bin/sh
# Engine x11, for older systems (such as Raspberry Pi OS Bullseye) where cog is too old and cage is missing.
# Runs inside a bare X display, started by screen.sh. Only the dashboard's screen stays on; it is turned,
# touch follows it, and it never blanks. $O = the screen to use (as the installer found it), $R = rotation.
X=$(echo "$O" | sed 's/-A-/-/')                              # the kernel says HDMI-A-1, X says HDMI-1
xrandr | awk '/ connected/{print $1}' | grep -qx "$X" || X=$(xrandr | awk '/ connected/{print $1; exit}')
for o in $(xrandr | awk '/ connected/{print $1}'); do [ "$o" = "$X" ] || xrandr --output "$o" --off; done
case $R in 90) T=left;; 180) T=inverted;; 270) T=right;; *) T=normal;; esac
xrandr --output "$X" --auto --rotate "$T" --pos 0x0 --primary
xset s off -dpms s noblank
# Every touch panel follows the dashboard's screen. The one of a screen that was switched off would tap the
# dashboard blindly, so official Pi touch panels on a screen that is off are switched off as well.
xinput list --id-only | while read -r i; do
 n=$(xinput list --name-only "$i" 2>/dev/null)
 case $X:$n in DSI*) ;; *:raspberrypi-ts|*:*ft5x06*|*:*FT5406*) xinput disable "$i" 2>/dev/null; continue;; esac
 xinput list-props "$i" 2>/dev/null | grep -q 'Coordinate Transformation Matrix' && xinput map-to-output "$i" "$X" 2>/dev/null
done
G=$(xrandr | awk -v o="$X" '$1==o{for(i=3;i<=NF;i++)if($i~/^[0-9]+x[0-9]+\+/){split($i,a,"+");print a[1];exit}}')
exec "$B" --kiosk --ozone-platform=x11 --window-position=0,0 --window-size="$(echo "${G:-1480x320}" | tr x ,)" \
 --user-data-dir="$HOME/.config/ultrawide-dash/browser" --touch-events=enabled --disable-pinch --no-first-run --no-default-browser-check \
 --noerrdialogs --disable-session-crashed-bubble --password-store=basic --disable-features=Translate --check-for-update-interval=31536000 "$U"
