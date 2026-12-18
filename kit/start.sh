#!/bin/bash
# First start: copy the stock config. Later starts keep your changes.
set -e
D=/home/pi/printer_data
mkdir -p $D/config $D/logs $D/gcodes $D/comms $D/database
for f in printer.cfg moonraker.conf; do
  [ -f "$D/config/$f" ] || cp "/home/pi/default-config/$f" "$D/config/$f"
done
[ -d "$D/config/.theme" ] || cp -r /home/pi/default-config/.theme "$D/config/.theme"
echo 47000 > $D/comms/host_temp
chown -R pi:pi $D
exec /usr/bin/supervisord -n -c /etc/supervisor/supervisord.conf
