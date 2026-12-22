# Receiver protocol

Reverse-engineered on 2026-12-19 from USB captures of Xiaomi's web configurator talking to a
**Xiaomi Gaming Mouse 2** through its 2.4 GHz receiver. Receiver firmware `01 00 04`, mouse
firmware `01 00 07`. Nothing here comes from Xiaomi documentation. Byte values not shown in a
capture are unknown, and xmouse does not send anything that was not observed.

## Transport

The receiver (USB `2717:5111`, full name "Mi Gaming Mouse 2 Receiver") has four HID interfaces:

| Interface | Purpose | Report descriptor starts with |
|---|---|---|
| 0 | mouse, consumer and system control (report ids 1–3) | `05 01 09 02` |
| 1 | keyboard (for button macros) | `05 01 09 06` |
| 2 | keyboard, NKRO bitmap (report id 8) | `05 01 09 06` |
| 3 | **configuration**, vendor usage page `0xFFEF`, report id 5, 63-byte input/output/feature reports | `06 ef ff` |

All configuration goes through **feature reports** with report id 5 on interface 3: the host sends
a SET_REPORT (feature), waits about 100 ms, then reads a GET_REPORT (feature). On Linux these are
`HIDIOCSFEATURE` / `HIDIOCGFEATURE` ioctls on the interface's `/dev/hidraw*` node.

```
request   05 <target> <cmd> <args...>          (padded with 00 to 64 bytes)
response  05 <target> <cmd> <len> <data...>
```

* `target` `01` = the mouse (relayed over the radio), `00` = the receiver itself.
* If the mouse cannot be reached (asleep, switched off, out of range), the receiver answers with
  target `0x21` (`0x20 | target`), length `01`, data `00`.
* The `<len>` byte in requests is not always the number of argument bytes (see `0x2e`); send it
  exactly as captured.

## Commands

| Cmd | Target | Request args | Response data | Meaning |
|---|---|---|---|---|
| `16` | 01 | – | `01 <pct> <?>` | **battery level** in percent. Third byte unknown (seen `1a`–`1c` at 48 %). |
| `12` | 00 / 01 | – | `01 00 04` | firmware version of receiver / mouse |
| `10` | 01 | – | `14 <20 ASCII bytes>` | serial number |
| `89` | 01 | `05 01` | `01 00 00 <n> 00 <name, n bytes>` | profile name, e.g. `DEFAULT PROFILE 1` |
| `2b` | 01 | `01 01` | `01 <count> <active>` | number of DPI levels and index of the active one (0-based) |
| `2c` | 01 | `03 01 <count> <idx>` | echo | **set active DPI level** |
| `2d` | 01 | `02 01 <i>` | `01 <i> <x lo hi> <r g b> 00 <y lo hi>` | read DPI level `i`: X DPI, LED colour, Y DPI |
| `2e` | 01 | `07 01 <i> <x lo hi> <r g b> 00 <y lo hi>` | echo | **write DPI level** `i` (same layout as `2d`) |
| `25` | 01 | `01 01` | `01 00 <rate/125> 00 00 <k> 01` | performance settings; byte 2 × 125 = polling rate in Hz |
| `26` | 01 | `07 01 07 <rate/125> 00 00 <k> 01` | echo | **write polling rate** |

Polling-rate writes captured from the app:

| Rate | Payload after `26` |
|---|---|
| 1000 Hz | `07 01 07 08 00 00 02 01` |
| 8000 Hz | `07 01 07 40 00 00 04 01` |

The byte `k` changes with the rate (`02` at 1000 Hz, `04` at 8000 Hz). Its value for 125, 250,
500, 2000 and 4000 Hz is unknown, so xmouse only offers 1000 and 8000 Hz.

Factory DPI table read from this mouse: 400 (red `ff0000`), 800 (`420042`), 1200 (`c80064`),
1600 (blue `0000ff`), 3200 (green `00ff00`).

### Seen but not understood

The web app polls these about every 0.1 s while open; xmouse does not use them.

| Cmd | Request args | Response data |
|---|---|---|
| `87` | – | `05` |
| `80` | – | `01` |
| `30` | `03 01 00 <b0..b4>` | `01 00 <b0..b4> 00 <b0..b4>` |
| `40` | – | `05 00 00 00 00 00 00` |
| `85` | – | `01 01 00 00 00 00 05` |
| `19` | `01 01` | `01 2c 01` (`0x012c` = 300; sleep timeout in seconds?) |
| `23` | `01 01` | `01 01` |
| `28` | `01 01` | `01 00` |

## Unsolicited reports

The receiver also sends **input reports** (interrupt IN, endpoint `0x84`) on interface 3 without
being asked, for example when it is plugged in or when the mouse connects:

| Report | Meaning (inferred) |
|---|---|
| `05 0a 02 00` | mouse disconnected |
| `05 0a 02 01` | mouse connected |
| `05 0a 03 01 <pct> <?>` | battery level, same bytes as command `16` |

`xmouse watch` listens for these and reads the battery as soon as the mouse connects. After the
receiver powers up (e.g. at boot), it answers `0x21` until the mouse has been moved once.

## Capturing a new mouse

How this protocol was found, for adding another model (for example the Gaming Mouse X1):

1. **Get the configurator.** For the Gaming Mouse 2 it is a web app (link on the box):
   `https://web.mieco.net/yuemi--manual/mouse/h/p/index.html#/HOME/mouse-connect`.
   It uses WebHID, so it needs Chrome, Chromium or Edge; Firefox does not support WebHID.
2. **Give your user access** to the new receiver: add its USB id to `udev/70-xmouse.rules`.
3. **Record USB traffic** on the bus the receiver is on (`lsusb` shows `Bus 007 ...`):
   ```
   sudo modprobe usbmon && sudo setfacl -m u:$USER:r /dev/usbmon7
   dumpcap -i usbmon7 -w new-mouse.pcapng
   ```
   If a Chromium-based browser runs on Linux, the receiver can stay on the host: Chrome talks to
   it through hidraw and usbmon still sees everything. Otherwise use a Windows VM (below).
4. **Change one setting at a time** in the configurator and note the order and values.
5. **Decode**: `tools/hidcap.py new-mouse.pcapng --summary` lists each distinct request once with
   its responses. Find the value you changed (e.g. 500 DPI = `f4 01`) in the requests.

### Windows VM notes (quickemu, Ubuntu 26.04)

* `quickget windows 11` may be refused by Microsoft by IP: download the ISO in a browser and save
  it as `windows-11/windows-11.iso`.
* Start the VM with `systemd-run --user ... quickemu --vm windows-11.conf` when launching from a
  snap (e.g. VS Code's terminal): the snap's AppArmor label otherwise makes swtpm refuse QEMU.
* Windows 11 setup from late-2025 ISOs fails with `0x80070103 - 0x40031` when the autounattend
  `DriverPaths` lists drivers it cannot use: keep only `viostor` there and install
  `virtio-win-gt-x64.msi` at first logon instead.
* Pass the receiver through at runtime from the QEMU monitor socket (Linux loses it meanwhile):
  `device_add usb-host,vendorid=0x2717,productid=0x5111,bus=spicepass.0,id=xmouse`, and
  `device_del xmouse` to give it back. usbmon on the host still records the traffic.
