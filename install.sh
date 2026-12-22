#!/bin/bash
# Install xmouse for the current user by symlinking from this checkout,
# so edits in the repo take effect directly. Needs no root; prints the one
# sudo step (udev rule) if it is missing or out of date.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
uuid=xmouse-battery@local

mkdir -p ~/.local/bin ~/.local/share/gnome-shell/extensions
ln -sfn "$here/xmouse" ~/.local/bin/xmouse
ln -sfn "$here/gnome-extension/$uuid" ~/.local/share/gnome-shell/extensions/$uuid
echo "linked ~/.local/bin/xmouse and the GNOME extension $uuid"

if command -v gsettings >/dev/null && gsettings list-schemas | grep -qx org.gnome.shell; then
    python3 - "$uuid" <<'EOF'
import ast, subprocess, sys
uuid = sys.argv[1]
cur = subprocess.run(["gsettings", "get", "org.gnome.shell", "enabled-extensions"],
                     capture_output=True, text=True, check=True).stdout.strip()
lst = [] if cur.startswith("@as") else ast.literal_eval(cur)
if uuid not in lst:
    lst.append(uuid)
    subprocess.run(["gsettings", "set", "org.gnome.shell", "enabled-extensions", str(lst)], check=True)
    print(f"enabled {uuid} (loads at next login on Wayland)")
EOF
    if [ "$(gsettings get org.gnome.shell disable-user-extensions)" = "true" ]; then
        echo "NOTE: user extensions are disabled; enable them with:"
        echo "      gsettings set org.gnome.shell disable-user-extensions false"
    fi
fi

if ! cmp -s "$here/udev/70-xmouse.rules" /etc/udev/rules.d/70-xmouse.rules; then
    echo
    echo "One root step left - let your user open the receiver:"
    echo "  sudo cp '$here/udev/70-xmouse.rules' /etc/udev/rules.d/ && sudo udevadm control --reload-rules && sudo udevadm trigger"
fi
