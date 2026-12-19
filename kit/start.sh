#!/bin/bash
# First start: copy the stock config. Later starts keep your changes.
set -e
D=/home/pi/printer_data
mkdir -p $D/config $D/logs $D/gcodes $D/comms $D/database
for f in printer.cfg moonraker.conf; do
  [ -f "$D/config/$f" ] || cp "/home/pi/default-config/$f" "$D/config/$f"
done
mkdir -p "$D/config/sizes" && cp /home/pi/default-config/sizes/*.cfg "$D/config/sizes/"   # stock config for each size (250/300/350)
mkdir -p "$D/config/.theme" && cp /home/pi/default-config/.theme/navi.json "$D/config/.theme/navi.json"   # side bar links (kept up to date)
echo 47000 > $D/comms/host_temp
chown -R pi:pi $D
exec /usr/bin/supervisord -n -c /etc/supervisor/supervisord.conf
