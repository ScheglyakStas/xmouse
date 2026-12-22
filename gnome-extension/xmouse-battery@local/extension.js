// xmouse battery - top-bar battery indicator for Xiaomi gaming mice supported by xmouse.
//
// Runs `~/.local/bin/xmouse watch`, a long-lived helper that keeps the receiver's vendor HID
// channel open and prints a line whenever something changes:
//   model <name>    once, at start
//   battery <pct>   fresh reading (also pushed by the receiver the moment the mouse connects)
//   asleep          mouse not reachable right now
// The last reading stays shown (dimmed) while the mouse sleeps. If the helper exits (receiver
// unplugged, passed to a VM, ...) the indicator hides and the helper is restarted every 30 s.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const XMOUSE = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'xmouse']);
const RESTART_DELAY = 30;   // s before restarting the helper after it exits
const LOW = 15;             // % at which the label turns red
const SIGUSR1 = 10;

const MouseBatteryIndicator = GObject.registerClass(
class MouseBatteryIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'Mouse battery');

        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        this._icon = new St.Icon({icon_name: 'input-mouse-symbolic', style_class: 'system-status-icon'});
        this._label = new St.Label({text: '…', y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._icon);
        box.add_child(this._label);
        this.add_child(box);

        this._info = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._info);
        const refresh = new PopupMenu.PopupMenuItem('Refresh now');
        refresh.connect('activate', () => this._proc?.send_signal(SIGUSR1));
        this.menu.addMenuItem(refresh);

        this._model = 'Mouse';
        this._pct = null;
        this._when = null;
        this._note = 'move the mouse to wake it';
        this._proc = null;
        this._restartId = 0;
        this._cancellable = new Gio.Cancellable();
        this._render(true);
        this._start();
    }

    _start() {
        this._restartId = 0;
        try {
            this._proc = Gio.Subprocess.new([XMOUSE, 'watch'],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE);
        } catch (e) {
            this._helperGone(`cannot run xmouse: ${e.message}`);
            return;
        }
        const proc = this._proc;
        const stream = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
        let lastLine = '';
        const readNext = () => {
            stream.read_line_async(GLib.PRIORITY_DEFAULT, this._cancellable, (s, res) => {
                let line;
                try {
                    [line] = s.read_line_finish_utf8(res);
                } catch (e) {
                    return;                                   // cancelled on disable
                }
                if (line === null) {                          // EOF: helper exited
                    if (this._proc === proc) {
                        this._proc = null;
                        this._helperGone(lastLine.replace(/^xmouse: /, '') || 'helper exited');
                    }
                    return;
                }
                lastLine = line.trim();
                this._onLine(lastLine);
                readNext();
            });
        };
        readNext();
    }

    _onLine(line) {
        if (line.startsWith('model ')) {
            this._model = line.slice(6);
            this._render(true);
            return;
        }
        const m = line.match(/^battery (\d+)$/);
        if (m) {
            this._pct = parseInt(m[1], 10);
            this._when = GLib.DateTime.new_now_local();
            this._note = null;
            this._render(true);
        } else if (line === 'asleep') {
            this._note = 'mouse asleep - move it to update';
            this._render(true);
        }
    }

    _helperGone(reason) {
        // receiver absent (unplugged / in a VM): hide; anything else: show stale value
        this._note = reason;
        this._render(!/no supported receiver|removed/.test(reason));
        if (!this._restartId) {
            this._restartId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RESTART_DELAY, () => {
                this._start();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _render(visible) {
        this.visible = visible;
        const stale = this._note !== null;
        this._label.text = this._pct === null ? '?' : `${this._pct}%`;
        this._label.opacity = stale ? 128 : 255;
        this._icon.opacity = stale ? 128 : 255;
        this._label.style = this._pct !== null && this._pct <= LOW ? 'color: #ff6b6b;' : null;

        let text = this._pct === null
            ? `${this._model}: no reading yet`
            : `${this._model}: ${this._pct}% (read at ${this._when.format('%H:%M')})`;
        if (stale)
            text += `\n${this._note}`;
        this._info.label.text = text;
    }

    destroy() {
        this._cancellable.cancel();
        if (this._restartId) {
            GLib.source_remove(this._restartId);
            this._restartId = 0;
        }
        this._proc?.force_exit();
        this._proc = null;
        super.destroy();
    }
});

export default class XmouseBatteryExtension extends Extension {
    enable() {
        this._indicator = new MouseBatteryIndicator();
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
