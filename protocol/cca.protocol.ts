/**
 * Lutron Clear Connect Type A (CCA) Protocol Definition
 *
 * Single source of truth for all CCA protocol constants, packet types,
 * field layouts, enums, and transmission sequences.
 *
 * Replaces: protocol/cca.yaml + firmware/src/cca/cca_protocol.h constants
 * Consumed by: TS code (direct import), C firmware (via codegen → cca_generated.h)
 */

import type { NumberLookup, StringLookup } from "../lib/data-values";
import {
  type CCAProtocolDef,
  constantGroup,
  type DeviceFingerprint,
  enumDef,
  type FieldDef,
  type FormatRule,
  field,
  type PacketTypeDef,
  type PairingPreset,
  packetType,
  packetTypeFrom,
  type Sequence,
} from "./dsl";

// ============================================================================
// ENUMS
// ============================================================================

const buttonEnum = enumDef("Button", "Button code values", "BTN_", {
  ON: { value: 0x02, description: "5-button ON / top" },
  FAVORITE: { value: 0x03, description: "5-button FAV / middle" },
  OFF: { value: 0x04, description: "5-button OFF / bottom" },
  RAISE: { value: 0x05, description: "5-button RAISE" },
  LOWER: { value: 0x06, description: "5-button LOWER" },
  SCENE4: { value: 0x08, description: "4-button top (scene: BRIGHT, rl: ON)" },
  SCENE3: {
    value: 0x09,
    description: "4-button second (scene: 2nd, rl: RAISE)",
  },
  SCENE2: {
    value: 0x0a,
    description: "4-button third (scene: 3rd, rl: LOWER)",
  },
  SCENE1: {
    value: 0x0b,
    description: "4-button bottom (scene: OFF, rl: OFF)",
  },
  RESET: { value: 0xff, description: "Reset/unpair" },
});

const actionEnum = enumDef("Action", "Button action codes", "ACTION_", {
  PRESS: { value: 0x00 },
  RELEASE: { value: 0x01 },
  HOLD: { value: 0x02, description: "Continuous hold for dimming" },
  SAVE: { value: 0x03, description: "Save favorite/scene" },
});

const categoryEnum = enumDef(
  "Category",
  "Packet categories for filtering",
  "",
  {
    BUTTON: { value: -1, description: "Button press/release from Pico" },
    STATE: { value: -1, description: "Dimmer/switch state reports" },
    SENSOR: { value: -1, description: "Sensor readings (daylight, occupancy)" },
    BEACON: { value: -1, description: "Pairing beacons" },
    PAIRING: { value: -1, description: "Pairing announcements" },
    CONFIG: { value: -1, description: "Device configuration" },
    HANDSHAKE: { value: -1, description: "Pairing responses" },
    ACK: { value: -1, description: "5-byte device ACKs (no CRC)" },
  },
);

const deviceClassEnum = enumDef(
  "DeviceClass",
  "Device class codes (byte 28 in pairing)",
  "DEVCLASS_",
  {
    DIMMER: {
      value: 0x04,
      description:
        "Wall, tabletop, plug-in, ELV, CL, GrafikT, Viking/PRO, InLine, European",
    },
    SWITCH: {
      value: 0x05,
      description: "Wall, 2-wire, plug-in, GrafikT, InLine, outdoor",
    },
    FAN: {
      value: 0x06,
      description: "Maestro fan speed control, InLine fan control",
    },
    SHADE: {
      value: 0x0a,
      description:
        "Sivoia QS roller/venetian/cellular/softsheer, Triathlon, battery-powered",
    },
    KEYPAD: {
      value: 0x0b,
      description:
        "Pico (2B/3BRL/4B), seeTouch wall/tabletop, hybrid, GrafikT hybrid",
    },
    SENSOR: {
      value: 0x0d,
      description:
        "Daylight (LRF-DCRB), occupancy/vacancy (LRF-OCRB/VCRB), shadow, temperature",
    },
  },
);

// ============================================================================
// CONSTANT GROUPS (absorb cca_protocol.h)
// ============================================================================

const qsFormat = constantGroup(
  "QsFormat",
  "Format byte values (= payload length in bytes)",
  "QS_FMT_",
  {
    TAP: { value: 0x04, description: "Button tap (4 bytes)" },
    STATE: { value: 0x08, description: "State report (8 bytes)" },
    CTRL: { value: 0x09, description: "Device control / hold-start (9 bytes)" },
    ADDR: { value: 0x0a, description: "Address assign (10 bytes)" },
    DIM_STEP: { value: 0x0b, description: "Dim step (11 bytes)" },
    BEACON: {
      value: 0x0c,
      description: "Beacon / unpair / dim-stop (12 bytes)",
    },
    LEVEL: {
      value: 0x0e,
      description: "GoToLevel / button extended (14 bytes)",
    },
    ACCEPT: { value: 0x10, description: "Pairing accept (16 bytes)" },
    LED: { value: 0x11, description: "LED config (17 bytes)" },
    FINAL: { value: 0x12, description: "Final config with zone (18 bytes)" },
    DIM_CAP: { value: 0x13, description: "Dimming capability (19 bytes)" },
    FUNC_MAP: { value: 0x14, description: "Function mapping (20 bytes)" },
    TRIM: { value: 0x15, description: "Trim / phase config (21 bytes)" },
    SCENE_CFG: { value: 0x1a, description: "Scene config (26 bytes)" },
    FADE: { value: 0x1c, description: "Fade config (28 bytes)" },
    ZONE: {
      value: 0x28,
      description: "Zone assignment (40 bytes, format at byte 6)",
    },
  },
);

const qsAddr = constantGroup(
  "QsAddr",
  "Addressing modes (QS Link payload offset 5)",
  "QS_ADDR_",
  {
    COMPONENT: {
      value: 0xfe,
      description: "Unicast to specific component/zone",
    },
    GROUP: { value: 0xef, description: "Multicast to all devices in a group" },
    BROADCAST: {
      value: 0xff,
      description: "Broadcast to all devices on the link",
    },
  },
);

const qsClass = constantGroup(
  "QsClass",
  "Command classes (QS Link payload offset 6)",
  "QS_CLASS_",
  {
    LEVEL: {
      value: 0x40,
      description: "Level control (GoToLevel) — unchanged since 2009",
    },
    DIM: {
      value: 0x42,
      description: "Dim control (raise/lower/stop) — modern CCA",
    },
    LEGACY: {
      value: 0x06,
      description:
        "Original 2009 dim/config class — persists in pairing packets",
    },
    DEVICE: {
      value: 0x01,
      description: "Device control (identify, mode changes)",
    },
    SELECT: { value: 0x03, description: "Select / query component" },
    BUTTON: { value: 0x05, description: "Button / programming master events" },
    ASSIGN: {
      value: 0x08,
      description: "Address assignment / component binding",
    },
    SCENE: { value: 0x09, description: "Scene activation" },
  },
);

const qsType = constantGroup(
  "QsType",
  "Command types (QS Link payload offset 7)",
  "QS_TYPE_",
  {
    EXECUTE: { value: 0x02, description: "Set / execute" },
    HOLD: { value: 0x00, description: "Hold / start" },
    STEP: {
      value: 0x02,
      description: "Dim step (same value as execute, context-dependent)",
    },
    IDENTIFY: { value: 0x22, description: "Flash LEDs / self-identify" },
    CONFIG: { value: 0x33, description: "Configuration" },
    ADDR_SET: { value: 0xa3, description: "Address assign" },
    ADDR_QRY: { value: 0xa5, description: "Address query" },
    PROP_SET_FIXED: { value: 0x64, description: "Property set (fixed-size)" },
    PROP_SET_VAR: { value: 0x65, description: "Property set (variable-size)" },
    // No per-device PROP_GET at RF level (confirmed 2026-03-26). Devices respond
    // to broadcast poll (format 0x0A with class 0x06) with format 0x0D dumps.
    // See docs/wink-hub-firmware-findings.md for processor reboot discovery flow.
    DIM_CONFIG: { value: 0x78, description: "Dimming config sub-type" },
  },
);

const qsComp = constantGroup("QsComp", "Component types", "QS_COMP_", {
  DIMMER: { value: 0x50 },
  RELAY: { value: 0x38 },
  SCENE: { value: 0x40 },
});

// Full 32-bit DeviceClass values, from the Wink Hub lutron-db.sqlite firmware dump
// unless the entry says otherwise (some were captured from live devices).
// Structure: [category].[subcategory].[variant].[model]
// Mask 0xFFFF0000 = match cat+subcat, 0xFFFF00FF = match cat+subcat+model (picos)
const deviceClass32 = constantGroup(
  "DeviceClass32",
  "Full 32-bit device class (from firmware RE — byte 0=category, 1=subcat, 2=variant, 3=model)",
  "DC32_",
  {
    SEETOUCH_KEYPAD: {
      value: 0x01030101,
      description: "RRD-W6BRL wall keypad",
    },
    TABLETOP_KEYPAD: { value: 0x01040101, description: "Tabletop keypad" },
    PICO_1BTN: { value: 0x01070002, description: "1 Button Pico" },
    PICO_2BTN: { value: 0x01070003, description: "2 Button Pico" },
    PICO_2BTN_RL: {
      value: 0x01070004,
      description: "2 Button Pico with Raise/Lower",
    },
    PICO_3BTN: { value: 0x01070005, description: "3 Button Pico" },
    PICO_3BTN_RL: {
      value: 0x01070006,
      description: "3 Button Pico with Raise/Lower",
    },
    PICO_3BRL: { value: 0x01070101, description: "PJ-3BRL" },
    PICO_4BTN_RL: {
      value: 0x01070221,
      description:
        "4 Button Pico on/raise/lower/off (PJ2-4B-XXX-L01), not in the Wink catalogue",
    },
    SUPER_PICO: { value: 0x01150101, description: "Super Pico" },
    QS_ROLLER_SHADE: { value: 0x03040101, description: "RF QS Roller Shade" },
    VENETIAN_BLIND: { value: 0x03050101, description: "RF Venetian Blind" },
    SERENA_HONEYCOMB: { value: 0x03060101, description: "Serena Honeycomb" },
    QS_CELLULAR_SHADE: {
      value: 0x03070101,
      description: "RF QS Cellular Shade",
    },
    SERENA_ROLLER: { value: 0x03090101, description: "Serena Roller" },
    TRIATHLON_ROLLER: {
      value: 0x030a0101,
      description: "Sivoia QS Triathlon Roller",
    },
    MAESTRO_DIMMER: { value: 0x04010101, description: "RRD-6D" },
    MAESTRO_NEUTRAL_SWITCH: { value: 0x04050101, description: "RRD-8ANS" },
    TT_DIMMER: { value: 0x040c0101, description: "RRD-3LD tabletop dimmer" },
    MAESTRO_SWITCH: { value: 0x040e0101, description: "RRD-8S-DV" },
    MAESTRO_FLUORO: {
      value: 0x040f0101,
      description: "RRD-F6AN-DV fluorescent",
    },
    PID_DIMMER: { value: 0x04140101, description: "RR-3PD-1 plug-in dimmer" },
    PID_SWITCH: { value: 0x04150101, description: "RR-15APS-1 plug-in switch" },
    ADAPTIVE_DIMMER: { value: 0x042a0101, description: "RRD-6NA adaptive" },
    CASETA_WALL_DIMMER: {
      value: 0x04320101,
      description: "Caseta wall dimmer",
    },
    CASETA_WALL_SWITCH: {
      value: 0x04330101,
      description: "Caseta wall switch",
    },
    CASETA_PID_DIMMER: {
      value: 0x04340101,
      description: "Caseta plug-in dimmer (repeater capable)",
    },
    CL_DIMMER: { value: 0x04350101, description: "RRD-6CL CFL/LED dimmer" },
    GE_BULB: { value: 0x04370101, description: "GE smart bulb" },
    AUX_REPEATER: {
      value: 0x05020101,
      description: "RR-AUX-REP (repeater only)",
    },
    MOTION_SENSOR: {
      value: 0x06080101,
      description: "LRF2-OCRB-P occupancy sensor",
    },
    CCT_PROCESSOR: {
      value: 0x08030101,
      description: "NXB-CCG / L-BDG gateway/bridge",
    },
    SOFTSWITCH_868: {
      value: 0x16010101,
      description: "LMK-16R-DV-B (868 MHz)",
    },
    SOFTSWITCH_434: {
      value: 0x16030101,
      description: "LMJ-16R-DV-B (434 MHz)",
    },
  },
);

const runtimePropertyType = constantGroup(
  "RuntimePropertyType",
  "Property types for RuntimePropertyQuery/Update (from firmware RE)",
  "RT_PROP_",
  {
    LEVEL: {
      value: 1,
      description:
        "Output level (8-bit or 16-bit depending on RuntimePropertySize)",
    },
    TILT: { value: 43, description: "Venetian blind tilt angle" },
  },
);

const buttonEventBitmap = constantGroup(
  "ButtonEventBitmap",
  "Button event capability bitmask (from firmware lutron-db.sqlite)",
  "BTN_EVT_",
  {
    PRESS: { value: 0x01 },
    RELEASE: { value: 0x02 },
    MULTI_TAP: { value: 0x04 },
    MULTI_TAP_RELEASE: { value: 0x08 },
    HOLD: { value: 0x10 },
    HOLD_RELEASE: { value: 0x20 },
  },
);

const linkNodeType = constantGroup(
  "LinkNodeType",
  "Device link node behavior (from firmware lutron-db.sqlite)",
  "LNT_",
  {
    STANDARD: { value: 0, description: "Bidirectional device" },
    LINK_MASTER: { value: 1, description: "Processor/gateway" },
    TRANSMIT_ONLY: { value: 2, description: "Pico remotes" },
    RANDOM_TRANSMIT: { value: 3, description: "Sensors (random backoff)" },
    REPEATER_CAPABLE: { value: 4, description: "Can relay messages" },
    REPEATER_ONLY: { value: 5, description: "Dedicated repeater" },
  },
);

const qsProto = constantGroup(
  "QsProto",
  "Protocol byte — radio IC TX command",
  "QS_PROTO_",
  {
    RADIO_TX: { value: 0x21 },
  },
);

const qsPico = constantGroup("QsPico", "Pico device framing", "QS_PICO_", {
  FRAME: { value: 0x03 },
});

const qsLevelMax = constantGroup(
  "QsLevelMax",
  "Level encoding (16-bit)",
  "QS_LEVEL_",
  {
    MAX: { value: 0xfeff, description: "100% as 16-bit" },
  },
  "uint16_t",
);

const qsLevelMax8 = constantGroup(
  "QsLevelMax8",
  "Level encoding (8-bit)",
  "QS_LEVEL_",
  {
    MAX_8: { value: 0xfe, description: "100% as 8-bit" },
  },
);

const qsState = constantGroup(
  "QsState",
  "State report field values",
  "QS_STATE_",
  {
    ENTITY_COMP: {
      value: 0x1b,
      description: "Component entity marker (state rpt bytes 9/13)",
    },
    STATUS_FLAG: {
      value: 0x92,
      description: "Status flag (state rpt byte 14)",
    },
  },
);

const qsPreset = constantGroup(
  "QsPreset",
  "Preset base offset (button → preset mapping in pico long format)",
  "QS_PRESET_",
  {
    BASE: { value: 0x1e },
  },
);

const qsPadding = constantGroup("QsPadding", "Padding", "QS_", {
  PADDING: { value: 0x00 },
});

const qsSensor = constantGroup(
  "QsSensor",
  "Sensor constants (OWT daylight/occupancy sensors)",
  "QS_SENSOR_",
  {
    COMPONENT_DAYLIGHT: {
      value: 0xd5,
      description: "Daylight sensor component type (byte 14)",
    },
    TEST_BUTTON: {
      value: 0x11,
      description: "Test button ID (byte 15 in format 0x09)",
    },
    LUX_MAX_RAW: {
      value: 0x07fe,
      description: "Raw 16-bit max (0x07FE = 1600 lux, FE-not-FF pattern)",
    },
    LUX_MAX: {
      value: 1600,
      description: "Maximum sensor range in lux",
    },
  },
  "uint16_t",
);

// ============================================================================
// RF / CRC / FRAMING / TIMING / SEQUENCE / LENGTHS
// ============================================================================

const rfGroup = constantGroup("RF", "RF physical layer", "", {
  FREQUENCY_HZ: { value: 433602844 },
  DEVIATION_HZ: { value: 41200 },
  BAUD_RATE: { value: 62484.7 },
});

const crcGroup = constantGroup("CRC", "CRC configuration", "", {
  POLYNOMIAL: { value: 0xca0f },
  WIDTH: { value: 16 },
  INITIAL: { value: 0x0000 },
});

const framingGroup = constantGroup("Framing", "Packet framing", "", {
  PREAMBLE_BITS: { value: 32 },
  PREAMBLE_PATTERN: { value: 0xaaaaaaaa },
  SYNC_BYTE: { value: 0xff },
  TRAILING_BITS: { value: 16 },
});

const timingGroup = constantGroup(
  "Timing",
  "Timing constants (milliseconds)",
  "",
  {
    BUTTON_REPEAT_MS: { value: 70 },
    BEACON_INTERVAL_MS: { value: 65 },
    PAIRING_INTERVAL_MS: { value: 75 },
    LEVEL_REPORT_MS: { value: 60 },
    UNPAIR_INTERVAL_MS: { value: 60 },
    LED_CONFIG_INTERVAL_MS: { value: 75 },
  },
);

const sequenceGroup = constantGroup(
  "Sequence",
  "Sequence number behavior",
  "",
  {
    INCREMENT: { value: 6 },
    WRAP: { value: 0x48 },
  },
);

const lengthsGroup = constantGroup("Lengths", "Packet lengths", "", {
  STANDARD: { value: 24 },
  PAIRING: { value: 53 },
});

// ============================================================================
// PACKET FIELD TEMPLATES
// ============================================================================

const btnFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex", "Always 0x21"),
  field("format", 7, 1, "hex", "0x04=tap, 0x0E=extended cmd"),
  field("pico_frame", 8, 1, "hex", "0x03 for pico"),
  field("button", 10, 1, "button"),
  field("action", 11, 1, "action", "0x00=no payload, 0x01=has payload"),
  field("device_repeat", 12, 4, "device_id_be", "Present when format=0x0E"),
  field("cmd_class", 17, 1, "hex", "0x40=scene, 0x42=dim (when format=0x0E)"),
  field(
    "cmd_param",
    19,
    1,
    "hex",
    "Preset ID or dim direction (when format=0x0E)",
  ),
  field("crc", 22, 2, "hex"),
];

const stateRptFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("link_addr", 2, 1, "hex", "QS link address (alternates with TDMA)"),
  field("subnet", 3, 2, "hex", "Subnet address (big-endian, e.g. 82D7)"),
  field("zone", 5, 1, "hex", "Zone/integration ID (bit 7 = component)"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x08 = periodic state report"),
  field("level", 11, 1, "level_byte", "Light output level (0x00=off)"),
  field(
    "slider_level",
    15,
    1,
    "level_byte",
    "Slider/preset level (position even when off)",
  ),
  field("crc", 22, 2, "hex"),
];

const beaconFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("load_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex"),
  field("broadcast", 9, 5, "hex", "FF FF FF FF FF"),
  field("crc", 22, 2, "hex"),
];

const pairRespFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex"),
  field("data", 8, 14, "hex"),
  field("crc", 22, 2, "hex"),
];

// ============================================================================
// FORMAT DISCRIMINATION RULES
// ============================================================================

/** Format discrimination for short packet types (0x80-0x83).
 *  Formats 0x09 and 0x0C are multi-purpose — predicates disambiguate. */
const stateFormatDisc: NumberLookup<FormatRule> = {
  0x09: [
    // Unpair prep: broadcast at bytes 9-13
    {
      name: "UNPAIR_PREP",
      match: { 9: 0xff, 10: 0xff, 11: 0xff, 12: 0xff, 13: 0xff },
    },
    // Device control: target device at bytes 9-12 (identify, query, hold-start)
    { name: "DEVICE_CTRL" },
  ],
  0x0b: "DIM_STEP",
  0x0c: [
    // Unpair: broadcast at bytes 9-13 + target device at bytes 16-19
    {
      name: "UNPAIR",
      match: { 9: 0xff, 10: 0xff, 11: 0xff, 12: 0xff, 13: 0xff },
    },
    // Dim stop / beacon with target device
    { name: "DIM_STOP" },
  ],
  0x0e: "SET_LEVEL",
  0x12: "ZONE_BIND",
  0x13: "DIM_CONFIG",
  0x14: "FUNC_MAP",
  0x15: "TRIM_CONFIG",
  0x1a: "SCENE_CONFIG",
  0x1c: "FADE_CONFIG",
};

/** Format discrimination for button packet types (0x88-0x8B).
 *  Sensors, pico resets, dim holds, and extended commands share these type bytes. */
const buttonFormatDisc: NumberLookup<FormatRule> = {
  0x09: [
    // Sensor test: sensor component 0xD5 at byte 14
    { name: "SENSOR_TEST", match: { 14: 0xd5 } },
    // Device control on button types (hold-start, etc.) — fallback
    { name: "DEVICE_CTRL" },
  ],
  0x0b: [
    // Sensor level: daylight sensor frame=0x00 or occupancy frame=0x03 at byte 8
    // Dim step: zone byte at 12, addr_mode at 13, cmd_class at 14
    { name: "SENSOR_LEVEL", match: { 14: 0xd5 } },
    // Sensor event: frame=0x03 at byte 8, sensor id repeated at 12-15
    { name: "SENSOR_EVENT", match: { 8: 0x03 } },
    { name: "DIM_STEP" },
  ],
  0x0c: [
    // Pico reset: broadcast at bytes 9-13 (FF FF FF FF FF)
    {
      name: "PICO_RESET",
      match: { 9: 0xff, 10: 0xff, 11: 0xff, 12: 0xff, 13: 0xff },
    },
    // Pico dim hold: pico_frame=0x03 at byte 8
    { name: "PICO_HOLD", match: { 8: 0x03 } },
    // Sensor vacancy: fallback for OWT occupancy sensors
    { name: "SENSOR_VACANT" },
  ],
  0x0e: [
    // Occupancy sensor: frame=0x04 at byte 8, sensor id repeated at 13-16
    { name: "SENSOR_EXTENDED", match: { 8: 0x04 } },
    // Pico extended: pico_frame=0x03, device id repeated at 12-15
    { name: "PICO_EXTENDED" },
  ],
};

/** Format discrimination for long packet types (0xA1-0xA3) */
const longFormatDisc: NumberLookup<FormatRule> = {
  0x11: "LED_CONFIG",
  0x12: "ZONE_BIND",
  0x13: "DIM_CONFIG",
  0x14: "FUNC_MAP",
  0x15: "TRIM_CONFIG",
  0x1a: "SCENE_CONFIG",
  0x1c: "FADE_CONFIG",
  0x28: "ZONE_ASSIGN",
};

// ============================================================================
// PACKET TYPES
// ============================================================================

const BTN_SHORT_A = packetType(
  0x88,
  24,
  "BUTTON",
  "Button short format, group A",
  "big",
  btnFields,
  {
    ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"],
    formatDiscrimination: buttonFormatDisc,
  },
);

const BTN_LONG_A = packetTypeFrom(BTN_SHORT_A, {
  value: 0x89,
  description: "Button long format, group A",
  formatDiscrimination: buttonFormatDisc,
});

const BTN_SHORT_B = packetTypeFrom(BTN_SHORT_A, {
  value: 0x8a,
  description: "Button short format, group B",
  formatDiscrimination: buttonFormatDisc,
});

const BTN_LONG_B = packetTypeFrom(BTN_SHORT_A, {
  value: 0x8b,
  description: "Button long format, group B",
  formatDiscrimination: buttonFormatDisc,
});

const STATE_RPT_81 = packetType(
  0x81,
  24,
  "STATE",
  "State report (type 81, cycles 81→82→83)",
  "little",
  stateRptFields,
  {
    ecosystems: ["CASETA", "RA3", "HOMEWORKS"],
    formatDiscrimination: stateFormatDisc,
  },
);

const STATE_RPT_82 = packetTypeFrom(STATE_RPT_81, {
  value: 0x82,
  description: "State report (type 82, cycles 81→82→83)",
});

const STATE_RPT_83 = packetTypeFrom(STATE_RPT_81, {
  value: 0x83,
  description: "State report (type 83, cycles 81→82→83)",
});

const STATE_80 = packetType(
  0x80,
  24,
  "STATE",
  "Dimmer state report (pairing phase)",
  "little",
  [
    field("type", 0, 1, "hex"),
    field("sequence", 1, 1, "decimal"),
    field("link_addr", 2, 1, "hex", "QS link address"),
    field("subnet", 3, 2, "hex", "Subnet address (big-endian)"),
    field("zone", 5, 1, "hex", "Zone/integration ID"),
    field("protocol", 6, 1, "hex"),
    field("crc", 22, 2, "hex"),
  ],
  {
    ecosystems: ["CASETA", "RA3"],
    formatDiscrimination: stateFormatDisc,
  },
);

const CONFIG_A1 = packetType(
  0xa1,
  24,
  "CONFIG",
  "Configuration packet (pairing)",
  "little",
  [
    field("type", 0, 1, "hex"),
    field("sequence", 1, 1, "decimal"),
    field("device_id", 2, 4, "device_id"),
    field("protocol", 6, 1, "hex"),
    field("format", 7, 1, "hex"),
    field("data", 8, 14, "hex"),
    field("crc", 22, 2, "hex"),
  ],
  {
    ecosystems: ["CASETA", "RA3"],
    formatDiscrimination: longFormatDisc,
  },
);

const SET_LEVEL = packetType(
  0xa2,
  24,
  "CONFIG",
  "Set level command",
  "little",
  [
    field("type", 0, 1, "hex"),
    field("sequence", 1, 1, "decimal"),
    field("source_id", 2, 4, "device_id"),
    field("protocol", 6, 1, "hex"),
    field("format", 7, 1, "hex"),
    field("target_id", 9, 4, "device_id_be"),
    field("level", 16, 2, "level_16bit"),
    field("crc", 22, 2, "hex"),
  ],
  {
    ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"],
    cName: "PKT_LEVEL",
    formatDiscrimination: longFormatDisc,
  },
);

// A3 is not explicitly defined in YAML but follows the same long format discrimination
const CONFIG_A3 = packetTypeFrom(CONFIG_A1, {
  value: 0xa3,
  description: "Configuration packet (extended)",
  formatDiscrimination: longFormatDisc,
});

// A Vive hub sends its config on A9/AA/AB: the A1-A3 body (21 <fmt> 00
// <serial> FE 06 ..) behind the hub id. Seen CRC-valid with fmt 0x12 and
// 0x14, and with a 5-byte `28 03 01 ..` prefix ahead of a 0x1A body.
const CONFIG_A9 = packetTypeFrom(CONFIG_A1, {
  value: 0xa9,
  description: "Configuration packet, Vive hub (cycles A9→AA→AB)",
  ecosystems: ["VIVE"],
});

const CONFIG_AA = packetTypeFrom(CONFIG_A9, { value: 0xaa });

const CONFIG_AB = packetTypeFrom(CONFIG_A9, { value: 0xab });

// Segmented transfer: one body too long for a single frame, split across
// several. The header loses the protocol byte (0x21) and the body-length
// byte to the destination link and segment index; the body itself starts
// `21 <len>` in segment 0's payload, so the reassembled stream is a normal
// CCA body of len + 2 bytes. 43 payload bytes per long frame; a last
// segment of 14 bytes or fewer goes out short (85-87), a longer one long.
// Type low bits step with the segment index (A6 A7 A5 A6 A7 85).
//
// Two uses, both from the processor during a transfer:
// - Device table (06 02 writes; 6 + 6 + 3 segments). Flags 0x21, every
//   segment repeated 8 times, to link 0x7F or to one link.
// - Per-device config (06 50, 2 long segments). Flags 0xA1, each long
//   frame seen once. A short frame with the last segment's header and
//   six zero bytes follows, retried like any unicast frame; it is not
//   body data.
const segmentHeader: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("flags", 2, 1, "hex"),
  field("subnet", 3, 2, "hex", "Processor subnet (BE)"),
  field("target", 6, 1, "hex", "Destination link address; 0x7F = all"),
  field(
    "segment",
    7,
    1,
    "hex",
    "High nibble = segment index, low nibble = last segment index",
  ),
];

const SEGMENT_A5 = packetType(
  0xa5,
  53,
  "CONFIG",
  "Segmented transfer, long segment (cycles A5→A6→A7)",
  "big",
  [
    ...segmentHeader,
    field("payload", 8, 43, "hex", "Segment 0 starts 21 <body length>"),
    field("crc", 51, 2, "hex"),
  ],
  { ecosystems: ["RA3", "HOMEWORKS"] },
);

const SEGMENT_A6 = packetTypeFrom(SEGMENT_A5, {
  value: 0xa6,
  description: "Segmented transfer, long segment (cycles A5→A6→A7)",
});

const SEGMENT_A7 = packetTypeFrom(SEGMENT_A5, {
  value: 0xa7,
  description: "Segmented transfer, long segment (cycles A5→A6→A7)",
});

const SEGMENT_85 = packetType(
  0x85,
  24,
  "CONFIG",
  "Segmented transfer, short tail segment (cycles 85→86→87)",
  "big",
  [
    ...segmentHeader,
    field(
      "payload",
      8,
      14,
      "hex",
      "Body tail, CC-padded; six zeros on the 0xA1 trailer",
    ),
    field("crc", 22, 2, "hex"),
  ],
  { ecosystems: ["RA3", "HOMEWORKS"] },
);

const SEGMENT_86 = packetTypeFrom(SEGMENT_85, {
  value: 0x86,
  description: "Segmented transfer, short tail segment (cycles 85→86→87)",
});

const SEGMENT_87 = packetTypeFrom(SEGMENT_85, {
  value: 0x87,
  description: "Segmented transfer, short tail segment (cycles 85→86→87)",
});

const BEACON_91 = packetType(
  0x91,
  24,
  "BEACON",
  "Pairing beacon",
  "big",
  beaconFields,
  { ecosystems: ["CASETA", "RA3"] },
);

const BEACON_92 = packetTypeFrom(BEACON_91, {
  value: 0x92,
  description: "Beacon stop",
  cName: "PKT_BEACON_STOP",
});

const BEACON_93 = packetTypeFrom(BEACON_91, {
  value: 0x93,
  description: "Initial pairing beacon",
});

const PAIR_B0 = packetType(
  0xb0,
  53,
  "PAIRING",
  "Dimmer discovery (announces hardware ID to bridge)",
  "big",
  [
    field("type", 0, 1, "hex"),
    field("sequence", 1, 1, "decimal"),
    field("flags", 2, 1, "hex"),
    field("zone_id", 3, 2, "hex", "Bridge zone ID"),
    field("pair_flag", 5, 1, "hex", "0x7F during pairing"),
    field("protocol", 6, 1, "hex"),
    field("format", 7, 1, "hex"),
    field("broadcast", 9, 5, "hex", "FF FF FF FF FF"),
    field("hardware_id", 16, 4, "device_id_be", "Dimmer hardware ID"),
    field("device_type", 20, 1, "hex", "0x04=dimmer"),
    field("crc", 51, 2, "hex"),
  ],
  { ecosystems: ["CASETA", "RA3"] },
);

// B0-B3 rotate like 81/82/83. Devices announce on B0 or B1 with the same
// `08 05` body. OTA reuses B1-B3 for TransferData (body length 0x2B,
// bytes 14-15 = 06 02), split out as OTA_DATA.
const otaDataDisc: NumberLookup<FormatRule> = {
  0x2b: [{ name: "OTA_DATA", match: { 14: 0x06, 15: 0x02 } }],
};

const PAIR_B1 = packetTypeFrom(PAIR_B0, {
  value: 0xb1,
  description: "Device discovery (B0 rotation) / OTA TransferData carrier",
  formatDiscrimination: otaDataDisc,
});

const PAIR_B2 = packetTypeFrom(PAIR_B1, { value: 0xb2 });

const PAIR_B3 = packetTypeFrom(PAIR_B1, { value: 0xb3 });

// docs/protocols/cca/ota.md §3 TransferData
const OTA_DATA = packetType(
  0xe5,
  53,
  "CONFIG",
  "OTA TransferData: one 31-byte firmware chunk (on B1/B2/B3)",
  "big",
  [
    field("type", 0, 1, "hex"),
    field("sequence", 1, 1, "decimal"),
    field("flags", 2, 1, "hex"),
    field("subnet", 3, 2, "hex", "Processor subnet (BE)"),
    field("protocol", 6, 1, "hex"),
    field("format", 7, 1, "hex", "0x2B = 43-byte body"),
    field("device_id", 9, 4, "device_id_be"),
    field("addr_mode", 13, 1, "hex", "0xFE=unicast"),
    field("sub_op", 14, 2, "hex", "06 02 = TransferData"),
    field("sub_counter", 16, 1, "hex"),
    field("chunk_addr", 17, 2, "hex", "Low 16 bits of the PFF offset"),
    field("chunk_size", 19, 1, "decimal"),
    field("chunk", 20, 31, "hex", "PFF bytes, verbatim (encrypted)"),
    field("crc", 51, 2, "hex"),
  ],
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "HOMEWORKS"] },
);

const pairB8Fields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex"),
  field("btn_scheme", 10, 1, "hex", "Button scheme byte"),
  field("broadcast", 13, 5, "hex", "FF FF FF FF FF"),
  field("device_id2", 20, 4, "device_id_be"),
  field("device_id3", 24, 4, "device_id_be"),
  field("device_class", 28, 1, "hex"),
  field("crc", 51, 2, "hex"),
];

const PAIR_B8 = packetType(
  0xb8,
  53,
  "PAIRING",
  "Device pairing request (Vive) / bridge-only pairing (pico)",
  "big",
  pairB8Fields,
  { ecosystems: ["CASETA", "RA3", "VIVE"] },
);

const PAIR_B9 = packetTypeFrom(PAIR_B8, {
  value: 0xb9,
  description: "Direct-pair capable / Vive beacon",
});

const PAIR_BA = packetTypeFrom(PAIR_B8, {
  value: 0xba,
  description:
    "Bridge-only pairing (pico/sensor) / Vive accept. Sensors use format 0x17 with device_type 0x0D (IREYE)",
});

const PAIR_BB = packetTypeFrom(PAIR_B8, {
  value: 0xbb,
  description: "Direct-pair capable",
});

const PAIR_RESP_C0 = packetType(
  0xc0,
  24,
  "HANDSHAKE",
  "Pairing response",
  "big",
  pairRespFields,
);

// Handshake rounds — 6 rounds, dimmer=odd, bridge=even, increment by 6
// Sensor handshake uses C5 (type+4) instead of C2 (type+1)
const HS_C1 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xc1,
  description: "Handshake round 1 (dimmer/bridge→sensor)",
});
const HS_C5 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xc5,
  description: "Handshake sensor echo (sensor→bridge, type=C1+4)",
});
const HS_C2 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xc2,
  description: "Handshake round 1 (bridge)",
});
const HS_C7 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xc7,
  description: "Handshake round 2 (dimmer)",
});
const HS_C8 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xc8,
  description: "Handshake round 2 (bridge)",
});
const HS_CD = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xcd,
  description: "Handshake round 3 (dimmer)",
});
const HS_CE = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xce,
  description: "Handshake round 3 (bridge)",
});
const HS_D3 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xd3,
  description: "Handshake round 4 (dimmer)",
});
const HS_D4 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xd4,
  description: "Handshake round 4 (bridge)",
});
const HS_D9 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xd9,
  description: "Handshake round 5 (dimmer)",
});
const HS_DA = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xda,
  description: "Handshake round 5 (bridge)",
});
const HS_DF = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xdf,
  description: "Handshake round 6 (dimmer)",
});
const HS_E0 = packetTypeFrom(PAIR_RESP_C0, {
  value: 0xe0,
  description: "Handshake round 6 (bridge)",
});

// Virtual types (assigned by decoder based on format byte)
const UNPAIR = packetType(
  0xf0,
  24,
  "CONFIG",
  "Unpair command (derived from STATE_RPT format 0x0C)",
  "little",
  [
    field("type", 0, 1, "hex"),
    field("sequence", 1, 1, "decimal"),
    field("source_id", 2, 4, "device_id"),
    field("protocol", 6, 1, "hex"),
    field("format", 7, 1, "hex", "0x0C for unpair"),
    field("broadcast", 9, 5, "hex", "FF FF FF FF FF"),
    field("target_id", 16, 4, "device_id_be"),
    field("crc", 22, 2, "hex"),
  ],
  { isVirtual: true },
);

const UNPAIR_PREP = packetTypeFrom(UNPAIR, {
  value: 0xf1,
  description: "Unpair preparation (derived from STATE_RPT format 0x09)",
  isVirtual: true,
});

const LED_CONFIG = packetType(
  0xf2,
  24,
  "CONFIG",
  "LED configuration (derived from STATE_RPT format 0x0A)",
  "little",
  [],
  { isVirtual: true },
);

// Config writes share the QS unicast body `21 <fmt> 00 <serial> FE 06 ..`.
// Checked on every CRC-valid 0x12/0x14/0x15/0x1A/0x1C frame in the captures.
const configBodyFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex"),
  field("target_id", 9, 4, "device_id_be"),
];

// Virtual config types (format-discriminated, used by firmware for naming)
const ZONE_BIND = packetType(
  0xf3,
  24,
  "CONFIG",
  "Zone bind / final zone assignment (format 0x12, entity selector 0x6E)",
  "little",
  configBodyFields,
  { isVirtual: true },
);

const DIM_CONFIG = packetType(
  0xf4,
  24,
  "CONFIG",
  "Dimming capability / fixed profile tuple (format 0x13)",
  "little",
  [],
  { isVirtual: true },
);

const FUNC_MAP = packetType(
  0xf5,
  24,
  "CONFIG",
  "Function mapping / conserved table descriptor (format 0x14)",
  "little",
  configBodyFields,
  { isVirtual: true },
);

const TRIM_CONFIG = packetType(
  0xf6,
  24,
  "CONFIG",
  "Trim / phase config (format 0x15)",
  "little",
  configBodyFields,
  { isVirtual: true },
);

const SCENE_CONFIG = packetType(
  0xf7,
  24,
  "CONFIG",
  "Scene config (format 0x1A)",
  "little",
  configBodyFields,
  { isVirtual: true },
);

const FADE_CONFIG = packetType(
  0xf8,
  24,
  "CONFIG",
  "Fade config (format 0x1C)",
  "little",
  configBodyFields,
  { isVirtual: true },
);

const ZONE_ASSIGN = packetType(
  0xf9,
  24,
  "CONFIG",
  "Zone assignment (format 0x28)",
  "little",
  [],
  { isVirtual: true },
);

// Sensor virtual types (format-discriminated from button type bytes)
//
// Format 0x0B is shared by daylight and occupancy sensors. Byte 8 (sensor_frame)
// and byte 10 (sensor_subtype) distinguish them:
//   Daylight: frame=0x00, subtype at byte 10 is part of serial repeat (offset 9)
//   Occupancy: frame=0x03, subtype=0x04 at byte 10, serial at offset 12
// The field defs below cover the daylight case (frame=0x00). The occupancy
// case (frame=0x03) has the serial at offset 12 and subtype/event at 10-11.
const sensorLevelFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field(
    "format",
    7,
    1,
    "hex",
    "0x0B = sensor event (daylight level or occupancy)",
  ),
  field(
    "sensor_frame",
    8,
    1,
    "hex",
    "0x00=daylight normal, 0x03=occupancy or calibration",
  ),
  field(
    "sensor_subtype",
    10,
    1,
    "hex",
    "0x01=daylight, 0x04=occupancy (only when frame=0x03)",
  ),
  field("component", 14, 1, "hex", "0xD5=daylight sensor component"),
  field(
    "lux_reading",
    16,
    2,
    "lux_16bit",
    "Light level 0-1600 lux (daylight only)",
  ),
  field("flags", 18, 1, "hex", "0x03=first reading after test"),
  field("crc", 22, 2, "hex"),
];

const SENSOR_LEVEL = packetType(
  0xfa,
  24,
  "SENSOR",
  "Sensor event: daylight level or occupancy detected (format 0x0B)",
  "big",
  sensorLevelFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// Sensor event (format 0x0B, frame 0x03 at byte 8). Same shape as a Pico
// long-format button frame: kind/action at 10-11, id repeat at 12-15,
// command pair at 17-18. Emitted by occupancy and daylight sensors.
const sensorEventFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0B"),
  field("frame", 8, 1, "hex", "0x03 = sensor event"),
  field(
    "sensor_kind",
    10,
    1,
    "hex",
    "0x01=daylight, 0x04=occupancy, 0x03=occupancy with 0x47 command",
  ),
  field("action", 11, 1, "hex", "0x01 in every capture"),
  field("device_repeat", 12, 4, "device_id_be"),
  field("cmd_class", 17, 1, "hex", "0x00 (kind 0x01/0x04) or 0x47 (kind 0x03)"),
  field(
    "cmd_param",
    18,
    1,
    "hex",
    "0x00 with class 0x00; 0x02 or 0x03 with class 0x47 (meaning unconfirmed)",
  ),
  field("crc", 22, 2, "hex"),
];

const SENSOR_EVENT = packetType(
  0xe6,
  24,
  "SENSOR",
  "Sensor event: occupancy or daylight (format 0x0B, frame 0x03)",
  "big",
  sensorEventFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// Occupancy sensor extended frame (format 0x0E, frame 0x04 at byte 8). Same
// shape as the format 0x0C vacancy frame: id repeat at 13-16, class 0x47 at
// 18. Seen from LRF2-OWLB-P and LRF2-OCR2B-P sensors.
const sensorExtendedFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0E"),
  field("frame", 8, 1, "hex", "0x04 = occupancy sensor"),
  field("sensor_kind", 10, 1, "hex", "0x02 in every capture"),
  field("event_flags", 11, 1, "hex", "0x06 or 0x26"),
  field("event_state", 12, 1, "hex", "0x00 or 0x03"),
  field("device_repeat", 13, 4, "device_id_be"),
  field("cmd_class", 18, 1, "hex", "0x47"),
  field(
    "cmd_param",
    19,
    1,
    "hex",
    "0x00/0x01/0x06/0x07: bit 0 set when byte 12 = 0x00, bits 1-2 set when byte 11 = 0x26",
  ),
  field("cmd_arg", 20, 1, "hex", "0xFF or 0x69"),
  field("crc", 22, 2, "hex"),
];

const SENSOR_EXTENDED = packetType(
  0xe7,
  24,
  "SENSOR",
  "Occupancy sensor extended frame (format 0x0E, frame 0x04)",
  "big",
  sensorExtendedFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

const sensorTestFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x09 = sensor test button"),
  field("device_repeat", 9, 4, "device_id_be"),
  field("component", 14, 1, "hex", "0xD5=daylight sensor"),
  field("button_id", 15, 1, "hex", "0x11=test button"),
  field("action", 16, 1, "action", "0x01=press, 0x00=release"),
  field("crc", 22, 2, "hex"),
];

const SENSOR_TEST = packetType(
  0xfb,
  24,
  "SENSOR",
  "Sensor test button press/release (format 0x09)",
  "big",
  sensorTestFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

const sensorVacantFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0C = vacancy event"),
  field("sensor_subtype", 8, 1, "hex", "0x04=occupancy sensor"),
  field("device_repeat", 13, 4, "device_id_be"),
  field(
    "cmd_class",
    18,
    1,
    "hex",
    "0x47, the same class byte as SENSOR_EVENT (17) and SENSOR_EXTENDED (18)",
  ),
  field("crc", 22, 2, "hex"),
];

const SENSOR_VACANT = packetType(
  0xfc,
  24,
  "SENSOR",
  "Occupancy sensor vacancy event (format 0x0C)",
  "big",
  sensorVacantFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

const picoResetFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0C = beacon/unpair/reset"),
  field("broadcast", 9, 5, "hex", "FF FF FF FF FF"),
  field("device_repeat", 16, 4, "device_id_be"),
  field("crc", 22, 2, "hex"),
];

const PICO_RESET = packetType(
  0xfd,
  24,
  "BUTTON",
  "Pico reset/unpair broadcast (format 0x0C on button type bytes)",
  "big",
  picoResetFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// --- Device control (format 0x09) on state or button types ---
// Used for: identify (class 0x01), query (class 0x03), hold-start (class 0x42)
const deviceCtrlFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("source_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x09 = device control (9-byte payload)"),
  field("flags", 8, 1, "hex", "0x00=normal"),
  field("target_id", 9, 4, "device_id_be"),
  field(
    "addr_mode",
    13,
    1,
    "hex",
    "0xFE=component, 0xEF=group, 0xFF=broadcast",
  ),
  field(
    "cmd_class",
    14,
    1,
    "hex",
    "0x01=device, 0x03=select, 0x42=dim, 0x05=button",
  ),
  field("cmd_type", 15, 1, "hex", "0x00=hold, 0x02=execute, 0x22=identify"),
  field("cmd_param", 16, 1, "hex", "Direction or mode parameter"),
  field("crc", 22, 2, "hex"),
];

const DEVICE_CTRL = packetType(
  0xe0,
  24,
  "STATE",
  "Device control: identify, query, or hold-start (format 0x09)",
  "big",
  deviceCtrlFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// --- Dim step (format 0x0B) on state or button types ---
const dimStepFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("source_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0B = dim step (11-byte payload)"),
  field("flags", 8, 1, "hex"),
  field("target_id", 9, 4, "device_id_be"),
  field("addr_mode", 13, 1, "hex", "0xFE=component, 0xEF=group"),
  field("cmd_class", 14, 1, "hex", "0x42=dim"),
  field("cmd_type", 15, 1, "hex", "0x02=step/execute"),
  field("direction", 16, 1, "hex", "0x03=raise, 0x02=lower"),
  field("crc", 22, 2, "hex"),
];

const DIM_STEP = packetType(
  0xe1,
  24,
  "STATE",
  "Dim raise/lower step (format 0x0B)",
  "big",
  dimStepFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// --- Dim stop (format 0x0C) on state types, non-broadcast ---
const dimStopFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("source_id", 2, 4, "device_id"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0C = beacon/dim-stop (12-byte payload)"),
  field("target_id", 9, 4, "device_id_be"),
  field("crc", 22, 2, "hex"),
];

const DIM_STOP = packetType(
  0xe2,
  24,
  "STATE",
  "Dim stop / beacon with target (format 0x0C, non-broadcast)",
  "little",
  dimStopFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// --- Pico hold (format 0x0C) on button types with pico_frame=0x03 ---
// Dimming press: raise/lower button with embedded cmd_class=0x42
const picoHoldFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0C = beacon/hold"),
  field("pico_frame", 8, 1, "hex", "0x03 for pico"),
  field("button", 10, 1, "button"),
  field("action", 11, 1, "action"),
  field("device_repeat", 12, 4, "device_id_be"),
  field("cmd_class", 17, 1, "hex", "0x42=dim"),
  field("cmd_type", 18, 1, "hex", "0x00=hold"),
  field(
    "direction",
    19,
    1,
    "hex",
    "0x03=raise, 0x02=lower (from real Pico capture)",
  ),
  field("crc", 22, 2, "hex"),
];

const PICO_HOLD = packetType(
  0xe3,
  24,
  "BUTTON",
  "Pico dim hold-start: raise/lower press (format 0x0C, pico_frame=0x03)",
  "big",
  picoHoldFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// --- Pico extended (format 0x0E) on button types ---
// Release phase: embedded device ID + cmd_class + level/preset
const picoExtendedFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field("sequence", 1, 1, "decimal"),
  field("device_id", 2, 4, "device_id_be"),
  field("protocol", 6, 1, "hex"),
  field("format", 7, 1, "hex", "0x0E = extended command (14-byte payload)"),
  field("pico_frame", 8, 1, "hex", "0x03 for pico"),
  field("button", 10, 1, "button"),
  field("action", 11, 1, "action"),
  field("device_repeat", 12, 4, "device_id_be"),
  field(
    "cmd_class",
    17,
    1,
    "hex",
    "0x40=scene/level, 0x42=dim (raise/lower/stop)",
  ),
  field("cmd_type", 18, 1, "hex", "0x00=hold, 0x02=execute"),
  field(
    "cmd_param",
    19,
    1,
    "hex",
    "Preset ID (0x20=top) or dim direction (0x03=raise, 0x02=lower)",
  ),
  field("crc", 22, 2, "hex"),
];

const PICO_EXTENDED = packetType(
  0xe4,
  24,
  "BUTTON",
  "Pico extended command: release with level/preset/dim (format 0x0E)",
  "big",
  picoExtendedFields,
  { isVirtual: true, ecosystems: ["CASETA", "RA3", "VIVE", "HOMEWORKS"] },
);

// ============================================================================
// SEQUENCES
// ============================================================================

const sequences: StringLookup<Sequence> = {
  button_press: {
    name: "button_press",
    description: "Standard 5-button Pico press",
    steps: [
      { packetType: "BTN_SHORT_A", count: 3, intervalMs: 70 },
      { packetType: "BTN_LONG_A", count: 1, intervalMs: 0 },
    ],
  },
  button_release: {
    name: "button_release",
    description: "Button release (sent after press)",
    steps: [
      { packetType: "BTN_SHORT_B", count: 3, intervalMs: 70 },
      { packetType: "BTN_LONG_B", count: 1, intervalMs: 0 },
    ],
  },
  button_hold: {
    name: "button_hold",
    description: "Dimming hold (raise/lower)",
    steps: [{ packetType: "BTN_SHORT_A", count: null, intervalMs: 65 }],
  },
  set_level: {
    name: "set_level",
    description: "Set dimmer level",
    steps: [{ packetType: "SET_LEVEL", count: 20, intervalMs: 60 }],
  },
  pairing_beacon: {
    name: "pairing_beacon",
    description: "Pairing beacon broadcast",
    steps: [{ packetType: "BEACON_91", count: null, intervalMs: 65 }],
  },
  pico_pairing: {
    name: "pico_pairing",
    description: "Pico pairing announcement",
    steps: [{ packetType: "PAIR_B9", count: 15, intervalMs: 75 }],
  },
  unpair: {
    name: "unpair",
    description: "Unpair device from bridge",
    steps: [{ packetType: "UNPAIR", count: 20, intervalMs: 60 }],
  },
  sensor_reading: {
    name: "sensor_reading",
    description:
      "Daylight sensor light level burst (cycles type byte each burst)",
    steps: [{ packetType: "SENSOR_LEVEL", count: 12, intervalMs: 75 }],
  },
};

// ============================================================================
// PAIRING PRESETS
// ============================================================================

const pairingPresets: StringLookup<PairingPreset> = {
  "5btn": {
    description: "5-button Pico (ON/FAV/OFF/RAISE/LOWER)",
    packet: "PAIR_B9",
    btnScheme: 0x04,
    bytes: { 30: 0x03, 31: 0x00, 37: 0x02, 38: 0x06 },
  },
  "2btn": {
    description: "2-button Pico (ON/OFF)",
    packet: "PAIR_B9",
    btnScheme: 0x04,
    bytes: { 30: 0x03, 31: 0x08, 37: 0x01, 38: 0x01 },
  },
  "2btn-home": {
    description: "2-button Pico (HOME/AWAY)",
    packet: "PAIR_BB",
    btnScheme: 0x04,
    bytes: { 30: 0x03, 31: 0x00, 37: 0x02, 38: 0x23 },
  },
  "4btn-rl": {
    description: "4-button raise/lower Pico (ON/RAISE/LOWER/OFF)",
    packet: "PAIR_B9",
    btnScheme: 0x0b,
    bytes: { 30: 0x02, 31: 0x00, 37: 0x02, 38: 0x21 },
  },
  "4btn-cooking": {
    description: "4-button scene Pico (BRIGHT/COOKING/DINING/OFF)",
    packet: "PAIR_B9",
    btnScheme: 0x0b,
    bytes: { 30: 0x04, 31: 0x00, 37: 0x02, 38: 0x25 },
  },
  "4btn-movie": {
    description: "4-button scene Pico (BRIGHT/ENTERTAIN/MOVIE/OFF)",
    packet: "PAIR_B9",
    btnScheme: 0x0b,
    bytes: { 30: 0x04, 31: 0x00, 37: 0x02, 38: 0x26 },
  },
  "4btn-relax": {
    description:
      "4-button scene Pico (BRIGHT/ENTERTAIN/RELAX/OFF) - bridge-only",
    packet: "PAIR_B8",
    btnScheme: 0x0b,
    bytes: { 30: 0x04, 31: 0x00, 37: 0x02, 38: 0x27 },
  },
  "4btn-scene-custom": {
    description: "4-button scene Pico (custom engraved)",
    packet: "PAIR_B9",
    btnScheme: 0x0b,
    bytes: { 30: 0x04, 31: 0x00, 37: 0x02, 38: 0x28 },
  },
};

// ============================================================================
// DEVICE FINGERPRINTS — byte-pattern matching for device identification
//
// Scored matching: each fingerprint specifies byte offset → expected value.
// The matcher scores all candidates and picks the most specific match.
// Class-level fallbacks (just byte 28) ensure every device gets a broad label.
//
// Key bytes in pairing packets:
//   7  = format byte         28 = device_class (0x04=DIMMER, 0x05=SWITCH, etc.)
//   10 = component type      20 = device_type (in B0 packets)
//   30 = button group type   38 = engraving discriminator (picos)
// ============================================================================

const deviceFingerprints: StringLookup<DeviceFingerprint> = {
  // --- PICOS (B8/B9/BA/BB) ---
  // Byte patterns from validated pairingPresets (real captures).
  // Key discriminators: byte 30 (button group), byte 38 (engraving).
  // Byte 28 (device_class) is NOT reliable in pico self-broadcasts.
  "pico-5btn": {
    name: "5-btn Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x03, 37: 0x02, 38: 0x06 },
    models: ["PJ2-5B"],
  },
  "pico-2btn": {
    name: "2-btn Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x03, 37: 0x01, 38: 0x01 },
    models: ["PJ2-2B"],
  },
  "pico-2btn-home": {
    name: "2-btn home/away Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x03, 37: 0x02, 38: 0x23 },
  },
  "pico-4btn-rl": {
    name: "4-btn raise/lower Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x02, 37: 0x02, 38: 0x21 },
    models: ["PJ2-4B-XXX-L01"],
  },
  "pico-4btn-cooking": {
    name: "4-btn cooking Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x04, 37: 0x02, 38: 0x25 },
    models: ["PJ2-4B-XXX-L21"],
  },
  "pico-4btn-movie": {
    name: "4-btn movie Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x04, 37: 0x02, 38: 0x26 },
    models: ["PJ2-4B-XXX-L21"],
  },
  "pico-4btn-relax": {
    name: "4-btn relax Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x04, 37: 0x02, 38: 0x27 },
    models: ["PJ2-4B-XXX-L21"],
  },
  "pico-4btn-custom": {
    name: "4-btn custom Pico",
    category: "pico",
    packetTypes: ["PAIR_B8", "PAIR_B9", "PAIR_BA", "PAIR_BB"],
    bytes: { 30: 0x04, 37: 0x02, 38: 0x28 },
    models: ["PJ2-4B-XXX-L21"],
  },

  // --- DIMMERS / SWITCHES / FANS (B0) ---
  "dimmer-b0": {
    name: "Wall Dimmer",
    category: "dimmer",
    packetTypes: ["PAIR_B0"],
    bytes: { 20: 0x04 },
    models: ["RRD-6D", "RRD-10D"],
  },
  "switch-b0": {
    name: "Wall Switch",
    category: "switch",
    packetTypes: ["PAIR_B0"],
    bytes: { 20: 0x05 },
    models: ["RRD-8S"],
  },
  "fan-b0": {
    name: "Fan Controller",
    category: "fan",
    packetTypes: ["PAIR_B0"],
    bytes: { 20: 0x06 },
    models: ["RRD-2ANF"],
  },

  // --- SENSORS (BA) ---
  "sensor-daylight": {
    name: "Daylight Sensor",
    category: "sensor",
    packetTypes: ["PAIR_BA"],
    bytes: { 7: 0x17, 28: 0x0d },
    models: ["LRF-DCRB"],
  },
  "sensor-occupancy": {
    name: "Occupancy Sensor",
    category: "sensor",
    packetTypes: ["PAIR_BA"],
    bytes: { 28: 0x0d },
    models: ["LRF2-XX"],
  },
};

// ============================================================================
// SHORT DEVICE ACKS (5 bytes, type < 0x40)
// ============================================================================
//
// Lutron's own length rule makes every type byte below 0x40 a 5-byte frame
// (docs/protocols/cca/rx-dispatch.md §7). Bytes 3 and 4 repeat bytes 1 and 2
// XORed with a key that depends only on the type byte: the link CRC-16
// (poly 0xCA0F) of that one byte. Measured over 7,020 short frames from local
// captures — every type held a single key pair. Families rotate their low
// bits the way 81/82/83 do:
//   05-07  answer state reports (fmt 0x08) and SET_LEVEL (fmt 0x0E);
//          after SET_LEVEL, `status` is the commanded level rounded to its
//          high byte (describeShortAck in protocol-ui.ts)
//   09-0B  answer fmt 0x0D and DEVICE_CTRL; 0B is also the OTA ACK stream
//   15-17  answer the broadcast poll (fmt 0x0A, `09 06`): `status` is the
//          device's current level; slot and type index the processor's
//          status table, not the runtime link

/** type byte → [byte1 ^ byte3, byte2 ^ byte4]. */
export const ShortAckKeys: NumberLookup<readonly [number, number]> = {
  0x05: [0x76, 0x2d],
  0x06: [0xe2, 0x33],
  0x07: [0x28, 0x3c],
  0x09: [0x78, 0x44],
  0x0a: [0xec, 0x5a],
  0x0b: [0x26, 0x55],
  0x15: [0xd8, 0xb4],
  0x16: [0x4c, 0xaa],
  0x17: [0x86, 0xa5],
};

/** True when a short-ACK type's check bytes hold. False for other types. */
export function isValidShortAck(data: Uint8Array | number[]): boolean {
  const key = ShortAckKeys[data[0]];
  return (
    key !== undefined &&
    data.length >= 5 &&
    (data[1] ^ data[3]) === key[0] &&
    (data[2] ^ data[4]) === key[1]
  );
}

const shortAckFields: FieldDef[] = [
  field("type", 0, 1, "hex"),
  field(
    "sequence",
    1,
    1,
    "decimal",
    "Slot the ACK was sent in, on the commander's sequence timebase",
  ),
  field(
    "status",
    2,
    1,
    "hex",
    "Meaning depends on the frame it answers: level after SET_LEVEL, link address after fmt 0x0D",
  ),
  field("check", 3, 2, "hex", "Bytes 1-2 XOR the per-type key"),
];

const shortAckTypes: Record<string, PacketTypeDef> = Object.fromEntries(
  Object.keys(ShortAckKeys).map((t) => {
    const value = Number(t);
    const name = `ACK_${value.toString(16).toUpperCase().padStart(2, "0")}`;
    return [
      name,
      packetType(
        value,
        5,
        "ACK",
        `Device short ACK (type ${name.slice(4)}, no CRC)`,
        "big",
        shortAckFields,
        { ecosystems: ["CASETA", "RA3", "HOMEWORKS"] },
      ),
    ];
  }),
);

// ============================================================================
// PROTOCOL DEFINITION
// ============================================================================

export const CCA: CCAProtocolDef = {
  enums: {
    button: buttonEnum,
    action: actionEnum,
    category: categoryEnum,
    device_class: deviceClassEnum,
  },
  constantGroups: {
    qsFormat,
    qsAddr,
    qsClass,
    qsType,
    qsComp,
    qsProto,
    qsPico,
    qsLevelMax,
    qsLevelMax8,
    qsState,
    qsPreset,
    qsPadding,
    qsSensor,
    deviceClass32,
    runtimePropertyType,
    buttonEventBitmap,
    linkNodeType,
    rf: rfGroup,
    crc: crcGroup,
    framing: framingGroup,
    timing: timingGroup,
    sequence: sequenceGroup,
    lengths: lengthsGroup,
  },
  packetTypes: {
    BTN_SHORT_A,
    BTN_LONG_A,
    BTN_SHORT_B,
    BTN_LONG_B,
    STATE_RPT_81,
    STATE_RPT_82,
    STATE_RPT_83,
    STATE_80,
    SEGMENT_85,
    SEGMENT_86,
    SEGMENT_87,
    CONFIG_A1,
    SET_LEVEL,
    CONFIG_A3,
    SEGMENT_A5,
    SEGMENT_A6,
    SEGMENT_A7,
    CONFIG_A9,
    CONFIG_AA,
    CONFIG_AB,
    BEACON_91,
    BEACON_92,
    BEACON_93,
    PAIR_B0,
    PAIR_B1,
    PAIR_B2,
    PAIR_B3,
    PAIR_B8,
    PAIR_B9,
    PAIR_BA,
    PAIR_BB,
    PAIR_RESP_C0,
    HS_C1,
    HS_C5,
    HS_C2,
    HS_C7,
    HS_C8,
    HS_CD,
    HS_CE,
    HS_D3,
    HS_D4,
    HS_D9,
    HS_DA,
    HS_DF,
    HS_E0,
    UNPAIR,
    UNPAIR_PREP,
    LED_CONFIG,
    ZONE_BIND,
    DIM_CONFIG,
    FUNC_MAP,
    TRIM_CONFIG,
    SCENE_CONFIG,
    FADE_CONFIG,
    ZONE_ASSIGN,
    SENSOR_LEVEL,
    SENSOR_EVENT,
    SENSOR_EXTENDED,
    SENSOR_TEST,
    SENSOR_VACANT,
    PICO_RESET,
    DEVICE_CTRL,
    DIM_STEP,
    DIM_STOP,
    PICO_HOLD,
    PICO_EXTENDED,
    OTA_DATA,
    ...shortAckTypes,
  },
  sequences,
  pairingPresets,
  deviceFingerprints,
};

// ============================================================================
// DIRECT TS EXPORTS (same API as old generated protocol.ts)
// ============================================================================

/** Button code values */
// SAFETY: fromEntries preserves the exact keys of buttonEnum.values and maps every entry to its numeric value.
export const Button = Object.fromEntries(
  Object.entries(buttonEnum.values).map(([k, v]) => [k, v.value]),
) as { readonly [K in keyof typeof buttonEnum.values]: number };

export type Button = (typeof Button)[keyof typeof Button];

/** Button name lookup by value */
export const ButtonNames: Record<number, string> = Object.fromEntries(
  Object.entries(buttonEnum.values).map(([k, v]) => [v.value, k]),
);

/** Action code values */
// SAFETY: fromEntries preserves the exact keys of actionEnum.values and maps every entry to its numeric value.
export const Action = Object.fromEntries(
  Object.entries(actionEnum.values).map(([k, v]) => [k, v.value]),
) as { readonly [K in keyof typeof actionEnum.values]: number };

export type Action = (typeof Action)[keyof typeof Action];

/** Action name lookup by value */
export const ActionNames: Record<number, string> = Object.fromEntries(
  Object.entries(actionEnum.values).map(([k, v]) => [v.value, k]),
);

/** Device class code values */
// SAFETY: fromEntries preserves the exact keys of deviceClassEnum.values and maps every entry to its numeric value.
export const DeviceClass = Object.fromEntries(
  Object.entries(deviceClassEnum.values).map(([k, v]) => [k, v.value]),
) as { readonly [K in keyof typeof deviceClassEnum.values]: number };

export type DeviceClass = (typeof DeviceClass)[keyof typeof DeviceClass];

/** Device class name lookup by value */
export const DeviceClassNames: Record<number, string> = Object.fromEntries(
  Object.entries(deviceClassEnum.values).map(([k, v]) => [v.value, k]),
);

/** Packet type code values */
// SAFETY: fromEntries preserves the exact packet-type keys and maps every entry to its numeric value.
export const PacketType = Object.fromEntries(
  Object.entries(CCA.packetTypes).map(([k, v]) => [k, v.value]),
) as { readonly [K in keyof typeof CCA.packetTypes]: number };

export type PacketType = (typeof PacketType)[keyof typeof PacketType];

/** Packet type info lookup by type byte */
export interface PacketTypeInfoEntry {
  name: string;
  length: number;
  category: string;
  description: string;
  usesBigEndianDeviceId: boolean;
  isVirtual: boolean;
  ecosystems: string[];
}

export const PacketTypeInfo: Record<number, PacketTypeInfoEntry> =
  Object.fromEntries(
    Object.entries(CCA.packetTypes).map(([k, v]) => [
      v.value,
      {
        name: k,
        length: v.length,
        category: v.category,
        description: v.description,
        usesBigEndianDeviceId: v.deviceIdEndian === "big",
        isVirtual: v.isVirtual ?? false,
        ecosystems: v.ecosystems ?? [],
      },
    ]),
  );

/** Field definitions by packet type name */
export const PacketFields: Record<string, FieldDef[]> = Object.fromEntries(
  Object.entries(CCA.packetTypes)
    .filter(([, v]) => v.fields.length > 0)
    .map(([k, v]) => [k, v.fields]),
);

/** RF constants */
export const RF = {
  FREQUENCY_HZ: 433602844,
  DEVIATION_HZ: 41200,
  BAUD_RATE: 62484.7,
  MODULATION: "2-FSK",
  ENCODING: "N81",
} as const;

/** CRC constants */
export const CRC = {
  POLYNOMIAL: 0xca0f,
  WIDTH: 16,
  INITIAL: 0,
  BYTE_ORDER: "big_endian",
} as const;

/** Framing constants */
export const FRAMING = {
  PREAMBLE_BITS: 32,
  PREAMBLE_PATTERN: 0xaaaaaaaa,
  SYNC_BYTE: 0xff,
  PREFIX: [0xfa, 0xde],
  TRAILING_BITS: 16,
} as const;

/** Timing constants (milliseconds) */
export const TIMING = {
  BUTTON_REPEAT_MS: 70,
  BEACON_INTERVAL_MS: 65,
  PAIRING_INTERVAL_MS: 75,
  LEVEL_REPORT_MS: 60,
  UNPAIR_INTERVAL_MS: 60,
  LED_CONFIG_INTERVAL_MS: 75,
} as const;

/** Sequence number behavior */
export const SEQUENCE = {
  INCREMENT: 6,
  WRAP: 0x48,
} as const;

/** Packet lengths */
export const LENGTHS = {
  STANDARD: 24,
  PAIRING: 53,
} as const;

/**
 * CCA Firmware OTA wire protocol.
 *
 * **On-air format (live-capture confirmed 2026-04-29):** OTA traffic rides on
 * the runtime CCA channel (433.602844 MHz) with N81 framing — same modem mode
 * as runtime CCA, same CRC poly. The static-RE'd raw-bit `[55 55 55][FF][FA DE]
 * [LEN][OP][BODY][CRC]` framing in `lib/cca-ota-codec.ts` describes the
 * **host↔coproc IPC layer**, NOT what goes over the air. The bridge's coproc
 * wraps each IPC command in runtime-CCA-shaped packets before TX.
 *
 * Two concurrent layers:
 *   - Runtime-CCA-shaped packets (this is what the SDR sees on RF)
 *   - HDLC-framed IPC messages (host CPU ↔ coproc UART, never on RF)
 *
 * See docs/protocols/cca/index.md §9 for the full breakdown and
 * docs/protocols/cca/ota.md for the smoking-gun match.
 */
export const OTA = {
  /** CC1101 modem config (live-capture confirmed). Identical to runtime CCA
   * for the RF-side OTA traffic — it IS runtime CCA, just carrying OTA-specific
   * packet types (0x91/0x92 short, 0xB1/B2/B3 long) and sub-opcodes (06 nn). */
  MODEM: {
    PKTCTRL0: 0x32, // async serial mode (also runtime CCA)
    MDMCFG2: 0x10, // GFSK, no chip-side sync
    MDMCFG3: 0x3b, // ~62.5 kbps (NOT 30.49 as static-RE register decode claimed)
    MDMCFG4: 0x9c,
    DEVIATN: 0x44, // ~38 kHz
  },
  /** Single channel — confirmed via spectrogram. The 35-row table at
   * Phoenix BN 0x08018e30 is something else (calibration LUT, retry list,
   * or unrelated). */
  CHANNEL_MHZ: 433.602844,
  /** TransferData chunk size (bytes carried per long packet, byte 19). */
  CHUNK_SIZE: 31,
  /** Page size for chunk address space — addrLo wraps every 64 KB. */
  PAGE_SIZE: 0x10000,
} as const;

/**
 * On-air sub-opcodes (bytes 14-15 of the body, format `06 nn`).
 *
 * These appear inside both short control packets (`0x91`/`0x92`) and long
 * chunk packets (`0xB1`/`0xB2`/`0xB3`). Live-capture confirmed.
 */
export const OTAOnAirSubOpcode = {
  /** BeginTransfer — open OTA session, declare chunk size. Carrier `0x92`.
   *  Payload: `02 20 00 00 00 1F` (last byte = chunk size 31; leading 5
   *  bytes' meaning still open — needs Phoenix coproc RE at IPC `0x2A`). */
  BEGIN_TRANSFER: 0x00,
  /** ChangeAddressOffset — advance to next 64 KB page. Carrier `0x91`.
   *  Payload bytes 16-19 = `(prev_page, new_page)` as two 16-bit BE. */
  CHANGE_ADDRESS_OFFSET: 0x01,
  /** TransferData — carries one 31-byte PFF/LDF chunk verbatim. Carrier
   *  `0xB1`/`0xB2`/`0xB3` (TDMA cycle; `0xB1` rare or absent in observed OTA). */
  TRANSFER_DATA: 0x02,
  /** Device-poll / pre-flight broadcast (multi-purpose probe with no
   *  payload — body is 6 bytes of `cc` filler). Carrier varies:
   *    - `0x81`/`0x83` broadcast (DeviceClass at body bytes 9-12)
   *    - `0x82` beacon-tail variant
   *    - `0x91`/`0x92` unicast (device serial at body bytes 9-12) */
  POLL: 0x03,
} as const;

export type OTAOnAirSubOpcode =
  (typeof OTAOnAirSubOpcode)[keyof typeof OTAOnAirSubOpcode];

/** Lookup by value. */
export const OTAOnAirSubOpcodeNames: Record<number, string> =
  Object.fromEntries(Object.entries(OTAOnAirSubOpcode).map(([k, v]) => [v, k]));

/**
 * Device-side ACK status codes (from the `format` byte of XOR-encoded `0x0B`
 * dimmer-ACK packets — see runtime-CCA section, decoder rule in
 * `firmware/src/cca/cca_decoder.h:309 try_parse_dimmer_ack`).
 *
 * The device emits one ACK every 25 ms throughout an OTA. The `format` byte
 * is the device's state code:
 */
export const OTADeviceAckState = {
  /** Steady-state TransferData — "in-progress, idle" (89.7% of OTA). */
  IN_PROGRESS: 0x2e,
  /** Pre-first-chunk — "ready / handshake". */
  READY: 0xc1,
  /** Around page-wrap announcer — "advancing page". */
  ADVANCING_PAGE: 0xc2,
  /** Post-last-chunk — "committing / done; about to reboot". */
  COMMITTING: 0xec,
} as const;

export type OTADeviceAckState =
  (typeof OTADeviceAckState)[keyof typeof OTADeviceAckState];

/**
 * Coproc-IPC opcodes (host CPU ↔ CCA coproc UART, NOT on-air).
 *
 * These are the values the bridge's lutron-core sends to its coproc's HDLC
 * dispatcher, and the values the coproc handler tables key on internally.
 * The coproc translates these into the runtime-CCA-shaped on-air packets
 * with `OTAOnAirSubOpcode` body bytes — see docs/protocols/cca/index.md §9.4 for
 * the IPC↔on-air mapping.
 */
export const OTACoprocIPCOpcode = {
  BEGIN_TRANSFER: 0x2a,
  /** Multi-purpose: ChangeAddressOffset / EndTransfer / ResetDevice (HDLC
   *  cmd ID discriminates). NOTE: live capture shows EndTransfer and
   *  ResetDevice are NOT emitted on-air — the bridge stops sending and the
   *  device commits autonomously. So only ChangeAddressOffset has an
   *  on-air representation (`06 01`). */
  CONTROL: 0x32,
  GET_DEVICE_FW_REVISIONS: 0x33,
  CANCEL_DEVICE_FW_UPLOAD: 0x34,
  BROADCAST: 0x35,
  CODE_REVISION: 0x36,
  CLEAR_ERROR: 0x3a,
  ACK_NOTIFY: 0x3c,
  TRANSFER_DATA: 0x41,
  QUERY_DEVICE: 0x58,
} as const;

export type OTACoprocIPCOpcode =
  (typeof OTACoprocIPCOpcode)[keyof typeof OTACoprocIPCOpcode];

/** Lookup by value. */
export const OTACoprocIPCOpcodeNames: Record<number, string> =
  Object.fromEntries(
    Object.entries(OTACoprocIPCOpcode).map(([k, v]) => [v, k]),
  );

// Backwards-compat aliases (old names used in lib/cca-ota-codec.ts comments
// and any external tooling). These are coproc-IPC opcodes, not on-air.
export const OTAOpcode = OTACoprocIPCOpcode;
export type OTAOpcode = OTACoprocIPCOpcode;
export const OTAOpcodeNames = OTACoprocIPCOpcodeNames;

/**
 * HDLC command IDs that lutron-core sends to the CCA coproc, mapped to the
 * IPC opcode the coproc dispatches on. Three HDLC IDs collapse onto IPC
 * opcode `CONTROL` (0x32).
 */
export const OTAHdlcCmd = {
  QUERY_DEVICE: 0x111,
  BEGIN_TRANSFER: 0x113,
  TRANSFER_DATA: 0x115,
  CHANGE_ADDRESS_OFFSET: 0x119,
  END_TRANSFER: 0x11b,
  RESET_DEVICE: 0x11d,
  CODE_REVISION: 0x11f,
  CLEAR_ERROR: 0x121,
  GET_DEVICE_FW_REVISIONS: 0x125,
  CANCEL_DEVICE_FW_UPLOAD: 0x127,
  BROADCAST: 0x129,
  ACK_NOTIFY: 0x12b,
} as const;

/** Transmission sequences */
export const Sequences = CCA.sequences;

/** Sequence step / sequence types (re-exported from dsl) */
export type { FieldDef, FieldFormat, Sequence, SequenceStep } from "./dsl";

// ============================================================================
// HELPERS (same API as old generated protocol.ts)
// ============================================================================

/** Get expected packet length from type code */
export function getPacketLength(typeCode: number): number {
  return PacketTypeInfo[typeCode]?.length ?? 0;
}

/** Check if packet type is a button packet */
export function isButtonPacket(typeCode: number): boolean {
  return PacketTypeInfo[typeCode]?.category === "BUTTON";
}

/** Check if packet type belongs to a category */
export function isPacketCategory(typeCode: number, category: string): boolean {
  return PacketTypeInfo[typeCode]?.category === category;
}

/** Calculate next sequence number */
export function nextSequence(seq: number): number {
  return (seq + SEQUENCE.INCREMENT) % SEQUENCE.WRAP;
}

// ============================================================================
// QS DEVICE CLASS TYPES (from Designer SQLMODELINFO.MDF → LSTQSDEVICECLASSTYPE)
//
// The QSDEVICECLASSTYPEID is a 4-byte structured value exposed by LEAP as
// DeviceClass.HexadecimalEncoding and stored in Designer's TBLCONTROLSTATIONDEVICEINFO.
// Structure: [category][subtype][variant][version]
//
// Category byte → CCA device class mapping:
//   0x01 → 0x0B (KEYPAD)     0x03 → 0x0A (SHADE)
//   0x04 → 0x04/05/06 (output: DIMMER/SWITCH/FAN by subtype)
//   0x06 → 0x0D (SENSOR)     0x08 → processor (no CCA class)
//
// Only CCA-link devices are included (link types RadioRA 2 / HW Quantum).
// Sunnata/Darter devices (HRST/RRST/ARST) are CCX only — NOT in this table.
// ============================================================================

export interface QSDeviceClassEntry {
  /** QSDEVICECLASSTYPEID from Designer DB / LEAP HexadecimalEncoding */
  id: number;
  /** Human-readable name from Designer */
  name: string;
  /** CCA device class byte (byte 28 in pairing), null if not applicable */
  ccaClass: number | null;
  /** Device category for grouping */
  category:
    | "dimmer"
    | "switch"
    | "fan"
    | "shade"
    | "keypad"
    | "sensor"
    | "repeater"
    | "module"
    | "processor"
    | "other";
  /** Example model numbers (representative, not exhaustive) */
  models: string[];
}

/**
 * QS Device Class Type lookup table.
 * Keyed by QSDEVICECLASSTYPEID (matches LEAP DeviceClass.HexadecimalEncoding as decimal).
 *
 * Source: Designer DB SQLMODELINFO.MDF, validated against LEAP API + CCA packet captures.
 */
export const QSDeviceClassTypes: NumberLookup<QSDeviceClassEntry> = {
  // --- DIMMERS (CCA 0x04) ---
  0x04010101: {
    id: 0x04010101,
    name: "RadioRA 2 Wall Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRD-6D", "RRD-10D", "RRD-6ND", "RRD-10ND"],
  },
  0x04020101: {
    id: 0x04020101,
    name: "RadioRA 2 Wall ELV Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRD-6NE"],
  },
  0x040c0101: {
    id: 0x040c0101,
    name: "RadioRA 2 Table Top Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRD-3LD"],
  },
  0x040f0101: {
    id: 0x040f0101,
    name: "RadioRA 2 Fluorescent Wall Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRD-F6AN-DV"],
  },
  0x04140101: {
    id: 0x04140101,
    name: "RadioRA 2 Plug-In Cord Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RR-3PD-1"],
  },
  0x041f0101: {
    id: 0x041f0101,
    name: "HWQS 2Wire Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRA-6D", "HQRD-6D"],
  },
  0x04220101: {
    id: 0x04220101,
    name: "HWQS Tabletop Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQR-3LD"],
  },
  0x04230101: {
    id: 0x04230101,
    name: "HWQS Fluorescent Wall Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRA-F6AN-DV"],
  },
  0x04240101: {
    id: 0x04240101,
    name: "HWQS PID Triac",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQR-3PD-1"],
  },
  0x04260101: {
    id: 0x04260101,
    name: "HWQS Neutral Optional Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRA-6NE", "HQRD-6NE"],
  },
  0x042a0101: {
    id: 0x042a0101,
    name: "RadioRA 2 Wall Phase Adaptive Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRD-6NA"],
  },
  0x042c0101: {
    id: 0x042c0101,
    name: "HWQS Wall Phase Adaptive Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRA-6NA", "HQRD-6NA"],
  },
  0x042d0101: {
    id: 0x042d0101,
    name: "Wired Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: [],
  },
  0x042e0101: {
    id: 0x042e0101,
    name: "Wired ELV Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: [],
  },
  0x04350101: {
    id: 0x04350101,
    name: "CL Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRD-6CL"],
  },
  0x04360101: {
    id: 0x04360101,
    name: "Maestro CL Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRA-6CL", "HQRD-6CL"],
  },
  0x04390101: {
    id: 0x04390101,
    name: "RadioRA2 GrafikT Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRT-G25LW"],
  },
  0x043a0101: {
    id: 0x043a0101,
    name: "HWQS GrafikT Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRT-G25LW"],
  },
  // NOTE: DB has 0x043D0101 for both this and HWQS GrafikT Switch — likely DB error.
  // Keeping the dimmer entry here; switch entry below is commented out.
  0x043d0101: {
    id: 0x043d0101,
    name: "RA2 Grafik T ELV Dimmer / HWQS GrafikT Switch",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRT-G5NEW", "HQRT-G5ANSW"],
  },
  0x043e0101: {
    id: 0x043e0101,
    name: "Grafik T ELV Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRT-G5NEW"],
  },
  0x044c0101: {
    id: 0x044c0101,
    name: "In Line Dimmer in RA3",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRK-R25NE-240"],
  },
  0x044d0101: {
    id: 0x044d0101,
    name: "In Line Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRK-R25NE-240"],
  },
  0x04520101: {
    id: 0x04520101,
    name: "RadioRA2 Viking Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRD-PRO"],
  },
  0x04530101: {
    id: 0x04530101,
    name: "HWQS Viking Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRA-PRO", "HQRD-PRO"],
  },
  0x04570101: {
    id: 0x04570101,
    name: "RA3 European Plug In Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RRK-P20-240F-XX"],
  },
  0x04580101: {
    id: 0x04580101,
    name: "HWQS European Plug-in Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["HQRK-P20-240G-XX"],
  },
  0x04630201: {
    id: 0x04630201,
    name: "Caseta Diva Smart Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["DVRF-6L"],
  },
  0x04690101: {
    id: 0x04690101,
    name: "RA3 InLineDimmer UK",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RR3K-R25NE-240"],
  },
  0x046d0101: {
    id: 0x046d0101,
    name: "RA3 European Plug In Lamp Dimmer",
    ccaClass: 0x04,
    category: "dimmer",
    models: ["RR3K-P20-240G-TXX"],
  },

  // --- SWITCHES (CCA 0x05) ---
  0x04050101: {
    id: 0x04050101,
    name: "RadioRA 2 Wall Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["RRD-8ANS"],
  },
  0x040e0101: {
    id: 0x040e0101,
    name: "RadioRA 2 2-Wire Wall Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["RRD-8S-DV"],
  },
  0x04150101: {
    id: 0x04150101,
    name: "RadioRA 2 Plug-In Cord Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["RR-15APS-1"],
  },
  0x04200101: {
    id: 0x04200101,
    name: "HWQS Neutral Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["HQRA-8ANS", "HQRD-8ANS"],
  },
  0x04210101: {
    id: 0x04210101,
    name: "HWQS 2Wire Wall Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["HQRA-8S-DV", "HQRD-8S-DV"],
  },
  0x04250101: {
    id: 0x04250101,
    name: "HWQS PID Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["HQR-15APS-1"],
  },
  0x042f0101: {
    id: 0x042f0101,
    name: "Wired Switch",
    ccaClass: 0x05,
    category: "switch",
    models: [],
  },
  0x043c0101: {
    id: 0x043c0101,
    name: "RadioRA2 GrafikT Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["RRT-G5ANSW"],
  },
  // 0x043d0101 duplicate — merged into RA2 Grafik T ELV Dimmer entry above
  0x044e0101: {
    id: 0x044e0101,
    name: "RA2 InLineSwitch UK",
    ccaClass: 0x05,
    category: "switch",
    models: ["RRK-R6ANS-240"],
  },
  0x044f0101: {
    id: 0x044f0101,
    name: "In Line Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["HQRK-R6ANS-240"],
  },
  0x046a0101: {
    id: 0x046a0101,
    name: "RA3 InLineSwitch UK",
    ccaClass: 0x05,
    category: "switch",
    models: ["RR3K-R6ANS-240"],
  },
  0x04610101: {
    id: 0x04610101,
    name: "Ra Outdoor Plugin Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["RR-15OUT"],
  },
  0x04620101: {
    id: 0x04620101,
    name: "HW Outdoor Plugin Switch",
    ccaClass: 0x05,
    category: "switch",
    models: ["HQR-15OUT"],
  },

  // --- FANS (CCA 0x06) ---
  0x04070101: {
    id: 0x04070101,
    name: "RadioRA 2 Fan Speed Control",
    ccaClass: 0x06,
    category: "fan",
    models: ["RRD-2ANF"],
  },
  0x04300101: {
    id: 0x04300101,
    name: "Wired Fan Speed Controller",
    ccaClass: 0x06,
    category: "fan",
    models: [],
  },
  0x04310101: {
    id: 0x04310101,
    name: "Fan Speed Controller",
    ccaClass: 0x06,
    category: "fan",
    models: [],
  },
  0x04670101: {
    id: 0x04670101,
    name: "Sunnata Fan Control",
    ccaClass: 0x06,
    category: "fan",
    models: [],
  },
  0x04680101: {
    id: 0x04680101,
    name: "Inline Fan Control",
    ccaClass: 0x06,
    category: "fan",
    models: ["HQRK-RNFSQ-240"],
  },
  0x046c0101: {
    id: 0x046c0101,
    name: "Inline Fan Control for RA3",
    ccaClass: 0x06,
    category: "fan",
    models: ["RR3K-RNFSQ-240"],
  },

  // --- SHADES (CCA 0x0A) ---
  0x03000002: {
    id: 0x03000002,
    name: "Triathlon Horizontal Sheer",
    ccaClass: 0x0a,
    category: "shade",
    models: [],
  },
  0x03020101: {
    id: 0x03020101,
    name: "QS Wireless Shade",
    ccaClass: 0x0a,
    category: "shade",
    models: ["QSYDQ-Sxxx"],
  },
  0x03030101: {
    id: 0x03030101,
    name: "QS Wireless Venetian Blind",
    ccaClass: 0x0a,
    category: "shade",
    models: ["QSYB4-SL30T10"],
  },
  0x03040101: {
    id: 0x03040101,
    name: "QS Wireless Cellular Shade",
    ccaClass: 0x0a,
    category: "shade",
    models: ["CSA-SYQ-XXX"],
  },
  0x03060101: {
    id: 0x03060101,
    name: "Battery Powered Roller Shade",
    ccaClass: 0x0a,
    category: "shade",
    models: ["QSFRQ-S2A13-XX"],
  },
  0x030a0101: {
    id: 0x030a0101,
    name: "RF Soft Sheer",
    ccaClass: 0x0a,
    category: "shade",
    models: ["QSYWQ-SxxAxx"],
  },
  0x030d0101: {
    id: 0x030d0101,
    name: "Triathlon Roman Shade",
    ccaClass: 0x0a,
    category: "shade",
    models: [],
  },

  // --- KEYPADS (CCA 0x0B) ---
  0x01070101: {
    id: 0x01070101,
    name: "PICO seeTouch Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["PJ2-4B-XXX-L01", "PJ2-3BRL-XXX-L01", "PJ2-2B-XXX-L01"],
  },
  0x01030101: {
    id: 0x01030101,
    name: "RadioRA 2 Wall Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["RRD-W6BRL", "RRD-W7B", "RRD-W3BRL"],
  },
  0x01040101: {
    id: 0x01040101,
    name: "RadioRA 2 Table Top Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["RR-T10RL", "RR-T15RL", "RR-T5RL"],
  },
  0x01060101: {
    id: 0x01060101,
    name: "RadioRA 2 Hybrid Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["RRD-H6BRL", "RRD-H5BRL", "RRD-HN6BRL"],
  },
  0x01100101: {
    id: 0x01100101,
    name: "HWQS Wall Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["HQRA-W6BRL", "HQRD-W7B"],
  },
  0x01110101: {
    id: 0x01110101,
    name: "HWQS Tabletop Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["HQR-T10CRL-XX", "HQR-T15CRL-XX"],
  },
  0x01120101: {
    id: 0x01120101,
    name: "HWQS Hybrid Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["HQRA-H6BRL", "HQRD-HN6BRL"],
  },
  0x01220101: {
    id: 0x01220101,
    name: "RA2 Grafik T Hybrid Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["RRT-GH6B"],
  },
  0x01230101: {
    id: 0x01230101,
    name: "HWQS Grafik T Hybrid Keypad",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["HQRT-GH6B"],
  },
  0x01250101: {
    id: 0x01250101,
    name: "Pico Firecrest",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["PJ2-P2B-XXX"],
  },
  0x01150001: {
    id: 0x01150001,
    name: "4 Shade Control",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["CS-YJ-4GC"],
  },
  0x1c010101: {
    id: 0x1c010101,
    name: "LinePoweredPico2B",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["PJL-2B-XXX-L01"],
  },
  0x1c020101: {
    id: 0x1c020101,
    name: "LinePoweredPico2BRL",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["PJL-2BRL-XXX-L01"],
  },
  0x1c030101: {
    id: 0x1c030101,
    name: "LinePoweredPico3BRL",
    ccaClass: 0x0b,
    category: "keypad",
    models: ["PJL-3BRL-XXX-L01"],
  },

  // --- SENSORS (CCA 0x0D) ---
  0x06110101: {
    id: 0x06110101,
    name: "Wireless Daylight Sensor",
    ccaClass: 0x0d,
    category: "sensor",
    models: ["LRF2-DCRB", "LRF3-DCRB", "LRF7-DCRB"],
  },
  0x06080101: {
    id: 0x06080101,
    name: "RadioRA 2 Occupancy Sensor",
    ccaClass: 0x0d,
    category: "sensor",
    models: ["LRF2-OCRB-P", "LRF2-VCRB-P", "LRF7-OKLB-P"],
  },
  0x0b030101: {
    id: 0x0b030101,
    name: "Wireless Temperature Sensor",
    ccaClass: 0x0d,
    category: "sensor",
    models: ["LRF2-TWRB"],
  },
  0x0b020101: {
    id: 0x0b020101,
    name: "seeTemp Keypad",
    ccaClass: 0x0d,
    category: "sensor",
    models: ["LRA-WST-F", "LRD-WST-F"],
  },
  0x0b040101: {
    id: 0x0b040101,
    name: "seeTemp Celsius",
    ccaClass: 0x0d,
    category: "sensor",
    models: ["LRA-WST-C", "LRD-WST-C"],
  },
  0x18020101: {
    id: 0x18020101,
    name: "WLCU / Occupancy Transmitter",
    ccaClass: 0x0d,
    category: "sensor",
    models: ["RMJS-OT-DV"],
  },

  // --- REPEATERS (no CCA device class — they own the link) ---
  0x05020101: {
    id: 0x05020101,
    name: "RadioRA 2 Auxiliary Repeater",
    ccaClass: null,
    category: "repeater",
    models: ["RR-AUX-REP"],
  },
  0x05030101: {
    id: 0x05030101,
    name: "Wireless Aux Repeater",
    ccaClass: null,
    category: "repeater",
    models: ["L-REPPRO-BL"],
  },

  // --- MODULES (RF CCO, 0-10V, power packs — CCA linked but no device class in pairing) ---
  0x16060101: {
    id: 0x16060101,
    name: "RF 0-10V Module",
    ccaClass: null,
    category: "module",
    models: ["LMJ-5T-DV-B"],
  },
  0x16070101: {
    id: 0x16070101,
    name: "RF CCO Module",
    ccaClass: null,
    category: "module",
    models: ["LMJ-CCO1-24-B"],
  },
  0x16020101: {
    id: 0x16020101,
    name: "Power Pack Relay Module 434",
    ccaClass: null,
    category: "module",
    models: ["LMJ-16R-DV-B"],
  },
  0x16030101: {
    id: 0x16030101,
    name: "Power Pack Relay Module 868",
    ccaClass: null,
    category: "module",
    models: ["LMK-16R-DV-B"],
  },
  0x16050101: {
    id: 0x16050101,
    name: "Power Pack Relay Module 434 Limited",
    ccaClass: null,
    category: "module",
    models: ["LMQ-16R-DV-B"],
  },
  0x06050101: {
    id: 0x06050101,
    name: "RadioRA 2 VCRX",
    ccaClass: null,
    category: "module",
    models: ["RR-VCRX"],
  },

  // --- GRAFIK Eye / Wallbox Power Modules ---
  0x02010101: {
    id: 0x02010101,
    name: "QS GRAFIK Eye",
    ccaClass: null,
    category: "other",
    models: ["QSGRJ-6P"],
  },
  0x02040101: {
    id: 0x02040101,
    name: "Wallbox Power Module",
    ccaClass: null,
    category: "other",
    models: ["LQRJ-WPM-6P"],
  },
  0x02050101: {
    id: 0x02050101,
    name: "Wallbox Power Module Eco",
    ccaClass: null,
    category: "other",
    models: ["QSGRK-WPM-6E"],
  },
  0x02060101: {
    id: 0x02060101,
    name: "Wallbox Power Module Dali",
    ccaClass: null,
    category: "other",
    models: ["LQRK-WPM-6D"],
  },

  // --- HVAC / Thermostat ---
  0x0b010101: {
    id: 0x0b010101,
    name: "HVAC Controller",
    ccaClass: null,
    category: "other",
    models: ["LR-HVAC-1"],
  },
  0x0b050101: {
    id: 0x0b050101,
    name: "Honeywell Thermostat",
    ccaClass: null,
    category: "other",
    models: ["LR-HWLV-HVAC"],
  },
};

/** Lookup QS Device Class by ID (supports both decimal and hex input) */
export function getQSDeviceClass(id: number): QSDeviceClassEntry | undefined {
  return QSDeviceClassTypes[id];
}

/**
 * Lookup QS Device Class by LEAP HexadecimalEncoding string.
 * Matches on first 2 bytes (category + subtype), ignoring variant/version differences.
 */
export function getQSDeviceClassByHex(
  hex: string,
): QSDeviceClassEntry | undefined {
  const id = parseInt(hex, 16);
  // Try exact match first
  if (QSDeviceClassTypes[id]) return QSDeviceClassTypes[id];
  // Fall back to matching first 2 bytes (category + subtype)
  const prefix = id & 0xffff0000;
  for (const entry of Object.values(QSDeviceClassTypes)) {
    if ((entry.id & 0xffff0000) === prefix) return entry;
  }
  return undefined;
}

/**
 * Get CCA device class byte from a QSDEVICECLASSTYPEID.
 * Uses the category byte (high byte) for fast lookup when no exact match exists.
 */
export function ccaClassFromQSDeviceClass(id: number): number | null {
  const entry = QSDeviceClassTypes[id];
  if (entry) return entry.ccaClass;
  // Fallback: derive from category byte
  const category = (id >> 24) & 0xff;
  switch (category) {
    case 0x01:
      return 0x0b; // keypad
    case 0x03:
      return 0x0a; // shade
    case 0x04:
      return null; // output — need subtype to distinguish dimmer/switch/fan
    case 0x06:
      return 0x0d; // sensor
    default:
      return null;
  }
}

/** RF frequency band bitmask values (from Designer RFFREQUENCY field) */
export const RF_BANDS = {
  AMERICAS_434: 1,
  EUROPE_868: 4,
  BAND_8: 8,
  BAND_16: 16,
  BAND_32: 32,
  BAND_128: 128,
} as const;
