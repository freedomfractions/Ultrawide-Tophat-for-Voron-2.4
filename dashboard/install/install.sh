#!/bin/bash
# Puts the dashboard on this board's screen. Run it as your normal user, it asks for your password when it needs it:
#   ./install.sh                 asks a few questions
#   ./install.sh --help          everything that can be set without questions
# Running it again changes the answers. ./uninstall.sh puts everything back.
set -e
D=$(cd "$(dirname "$0")" && pwd); CD=$HOME/.config/ultrawide-dash; C=$CD/screen.conf; ST=/var/lib/ultrawide-dash
MIN=0.16; YES=; ASK=1; P=; R=; K=; CTL=; BOOT=; KS=; UPD=; ENG=
say(){ printf '\n\033[1m%s\033[0m\n' "$*"; }; die(){ printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
usage(){ cat <<U
./install.sh [options]
  --printer ADDRESS   where Moonraker is, for example 127.0.0.1:7125 or 192.168.1.20
  --api-key KEY       only if your Moonraker asks for one
  --rotate N          0, 90, 180 or 270. Try another one if the picture is sideways or upside down
  --controls yes|no   no = the screen can only look
  --boot-rotate yes|no        also turn the startup text (Raspberry Pi only, after the next restart)
  --replace-klipperscreen yes|no   switch KlipperScreen off if it is running here
  --updates yes|no    offer updates in Mainsail and Fluidd (adds a section to moonraker.conf)
  --engine NAME       cog, chromium or x11 (found by itself: cog where it is new enough, else Chromium)
  --yes               no questions, use what is found for anything not given
U
exit; }
while [ $# -gt 0 ]; do case $1 in
 --printer) P=$2; shift;; --api-key) K=$2; shift;; --rotate) R=$2; shift;; --controls) CTL=$2; shift;; --boot-rotate) BOOT=$2; shift;;
 --replace-klipperscreen) KS=$2; shift;; --updates) UPD=$2; shift;; --engine) ENG=$2; shift;; --yes|-y) ASK=;; -h|--help) usage;; *) die "Unknown option $1 (see --help)";; esac; shift; done
# ask VARIABLE "question" default
ask(){ [ -n "${!1}" ] && return; local a; if [ -n "$ASK" ]; then read -r -p "$2 [$3] " a || true; fi; printf -v "$1" %s "${a:-$3}"; }
yn(){ ask "$1" "$2 (yes/no)" "$3"; case ${!1} in y|Y|yes|Yes|YES) printf -v "$1" yes;; *) printf -v "$1" no;; esac; }
old(){ [ -f "$C" ] && python3 "$D/server.py" "$C" --get "$1" || true; }
[ "$(id -u)" != 0 ] || die "Run this as your normal user, without sudo. It asks for the password itself."
command -v apt-get >/dev/null && command -v systemctl >/dev/null || die "This needs a Debian-based system, such as Raspberry Pi OS, Armbian or MainsailOS."
command -v python3 >/dev/null || die "python3 is missing: sudo apt install python3"
# Earlier versions were called voron-dash. This board's settings move over; pi/root.sh moves the rest.
OLDCD=$HOME/.config/voron-dash; [ -d "$OLDCD" ] && [ ! -e "$CD" ] && mv "$OLDCD" "$CD" && echo "Moved your settings from $OLDCD to $CD"

say "1. The printer"
restart_moonraker(){ python3 - "$1" "$2" <<'PY'
import sys,urllib.request as u
h=sys.argv[1].split('://')[-1].strip('/'); h=h if ':' in h else h+':7125'
u.urlopen(u.Request(f'http://{h}/server/restart',method='POST',headers={'X-Api-Key':sys.argv[2]} if sys.argv[2] else {}),timeout=10)
PY
}
probe(){ python3 - "$1" "$2" <<'PY'
import sys,json,urllib.request as u,urllib.error as e
h=sys.argv[1].split('://')[-1].strip('/'); h=h if ':' in h else h+':7125'
try:
    r=json.load(u.urlopen(u.Request(f'http://{h}/printer/objects/query?print_stats=state',headers={'X-Api-Key':sys.argv[2]} if sys.argv[2] else {}),timeout=5))
    print(r['result']['status'].get('print_stats',{}).get('state','ready'))
except e.HTTPError as x: print('key' if x.code==401 else 'up')   # up = Moonraker answers, Klipper does not
except Exception: print('none')
PY
}
DEF=$(old moonraker); DEF=${DEF:-127.0.0.1:7125}; K=${K:-$(old api_key)}
while :; do
 ask P "Address of the printer (Moonraker)" "$DEF"; A=$(probe "$P" "$K")
 [ "$A" = key ] && { K=; [ -n "$ASK" ] && read -r -p "Moonraker wants an API key: " K; A=$(probe "$P" "$K"); }
 case $A in none) M="No answer from $P.";; key) M="Moonraker refused that key.";; *) echo "Found it at $P (state: $A)"; break;; esac
 [ -n "$ASK" ] || die "$M"; echo "$M Check the address and try again."; P=
done
HERE=; case $P in 127.*|localhost*) HERE=1;; *) for i in $(hostname -I); do [ "${P%%:*}" = "$i" ] && HERE=1; done;; esac
[ -n "$HERE" ] && case $A in printing|paused) die "A print is running on this board. Installing now could disturb it. Run this again when it is done.";; esac

say "2. The screen"
# With more than one screen, the biggest is the default (a small one is usually the old KlipperScreen display).
CON=; MODE=; BEST=0; SCR=; for s in /sys/class/drm/card*-*/status; do [ -f "$s" ] || continue; read -r x < "$s"; [ "$x" = connected ] || continue
 d=$(dirname "$s"); c=$(basename "$d" | sed 's/^card[0-9]*-//'); m=$(head -1 "$d/modes" 2>/dev/null); SCR="$SCR $c ($m)"; echo "Found a ${m:-?} screen on $c"
 a=$(echo "$m" | awk -Fx '$2+0>0{print $1*$2}'); [ "${a:-0}" -gt "$BEST" ] && { BEST=$a; CON=$c; MODE=$m; }; [ -n "$CON" ] || { CON=$c; MODE=$m; }; done
[ -n "$CON" ] || echo "No screen found. Plug it in before starting the dashboard."
DO=$(old output); case "$SCR" in *" $DO ("*) CON=$DO; MODE=$(echo "$SCR" | sed -E "s/.* $DO \(([^)]*)\).*/\1/");; esac
if [ "$(echo "$SCR" | wc -w)" -gt 2 ]; then ask CON2 "Which one shows the dashboard" "$CON"; CON=$CON2; MODE=$(echo "$SCR" | sed -E "s/.* $CON \(([^)]*)\).*/\1/"); fi
W=${MODE%%x*}; H=$(echo "${MODE#*x}" | grep -oE '^[0-9]+' || true); DR=$(old rotation); [ -f "$C" ] || DR=
[ -n "$DR" ] || { [ -n "$W" ] && [ -n "$H" ] && [ "$W" -lt "$H" ] && DR=90 || DR=0; }
ask R "Turn the picture by 0, 90, 180 or 270 degrees" "$DR"; case $R in 0|90|180|270) ;; *) die "--rotate must be 0, 90, 180 or 270";; esac
DC=$(old controls); yn CTL "May this screen control the printer? No means it can only look" "${DC:-yes}"
F=; for f in /boot/firmware/cmdline.txt /boot/cmdline.txt; do [ -f $f ] && { F=$f; break; }; done
if [ -n "$F" ] && [ -n "$CON" ] && [ "$R" != 0 ]; then yn BOOT "Turn the startup text and logo as well" yes; else BOOT=no; fi

say "3. What is already on this board"
if systemctl is-enabled -q KlipperScreen 2>/dev/null; then yn KS "KlipperScreen uses this screen. Switch it off (it stays installed)" yes; [ "$KS" = yes ] || die "They can't share one screen. Nothing was changed."; else echo "KlipperScreen is not running here"; KS=no; fi
if [ "$(systemctl get-default)" = graphical.target ]; then echo "This board starts a desktop. It will start the dashboard instead; the desktop stays installed."; [ -z "$ASK" ] || { GO=; yn GO "Go on" yes; [ "$GO" = yes ] || die "Nothing was changed."; }; else echo "No desktop starts here, good"; fi
MC=; [ -n "$HERE" ] && for f in "$HOME"/printer_data/config/moonraker.conf "$HOME"/*_data/config/moonraker.conf "$HOME"/klipper_config/moonraker.conf; do [ -f "$f" ] && { MC=$f; break; }; done
# The update section of an earlier version (voron-dash) goes, so the question below offers the new one.
if [ -n "$MC" ] && grep -q '^\[update_manager voron-dash\]' "$MC"; then cp -n "$MC" "$MC.before-ultrawide-dash"
 python3 - "$MC" <<'PY'
import re, sys
f = sys.argv[1]; s = open(f).read()
open(f, 'w').write(re.sub(r'\n*\[update_manager voron-dash\]\n(?:(?!\[)[^\n]*\n?)*', '\n\n', s))
PY
 echo "Removed the old [update_manager voron-dash] section from $MC"; fi
[ -n "$MC" ] && sed -i '/^voron-dash\(-screen\)\?$/d' "$(dirname "$(dirname "$MC")")/moonraker.asvc" 2>/dev/null || true
URL=$(git -C "$D" remote get-url origin 2>/dev/null || true)
if [ -n "$MC" ] && [ -n "$URL" ] && ! grep -q '^\[update_manager ultrawide-dash\]' "$MC"; then yn UPD "Offer updates in Mainsail and Fluidd" yes; else UPD=no; fi

say "4. Installing (this may ask for your password)"
# cog where it is new enough. On older systems Chromium: on cage where there is cage, else on a bare X display (x11), as KlipperScreen does.
sudo true; sudo apt-get update -qq || true
cand(){ apt-cache policy "$1" 2>/dev/null | awk '/Candidate/{print $2}' | sed 's/(none)//'; }
CHR=chromium; [ -n "$(cand chromium-browser)" ] && CHR=chromium-browser   # the Raspberry Pi build, where there is one
[ -n "$ENG" ] || ENG=$(old engine); V=$(cand cog)
if [ -z "$ENG" ]; then if [ -n "$V" ] && dpkg --compare-versions "$V" ge $MIN; then ENG=cog; elif [ -n "$(cand cage)" ] && [ -n "$(cand wlr-randr)" ]; then ENG=chromium; else ENG=x11; fi; fi
case $ENG in
 cog) [ -n "$V" ] && dpkg --compare-versions "$V" ge $MIN || die "cog ${V:-is missing} here, and $MIN or newer is needed. Try --engine x11. Nothing was changed."; NEED="cog libgl1-mesa-dri libgles2";;
 chromium) NEED="cage wlr-randr $CHR";;
 x11) NEED="xinit xserver-xorg xserver-xorg-legacy x11-xserver-utils xinput $CHR"; BOOT=no; RT=0;;   # X turns screen and touch itself
 *) die "--engine must be cog, chromium or x11";;
esac
echo "The screen is drawn by: $ENG"
NEED="$NEED dbus fonts-dejavu-core util-linux"
sudo apt-get install -y --no-install-recommends $NEED
if [ "$ENG" = x11 ]; then W=/etc/X11/Xwrapper.config; grep -qs '^allowed_users=anybody' $W || { [ -f $W ] && sudo cp -n $W $W.before-ultrawide-dash; sudo sed -i '/^allowed_users=/d' $W 2>/dev/null; echo allowed_users=anybody | sudo tee -a $W >/dev/null; }; fi
# Keep earlier answers. Read before the file is written again.
WEB=$(old web); [ "$WEB" != "http://$(old moonraker | sed 's/:[0-9]*$//')" ] || WEB=
SF=$(old settings_file); PORT=$(old port)
mkdir -p "$CD"; [ ! -f "$C" ] || cp -p "$C" "$C.old"; rm -f "$C"
( umask 077; cat > "$C" <<S
# Settings for this screen only. What the cards show is in dashboard.conf on the printer.
# After a change: sudo systemctl restart ultrawide-dash ultrawide-dash-screen   (for rotation, run install.sh again, it also turns the touch)
[screen]
moonraker: $P
api_key: $K
# The address of Mainsail or Fluidd, for camera pictures. Empty = same machine as Moonraker. With a port if it needs one: http://127.0.0.1:81
web: $WEB
# Where the printer keeps the card settings, seen from its config folder. Several screens can each have their own file.
settings_file: ${SF:-dashboard.conf}
controls: $CTL
rotation: $R
# The screen to use, as the system names it (see /sys/class/drm). Only matters with more than one.
output: $CON
port: ${PORT:-7199}
# cog, chromium (on cage) or x11 (Chromium on a bare X display, for older systems such as Bullseye)
engine: $ENG
S
)
sudo env D="$D" C="$C" U="$(id -un)" ST=$ST R="${RT:-$R}" BOOT="$BOOT" F="$F" CON="$CON" KS="$KS" bash "$D/pi/root.sh"
if [ "$UPD" = yes ]; then cp -n "$MC" "$MC.before-ultrawide-dash"; cat >> "$MC" <<S

[update_manager ultrawide-dash]
type: git_repo
path: $(git -C "$D" rev-parse --show-toplevel)
origin: $URL
primary_branch: $(git -C "$D" symbolic-ref --short HEAD)
managed_services: ultrawide-dash
S
 for a in "$(dirname "$(dirname "$MC")")/moonraker.asvc"; do [ -f "$a" ] && for s in ultrawide-dash ultrawide-dash-screen; do grep -qx $s "$a" || echo $s >> "$a"; done; done
 case $(probe "$P" "$K") in printing|paused) echo "Updates show up after Moonraker restarts. Do that when the printer is idle.";;
  *) restart_moonraker "$P" "$K" && echo "Moonraker restarted, so Mainsail and Fluidd list the updates now" || echo "Restart Moonraker when the printer is idle, so the updates show up.";; esac; fi
say "Done. The dashboard should be on the screen within a minute."
[ "$CTL" = no ] || echo "On a new printer the screen now asks the rest: names, lights, cameras and so on. Setup, About brings that back any time."
echo "Sideways or upside down?   ./install.sh --yes --rotate 270   (or 0, 90, 180)"
echo "Something wrong?           journalctl -u ultrawide-dash-screen -b"
[ "$BOOT" = yes ] && echo "The startup text turns after the next restart of this board." || true
