#!/usr/bin/env python3
"""Make js/boards-data.js from the stock Voron 2.4 printer.cfg of each board.

Sources (all GPL-3.0):
  Octopus 1.1 / Spider: github.com/VoronDesign/Voron-2  firmware/klipper_configurations/
  Leviathan:            github.com/MotorDynamicsLab/Leviathan  Klipper_config/voron2_leviathan.cfg

Usage: extract_boards.py <dir with the .cfg files> <out js>
Only the board side is kept: pins, driver type and driver pins of each section, the MCU chip
and [board_pins]. The rest of the printer.cfg (sizes, speeds, macros) stays the user's own.
"""
import json, re, sys

BOARDS = [
    dict(id='octopus', file='Voron2_Octopus_Config.cfg', name='BigTreeTech Octopus 1.1', mcu='stm32f446xx',
         chip='STM32F446', driverText='8 x TMC2209 (UART)',
         note='The stock Voron 2.4 board. 8 driver slots, 4 heater outputs, 6 fan outputs.',
         source='VoronDesign/Voron-2 firmware/klipper_configurations/Octopus (GPL-3.0)',
         # the stock file has these as commented choices: Octopus 1.1, SSR on HE1 (PA3), PROBE port
         fill={'stepper_z1': {'enable_pin': '!PA0'}, 'extruder': {'heater_pin': 'PA2'},
               'heater_bed': {'heater_pin': 'PA3'}, 'probe': {'pin': '~!PB7'}}),
    dict(id='leviathan', file='leviathan.cfg', name='LDO Leviathan 1.1', mcu='stm32f446xx',
         chip='STM32F446', driverText='A/B: 2 x TMC5160 (SPI, high voltage) + 5 x TMC2209',
         note='Made for the Voron 2.4. A and B motors on 48 V TMC5160 drivers. Has a built-in 5 V supply for the Pi.',
         source='MotorDynamicsLab/Leviathan Klipper_config/voron2_leviathan.cfg (GPL-3.0)'),
    dict(id='spider', file='Voron2_Spider_Config.cfg', name='Fysetc Spider 1.1', mcu='stm32f446xx',
         chip='STM32F446', driverText='8 x TMC2209 (UART)',
         note='Fysetc board with 8 driver slots. Often used in Voron kits.',
         source='VoronDesign/Voron-2 firmware/klipper_configurations/Spider (GPL-3.0)',
         fill={'heater_bed': {'sensor_pin': 'PC3'}, 'heater_fan hotend_fan': {'pin': 'PB0'}, 'fan': {'pin': 'PB1'}}),
]

KEEP_SECTIONS = re.compile(r'^(stepper_[xyz]\d?|extruder|heater_bed|probe|fan|heater_fan .*|controller_fan .*|'
                           r'tmc\d+ .*|board_pins|neopixel .*|temperature_sensor .*)$')
PIN_KEY = re.compile(r'(_pin|^pin|_pins|^cs_pin|^spi_bus|^uart_address|^sense_resistor|^aliases)$')


def parse(text):
    secs, cur, key = {}, None, None
    for raw in text.split('\n'):
        line = raw.split('#')[0].rstrip() if not raw.lstrip().startswith(('#', ';')) else ''
        if not line.strip():
            continue
        m = re.match(r'^\[([^\]]+)\]', line)
        if m:
            cur = m.group(1).strip(); secs.setdefault(cur, {}); key = None; continue
        if cur is None:
            continue
        if line[0] in ' \t' and key:          # continued value (aliases)
            secs[cur][key] += ' ' + line.strip(); continue
        m = re.match(r'^([\w]+)\s*[:=]\s*(.*)$', line)
        if m:
            key = m.group(1); secs[cur][key] = m.group(2).strip()
    return secs


def main(src, out):
    data = []
    for b in BOARDS:
        secs = parse(open(f'{src}/{b["file"]}', encoding='utf-8').read())
        keep = {}
        for name, opts in secs.items():
            if not KEEP_SECTIONS.match(name):
                continue
            p = {k: v for k, v in opts.items() if PIN_KEY.search(k)}
            if name == 'board_pins':
                p['aliases'] = re.sub(r'\s+', ' ', p.get('aliases', '')).strip()
            if p:
                keep[name] = p
        for name, opts in b.get('fill', {}).items():
            keep.setdefault(name, {}).update(opts)
        drivers = {n.split(' ', 1)[1]: n.split(' ', 1)[0] for n in keep if n.startswith('tmc')}
        data.append({**{k: v for k, v in b.items() if k not in ('file', 'fill')}, 'sections': keep, 'drivers': drivers})
    js = ('// Board profiles for the board swap. Made by tools/extract_boards.py from the stock\n'
          '// Voron 2.4 printer.cfg of each board (see "source"). Do not edit by hand.\n'
          'export const BOARDS = ' + json.dumps(data, indent=1) + ';\n')
    open(out, 'w', encoding='utf-8').write(js)
    for d in data:
        print(d['id'], len(d['sections']), 'sections', d['drivers'])


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
