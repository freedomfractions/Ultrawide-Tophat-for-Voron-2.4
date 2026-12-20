#!/bin/bash
# Takes the NFC spool reader service off this board. Your tophat-nfc.conf stays.
set -e
[ "$(id -u)" != 0 ] || { echo "Run this as your normal user, without sudo."; exit 1; }
sudo systemctl disable --now tophat-nfc.service 2>/dev/null || true
sudo rm -f /etc/systemd/system/tophat-nfc.service
sudo systemctl daemon-reload
for a in "$HOME"/printer_data/moonraker.asvc "$HOME"/*_data/moonraker.asvc; do [ -f "$a" ] && sed -i '/^tophat-nfc$/d' "$a"; done
echo "Removed. Your settings file (tophat-nfc.conf) is still in the config folder."
