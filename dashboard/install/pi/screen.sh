#!/bin/bash
# Draws the dashboard straight to the screen, no desktop. Started by ultrawide-dash-screen.service.  $1 = screen.conf
D=$(cd "$(dirname "$0")/.." && pwd); C=$1; get(){ python3 "$D/server.py" "$C" --get "$1"; }
U="http://127.0.0.1:$(get port)/index.html?kiosk"; R=$(get rotation); E=$(get engine)
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)} GIO_USE_VFS=local; F=$XDG_RUNTIME_DIR/ultrawide-dash-fails
until python3 -c 'import sys,urllib.request as u;u.urlopen(sys.argv[1],timeout=3)' "$U" 2>/dev/null; do sleep 1; done
N=$(cat "$F" 2>/dev/null || echo 0)
[ "$E" = cog ] && [ "$N" -ge 3 ] && command -v cage >/dev/null && { echo "cog failed $N times, using Chromium instead"; E=chromium; }
echo "starting $E, turned $R degrees"; S=$SECONDS
# One empty message bus for the browser: on the normal one, desktop helpers make it wait 25 s at a time when there is no desktop.
BUS=(dbus-run-session --config-file="$D/pi/bus.conf" --)
# The login step hands over a spare permission (wake alarm) that makes the browser's sandbox refuse to start, so it is dropped.
DROP=(setpriv --inh-caps=-all --ambient-caps=-all)
if [ "$E" = x11 ]; then
 # A bare X display, as KlipperScreen uses: x11.sh sets up the screen, then becomes the browser.
 export B=$(command -v chromium || command -v chromium-browser) U R O=$(get output)
 "${DROP[@]}" "${BUS[@]}" xinit /bin/sh "$D/pi/x11.sh" -- :0 vt1 -keeptty -nocursor -nolisten tcp
elif [ "$E" = cog ]; then
 "${DROP[@]}" "${BUS[@]}" cog --platform=drm --platform-params=renderer=gles,rotation=$((R/90)) --webprocess-failure=restart "$U"
else
 B=$(command -v chromium || command -v chromium-browser); export B U T=$([ "$R" = 0 ] && echo normal || echo "$R")
 "${DROP[@]}" "${BUS[@]}" cage -- sh -c 'O=$(wlr-randr | awk "NR==1{print \$1}"); wlr-randr --output "$O" --transform "$T"; exec "$B" --kiosk --ozone-platform=wayland \
  --user-data-dir="$HOME/.config/ultrawide-dash/browser" --touch-events=enabled --disable-pinch --no-first-run --no-default-browser-check --noerrdialogs \
  --disable-session-crashed-bubble --password-store=basic --disable-features=Translate "$U"'
fi
X=$?; [ $((SECONDS-S)) -lt 15 ] && echo $((N+1)) > "$F" || echo 0 > "$F"; exit $X
