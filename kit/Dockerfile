# Voron 2.4 350 simulator kit: real Klipper + simulated Octopus board + Moonraker + Mainsail.
# Build and start:  docker compose up -d --build     then open http://localhost
# GPL-3.0. Klipper, Moonraker and Mainsail are GPL-3.0 projects (see README.md).
FROM ubuntu:24.04

ARG KLIPPER_REPO=https://github.com/Klipper3d/klipper.git
# The simulated board uses the data dictionary of this Klipper version.
ARG KLIPPER_REF=9ef7a5b
ARG MOONRAKER_REPO=https://github.com/Arksine/moonraker.git
ARG MOONRAKER_REF=master
ARG MAINSAIL_URL=https://github.com/mainsail-crew/mainsail/releases/download/v2.19.0/mainsail.zip

ENV DEBIAN_FRONTEND=noninteractive
# Optional extra CA certificates (for networks with a TLS proxy). Usually empty.
COPY kit/extra-ca/ /usr/local/share/ca-certificates/extra/
RUN sed -i 's#http://#https://#g' /etc/apt/sources.list.d/ubuntu.sources \
 && (ls /usr/local/share/ca-certificates/extra/*.crt >/dev/null 2>&1 \
     && printf 'Acquire::https::CaInfo "/usr/local/share/ca-certificates/extra/%s";\n' $(cd /usr/local/share/ca-certificates/extra && ls *.crt | head -1) > /etc/apt/apt.conf.d/99extra-ca || true) \
 && apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git python3 python3-venv python3-dev \
      gcc libc6-dev libffi-dev libssl-dev libsodium-dev libjpeg-dev zlib1g-dev libcurl4-openssl-dev \
      liblmdb-dev nginx supervisor curl unzip iproute2 \
 && update-ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN (userdel -r ubuntu 2>/dev/null || true) && useradd -m -u 1000 -s /bin/bash pi
WORKDIR /home/pi

# Klipper (host software) and its Python environment
RUN git clone ${KLIPPER_REPO} klipper && cd klipper && git checkout ${KLIPPER_REF} \
 && python3 -m venv /home/pi/klippy-env \
 && /home/pi/klippy-env/bin/pip install --no-cache-dir -r scripts/klippy-requirements.txt \
 && /home/pi/klippy-env/bin/python -c "import sys; sys.path.insert(0, 'klippy'); import chelper; chelper.get_ffi()"

# Moonraker
RUN git clone ${MOONRAKER_REPO} moonraker && cd moonraker && git checkout ${MOONRAKER_REF} \
 && python3 -m venv /home/pi/moonraker-env \
 && /home/pi/moonraker-env/bin/pip install --no-cache-dir -r scripts/moonraker-requirements.txt

# Mainsail (web interface)
RUN mkdir -p /home/pi/mainsail && curl -fsSL -o /tmp/mainsail.zip ${MAINSAIL_URL} \
 && unzip -q /tmp/mainsail.zip -d /home/pi/mainsail && rm /tmp/mainsail.zip

# The simulated BTT Octopus board
COPY kit/mcu-sim/ /home/pi/mcu-sim/
COPY kit/config/ /home/pi/default-config/
COPY kit/nginx.conf /etc/nginx/sites-available/default
COPY kit/supervisord.conf /etc/supervisor/conf.d/voron-sim.conf
# let Moonraker (user pi) restart services, like "Restart Klipper" on a real Pi
RUN sed -i 's/^chmod=0700/chmod=0777/' /etc/supervisor/supervisord.conf
COPY kit/start.sh /usr/local/bin/start.sh
COPY kit/faults/ /home/pi/faults/
# simulated chamber camera (the same 3D model as the browser version)
COPY camera.html /home/pi/camera/camera.html
COPY cosmetics.html boards.html favicon.svg /home/pi/camera/
COPY js/ /home/pi/camera/js/
COPY vendor/three.bundle.min.js /home/pi/camera/vendor/three.bundle.min.js
COPY models/ /home/pi/camera/models/
# remove Windows line endings (in case git changed them), then permissions
RUN sed -i 's/\r$//' /usr/local/bin/start.sh /etc/supervisor/conf.d/voron-sim.conf /etc/nginx/sites-available/default \
      /home/pi/default-config/*.cfg /home/pi/default-config/sizes/*.cfg /home/pi/default-config/*.conf /home/pi/mcu-sim/*.py \
 && chmod +x /usr/local/bin/start.sh && chown -R pi:pi /home/pi && chmod 755 /home/pi

EXPOSE 80 7125
VOLUME /home/pi/printer_data
CMD ["/usr/local/bin/start.sh"]
