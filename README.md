# xmouse

Battery level, DPI and polling rate for Xiaomi gaming mice on Linux, plus a GNOME top-bar
battery indicator. Xiaomi's own configurator is a web app that needs Chrome or Edge and does not
show the battery outside the app; xmouse does the same from a terminal.

The protocols were reverse-engineered from USB captures of the official configurator (Gaming
Mouse 2) and from Xiaomi's Windows app (Gaming Mouse X1); see [PROTOCOL.md](PROTOCOL.md).

## Supported mice

| Mouse | Connection | USB id | Status |
|---|---|---|---|
| Xiaomi Gaming Mouse 2 | 2.4 GHz receiver | `2717:5111` | battery, DPI levels, active DPI level, polling rate 125–8000 Hz (only 1000 and 8000 tried on hardware) |
| Xiaomi Gaming Mouse X1 | 2.4 GHz receiver | `2717:50a5` | battery, DPI levels, active DPI level, polling rate 125–8000 Hz |
| Xiaomi Gaming Mouse X1 | USB cable | `2717:50a6` | same commands, from the vendor library; not tried on hardware |

The Gaming Mouse 2 has not been tried on its USB cable.

## Requirements

* Linux with `hidraw` (any current kernel)
* Python 3.8 or newer, standard library only
* For the top-bar indicator: GNOME Shell 50 (the version it was written and tested on)

## Install

```
git clone https://github.com/ScheglyakStas/xmouse.git ~/Projects/xmouse
~/Projects/xmouse/install.sh
```

`install.sh` symlinks `xmouse` into `~/.local/bin` and the extension into
`~/.local/share/gnome-shell/extensions`, so changes in the checkout apply directly. It also
enables the extension and prints the one step that needs root, if it is still missing: a udev
rule that lets the logged-in user open the receiver.

```
sudo cp ~/Projects/xmouse/udev/70-xmouse.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules && sudo udevadm trigger
```

On Wayland, GNOME loads a new extension only at login, so log out and back in once.

## Usage

```
xmouse                     # same as `xmouse info`
xmouse info                # model, battery, firmware, profile, polling rate, DPI levels
xmouse battery             # Battery: 48%  (raw 01 30 1b)
xmouse battery -q          # 48
xmouse dpi                 # list DPI levels, * marks the active one
xmouse dpi 1 800           # set level 1 to 800 DPI (keeps its LED colour)
xmouse dpi 4 --activate    # switch to level 4
xmouse poll                # show polling rate
xmouse poll 8000           # set polling rate: 125, 250, 500, 1000, 2000, 4000 or 8000
xmouse watch               # keep running and print battery changes (used by the extension)
```

```
$ xmouse info
Model:     Xiaomi Gaming Mouse 2
Battery:   48%  (raw 01 30 1b)
Firmware:  receiver 01 00 04, mouse 01 00 07
Profile:   DEFAULT PROFILE 1
Polling:   1000 Hz  (raw 01 07 08 00 00 02 01)
DPI levels (* = active):
    level 1:         400 DPI   LED #ff0000
    level 2:         800 DPI   LED #420042
    level 3:        1200 DPI   LED #c80064
  * level 4:        1600 DPI   LED #0000ff
    level 5:        3200 DPI   LED #00ff00
```

The mouse goes to sleep after a short idle time and cannot answer then. Commands fail with
"mouse is not responding"; move the mouse and retry, or add `--wait 30` to keep retrying until
it wakes. Settings are stored in the mouse.

## Top-bar indicator

The extension `xmouse-battery@local` shows a mouse icon and the battery percentage next to the
system menu. Clicking it shows the model, when the level was read, and a **Refresh now** item.

* It runs `xmouse watch`, which reads the battery every 5 minutes, or every 30 seconds while the
  mouse sleeps. The Gaming Mouse 2 receiver also reports by itself when the mouse connects.
* While the mouse sleeps, the last reading stays shown, dimmed.
* At 15 % or less the percentage turns red.
* The indicator hides while the receiver is unplugged (or passed through to a VM).
* After a reboot it shows `?` until the mouse is moved for the first time: until then the
  receiver has no battery reading to give.

## Limitations

* Gaming Mouse 2: setting the polling rate also sets the performance mode, as the official app does
  (up to 1000 Hz default, 2000 and 4000 Hz performance, 8000 Hz esports). The mode cannot be chosen
  separately.
* Gaming Mouse X1: DPI goes in steps of 50, and levels cannot be added or removed. How it answers
  while asleep has not been seen; xmouse reports it as asleep when no answer comes.
* Charging state is not shown: it has not been found in the protocol yet.
* Button mapping, macros, lighting and other sensor settings are not supported.

## Adding another mouse

1. Capture the official configurator while changing one setting at a time, and decode the
   capture with `tools/hidcap.py` (step by step in [PROTOCOL.md](PROTOCOL.md#capturing-a-new-mouse)).
   If there is only a Windows app, its SDK library may be readable instead, as for the X1.
2. Add its USB id to `SUPPORTED` in `xmouse` and to `udev/70-xmouse.rules`. If it speaks neither
   known protocol, give it its own `Device` subclass in `xmouse`.

## Files

| Path | What |
|---|---|
| `xmouse` | the command-line tool |
| `gnome-extension/xmouse-battery@local/` | GNOME Shell top-bar indicator |
| `udev/70-xmouse.rules` | lets the logged-in user open the receiver without root |
| `install.sh` | symlinks the tool and extension for the current user |
| `tools/hidcap.py` | decodes usbmon captures of receiver traffic |
| `PROTOCOL.md` | the reverse-engineered protocol and how to capture a new mouse |
