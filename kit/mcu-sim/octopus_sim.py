#!/usr/bin/env python3
# Simulated BTT Octopus (STM32F446) for real Klipper.
#
# Real Klipper (klippy) talks to this program over a pseudo serial port,
# with the real Klipper MCU protocol and the real data dictionary of the
# Octopus firmware. Behind the "MCU" is a simple physical Voron 2.4 350 (or 250 / 300, from printer.cfg):
# motors, CoreXY gantry with 4 Z motors (tilted at power on), X/Y/Z endstop
# switches, an inductive probe, heaters and thermistors, fans and TMC2209
# drivers on UART. The stock Voron printer.cfg runs without changes.
#
# The wiring is the stock Voron 2.4 Octopus wiring. If printer.cfg uses a
# wrong pin, the simulated part does not respond, like on a real printer.
#
# Copyright (C) 2026 voron-sim contributors
# This file may be distributed under the terms of the GNU GPLv3 license.
import sys, os, pty, tty, time, json, zlib, math, select, argparse, random, socket, threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

# ---------------------------------------------------------------- physical machine
MM_XY = 40. / (200 * 32)                 # rotation_distance / (full steps * microsteps)
MM_Z = 40. / (200 * 32 * 80. / 16.)      # gear_ratio 80:16
MM_E = 22.6789511 / (200 * 32 * 50. / 10.)

# step pin: role, dir pin, dir level that moves positive, enable pin, enable level, mm per step, tmc uart pin
MOTORS = {
    'PF13': dict(role='a', dir='PF12', pos=0, en='PF14', en_on=0, mm=MM_XY, uart='PC4'),
    'PG0': dict(role='b', dir='PG1', pos=0, en='PF15', en_on=0, mm=MM_XY, uart='PD11'),
    'PF11': dict(role='z0', dir='PG3', pos=0, en='PG5', en_on=0, mm=MM_Z, uart='PC6'),
    'PG4': dict(role='z1', dir='PC1', pos=1, en='PA0', en_on=0, mm=MM_Z, uart='PC7'),
    'PF9': dict(role='z2', dir='PF10', pos=0, en='PG2', en_on=0, mm=MM_Z, uart='PF2'),
    'PC13': dict(role='z3', dir='PF0', pos=1, en='PF1', en_on=0, mm=MM_Z, uart='PE4'),
    'PE2': dict(role='e', dir='PE3', pos=1, en='PD4', en_on=0, mm=MM_E, uart='PE1'),
}
# Z motor positions (gantry corners): front left, rear left, rear right, front right
GANTRY = [(-60., -10.), (-60., 420.), (410., -10.), (410., 420.)]
GANTRY_IDX = {'z0': 0, 'z1': 1, 'z2': 3, 'z3': 2}   # z2 is rear right, z3 front right

ENDSTOPS = {                              # pin: (name, level when pressed)
    'PG6': ('x', 1), 'PG9': ('y', 1), 'PG10': ('z', 1), 'PB7': ('probe', 0),
}
Z_SWITCH_XY = (233.0, 350.0)
Z_SWITCH_TRIGGER = -0.48        # nozzle height (bed = 0) where the Z switch triggers
PROBE_OFFSET = (0.0, 25.0)
PROBE_TRIGGER = 0.85            # probe triggers at this nozzle height over the bed
X_LIMITS = (-2.0, 352.5)
Y_LIMITS = (-2.0, 352.5)
X_SWITCH = 350.0
Y_SWITCH = 350.0
Z_TOP = 335.0
BED = [350.0]                   # bed size (mm): 250, 300 or 350 (set_size)


def set_size(size):
    # Build the simulated Voron 2.4 at a stock size (250, 300 or 350). Values like the
    # official Voron config: gantry corners, Z switch on the rear extrusion at (size - 117, size).
    global Z_SWITCH_XY, X_LIMITS, Y_LIMITS, X_SWITCH, Y_SWITCH, Z_TOP
    s = float(size)
    BED[0] = s
    GANTRY[:] = [(-60., -10.), (-60., s + 70.), (s + 60., -10.), (s + 60., s + 70.)]
    Z_SWITCH_XY = (s - 117., s)
    X_LIMITS = (-2.0, s + 2.5)
    Y_LIMITS = (-2.0, s + 2.5)
    X_SWITCH = Y_SWITCH = s
    Z_TOP = s - 15.

HEATERS = {   # heater pin: thermistor pin, watts, heat capacity J/K, loss W/K
    'PA2': dict(name='extruder', sensor='PF4', watts=40., cap=11., loss=0.12, fan_loss=0.05),
    'PA3': dict(name='heater_bed', sensor='PF3', watts=750., cap=2600., loss=3.6, fan_loss=0.0),
}
FANS = {'PA8': 'fan', 'PE5': 'hotend_fan', 'PD12': 'controller_fan'}
HEATERS_STOCK = dict(HEATERS)
PULLUP = 4700.
DEBUG = bool(os.environ.get('SIM_DEBUG'))
TS_CAL30, TS_CAL110 = 943, 1210     # STM32F446 internal temperature sensor calibration


# Faults that can be switched on to practice troubleshooting (see kit/faults/index.html).
FAULTS = {
    'extruder_thermistor_open': 'Hotend thermistor wire broken (open circuit)',
    'extruder_thermistor_short': 'Hotend thermistor wires touch (short circuit)',
    'extruder_thermistor_loose': 'Hotend thermistor loose (noisy, jumps)',
    'bed_thermistor_open': 'Bed thermistor wire broken (open circuit)',
    'extruder_heater_dead': 'Hotend heater cartridge dead or unplugged',
    'bed_heater_dead': 'Bed heater dead or SSR failed open',
    'x_endstop_stuck': 'X endstop always pressed (stuck or wired NC/NO wrong)',
    'x_endstop_dead': 'X endstop never triggers (wire broken)',
    'y_endstop_dead': 'Y endstop never triggers (wire broken)',
    'z_endstop_dead': 'Z endstop pin never triggers',
    'probe_dead': 'Probe never triggers',
    'probe_stuck': 'Probe always triggered',
    'z0_motor_dead': 'Z0 motor not moving (front left: wire, driver or coupler)',
    'tmc_x_overtemp': 'stepper_x TMC2209 over temperature',
    'tmc_y_short': 'stepper_y TMC2209 short to ground (motor wire damage)',
    'tmc_z_uart_dead': 'stepper_z TMC2209 UART not answering (driver jumper / bad driver)',
    'mcu_disconnect': 'USB cable from Pi to Octopus unplugged',
}
TMC_FAULT_UART = {'tmc_x_overtemp': 'PC4', 'tmc_y_short': 'PD11', 'tmc_z_uart_dead': 'PC6'}
FAN_PIN = ['PA8']           # part cooling fan pin (for the hotend heat loss)
BOARD = {'name': 'BigTreeTech Octopus 1.1 (stock wiring)'}


# ---------------------------------------------------------------- wiring from printer.cfg
# The simulated machine is wired the way printer.cfg says. So after a board swap (for example
# Octopus -> Leviathan) the motors, switches, heaters and fans follow the new pins. A pin with "!"
# is inverted: the simulated part uses the level that makes the config right.
def read_cfg(path, seen=None):
    seen = seen or set()
    secs, cur = {}, None
    path = os.path.abspath(path)
    if path in seen or not os.path.exists(path):
        return secs
    seen.add(path)
    for raw in open(path, encoding='utf-8', errors='replace'):
        if raw.startswith('#*#'):
            break
        line = raw.split('#')[0].split(';')[0].rstrip()
        if not line.strip() or line[0] in ' \t':
            continue
        if line.startswith('['):
            cur = line.strip()[1:-1].strip()
            if cur.startswith('include '):
                import glob
                for f in sorted(glob.glob(os.path.join(os.path.dirname(path), cur[8:].strip()))):
                    for k, v in read_cfg(f, seen).items():
                        secs.setdefault(k, {}).update(v)
                cur = None
                continue
            secs.setdefault(cur, {})
            continue
        if cur and (':' in line or '=' in line):
            k, v = [x.strip() for x in line.replace('=', ':', 1).split(':', 1)]
            secs[cur][k] = v
    return secs


def pin_of(v):
    """'^!PB7' -> ('PB7', inverted)"""
    v = (v or '').strip()
    inv = '!' in v
    return v.replace('^', '').replace('~', '').replace('!', '').split(':')[-1].strip(), inv


def load_wiring(path, log=print):
    secs = read_cfg(path)
    if 'stepper_x' not in secs:
        log('wiring: no usable printer.cfg at %s, stock Octopus wiring' % path)
        return False
    roles = [('stepper_x', 'a'), ('stepper_y', 'b'), ('stepper_z', 'z0'), ('stepper_z1', 'z1'),
             ('stepper_z2', 'z2'), ('stepper_z3', 'z3'), ('extruder', 'e')]
    motors = {}
    for sec, role in roles:
        c = secs.get(sec)
        if not c or 'step_pin' not in c:
            continue
        step, _ = pin_of(c['step_pin'])
        d, dinv = pin_of(c.get('dir_pin'))
        en, einv = pin_of(c.get('enable_pin'))
        try:
            rd = float(c.get('rotation_distance', 40))
            ms = int(c.get('microsteps', 16))
            fs = int(c.get('full_steps_per_rotation', 200))
            gr = 1.
            if c.get('gear_ratio'):
                for part in c['gear_ratio'].split(','):
                    a, b = part.split(':')
                    gr *= float(a) / float(b)
            mm = rd / (fs * ms * gr)
        except ValueError:
            mm = {'a': MM_XY, 'b': MM_XY, 'e': MM_E}.get(role, MM_Z)
        drv = None
        for k, v in secs.items():
            if k.startswith('tmc') and k.split(' ', 1)[-1] == sec:
                drv = pin_of(v.get('uart_pin') or v.get('cs_pin'))[0]
        motors[step] = dict(role=role, dir=d, pos=0 if dinv else 1, en=en, en_on=0 if einv else 1, mm=mm,
                            uart=drv or ('nodrv_' + role), sec=sec)
    ends = {}
    for sec, name in (('stepper_x', 'x'), ('stepper_y', 'y'), ('stepper_z', 'z')):
        v = secs.get(sec, {}).get('endstop_pin', '')
        if v and 'virtual_endstop' not in v:
            pn, inv = pin_of(v)
            ends[pn] = (name, 0 if inv else 1)
    if 'probe' in secs and secs['probe'].get('pin'):
        pn, inv = pin_of(secs['probe']['pin'])
        ends[pn] = ('probe', 0 if inv else 1)
    heaters = {}
    for sec, base in (('extruder', HEATERS_STOCK['PA2']), ('heater_bed', HEATERS_STOCK['PA3'])):
        c = secs.get(sec, {})
        if c.get('heater_pin') and c.get('sensor_pin'):
            heaters[pin_of(c['heater_pin'])[0]] = dict(base, sensor=pin_of(c['sensor_pin'])[0])
    fans = {}
    for k, v in secs.items():
        if v.get('pin') and (k == 'fan' or k.startswith(('heater_fan ', 'controller_fan ', 'fan_generic '))):
            fans[pin_of(v['pin'])[0]] = k.split(' ')[-1]
    if not motors or not heaters:
        log('wiring: printer.cfg is missing steppers or heaters, stock Octopus wiring')
        return False
    try:
        size = float(secs.get('stepper_x', {}).get('position_endstop', '350'))
    except ValueError:
        size = 350.
    if size in (250., 300., 350.):
        set_size(size)
        log('printer size from printer.cfg: Voron 2.4 %d' % size)
    MOTORS.clear(); MOTORS.update(motors)
    ENDSTOPS.clear(); ENDSTOPS.update(ends)
    HEATERS.clear(); HEATERS.update(heaters)
    FANS.clear(); FANS.update(fans)
    FAN_PIN[0] = next((p for p, n in fans.items() if n == 'fan'), 'PA8')
    by_sec = {m['sec']: m['uart'] for m in motors.values()}
    TMC_FAULT_UART.update({'tmc_x_overtemp': by_sec.get('stepper_x'), 'tmc_y_short': by_sec.get('stepper_y'),
                           'tmc_z_uart_dead': by_sec.get('stepper_z')})
    first = (secs.get('stepper_x', {}).get('step_pin') or '')
    BOARD['name'] = next((l[9:].strip() for l in open(path, encoding='utf-8', errors='replace') if l.startswith('# Board: ')),
                         'board with stepper_x step pin ' + first)
    log('wiring from printer.cfg: %s (%d motors, %d switches, %d heaters, %d fans)' % (
        BOARD['name'], len(motors), len(ends), len(heaters), len(fans)))
    return True


def thermistor_adc(temp_c):
    # Generic 3950: beta 3950, 100k at 25C
    r = 100000. * math.exp(3950. * (1. / (temp_c + 273.15) - 1. / 298.15))
    return r / (r + PULLUP)


def crc16_ccitt(buf):
    crc = 0xffff
    for data in buf:
        data ^= crc & 0xff
        data ^= (data & 0x0f) << 4
        crc = ((data << 8) | (crc >> 8)) ^ (data >> 4) ^ (data << 3)
        crc &= 0xffff
    return crc


class Move:
    __slots__ = ('base', 'interval', 'count', 'add', 'dir', 'done')

    def __init__(self, base, interval, count, add, d):
        self.base, self.interval, self.count, self.add, self.dir, self.done = base, interval, count, add, d, 0

    def time_of(self, k):
        return self.base + k * self.interval + self.add * k * (k - 1) // 2

    def steps_until(self, t):
        if self.time_of(self.count) <= t:
            return self.count
        lo, hi = self.done, self.count
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if self.time_of(mid) <= t:
                lo = mid
            else:
                hi = mid - 1
        return lo


class Stepper:
    def __init__(self, oid, step_pin, dir_pin):
        self.oid, self.step_pin, self.dir_pin = oid, step_pin, dir_pin
        self.moves = []
        self.last_clock = 0
        self.next_dir = 0
        self.pos = 0          # MCU step count (+1 for dir=1)
        self.phys = 0.0       # mm moved by the physical motor (signed)
        self.trsync = None
        self.need_reset = False

    def advance(self, t, machine):
        while self.moves:
            m = self.moves[0]
            k = m.steps_until(t)
            n = k - m.done
            if n:
                m.done = k
                self.pos += n if m.dir else -n
                machine.motor_steps(self, m.dir, n)
            if m.done >= m.count:
                self.moves.pop(0)
            else:
                break

    def stop(self, t, machine):
        self.advance(t, machine)
        self.moves = []
        self.last_clock = t
        self.need_reset = True


class Machine:
    """The physical printer."""

    def __init__(self, seed=None):
        rnd = random.Random(seed)
        self.x, self.y = 175.0 + rnd.uniform(-60, 60), 175.0 + rnd.uniform(-60, 60)
        base = 60.0 + rnd.uniform(-10, 10)
        self.z = [base + rnd.uniform(-2.0, 2.0) for _ in range(4)]   # gantry corner heights
        self.e = 0.0
        self.pin_level = {}       # output pin -> level (0/1) or duty
        self.temps = {h['name']: 24.0 for h in HEATERS.values()}
        self.chamber = 24.0
        self.stalls = 0
        self.tmc = {}
        self.faults = set()
        self.replug = False

    def set_fault(self, name, on):
        if name not in FAULTS:
            raise KeyError(name)
        if on:
            self.faults.add(name)
        else:
            if name in self.faults and name == 'mcu_disconnect':
                self.replug = True   # cable back in: the board starts fresh (see main loop)
            self.faults.discard(name)
        if name in TMC_FAULT_UART:
            drv = self.tmc.get(TMC_FAULT_UART[name])
            if drv is not None:
                kind = {'tmc_x_overtemp': 'ot', 'tmc_y_short': 's2g', 'tmc_z_uart_dead': 'uart'}[name]
                drv.fault = kind if on else None

    def motor_enabled(self, spec):
        lvl = self.pin_level.get(spec['en'])
        return lvl is not None and round(lvl) == spec['en_on']

    def motor_steps(self, stepper, mcu_dir, n):
        spec = MOTORS.get(stepper.step_pin)
        if spec is None or not self.motor_enabled(spec):
            return
        if spec['role'] == 'z0' and 'z0_motor_dead' in self.faults:
            return
        # the direction pin that the motor really reads
        level = mcu_dir if stepper.dir_pin == spec['dir'] else int(round(self.pin_level.get(spec['dir'], 0)))
        drv = self.tmc.get(spec['uart'])
        if drv is not None:
            drv.step(level, n)
        d = n * spec['mm'] * (1 if level == spec['pos'] else -1)
        role = spec['role']
        if role == 'a':
            self.move_xy(d / 2., d / 2.)
        elif role == 'b':
            self.move_xy(d / 2., -d / 2.)
        elif role == 'e':
            self.e += d
        else:
            i = GANTRY_IDX[role]
            nz = self.z[i] + d
            self.z[i] = max(-3.0, min(Z_TOP, nz))

    def move_xy(self, dx, dy):
        nx, ny = self.x + dx, self.y + dy
        cx = max(X_LIMITS[0], min(X_LIMITS[1], nx))
        cy = max(Y_LIMITS[0], min(Y_LIMITS[1], ny))
        if cx != nx or cy != ny:
            self.stalls += 1
        self.x, self.y = cx, cy

    def gantry_z(self, x, y):
        # bilinear between the 4 corners
        (x0, y0), (x1, y1) = GANTRY[0], GANTRY[3]
        u = (x - x0) / (x1 - x0)
        v = (y - y0) / (y1 - y0)
        fl, rl, fr, rr = self.z[0], self.z[1], self.z[2], self.z[3]
        return (fl * (1 - u) * (1 - v) + rl * (1 - u) * v + fr * u * (1 - v) + rr * u * v)

    @staticmethod
    def bed_z(x, y):
        # a slightly warped bed (about 0.04 mm)
        return 0.02 * math.sin(x / BED[0] * math.pi) * math.sin(y / BED[0] * math.pi) - 0.01

    def nozzle_height(self):
        return self.gantry_z(self.x, self.y) - self.bed_z(self.x, self.y)

    def endstop_level(self, pin):
        spec = ENDSTOPS.get(pin)
        if spec is None:
            return 1   # a floating input with the pull up reads high
        name, pressed = spec
        if name + '_endstop_stuck' in self.faults or name + '_stuck' in self.faults:
            return pressed
        if name + '_endstop_dead' in self.faults or name + '_dead' in self.faults:
            return 1 - pressed
        hit = False
        if name == 'x':
            hit = self.x >= X_SWITCH
        elif name == 'y':
            hit = self.y >= Y_SWITCH
        elif name == 'z':
            sx, sy = Z_SWITCH_XY
            if abs(self.x - sx) < 3.0 and abs(self.y - sy) < 3.0:
                hit = self.gantry_z(self.x, self.y) <= Z_SWITCH_TRIGGER
        elif name == 'probe':
            px, py = self.x + PROBE_OFFSET[0], self.y + PROBE_OFFSET[1]
            if 0 <= px <= BED[0] and 0 <= py <= BED[0]:
                hit = self.gantry_z(self.x, self.y) - self.bed_z(px, py) <= PROBE_TRIGGER
        return pressed if hit else 1 - pressed

    def step_thermal(self, dt):
        fan = self.pin_level.get(FAN_PIN[0], 0)
        for pin, h in HEATERS.items():
            name = h['name']
            duty = self.pin_level.get(pin, 0)
            if name.replace('heater_', '') + '_heater_dead' in self.faults:
                duty = 0
            t = self.temps[name]
            loss = (h['loss'] + h['fan_loss'] * fan) * (t - self.chamber)
            self.temps[name] = t + dt * (h['watts'] * duty - loss) / h['cap']
        bed = self.temps['heater_bed']
        target = 24.0 + (bed - 24.0) * 0.35
        self.chamber += (target - self.chamber) * min(1.0, dt / 600.)

    def adc_fraction(self, pin):
        for h in HEATERS.values():
            if h['sensor'] == pin:
                f = h['name'].replace('heater_', '') + '_thermistor_'
                if f + 'open' in self.faults:
                    return 0.9999
                if f + 'short' in self.faults:
                    return 0.0
                if f + 'loose' in self.faults:
                    if random.random() < 0.01:
                        return 0.999
                    return thermistor_adc(self.temps[h['name']] + random.gauss(0, 6.0))
                return thermistor_adc(self.temps[h['name']] + random.gauss(0, 0.05))
        if pin == 'ADC_TEMPERATURE':
            t = 36.0 + (self.chamber - 24.0) * 0.5 + random.gauss(0, 0.2)
            return (TS_CAL30 + (t - 30.) * (TS_CAL110 - TS_CAL30) / 80.) / 4095.
        return 1.0   # nothing connected: the pull up reads the top of the range

    def state(self):
        return {'x': round(self.x, 4), 'y': round(self.y, 4), 'z': [round(v, 4) for v in self.z],
                'nozzle_z': round(self.nozzle_height(), 4), 'e': round(self.e, 3),
                'temps': {k: round(v, 2) for k, v in self.temps.items()}, 'chamber': round(self.chamber, 2),
                'fan': round(self.pin_level.get(FAN_PIN[0], 0), 3), 'stalls': self.stalls,
                'faults': sorted(self.faults), 'board': BOARD['name']}


class TmcDriver:
    def __init__(self, spi=False):
        self.spi = spi
        self.last = 0       # SPI: the register of the last datagram (its data comes back next time)
        self.fault = None   # 'ot', 's2g' or 'uart'
        self.regs = {0x00: 0x00000141, 0x10: 0x00001f00, 0x6c: 0x10000053}
        self.ifcnt = 0
        self.mscnt = 8

    def step(self, level, n):
        mres = (self.regs.get(0x6c, 0) >> 24) & 0xf
        d = (1 << mres) * n
        self.mscnt = (self.mscnt + (-d if level else d)) % 1024

    def read(self, reg):
        if reg == 0x02:
            return self.ifcnt & 0xff
        if reg == 0x06:          # IOIN: version 0x21, sel_a=0 (TMC222x)
            return 0x21000000 | 0x40
        if reg == 0x6f:          # DRV_STATUS: cs_actual = irun, standstill
            irun = (self.regs.get(0x10, 0) >> 8) & 0x1f
            if self.spi:         # TMC5160: ot bit 25 + otpw 26, s2ga bit 27
                err = {'ot': 0x3 << 25, 's2g': 1 << 27}.get(self.fault, 0)
            else:
                err = {'ot': 0x3, 's2g': 0x4}.get(self.fault, 0)   # otpw+ot / s2ga
            return (irun << 16) | (1 << 31) | err
        if reg == 0x04 and self.spi:   # IOIN of the TMC5160: version 0x30
            return 0x30000000
        if reg == 0x01:
            return 0
        if reg == 0x6a:
            return self.mscnt
        return self.regs.get(reg, 0)

    def write(self, reg, val):
        self.regs[reg] = val
        self.ifcnt += 1


def tmc_decode(data, nbytes):
    mval = 0
    for i, d in enumerate(data):
        mval |= d << (i * 8)
    return [(mval >> (i * 10 + 1)) & 0xff for i in range(nbytes)]


def tmc_crc8(data):
    crc = 0
    for b in data:
        for _ in range(8):
            if (crc >> 7) ^ (b & 0x01):
                crc = (crc << 1) ^ 0x07
            else:
                crc = (crc << 1)
            crc &= 0xff
            b >>= 1
    return crc


def tmc_encode(msg):
    out = pos = 0
    for d in msg:
        out |= ((d << 1) | 0x200) << pos
        pos += 10
    return bytes((out >> (i * 8)) & 0xff for i in range((pos + 7) // 8))


class Mcu:
    def __init__(self, dict_path, machine, log):
        sys.path.insert(0, os.environ.get('KLIPPY_DIR', os.path.expanduser('~/klipper/klippy')))
        import msgproto
        raw = open(dict_path, 'rb').read()
        self.identify_data = zlib.compress(raw)
        self.mp = msgproto.MessageParser()
        self.mp.process_identify(raw, decompress=False)
        d = json.loads(raw)
        self.freq = float(d['config']['CLOCK_FREQ'])
        self.pin_names = {}
        for name, v in d['enumerations']['pin'].items():
            if isinstance(v, list):
                start, count = v
                for i in range(count):
                    self.pin_names[start + i] = name[:-1] + str(int(name[-1]) + i) if name[-1].isdigit() else name
            else:
                self.pin_names[v] = name
        self.static_strings = d['enumerations']['static_string_id']
        self.machine = machine
        self.log = log
        self.t0 = time.monotonic()
        self.cfg_path = None
        self.new_drivers(machine)
        self.out = bytearray()
        self.reset(first=True)

    def pinname(self, v):
        return v if isinstance(v, str) else self.pin_names.get(v)

    # ---- clock
    def now(self):
        return int((time.monotonic() - self.t0) * self.freq)

    def clock64(self, c32):
        n = self.now()
        return n + ((c32 - n + (1 << 31)) & 0xffffffff) - (1 << 31)

    def reset(self, first=False):
        self.next_seq = 0x10
        self.is_config = 0
        self.crc = 0
        self.shutdown_reason = None
        self.steppers = {}
        self.endstops = {}
        self.trsyncs = {}
        self.adcs = {}
        self.douts = {}       # oid -> dict(pin, cycle, events)
        self.uarts = {}
        self.spis = {}
        self.last_stats = self.now()
        if not first:
            self.log('MCU reset')
            if self.cfg_path and load_wiring(self.cfg_path, self.log):
                self.new_drivers(self.machine)

    def new_drivers(self, machine):
        self.tmc = {spec['uart']: TmcDriver() for spec in MOTORS.values()}
        machine.tmc = self.tmc
        for name in list(machine.faults):
            if name in TMC_FAULT_UART:
                machine.set_fault(name, True)

    # ---- sending
    def send(self, name, **params):
        mf = self.mp.messages_by_name[name]
        payload = mf.encode_by_name(**params)
        self.out_block(payload)

    def out_block(self, payload):
        msglen = 5 + len(payload)
        blk = [msglen, self.next_seq] + list(payload)
        crc = crc16_ccitt(blk)
        blk += [crc >> 8, crc & 0xff, 0x7e]
        self.out += bytes(blk)

    def do_shutdown(self, reason):
        if self.shutdown_reason is not None:
            return
        self.shutdown_reason = reason
        self.log('MCU shutdown: %s' % reason)
        for s in self.steppers.values():
            s.stop(self.now(), self.machine)
        for o in self.douts.values():
            o['events'] = []
            self.machine.pin_level[o['pin']] = o['default']
        for a in self.adcs.values():
            a['active'] = False
        self.send('shutdown', clock=self.now() & 0xffffffff, static_string_id=reason)

    # ---- receiving
    def receive(self, buf):
        """buf: bytearray with input. Returns number of bytes used."""
        pos = 0
        while True:
            data = buf[pos:]
            if len(data) < 5:
                return pos
            msglen = data[0]
            if msglen < 5 or msglen > 64 or (data[1] & 0xf0) != 0x10:
                nxt = data.find(b'\x7e')
                if nxt < 0:
                    return len(buf)
                pos += nxt + 1
                continue
            if len(data) < msglen:
                return pos
            blk = data[:msglen]
            if blk[-1] != 0x7e or crc16_ccitt(blk[:-3]) != ((blk[-3] << 8) | blk[-2]):
                nxt = data.find(b'\x7e')
                pos += (nxt + 1) if nxt >= 0 else len(data)
                self.out_block([])
                continue
            pos += msglen
            if blk[1] != self.next_seq:
                self.out_block([])   # nak
                continue
            self.next_seq = ((blk[1] + 1) & 0x0f) | 0x10
            self.dispatch(blk)
            self.out_block([])       # ack

    def dispatch(self, blk):
        p = 2
        end = len(blk) - 3
        while p < end:
            msgid, _ = self.mp.msgid_parser.parse(blk, p)
            mf = self.mp.messages_by_id.get(msgid)
            if mf is None:
                self.do_shutdown('Invalid command')
                return
            params, p = mf.parse(blk, p)
            fn = getattr(self, 'cmd_' + mf.name, None)
            if self.shutdown_reason is not None and mf.name not in (
                    'identify', 'get_uptime', 'get_clock', 'get_config', 'clear_shutdown', 'debug_nop',
                    'debug_ping', 'debug_read', 'reset', 'emergency_stop', 'endstop_query_state',
                    'stepper_get_position', 'trsync_trigger'):
                self.send('is_shutdown', static_string_id=self.shutdown_reason)
                continue
            if fn is None:
                continue   # accepted, no simulation
            fn(**params)

    # ---- base commands
    def cmd_identify(self, offset, count):
        self.send('identify_response', offset=offset, data=self.identify_data[offset:offset + count])

    def cmd_get_uptime(self):
        n = self.now()
        self.send('uptime', high=(n >> 32) & 0xffffffff, clock=n & 0xffffffff)

    def cmd_get_clock(self):
        self.send('clock', clock=self.now() & 0xffffffff)

    def cmd_get_config(self):
        self.send('config', is_config=self.is_config, crc=self.crc,
                  is_shutdown=1 if self.shutdown_reason else 0, move_count=1024 if self.is_config else 0)

    def cmd_allocate_oids(self, count):
        pass

    def cmd_finalize_config(self, crc):
        self.is_config = 1
        self.crc = crc
        self.log('MCU config done (%d steppers, %d endstops, %d heaters/fans/pins, %d adc, %d tmc uart)' % (
            len(self.steppers), len(self.endstops), len(self.douts), len(self.adcs), len(self.uarts)))

    def cmd_emergency_stop(self):
        self.do_shutdown('Command request')

    def cmd_clear_shutdown(self):
        self.shutdown_reason = None

    def cmd_reset(self):
        self.reset()

    def cmd_debug_ping(self, data):
        self.send('pong', data=data)

    def cmd_debug_read(self, order, addr):
        val = {0x1FFF7A2C: TS_CAL30, 0x1FFF7A2E: TS_CAL110}.get(addr, 0)
        self.send('debug_result', val=val)

    # ---- steppers
    def cmd_config_stepper(self, oid, step_pin, dir_pin, invert_step, step_pulse_ticks):
        self.steppers[oid] = Stepper(oid, self.pinname(step_pin), self.pinname(dir_pin))

    def cmd_queue_step(self, oid, interval, count, add):
        s = self.steppers[oid]
        if s.need_reset:
            if DEBUG: self.log('discard queue_step %s count=%d' % (s.step_pin, count))
            return
        base = s.last_clock
        if not s.moves:
            # MCU clocks are 32 bit: put the first step near the current time
            first = self.clock64((base + interval) & 0xffffffff)
            base = first - interval
        m = Move(base, interval, count, add, s.next_dir)
        if not s.moves and m.time_of(1) < self.now() - int(self.freq * 0.5):
            self.do_shutdown('Stepper too far in past')
            return
        s.moves.append(m)
        s.last_clock = m.time_of(count)

    def cmd_set_next_step_dir(self, oid, dir):
        self.steppers[oid].next_dir = dir

    def cmd_reset_step_clock(self, oid, clock):
        s = self.steppers[oid]
        c = self.clock64(clock)
        s.advance(self.now(), self.machine)
        if s.moves and s.moves[-1].time_of(s.moves[-1].count) > c:
            self.do_shutdown("Can't reset time when stepper active")
            return
        if s.moves:
            # steps not run yet but all before the new start: run them at once
            s.advance(c, self.machine)
        s.last_clock = c
        s.need_reset = False
        if DEBUG: self.log('reset_step_clock %s clock=%d now=%d pos=%d' % (s.step_pin, c, self.now(), s.pos))

    def cmd_stepper_get_position(self, oid):
        s = self.steppers[oid]
        s.advance(self.now(), self.machine)
        self.send('stepper_position', oid=oid, pos=s.pos)

    def cmd_stepper_stop_on_trigger(self, oid, trsync_oid):
        self.trsyncs[trsync_oid]['steppers'].append(self.steppers[oid])

    # ---- trsync and endstops
    def cmd_config_trsync(self, oid):
        self.trsyncs[oid] = dict(can=0, reason=0, report=None, ticks=0, expire=None, expire_reason=0, steppers=[], pending=False)

    def cmd_trsync_start(self, oid, report_clock, report_ticks, expire_reason):
        ts = self.trsyncs[oid]
        ts.update(can=1, reason=0, report=self.clock64(report_clock) if report_ticks else None,
                  ticks=report_ticks, expire=None, expire_reason=expire_reason, steppers=[], pending=False)

    def cmd_trsync_set_timeout(self, oid, clock):
        ts = self.trsyncs[oid]
        if ts['can']:
            ts['expire'] = self.clock64(clock)

    def trigger(self, oid, reason, t):
        ts = self.trsyncs[oid]
        if not ts['can']:
            return
        ts['can'] = 0
        ts['reason'] = reason
        for s in ts['steppers']:
            s.stop(t, self.machine)
        if DEBUG: self.log('trigger trsync %d reason %d t=%d steppers %s state %s' % (oid, reason, t, [(s.step_pin, s.pos) for s in ts['steppers']], self.machine.state()))
        ts['steppers'] = []
        ts['pending'] = True

    def cmd_trsync_trigger(self, oid, reason):
        t = self.now()
        self.trigger(oid, reason, t)
        ts = self.trsyncs[oid]
        ts.update(report=None, expire=None, can=0, pending=False)
        self.send('trsync_state', oid=oid, can_trigger=0, trigger_reason=ts['reason'], clock=0)

    def cmd_config_endstop(self, oid, pin, pull_up):
        self.endstops[oid] = dict(pin=self.pinname(pin), homing=False, start=0, rest=0, value=0, ts=None, reason=0, next=0)

    def cmd_endstop_home(self, oid, clock, sample_ticks, sample_count, rest_ticks, pin_value, trsync_oid, trigger_reason):
        e = self.endstops[oid]
        if not sample_count:
            e.update(homing=False, ts=None)
            return
        e.update(homing=True, start=self.clock64(clock), rest=rest_ticks, value=pin_value, ts=trsync_oid, reason=trigger_reason, next=self.clock64(clock))

    def cmd_endstop_query_state(self, oid):
        e = self.endstops[oid]
        self.send('endstop_state', oid=oid, homing=1 if e['homing'] else 0, next_clock=e['next'] & 0xffffffff,
                  pin_value=self.machine.endstop_level(e['pin']))

    # ---- digital and pwm outputs (heaters, fans, enable pins)
    def cmd_config_digital_out(self, oid, pin, value, default_value, max_duration):
        name = self.pinname(pin)
        self.douts[oid] = dict(pin=name, cycle=0, events=[], default=default_value, hw=False)
        self.machine.pin_level[name] = value

    def cmd_set_digital_out_pwm_cycle(self, oid, cycle_ticks):
        self.douts[oid]['cycle'] = cycle_ticks

    def cmd_queue_digital_out(self, oid, clock, on_ticks):
        o = self.douts[oid]
        if o['cycle']:
            duty = min(1.0, on_ticks / float(o['cycle']))
        else:
            duty = 1.0 if on_ticks else 0.0
        o['events'].append((self.clock64(clock), duty))

    def cmd_update_digital_out(self, oid, value):
        o = self.douts[oid]
        self.machine.pin_level[o['pin']] = 1.0 if value else 0.0

    def cmd_set_digital_out(self, pin, value):
        self.machine.pin_level[self.pinname(pin)] = 1.0 if value else 0.0

    def cmd_config_pwm_out(self, oid, pin, cycle_ticks, value, default_value, max_duration):
        name = self.pinname(pin)
        self.douts[oid] = dict(pin=name, cycle=cycle_ticks, events=[], default=default_value / 32768., hw=True)
        self.machine.pin_level[name] = value / 32768.

    def cmd_queue_pwm_out(self, oid, clock, value):
        self.douts[oid]['events'].append((self.clock64(clock), value / 32768.))

    def cmd_set_pwm_out(self, pin, cycle_ticks, value):
        self.machine.pin_level[self.pinname(pin)] = value / 32768.

    # ---- adc
    def cmd_config_analog_in(self, oid, pin):
        self.adcs[oid] = dict(pin=self.pinname(pin), active=False)

    def cmd_query_analog_in(self, oid, clock, sample_ticks, sample_count, rest_ticks, bytes_per_report, min_value, max_value, range_check_count):
        a = self.adcs[oid]
        a.update(active=bool(sample_count), next=self.clock64(clock), sample=sample_ticks, count=sample_count,
                 rest=rest_ticks, bpr=bytes_per_report, min=min_value, max=max_value, rcc=range_check_count,
                 invalid=0, data=bytearray())

    # ---- tmc uart
    def cmd_config_tmcuart(self, oid, rx_pin, pull_up, tx_pin, bit_time):
        self.uarts[oid] = self.pinname(rx_pin)

    def cmd_tmcuart_send(self, oid, write, read):
        drv = self.tmc.get(self.uarts.get(oid))
        resp = b''
        if drv is not None and drv.fault != 'uart':
            if len(write) >= 10:     # write: 8 bytes
                b = tmc_decode(write, 8)
                if b[0] & 0x0f == 0x05 and b[1] == 0 and tmc_crc8(b[:7]) == b[7] and b[2] & 0x80:
                    drv.write(b[2] & 0x7f, (b[3] << 24) | (b[4] << 16) | (b[5] << 8) | b[6])
            elif len(write) >= 5:    # read request: 4 bytes
                b = tmc_decode(write, 4)
                if b[0] & 0x0f == 0x05 and b[1] == 0 and tmc_crc8(b[:3]) == b[3] and read:
                    val = drv.read(b[2])
                    msg = [0x05, 0xff, b[2], (val >> 24) & 0xff, (val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff]
                    msg.append(tmc_crc8(msg))
                    resp = tmc_encode(msg)
        self.send('tmcuart_response', oid=oid, read=resp)

    # ---- SPI (TMC5160 drivers, for example the Leviathan A/B motors)
    def cmd_config_spi(self, oid, pin, cs_active_high):
        self.spis[oid] = self.pinname(pin)

    def cmd_config_spi_without_cs(self, oid):
        self.spis[oid] = None

    def cmd_spi_set_bus(self, oid, spi_bus, mode, rate):
        pass

    def cmd_spi_set_sw_bus(self, oid, miso_pin, mosi_pin, sclk_pin, mode, pulse_ticks):
        pass

    def cmd_config_spi_shutdown(self, oid, spi_oid, shutdown_msg):
        pass

    def spi_xfer(self, oid, data):
        drv = self.tmc.get(self.spis.get(oid))
        if drv is None or len(data) < 5 or drv.fault == 'uart':
            return bytes(len(data))
        drv.spi = True
        reg = data[0] & 0x7f
        val = (data[1] << 24) | (data[2] << 16) | (data[3] << 8) | data[4]
        out_val = drv.read(drv.last) if drv.last is not None else 0
        if data[0] & 0x80:
            drv.write(reg, val)
            drv.last = reg
        else:
            drv.last = reg
        status = 0x01 if drv.fault else 0x00
        return bytes([status, (out_val >> 24) & 0xff, (out_val >> 16) & 0xff, (out_val >> 8) & 0xff, out_val & 0xff]) + bytes(len(data) - 5)

    def cmd_spi_send(self, oid, data):
        self.spi_xfer(oid, data)

    def cmd_spi_transfer(self, oid, data):
        self.send('spi_transfer_response', oid=oid, response=self.spi_xfer(oid, data))

    # ---- time passes
    def run_until(self, t):
        m = self.machine
        # outputs scheduled up to t
        for o in self.douts.values():
            ev = o['events']
            while ev and ev[0][0] <= t:
                m.pin_level[o['pin']] = ev.pop(0)[1]
        homing = [e for e in self.endstops.values() if e['homing'] and e['ts'] is not None and self.trsyncs[e['ts']]['can']]
        if homing:
            # fine steps (0.1 ms) while an endstop is checked
            start = min(s.last_clock for s in self.steppers.values()) if self.steppers else t
            cur = getattr(self, '_last_run', t)
            stepc = int(self.freq * 0.0001)
            tt = cur
            while tt < t:
                tt = min(t, tt + stepc)
                for s in self.steppers.values():
                    s.advance(tt, m)
                for e in homing:
                    ts = self.trsyncs[e['ts']]
                    if not ts['can'] or tt < e['start']:
                        continue
                    if m.endstop_level(e['pin']) == e['value']:
                        e['next'] = tt
                        self.trigger(e['ts'], e['reason'], tt)
        for s in self.steppers.values():
            s.advance(t, m)
        self._last_run = t
        # trsync timeouts and reports
        for oid, ts in self.trsyncs.items():
            if ts['can'] and ts['expire'] is not None and t >= ts['expire']:
                self.trigger(oid, ts['expire_reason'], t)
            if ts['report'] is not None and t >= ts['report']:
                ts['pending'] = True
                while ts['report'] <= t:
                    ts['report'] += ts['ticks']
            if ts['pending']:
                ts['pending'] = False
                self.send('trsync_state', oid=oid, can_trigger=ts['can'], trigger_reason=ts['reason'], clock=t & 0xffffffff)
                if not ts['can']:
                    ts['report'] = None
        # adc
        for oid, a in self.adcs.items():
            if not a['active']:
                continue
            while t >= a['next'] + a['count'] * a['sample']:
                frac = m.adc_fraction(a['pin'])
                v = int(round(frac * 4095)) * a['count']
                v = min(v, 0xffff)
                if a['min'] <= v <= a['max']:
                    a['invalid'] = 0
                else:
                    a['invalid'] += 1
                    if a['invalid'] >= a['rcc']:
                        self.log('ADC %s value %d outside %d..%d' % (a['pin'], v, a['min'], a['max']))
                        self.do_shutdown('ADC out of range')
                        return
                a['next'] += a['rest']
                a['data'] += bytes([v & 0xff, v >> 8])
                if len(a['data']) + 2 > a['bpr']:
                    self.send('analog_in_state', oid=oid, next_clock=a['next'] & 0xffffffff, values=bytes(a['data']))
                    a['data'] = bytearray()
        # stats every 5 s (keeps the host's MCU load numbers alive)
        if t - self.last_stats > 5 * self.freq:
            self.last_stats = t
            self.send('stats', count=1000, sum=int(self.freq * 0.001), sumsq=1000)


def control_server(addr, machine, log):
    """Small HTTP API to switch faults: GET /faults, POST /faults {"name":..,"on":true} or {"clear":true}."""
    lock = threading.Lock()

    class H(BaseHTTPRequestHandler):
        def reply(self, code, obj):
            body = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)

        def status(self):
            return {'faults': [{'name': k, 'text': v, 'on': k in machine.faults} for k, v in FAULTS.items()],
                    'state': machine.state()}

        def do_GET(self):
            if self.path.rstrip('/') in ('/faults', ''):
                return self.reply(200, self.status())
            if self.path.rstrip('/') == '/state':      # physical machine (for the camera view)
                st = machine.state()
                st['gantry'] = GANTRY
                return self.reply(200, st)
            self.reply(404, {'error': 'not found'})

        def do_POST(self):
            try:
                n = int(self.headers.get('Content-Length') or 0)
                req = json.loads(self.rfile.read(n) or b'{}')
                with lock:
                    if req.get('clear'):
                        for k in list(machine.faults):
                            machine.set_fault(k, False)
                    else:
                        machine.set_fault(req['name'], bool(req.get('on', True)))
                log('faults now: %s' % (', '.join(sorted(machine.faults)) or 'none'))
                self.reply(200, self.status())
            except (KeyError, ValueError) as e:
                self.reply(400, {'error': 'bad request: %s' % e})

        def log_message(self, *a):
            pass

    host, port = addr.rsplit(':', 1)
    srv = ThreadingHTTPServer((host, int(port)), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    log('fault control on http://%s/faults' % addr)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--dict', required=True, help='Klipper data dictionary of the firmware (klipper.dict)')
    ap.add_argument('--link', default='/tmp/octopus_sim', help='make a symlink to the pseudo serial port here')
    ap.add_argument('--state', default='', help='host:port to serve the physical state as JSON lines (for 3D views)')
    ap.add_argument('--seed', type=int, default=None)
    ap.add_argument('--control', default='', help='host:port for the fault control HTTP API')
    ap.add_argument('--config', default='', help='printer.cfg: wire the simulated machine the way it says (board swap)')
    ap.add_argument('--quiet', action='store_true')
    args = ap.parse_args()

    def log(msg):
        if not args.quiet:
            print('[octopus-sim] %s' % msg, flush=True)

    if args.config:
        load_wiring(args.config, log)
    machine = Machine(args.seed)
    mcu = Mcu(args.dict, machine, log)
    mcu.cfg_path = args.config or None
    master, slave = pty.openpty()
    tty.setraw(master)
    tty.setraw(slave)
    os.set_blocking(master, False)
    slave_name = os.ttyname(slave)
    if args.link:
        d = os.path.dirname(args.link)
        if d:
            os.makedirs(d, exist_ok=True)
        try:
            os.unlink(args.link)
        except FileNotFoundError:
            pass
        os.symlink(slave_name, args.link)
    log('serial port %s -> %s' % (args.link, slave_name))
    log('start: X%.1f Y%.1f, gantry corners Z %s' % (machine.x, machine.y, ' '.join('%.2f' % z for z in machine.z)))

    if args.control:
        control_server(args.control, machine, log)
    srv = None
    clients = []
    if args.state:
        host, port = args.state.rsplit(':', 1)
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind((host, int(port)))
        srv.listen(4)
        srv.setblocking(False)

    inbuf = bytearray()
    last = time.monotonic()
    last_state = 0
    while True:
        rl = [master] + ([srv] if srv else [])
        r, _, _ = select.select(rl, [], [], 0.001)
        if machine.replug:
            machine.replug = False
            inbuf.clear()
            mcu.out.clear()
            mcu.reset()
            machine.pin_level.clear()   # outputs back to power-on state (heaters off, motors off)
        if master in r:
            try:
                data = os.read(master, 4096)
            except (BlockingIOError, OSError):
                data = b''
            if data and 'mcu_disconnect' in machine.faults:
                data = b''              # cable unplugged: nothing arrives
                inbuf.clear()
            if data:
                inbuf += data
                used = mcu.receive(inbuf)
                del inbuf[:used]
        if srv and srv in r:
            c, _ = srv.accept()
            c.setblocking(False)
            clients.append(c)
        now = time.monotonic()
        dt = now - last
        last = now
        machine.step_thermal(dt)
        mcu.run_until(mcu.now())
        if mcu.out and 'mcu_disconnect' in machine.faults:
            mcu.out.clear()
        if mcu.out:
            try:
                n = os.write(master, mcu.out)
                del mcu.out[:n]
            except (BlockingIOError, OSError):
                pass
        if clients and now - last_state > 0.05:
            last_state = now
            line = (json.dumps(machine.state()) + '\n').encode()
            for c in clients[:]:
                try:
                    c.send(line)
                except OSError:
                    clients.remove(c)
                    c.close()


if __name__ == '__main__':
    main()
