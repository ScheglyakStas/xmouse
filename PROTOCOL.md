# Protocols

The two supported mice speak different protocols: the [Gaming Mouse 2](#gaming-mouse-2) and the
[Gaming Mouse X1](#gaming-mouse-x1).

# Gaming Mouse 2

Reverse-engineered on 2026-12-19 from USB captures of Xiaomi's web configurator talking to a
**Xiaomi Gaming Mouse 2** through its 2.4 GHz receiver. Receiver firmware `01 00 04`, mouse
firmware `01 00 07`. Nothing here comes from Xiaomi documentation. Byte values not shown in a
capture are unknown unless noted, and xmouse only sends what the official app sends.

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

* `target` `01` = the mouse (relayed over the radio), `00` = the receiver itself. On the cable
  the mouse is target `00`, see [below](#on-the-usb-cable).
* If the mouse cannot be reached (asleep, switched off, out of range), the receiver answers with
  target `0x21` (`0x20 | target`), length `01`, data `00`.
* The `<len>` byte in requests is not always the number of argument bytes (see `0x2e`); send it
  exactly as captured.

## Commands

| Cmd | Target | Request args | Response data | Meaning |
|---|---|---|---|---|
| `16` | 01 | – | `<status> <pct> <temp>` | **battery level** in percent. In the web app's code, status `02` is charging, `00` and `01` are not (seen: `02` on the cable, `01` off it), and the third byte is the temperature (seen `1a`–`1d`, so probably °C). |
| `12` | 00 / 01 | – | `01 00 04` | firmware version of receiver / mouse |
| `10` | 01 | – | `14 <20 ASCII bytes>` | serial number |
| `89` | 01 | `05 01` | `01 00 00 <n> 00 <name, n bytes>` | profile name, e.g. `DEFAULT PROFILE 1` |
| `2b` | 01 | `01 01` | `01 <count> <active>` | number of DPI levels and index of the active one (0-based) |
| `2c` | 01 | `03 01 <count> <idx>` | echo | **set active DPI level** |
| `2d` | 01 | `02 01 <i>` | `01 <i> <x lo hi> <r g b> 00 <y lo hi>` | read DPI level `i`: X DPI, LED colour, Y DPI |
| `2e` | 01 | `07 01 <i> <x lo hi> <r g b> 00 <y lo hi>` | echo | **write DPI level** `i` (same layout as `2d`) |
| `25` | 01 | `01 01` | `01 00 <rate/125> 00 00 <mode> <sync>` | performance settings; byte 2 × 125 = polling rate in Hz |
| `26` | 01 | `07 01 07 <rate/125> 00 00 <mode> <sync>` | echo | **write polling rate** |

Polling-rate writes captured from the app:

| Rate | Payload after `26` |
|---|---|
| 1000 Hz | `07 01 07 08 00 00 02 01` |
| 8000 Hz | `07 01 07 40 00 00 04 01` |

The meaning of the last two bytes and the other rates come from the web app's code (its
`index-BbzxWOJP.js`, read on 2026-12-22). All seven rates were confirmed the
same day: through the receiver by timing the reports of the moving mouse, on the cable only by reading
the setting back. `<mode>` is the
performance mode: `02` default, `03` performance, `04` esports. `<sync>` is motion sync, `01` = on;
xmouse keeps it as it is. When a rate is chosen, the app selects the mode with it, and so does xmouse:

| Rate | `<rate/125>` | `<mode>` |
|---|---|---|
| 125, 250, 500, 1000 Hz | `01`, `02`, `04`, `08` | `02` |
| 2000, 4000 Hz | `10`, `20` | `03` |
| 8000 Hz | `40` | `04` |

Factory DPI table read from this mouse: 400 (red `ff0000`), 800 (`420042`), 1200 (`c80064`),
1600 (blue `0000ff`), 3200 (green `00ff00`).

### On the USB cable

The mouse on its cable is USB `2717:5110`, "Mi Gaming Mouse 2 Wired". Its four HID interfaces have
the same report descriptors as the receiver's. The rest comes from the web app's code (same file as
above). Confirmed on 2026-12-22 on a mouse with firmware `01 00 07`: battery, firmware, profile, reading
and writing DPI levels, switching the active level, and all polling rates.

* The commands are the same, but every one goes to target `00`: there is no receiver in between.
* `12` is only sent to target `00`, which gives the mouse's firmware version.
* The app offers the same polling rates as through the receiver.
* When both `5110` and `5111` are plugged in, the app uses `5110`, and so does xmouse.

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
| `05 0a 03 <status> <pct> <temp>` | battery level, same bytes as command `16` |
| `05 0a 01 <idx>` | active DPI level changed (from the web app's code) |

`xmouse watch` listens for these and reads the battery as soon as the mouse connects. After the
receiver powers up (e.g. at boot), it answers `0x21` until the mouse has been moved once.

# Gaming Mouse X1

Read on 2026-12-22 from `XiaoMiMouseLibrary.dll` 0.0.0.9, the mouse SDK inside Xiaomi's Windows app
"Xiaomi G-HUB" 1.1.0.31, by disassembly; the app was not run. Confirmed the same day on a mouse with firmware `10.12`
through the receiver and on the cable, every command in the table below. That mouse had a single DPI level, so switching
to a different level is untested.
The download linked from [mi.com](https://www.mi.com/service/smart/58626/drivers) is gone (404),
the Wayback Machine has a copy. The web configurator does not support this mouse.

USB ids: `2717:50a5` is the 2.4 GHz receiver, `2717:50a6` the mouse on its cable. The
configuration interface is number 2 (report descriptor starts with `06 ff ff 09 01 a1 03 09 01`):
one 64-byte feature report without a report id, so hidraw buffers are 65 bytes with a leading `00`.

```
request   00 <class> <cmd> <len> <via> 00 <args...>   sum of bytes 0-61 in bytes 62-63 (lo hi)
response  <status> <class> <cmd> <len> <via> 00 <data...>
```

* `via` is `02` through the receiver and `00` on the cable.
* `status` is `02` while the receiver waits for the mouse, `01` when done (after 20-35 ms) and `03`
  when the mouse rejects the request, e.g. a DPI that is not a multiple of 50. `05` comes at once
  when the receiver cannot reach the mouse; seen while the mouse was on its cable. A sleeping mouse
  probably gives the same, but it did not fall asleep in 6 minutes of trying.
* On the cable the answer is ready within 1 ms, and the receiver no longer reaches the mouse.
* `<len>` in requests is a constant per command. Read commands have bit 7 of `cmd` set.
* `<p>` is the profile number, from command `02 86`. DPI levels count from 1.

| Class, cmd | Len | Args | Response data | Meaning |
|---|---|---|---|---|
| `08 81` | `01` | – | `<pct>` | battery level in percent |
| `01 87` | `04` | – | `<lo hi>` | firmware version, `12 10` = 10.12 |
| `02 86` | `06` | – | `<p>` | active profile |
| `01 89` | `02` | `<p>` | `<p> <rate/125>` | polling rate |
| `01 09` | `02` | `<p> <rate/125>` | | **set polling rate**: 125, 250, 500, 1000, 2000, 4000 or 8000 Hz |
| `05 84` | `38` | `<p>` | `<p> <active> <count>`, then per level `<n> <x lo hi> <y lo hi>` | all DPI levels |
| `05 85` | `06` | `<p> <n>` | `<p> <n> <r g b>` | LED colour of DPI level `n` |
| `05 03` | `06` | `<p> <n> <x lo hi> <y lo hi>` | | **set DPI of level** `n` in steps of 50, up to 26000 |
| `05 01` | `02` | `<p> <n>` | | **set active DPI level** |

The library also has commands for buttons, macros, LED, sleep time, lift-off distance and other
sensor settings; xmouse does not use them.

# Capturing a new mouse

How the Gaming Mouse 2 protocol was found, for adding another model:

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

## Windows VM notes (quickemu, Ubuntu 26.04)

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
