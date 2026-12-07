# Wink Hub 1 Firmware

*Reverse-engineering notes on the Wink Hub 1 `lutron-core` binary and its CCA state-discovery mechanism.*

Reverse engineered from Wink Hub 1 (i.MX28, firmware 4.3.60), accessed via NAND voltage glitch.
Target binary: `lutron-core` (1.5MB, ARM, stripped but with C++ RTTI symbols).

The coprocessor link details below (framing, CRC, control byte, opcode tables, coproc
firmware) were added 2026-12-06 from a hub running a mainline kernel with the stock
`lutron-core` 00.06.00a000: live `strace` captures of the serial port, Ghidra headless
decompiles of `lutron-core` (RTTI classes recovered) and of the coprocessor firmware
extracted from the hub's `lutron-coproc-firmware-update-app`.

## Key Finding: CCA State Discovery Mechanism

### No per-device query
Confirmed 2026-03-26: CCA has no **per-device** over-the-air poll/query. Tested format 0x09
with class 0x40/types 0x64-0x66, class 0x03/type 0x02, and class 0x01/type 0x22 — no RF
response from any device. The `RuntimePropertyQuery` in `lutron-core` queries the
coprocessor's cached state (host→coproc HDLC), not devices over RF.

### Broadcast boot poll (format 0x0A → 0x0D response)
Confirmed 2026-03-27 via processor reboot capture (`captures/cca-sessions/proc-reboot_2026-03-27T03-13-22.csv`).

When the processor boots, it uses a **broadcast poll** to discover all device states:

**Phase 1 — Processor announces itself (format 0x0A, broadcast):**
```
80 xx A1 82 D7 00 21 0a 00 ff ff ff ff ff 09 06 00 00 cc cc cc cc
```
- Type 0x80, format 0x0A, broadcast FF FF FF FF FF
- Byte 14 = 0x09, byte 15 = QS_CLASS_LEGACY (0x06)
- Repeats in ~4 second cycles, ~10 packets per burst with rotating sequence

**Phase 2 — Processor walks all zones with handshake rounds:**
```
c1 20 82 d7 fe bf 00 be 7f 00 00 3d fe ...  (zone FEBF — link properties?)
c1 40 82 d7 01 00 ...                        (zone 0100)
c1 60 82 d7 00 00 ...                        (zone 0000)
c1 80 82 d7 00 00 ...                        (seq 0x80)
c1 a0 82 d7 00 00 ...                        (seq 0xA0)
c1 c0 82 d7 00 00 ...                        (seq 0xC0)
c1 e0 82 d7 00 00 ...                        (seq 0xE0)
```
Full C1→C7→CD→D3→D9→DF cycle for each zone. Seq byte at offset 1 increments by 0x20
across zone groups.

**Phase 3 — Devices respond with format 0x0D (state/capability dump):**
```
81 01 a1 82 d7 00 21 0d 00 ff ff ff ff ff 48 02 1a 05 03 07 ea cc
```
- Type 0x81, format 0x0D, broadcast FF FF FF FF FF
- Byte 14 = 0x48, byte 15 = 0x02, byte 16 = 0x1A
- Bytes 17-19 = 05 03 07 (possibly firmware version or capability flags?)
- Byte 20 = 0xEA
- Followed by DIM_STEP (format 0x0B) bursts

**Format 0x0D is NOT yet decoded** — needs field analysis. It appears to be a device
capability/state announcement in response to the processor's broadcast poll.

**Implication:** To poll device state, broadcast format 0x0A with QS_CLASS_LEGACY (0x06).
All paired devices should respond with format 0x0D dumps. This is the missing "query"
mechanism — it's broadcast-based, not unicast.

### TODO
- [ ] Decode format 0x0D response fields (byte 14-20 meaning)
- [ ] Implement broadcast poll in firmware (send format 0x0A, collect 0x0D responses)
- [ ] Test if format 0x0A alone triggers responses, or if handshake walk is required
- [ ] Check if zone FEBF handshake has special meaning (link properties?)

## Coprocessor Architecture

The host CPU (i.MX28) talks to the Lutron coprocessor (STM32L100RBT6 + CC110L, board refs
U14/U10, JTAG header JP7) over `/dev/ttySP2` (mainline: `ttyAPP2`), 115200 8N1 raw. The
coprocessor handles all CCA RF; the host sends binary commands and receives binary events.

Coprocessor identity as reported at startup: serial `0x0159368D`, device class `0x19010201`,
firmware 3.1.2, subnet channel `0x1A`, subnet address `0xFFFF` (unprogrammed hub).

### Link layer (HDLC-like, confirmed on live traffic)

Decoded from an `strace` of a `lutron-core` restart plus one Ping (20 frames, every one
checks out).

```
7E | addr | ctrl | payload ... | crc8 | 7E
```

- **Stuffing**: `7E` / `7D` inside a frame are sent as `7D, byte ^ 0x20`.
- **Check byte**: CRC-8, polynomial `0x07`, init `0x00`, no reflection, no final XOR
  (CRC-8/SMBUS), over `addr + ctrl + payload` before stuffing.
- **Address**: commands to the coprocessor carry `02`, commands to the host carry `01`.
  Acknowledgements carry the sender's own address (normal HDLC command/response addressing).
- **Control byte** is not laid out like textbook HDLC:
  - I-frame: `NS << 4 | 0x08 | NR` (NS = sender's sequence number, NR = next expected,
    both mod 8), e.g. host `08 19 2A 3B 4B`, coprocessor `09 1A 2B 3D`.
  - RR (receive ready): `0x88 | NR`.
  - Link setup: host sends `FC` (SABM role), coprocessor answers `CE` (UA role).
- Every I-frame is acknowledged with an RR; replies are separate I-frames.
- `lutron-core` RTTI also has an `HDLC_IIC` transport besides `HDLC_UART`; the Wink uses the UART.

Example (host Ping and the coprocessor's answer):

```
TX 7E 02 4B E2 03 26 7E        I-frame NS=4 NR=3, opcode 0xE203 (Ping)
RX 7E 02 8D 80 7E              RR NR=5
RX 7E 01 3D E2 04 00 79 7E     I-frame NS=3 NR=5, opcode 0xE204, Status 0
TX 7E 01 8C B8 7E              RR NR=4
```

### Application layer

Payload = 16-bit big-endian opcode + arguments. Requests that can fail are answered with
**failure = request + 1** and **success = request + 2**; simple requests get one reply at
**request + 1**. (Parity therefore varies: 0x0101 and 0x0514 are both failures.)

Startup sequence captured from `lutron-core`:

| Dir | Opcode + args | Meaning |
|---|---|---|
| → | `0000` | coprocessor info request |
| ← | `0001 19010201 0159368D 03 01 02 1A` | device class, serial, fw 3.1.2, then `0x1A` |
| → | `0002` | RF info request (reply `0003`) |
| → | `0004 1A FFFF 01 00` | set RF link properties: channel 0x1A, subnet 0xFFFF, repeater chain size 1, link address 0 (reply `0005`) |
| → | `0006 00` | probably the addressed-device list (`SEND_ADDRESSED_DEVICES_COMMAND`), 0 entries; no reply |
| → | `E203` | Ping |
| ← | `E204 00` | Ping response, Status 0 |

The `0004` and `0006` lengths match the SmartBridge dispatcher's length checks
([caseta-smartbridge.md](caseta-smartbridge.md): `0x0004` len 7, `0x0006` len `3*byte[2]+3`).

### lutron-core client API (JSON)

JSON is only spoken between `lutron-core-client` and `lutron-core` over the Unix socket
(`/tmp/lutron-core.sock`); it never reaches the coprocessor. Envelope:

```
lutron-core-client -s /tmp/lutron-core.sock -d '{"cmd":"Ping","args":{}}' -o '{"cmd":"PingResponse"}' -t 5
→ {"cmd":"PingResponse","args":{"Status":0}}
```

Example command:
```
{"cmd": "GoToLevel", "args": {"ObjectId": ..., "ObjectType": ..., "Level": ..., "Fade": ..., "Delay": ...}}
```

Wink's factory test (`mfgtests/sdk/tools/lutron-coproc-init.sh`) also sends
`SetFunctionTestsComplete`, described there as enabling RF.

Registered command parsers:
| Command | Args | Notes |
|---------|------|-------|
| GoToLevel | ObjectId (u32), ObjectType (u32), Level (u16), Fade (u16), Delay (u16) | Full zone control |
| PresetActivate | PresetID (u32) | Scene activation, const 0x2B passed internally |
| Raise | ObjectId (u32), ObjectType (u32) | Start raise |
| Lower | ObjectId (u32), ObjectType (u32) | Start lower |
| RaiseLowerStop | ObjectId (u32), ObjectType (u32) | Stop dimming |
| RuntimePropertyQuery | Params: [[ObjectId, ComponentNum], ...] | Batch poll device state |

### Coproc→Host Direction
Binary messages with 16-bit command IDs at offset 0-1 (big-endian).

#### REPORT_EVENT (0x500)
Captured 2026-12-06 from a 4-button Pico (class `0x01070221`, buttons on / raise / lower /
off on components 8 / 9 / 10 / 11) through a pty relay between `lutron-core` and the coproc
UART. Every press and every release is one report:

```
Offset  Size  Field
0-1     2     Command ID (0x0500)
2       1     Sequence (cycles 0x81-0x84)
3-6     4     Serial Number (big-endian)
7-8     2     Component Number (big-endian)
9       1     Action (0 = press, 1 = release)
10      1     Payload length
11+     var   Payload (empty for Pico buttons)
```

```
05 00 81 SS SS SS SS 00 08 00 00   on pressed
05 00 82 SS SS SS SS 00 08 01 00   on released
```

A held button is a press and, later, a release. An earlier static-RE reading of this
message (link address at 2, event type at 7-8, component at 9) did not match the capture.

`lutron-core` does not forward these to its JSON clients: its only client output is
replies and `RuntimePropertyUpdate`. For a component missing from its DB it logs
"Could not find a component record".

The coproc follows each report with the programmed action:

| Frame | When |
|---|---|
| `0501 seq serial 0020 0000` | on released (preset 0x20) |
| `0501 seq serial 0021 0000` | off released (preset 0x21) |
| `050D seq serial` | raise pressed |
| `0510 seq serial` | lower pressed |
| `0513 seq serial ...` | raise/lower released (stop); trailing bytes not decoded |

#### REPORT_PROPERTY_UPDATE (0x521)
```
Offset  Size  Field
0-1     2     Command ID (0x0521)
2-5     4     Object ID (big-endian)
6-7     2     Level value (big-endian, uint16, 0x0000-0xFEFF)
8       1     Property Type (1=Level, 43=Tilt)
9-12    4     Device Serial (big-endian)
```

#### Coproc → host opcodes

Each `*_CMD_PROCESSOR` constructor in `lutron-core` registers its opcode in a map
(inline constant or literal-pool word); names are the RTTI class names.

| Opcode | Class / meaning |
|---|---|
| `0x0001` | coproc info response |
| `0x0003` | RF info response |
| `0x0005` | addressed-devices response |
| `0x0101` / `0x0102` | enter link addressing: failure / success |
| `0x0104` | link addressing exited |
| `0x0105` | addressing: device identify |
| `0x0107` / `0x0108` | assign device address: failure / success |
| `0x010A` / `0x010B` | unaddress device: failure / success |
| `0x0115` / `0x0116` | partial OOB device: failure / success |
| `0x0118` | report device OOB |
| `0x0201` / `0x0202` | transfer preset: failure / success |
| `0x0204` / `0x0205` | delete preset: failure / success |
| `0x0300` | transfer component record (coproc-initiated) |
| `0x0301` / `0x0302` | transfer component record: failure / success |
| `0x0304` / `0x0305` | extract component record: failure / success |
| `0x0307` / `0x0308` | sync runtime databases: failure / success |
| `0x0311` / `0x0312` | affiliate command source with destination: failure / success |
| `0x0500` | report event |
| `0x0501` | preset activate (incoming) |
| `0x050D` / `0x0510` / `0x0513` | raise / lower / raise-lower stop (incoming) |
| `0x0514` / `0x0515` | assignment command: failure / success |
| `0x0521` | report property update |
| `0x0523` / `0x0524` | system status query: failure / success |
| `0x0525` | report RF property update |
| `0xE204` | ping response |
| `0xE206` | set-function-tests-complete response |

Also registered with small values: `0x0004` (AD status: device exists with conflict),
`0x000A` (device identified, generic) and `0x002B` (preset processor). These look like
status or sub-type codes inside a message rather than link opcodes.

#### Host → coproc opcodes (coproc firmware 3.1.2 dispatcher)

From the dispatcher in the extracted 3.1.2 firmware (Ghidra decompile, around `0x0800E0BE`):

- Startup: `0x0000 0x0002 0x0004 0x0006`
- `0x0100 0x0103 0x0106 0x0109 0x010C 0x010D 0x0110 0x0111 0x0114 0x0117`
- `0x0200 0x0203`
- `0x0300 0x0303 0x0306 0x0309 0x030D 0x0310`
- `0x0400 0x0404`
- `0x0501 0x0504 0x0507 0x050A 0x050D 0x0510 0x0513 0x0516 0x0519 0x051C 0x0522 0x0526`
- `0x0600`-`0x061F`, every 3
- `0xE100 0xE101 0xE203 0xE205`

Names inferred from the reply pairs above: `0x0100` enter addressing, `0x0103` exit
addressing, `0x0106` assign device address, `0x0109` unaddress device, `0x0114` partial
OOB, `0x0200` transfer preset, `0x0203` delete preset, `0x0300` transfer component record,
`0x0303` extract component record, `0x0306` sync runtime databases, `0x0310` affiliate
source/destination, `0x0501` preset activate, `0x050D` raise, `0x0510` lower, `0x0513`
stop, `0x0522` system status query, `0xE203` Ping, `0xE205` SetFunctionTestsComplete.
Not yet identified: which of `0x0504`-`0x051C` carries GoToLevel / the assignment command,
`0x04xx`, `0x06xx`, `0xE1xx`.

This numbering (steps of 3) differs from the SmartBridge 02.xx dispatcher (steps of 2), so
opcodes can't be carried across one-to-one. `0xE203` / `0xE205` are host-issued requests
here, not upstream events.

### Coprocessor firmware 3.1.2

Wink's `/usr/sbin/lutron-coproc-firmware-update-app` (325 KB; `.data` is 286 KB) embeds the
image as an obfuscated S19, version `03.01.02` per `/etc/lutron.d/coproc-os-version`. It
uses the cipher from [coprocessor-firmware.md](coprocessor-firmware.md) with:

- **key0 = `0x51` (81)**, computed at runtime as `0x30EE % 95` in `main` (`FUN_00009250`).
- Key advances continuously over the whole blob (one blob, 286,020 bytes at `0x1923C`).
- The image **starts with an S0 record**: `bin/CoProcApplication/CoProcApplication…`.

Result: 5,963 records, all checksums valid; 95,268 bytes at `0x08003000`-`0x0801FB10`,
initial SP `0x20002800`, reset vector `0x080186A1`, "Copyright 2014 Lutron Electronics".
The bootloader below `0x08003000` isn't in the image. Local copies (gitignored):
`data/firmware/wink-hub/coprocessor/`.

## DeviceClass Encoding

Full 32-bit `DeviceClass` from Lutron DB:

```
Byte 0 (MSB): Category
  0x01 = Input (keypads, picos)
  0x03 = Shade (roller, venetian, cellular, honeycomb)
  0x04 = Output (dimmers, switches, plug-in, bulb)
  0x05 = Infrastructure (repeater)
  0x06 = Sensor (occupancy, daylight)
  0x08 = Processor (gateway, bridge)
  0x16 = Module (softswitch)

Byte 1: Sub-category (product line within category)
  0x01/03 = Keypads, 0x07 = Pico, 0x15 = Super Pico
  0x04-0x0A = Shade variants
  0x01-0x37 = Dimmer/switch variants
  0x02 = Repeater, 0x08 = Sensor, 0x03 = Processor

Byte 2: Variant (usually 0x01 for standard)

Byte 3 (LSB): Model number
  Picos: 0x02=1btn, 0x03=2btn, 0x04=2btn+RL, 0x05=3btn, 0x06=3btn+RL
  Most others: 0x01
```

A 4-button on/raise/lower/off Pico (PJ2-4B-XXX-L01) reports class `0x01070221`. Model
`0x21` matches no `SupportedDevices` row in the stock catalogue, so `AddressDevice`
fails with Status 12 until a `DeviceInfo` row for it is added. Its bytes 2-3 (`02 21`)
are the same values as bytes 37-38 of the `pico-4btn-rl` pairing fingerprint in
`cca.protocol.ts`.

DeviceClassMask determines matching:
- `0xFFFF0000` = match category + sub-category (most devices)
- `0xFFFF00FF` = match category + sub-category + model, skip variant (Picos)

## Component Record Format

During pairing/config, "component records" are transferred over CCA long packets. Three types:

1. **PRESET_BUTTON** — button → preset scene mapping
2. **RAISE_LOWER_BUTTON** — button → raise/lower behavior
3. **RF_PROPERTY_ADDRESS** — zone → RF property address (for level reporting)

Serialized format per record: 4 bytes (2 control + 2 data as BE uint16).
Wrapped in envelope with size byte at offset 0xC. Min total: 14 bytes.

Deserialized fields (from CLEAR_CONNECT_COMPONENT_RECORD_DESERIALIZER):
```
Offset  Size  Field
4-5     2     Field 1 (big-endian uint16)
6-7     2     Field 2 (big-endian uint16)
8-9     2     Field 3 (big-endian uint16)
10-11   2     Field 4 (big-endian uint16)
12-13   2     Field 5 (big-endian uint16)
```

## PropertyAddress ↔ Zone Mapping

SQL from lutron-core reveals the chain:
```
Device (SerialNumber) + Component → PropertyAddress → Zone byte in CCA packets
```

Key queries:
- `SELECT PropertyAddress FROM GetRfPropertyAddressInfo WHERE SerialNumber = ? AND ReferenceComponentNumber = ?`
- `SELECT RuntimePropertyTypeID FROM GetRfPropertyAddressInfo WHERE PropertyAddress = ?`
- RuntimePropertyType: 1=Level, 43=Tilt

## Pairing State Machine

Over the JSON API (`lutron-core` 00.06.00): `RequestEnterAddressingMode` →
`AddressingModeResponse` {Status 0}. The held device arrives as `DevicePresentResponse`
{SerialNumber, DeviceClass, LinkAddress 0x7F, FirmwareRevision "255.255", Status 3}, not
as `ReportDeviceOOB`. Then `RequestAddressDevice` {Name, SerialNumber, DeviceClass} →
`AddressDeviceResponse` (Status 0, or 12 when the class matches no `SupportedDevices`
row), and `lutron-core` leaves addressing mode itself. `RequestUnaddressDevice`
{SerialNumber} → `UnaddressDeviceResponse` {Status 0}. Replies go to every connected client.

Full flow from coproc command IDs:
1. Enter addressing mode (0x101/0x102)
2. Device identify / beacon (0x105) — the B8/B9/BA packets
3. Assign device address (0x107/0x108) — address assignment
4. Transfer component records (0x300-0x302) — config long packets
5. Transfer presets (0x201/0x202) — scene assignments
6. Sync runtime databases (0x307/0x308)
7. Affiliate cmd source → destination (0x311/0x312) — button→zone binding
8. Exit addressing mode (0x104)

## Kidde Protocol

PIC microcontroller on `/dev/ttySP3`, text-based serial:
- Init: `I:<sysid>` where sysid is 1-byte hex system ID (default 0xAA)
- Response: 5-byte echo, "Kidde PIC is alive" if match
- RX mode (`-r` flag): continuous hex dump of received 433MHz packets
- `kiddetest` binary has full symbols (not stripped)

## Files Dumped

All at `/Volumes/Secondary/wink/dump/`:
- `binaries/lutron-core` (1.5MB), `aprond` (535KB), `kiddetest` (13KB, symbols), `libapron.so` (43KB)
- `databases/lutron-db.sqlite` (296KB — 60+ tables, full protocol definitions)
- `databases/apron.db` (117KB — multi-protocol device DB: ZWave, ZigBee, Lutron, BT)
- `coproc-protocol.md` — full command ID table
- `lutron-device-classes.csv` — DeviceClass mapping
- `lutron-core-strings.txt`, `lutron-core-messages.txt` — string dumps
