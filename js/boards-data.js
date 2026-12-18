// Board profiles for the board swap. Made by tools/extract_boards.py from the stock
// Voron 2.4 printer.cfg of each board (see "source"). Do not edit by hand.
export const BOARDS = [
 {
  "id": "octopus",
  "name": "BigTreeTech Octopus 1.1",
  "mcu": "stm32f446xx",
  "chip": "STM32F446",
  "driverText": "8 x TMC2209 (UART)",
  "note": "The stock Voron 2.4 board. 8 driver slots, 4 heater outputs, 6 fan outputs.",
  "source": "VoronDesign/Voron-2 firmware/klipper_configurations/Octopus (GPL-3.0)",
  "sections": {
   "stepper_x": {
    "step_pin": "PF13",
    "dir_pin": "!PF12",
    "enable_pin": "!PF14",
    "endstop_pin": "PG6"
   },
   "tmc2209 stepper_x": {
    "uart_pin": "PC4",
    "sense_resistor": "0.110"
   },
   "stepper_y": {
    "step_pin": "PG0",
    "dir_pin": "!PG1",
    "enable_pin": "!PF15",
    "endstop_pin": "PG9"
   },
   "tmc2209 stepper_y": {
    "uart_pin": "PD11",
    "sense_resistor": "0.110"
   },
   "stepper_z": {
    "step_pin": "PF11",
    "dir_pin": "!PG3",
    "enable_pin": "!PG5",
    "endstop_pin": "PG10"
   },
   "tmc2209 stepper_z": {
    "uart_pin": "PC6",
    "sense_resistor": "0.110"
   },
   "stepper_z1": {
    "step_pin": "PG4",
    "dir_pin": "PC1",
    "enable_pin": "!PA0"
   },
   "tmc2209 stepper_z1": {
    "uart_pin": "PC7",
    "sense_resistor": "0.110"
   },
   "stepper_z2": {
    "step_pin": "PF9",
    "dir_pin": "!PF10",
    "enable_pin": "!PG2"
   },
   "tmc2209 stepper_z2": {
    "uart_pin": "PF2",
    "sense_resistor": "0.110"
   },
   "stepper_z3": {
    "step_pin": "PC13",
    "dir_pin": "PF0",
    "enable_pin": "!PF1"
   },
   "tmc2209 stepper_z3": {
    "uart_pin": "PE4",
    "sense_resistor": "0.110"
   },
   "extruder": {
    "step_pin": "PE2",
    "dir_pin": "PE3",
    "enable_pin": "!PD4",
    "sensor_pin": "PF4",
    "heater_pin": "PA2"
   },
   "tmc2209 extruder": {
    "uart_pin": "PE1",
    "sense_resistor": "0.110"
   },
   "heater_bed": {
    "sensor_pin": "PF3",
    "heater_pin": "PA3"
   },
   "fan": {
    "pin": "PA8"
   },
   "heater_fan hotend_fan": {
    "pin": "PE5"
   },
   "controller_fan controller_fan": {
    "pin": "PD12"
   },
   "board_pins": {
    "aliases": "EXP1_1=PE8, EXP1_2=PE7, EXP1_3=PE9, EXP1_4=PE10, EXP1_5=PE12, EXP1_6=PE13, EXP1_7=PE14, EXP1_8=PE15, EXP1_9=<GND>, EXP1_10=<5V>, EXP2_1=PA6, EXP2_2=PA5, EXP2_3=PB1, EXP2_4=PA4, EXP2_5=PB2, EXP2_6=PA7, EXP2_7=PC15, EXP2_8=<RST>, EXP2_9=<GND>, EXP2_10=<5V>"
   },
   "probe": {
    "pin": "~!PB7"
   }
  },
  "drivers": {
   "stepper_x": "tmc2209",
   "stepper_y": "tmc2209",
   "stepper_z": "tmc2209",
   "stepper_z1": "tmc2209",
   "stepper_z2": "tmc2209",
   "stepper_z3": "tmc2209",
   "extruder": "tmc2209"
  }
 },
 {
  "id": "leviathan",
  "name": "LDO Leviathan 1.1",
  "mcu": "stm32f446xx",
  "chip": "STM32F446",
  "driverText": "A/B: 2 x TMC5160 (SPI, high voltage) + 5 x TMC2209",
  "note": "Made for the Voron 2.4. A and B motors on 48 V TMC5160 drivers. Has a built-in 5 V supply for the Pi.",
  "source": "MotorDynamicsLab/Leviathan Klipper_config/voron2_leviathan.cfg (GPL-3.0)",
  "sections": {
   "stepper_x": {
    "step_pin": "PB10",
    "dir_pin": "!PB11",
    "enable_pin": "!PG0",
    "endstop_pin": "PC1"
   },
   "tmc5160 stepper_x": {
    "cs_pin": "PE15",
    "spi_bus": "spi4",
    "sense_resistor": "0.075"
   },
   "stepper_y": {
    "step_pin": "PF15",
    "dir_pin": "!PF14",
    "enable_pin": "!PE9",
    "endstop_pin": "PC2"
   },
   "tmc5160 stepper_y": {
    "cs_pin": "PE11",
    "spi_bus": "spi4",
    "sense_resistor": "0.075"
   },
   "stepper_z": {
    "step_pin": "PD4",
    "dir_pin": "!PD3",
    "enable_pin": "!PD7",
    "endstop_pin": "PC3"
   },
   "tmc2209 stepper_z": {
    "uart_pin": "PD5",
    "sense_resistor": "0.110"
   },
   "stepper_z1": {
    "step_pin": "PC12",
    "dir_pin": "PC11",
    "enable_pin": "!PD2"
   },
   "tmc2209 stepper_z1": {
    "uart_pin": "PD0",
    "sense_resistor": "0.110"
   },
   "stepper_z2": {
    "step_pin": "PC9",
    "dir_pin": "!PC8",
    "enable_pin": "!PC10"
   },
   "tmc2209 stepper_z2": {
    "uart_pin": "PA8",
    "sense_resistor": "0.110"
   },
   "stepper_z3": {
    "step_pin": "PG7",
    "dir_pin": "PG6",
    "enable_pin": "!PC7"
   },
   "tmc2209 stepper_z3": {
    "uart_pin": "PG8",
    "sense_resistor": "0.110"
   },
   "extruder": {
    "step_pin": "PD10",
    "dir_pin": "PD9",
    "enable_pin": "!PD13",
    "heater_pin": "PG10",
    "sensor_pin": "PA1"
   },
   "tmc2209 extruder": {
    "uart_pin": "PD11",
    "sense_resistor": "0.110"
   },
   "heater_bed": {
    "heater_pin": "PG11",
    "sensor_pin": "PA2"
   },
   "probe": {
    "pin": "^PF1"
   },
   "fan": {
    "pin": "PB7"
   },
   "heater_fan hotend_fan": {
    "pin": "PB3"
   },
   "controller_fan controller_fan": {
    "pin": "PF7"
   },
   "board_pins": {
    "aliases": "EXP1_1=PG9, EXP1_2=PG12, EXP1_3=PG13, EXP1_4=PG14, EXP1_5=PC13, EXP1_6=PC14, EXP1_7=PC15, EXP1_8=PF0, EXP1_9=<GND>, EXP1_10=<5V>, EXP2_1=PA6, EXP2_2=PA5, EXP2_3=PE2, EXP2_4=PE4, EXP2_5=PE3, EXP2_6=PA7, EXP2_7=PE5, EXP2_8=<RST>, EXP2_9=<GND>, EXP2_10=PE4"
   }
  },
  "drivers": {
   "stepper_x": "tmc5160",
   "stepper_y": "tmc5160",
   "stepper_z": "tmc2209",
   "stepper_z1": "tmc2209",
   "stepper_z2": "tmc2209",
   "stepper_z3": "tmc2209",
   "extruder": "tmc2209"
  }
 },
 {
  "id": "spider",
  "name": "Fysetc Spider 1.1",
  "mcu": "stm32f446xx",
  "chip": "STM32F446",
  "driverText": "8 x TMC2209 (UART)",
  "note": "Fysetc board with 8 driver slots. Often used in Voron kits.",
  "source": "VoronDesign/Voron-2 firmware/klipper_configurations/Spider (GPL-3.0)",
  "sections": {
   "stepper_x": {
    "step_pin": "PE11",
    "dir_pin": "PE10",
    "enable_pin": "!PE9",
    "endstop_pin": "^PA1"
   },
   "tmc2209 stepper_x": {
    "uart_pin": "PE7",
    "sense_resistor": "0.110"
   },
   "stepper_y": {
    "step_pin": "PD8",
    "dir_pin": "PB12",
    "enable_pin": "!PD9",
    "endstop_pin": "^PA2"
   },
   "tmc2209 stepper_y": {
    "uart_pin": "PE15",
    "sense_resistor": "0.110"
   },
   "stepper_z": {
    "step_pin": "PD14",
    "dir_pin": "PD13",
    "enable_pin": "!PD15",
    "endstop_pin": "^PA0"
   },
   "tmc2209 stepper_z": {
    "uart_pin": "PD10",
    "sense_resistor": "0.110"
   },
   "stepper_z1": {
    "step_pin": "PE6",
    "dir_pin": "!PC13",
    "enable_pin": "!PE5"
   },
   "tmc2209 stepper_z1": {
    "uart_pin": "PC14",
    "sense_resistor": "0.110"
   },
   "stepper_z2": {
    "step_pin": "PE2",
    "dir_pin": "PE4",
    "enable_pin": "!PE3"
   },
   "tmc2209 stepper_z2": {
    "uart_pin": "PC15",
    "sense_resistor": "0.110"
   },
   "stepper_z3": {
    "step_pin": "PD12",
    "dir_pin": "!PC4",
    "enable_pin": "!PE8"
   },
   "tmc2209 stepper_z3": {
    "uart_pin": "PA15",
    "sense_resistor": "0.110"
   },
   "extruder": {
    "step_pin": "PD5",
    "dir_pin": "PD6",
    "enable_pin": "!PD4",
    "heater_pin": "PB15",
    "sensor_pin": "PC0"
   },
   "tmc2209 extruder": {
    "uart_pin": "PD7",
    "sense_resistor": "0.110"
   },
   "heater_bed": {
    "heater_pin": "PB4",
    "sensor_pin": "PC3"
   },
   "probe": {
    "pin": "^PA3"
   },
   "heater_fan controller_fan": {
    "pin": "PB2"
   },
   "neopixel fysetc_mini12864": {
    "pin": "PC12"
   },
   "heater_fan hotend_fan": {
    "pin": "PB0"
   },
   "fan": {
    "pin": "PB1"
   }
  },
  "drivers": {
   "stepper_x": "tmc2209",
   "stepper_y": "tmc2209",
   "stepper_z": "tmc2209",
   "stepper_z1": "tmc2209",
   "stepper_z2": "tmc2209",
   "stepper_z3": "tmc2209",
   "extruder": "tmc2209"
  }
 }
];
