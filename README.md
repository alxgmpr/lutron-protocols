# Lutron Protocols

Protocol research and firmware tools for Lutron lighting control systems, covering CCA (433 MHz RF), CCX (Thread/802.15.4), LEAP (processor API), and IPL (Designer integration protocol). Built on an STM32H723 + CC1101 + nRF52840 platform with TypeScript host tooling.

Supports Phoenix, Caseta, and Vive product families.

<img src="docs/img/openlutron-cli.png" alt="openlutron CLI decoding live CCA and CCX traffic" width="100%">

<p align="center"><img src="docs/img/lutron-architecture.svg" alt="Lutron control stack: cloud, processors, coprocessors, radios, end devices, and the openlutron transceiver" width="100%"></p>

## Background

This project started with Caseta CCA radios and expanded into reverse engineering Lutron Designer binaries and firmware images (from publicly accessible files and hardware purchased from eBay). Over time, this work produced a detailed understanding of Lutron's control systems and enabled the following capabilities:

- Pairing to devices as a transmitter, aka imitating a Pico (direct control, no bridge required)
- Imitating a bridge, pairing devices to our own radios and fake CCA subnet.
- Adding virtual devices to a project, allowing for low-latency bridging to other devices (I used this to turn my RGB+CCT WiZ WiFi bulbs into fake Ketra bulbs)
- Mixing device families (RA3 <-> HomeWorks QSX), "teaching" devices to pair with other families
- Presenting an equivalent model identity during pairing, which widens cross-family pairing
- On-the-fly configuration of devices and expanded parameters like fade rates, delays, trim config, and status LED config
- Decoding Vive, Caseta, RA2 Select, and Phoenix (RA3/QSX/Athena/XC) firmware from publicly accessible sources and hardware purchased on eBay
- Cross-family interoperability and expanded device configuration on hardware we own

## Key Concepts

- CCA = QS Link over radio = 8N1 packets + TDMA slotting. Seq + 6 = 75ms time delta. Seq + 1 = 12.5ms.
- CCX = 2.4 GHz Thread + CBOR encoding + CoAP port. Code name Pegasus. Credentials are extractable from LEAP or from the Designer database
- Phoenix = RadioRA3, HomeWorks QSX, Athena, myRoomXc. Designer project determines capabilities. Firmware is identical across this family
- Sunnata variants are identical hardware: RRST = HRST = ARST. RA3 dimmers pair to HWQS without modification. The only difference is the product label.
- Lutron Designer = .NET app + LocalDB. Project files are just source of truth for the database

## Hardware

<img width="461" alt="image" src="https://github.com/user-attachments/assets/11533b74-ef90-4847-9f7d-609a5c813bd4" />

```mermaid
flowchart LR
    cc1101["CC1101<br/>433 MHz CCA"] --- mcu
    nrf["nRF52840<br/>Thread CCX"] --- mcu
    mcu["openlutron<br/>STM32H723 Nucleo<br/>FreeRTOS"]
    mcu -- "ST-LINK VCP" --> shell["UART shell"]
    mcu -- "Ethernet · UDP :9433" --> cli["Stream → CLI<br/>cli/openlutron.ts"]
```

The Nucleo board hosts two radios: a CC1101 for CCA (433 MHz FSK) and an nRF52840 NCP for CCX (Thread/802.15.4 at 2.4 GHz). The host CLI connects over UDP for packet display, protocol decoding, and command dispatch.

This is architecturally similar to Lutron's production bridges. Caseta/Vive/RA2 Select use an STM32L100 with one or two CC110L radios, plus an EFR32 for CCX.

## Protocol Coverage

| Layer    | Transport                 | Description                                                       |
| -------- | ------------------------- | ----------------------------------------------------------------- |
| **CCA**  | 433 MHz 2-FSK, CC1101     | Dimmer control, pico remotes, pairing, state reports              |
| **CCX**  | 802.15.4 Thread, nRF52840 | Sunnata/Darter multicast level/scene, unicast CoAP programming    |
| **LEAP** | TLS mutual-auth JSON      | Processor API for zone/device/area hierarchy, status, configuration |
| **IPL**  | TLS:8902 binary frames    | Designer integration protocol — project sync, real-time telemetry, device config |

## Quick Start

```bash
git clone https://github.com/alxgmpr/lutron-protocols.git && cd lutron-protocols
npm install
cp config.example.json config.json  # configure processor IPs and cert paths

# Connect to Nucleo
npx tsx cli/openlutron.ts

# One-shot commands
npx tsx tools/nucleo-cmd.ts "ccx coap get rloc:4800 fw/it/md"
npx tsx tools/nucleo-cmd.ts "cca button 001D94EF on"

# LEAP
npx tsx tools/leap/leap-dump.ts --save

# IPL (Designer integration protocol)
npx tsx tools/ipl/ipl-monitor.ts
```

## Firmware

```bash
cd firmware
cmake -B build -DCMAKE_TOOLCHAIN_FILE=cmake/arm-none-eabi.cmake
make -C build -j8
make flash     # OpenOCD + ST-LINK
make test      # C++ unit tests
```

Requires `arm-none-eabi-gcc`, CMake, and OpenOCD.

## CLI

The interactive TUI (`cli/openlutron.ts`) displays decoded packets, dispatches CCA/CCX commands, and supports recording.

```
ccx coap get rloc:4800 fw/it/md        # CoAP GET with CBOR decode
ccx coap scan 4800 cg/db/ct/c/AA       # Scan bucket names A-Z
ccx coap trim rloc:4800 95.0 1.0       # Set dimmer trim
ccx level 3663 50                       # Multicast level to zone
cca button 001D94EF on                  # CCA button press
status                                  # Radio/network status
```

## Tools

| Tool                         | Purpose                                                   |
| ---------------------------- | --------------------------------------------------------- |
| `cli/openlutron.ts`          | Interactive TUI — packet display, commands, CoAP explorer |
| `tools/nucleo-cmd.ts`        | Scriptable one-shot Nucleo commands                       |
| `tools/ccx/coap-probe.ts`        | Scan all CCX devices for CoAP endpoints                   |
| `tools/ccx/coap-fuzz.ts`         | Rapid CoAP path fuzzer                                    |
| `tools/leap/leap-dump.ts`         | Dump LEAP device/zone hierarchy                           |
| `tools/leap/leap-cmd.ts`          | LEAP zone control (level, on, off, raise, lower)          |
| `tools/ipl/ipl-monitor.ts`       | Live IPL stream decoder — color-coded LEI frames, name resolution |
| `tools/ipl/ipl-cmd.ts`           | Send IPL commands (ping, gotolevel, gotoscene, raise/lower) |
| `tools/ipl/ipl-correlate.ts`     | Correlate IPL events with CCA/CCX radio captures          |
| `tools/ipl/ipl-nucleo-capture.ts` | Multi-source NDJSON capture (IPL + CCA + CCX + sniffer)  |
| `tools/ccx/ccx-sniffer.ts`       | Thread traffic sniffer                                    |
| `tools/ccx/ccx-send.ts`          | Send CCX multicast commands                               |
| `tools/codegen.ts`           | Generate C headers from TS protocol definitions           |
| `tools/ccx/thread-decrypt.ts`    | Decrypt 802.15.4 frames                                   |
| `tools/cca/rtlsdr-cca-decode.ts` | Decode CCA from RTL-SDR captures                          |
| `tools/designer/designer-project.ts`  | Parse Lutron Designer `.hw`/`.ra3` project files          |
| `bridge/`                    | CCX→WiZ bridge (HA add-on) — Thread sniffer to WiZ UDP    |

## Documentation

Protocol research and reverse engineering findings are in `docs/`. See [docs/index.md](docs/index.md) for the full table of contents.

## Configuration

Host addresses, cert paths, and Designer VM credentials live in `config.json` (gitignored):

```json
{
  "processors": {
    "10.x.x.x": {
      "cert": "lutron-ra3-cert.pem",
      "key": "lutron-ra3-key.pem",
      "ca": "lutron-ra3-ca.pem"
    }
  },
  "openBridge": "10.x.x.x",
  "designer": { "host": "10.x.x.x", "user": "user", "pass": "pass" }
}
```

Processor type (RA3 / HomeWorks QSX / Caseta) is auto-detected from the LEAP `/server` ProtocolVersion. LEAP tools require mutual TLS certs (`lutron-{name}-{cert,key,ca}.pem` in project root).

Thread credentials come from LEAP dump data (`data/leap-*.json`) rather than static config — pull them from a processor with `npx tsx tools/leap/leap-dump.ts --save`.

## Prior Work

- Entropy512's Lutron RF research: [github.com/Entropy512/lutron_hacks](https://github.com/Entropy512/lutron_hacks) — RF parameters, 8N1 async-serial framing (CC1101 receiver), packet structure, and the CRC-16 polynomial (0xCA0F) and packet-length rule recovered from the Caseta bridge's STM32 coprocessor firmware
- Ceady's wireless interface documentation: [hackaday.io/project/2291](https://hackaday.io/project/2291-integrated-room-sunrise-simulator/log/7223-the-wireless-interface)

## Future Work

- Native Vive cross-compatibility. The custom bridge handles this at the application layer, but native pairing requires flashing the Caseta NCP with Vive (link type 30) CCA instead of Caseta/HWQS (type 9/11). So far only MRF2/MRF2S devices have paired natively.
- Harden `LeapConnection` (`lib/leap-client.ts`) for long-running use: periodic `/server/1/status/ping` heartbeat + auto-reconnect on disconnect, bulk `/zone/status` and `/area/status` subscriptions instead of per-zone, typed error classes (`BridgeResponseError`, `BridgeDisconnectedError`), UUID ClientTags. Patterns to borrow from [gurumitts/pylutron-caseta](https://github.com/gurumitts/pylutron-caseta). Matters most for the CCX→WiZ bridge, which currently has no LEAP-side watchdog.
- Port a LEAP pairing helper (port 8083 CSR flow from `pylutron-caseta/pairing.py`) so tools can enroll their own client certs instead of copying them out of the Designer VM.
- Fork `pylutron-caseta` to add RA3/HWQS scene support (`/areascene` + `/preset/{id}/presetassignment` for target levels), timeclock/event exposure, and optional CCX Thread credential extraction — lets Home Assistant surface scenes and bridge pairing for RA3 processors.

## License

Research, interoperability, and repair of hardware we own. Not affiliated with
Lutron Electronics.
