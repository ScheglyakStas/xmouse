#!/bin/bash
# Build dist/xmouse_<version>_all.deb. Needs only dpkg-deb, no root.
# The version is __version__ in xmouse.
set -euo pipefail
cd "$(dirname "$0")"
uuid=xmouse-battery@local
version=$(sed -n 's/^__version__ = "\(.*\)"$/\1/p' xmouse)
[ -n "$version" ] || { echo "no __version__ in xmouse" >&2; exit 1; }
SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct 2>/dev/null || date +%s)}
export SOURCE_DATE_EPOCH

root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
chmod 755 "$root"
install -Dm755 xmouse "$root/usr/bin/xmouse"
install -Dm644 -t "$root/usr/lib/udev/rules.d" udev/70-xmouse.rules
install -Dm644 -t "$root/usr/share/gnome-shell/extensions/$uuid" "gnome-extension/$uuid"/{extension.js,metadata.json}
install -Dm644 -t "$root/usr/share/doc/xmouse" README.md PROTOCOL.md packaging/copyright
grep -q "^xmouse ($version) " packaging/changelog || { echo "no $version entry in packaging/changelog" >&2; exit 1; }
gzip -9n < packaging/changelog > "$root/usr/share/doc/xmouse/changelog.gz"
chmod 644 "$root/usr/share/doc/xmouse/changelog.gz"

size=$(du -sk --apparent-size "$root/usr" | cut -f1)
install -d -m755 "$root/DEBIAN"
sed "s/@VERSION@/$version/; s/@SIZE@/$size/" packaging/control.in > "$root/DEBIAN/control"
chmod 644 "$root/DEBIAN/control"
install -m755 -t "$root/DEBIAN" packaging/postinst packaging/postrm
(cd "$root" && find usr -type f -print0 | sort -z | xargs -0 md5sum) > "$root/DEBIAN/md5sums"
chmod 644 "$root/DEBIAN/md5sums"

mkdir -p dist
dpkg-deb --root-owner-group --build "$root" "dist/xmouse_${version}_all.deb"
