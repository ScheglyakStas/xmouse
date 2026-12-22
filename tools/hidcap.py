#!/usr/bin/env python3
"""Decode a Xiaomi mouse receiver's config traffic from a usbmon capture.

Capture (receiver on USB bus N, see `lsusb`):
    sudo modprobe usbmon && sudo setfacl -m u:$USER:r /dev/usbmonN
    dumpcap -i usbmonN -w capture.pcapng

Usage:
    hidcap.py capture.pcapng                 # every SET/GET_REPORT and vendor interrupt report
    hidcap.py capture.pcapng --dedup         # collapse identical consecutive lines
    hidcap.py capture.pcapng --summary       # each distinct request once, with its responses
    hidcap.py capture.pcapng --dev 8         # only USB device address 8 on that bus

Reads pcapng with LINKTYPE_USB_LINUX_MMAPPED (64-byte usbmon header) directly; no tshark needed.
"""
import argparse, re, struct, sys


def blocks(buf):
    off = 0
    while off + 12 <= len(buf):
        btype, blen = struct.unpack_from("<II", buf, off)
        if blen < 12:
            break
        yield btype, buf[off + 8: off + blen - 4]
        off += blen


def records(path, dev=None, show_eps=(0x84,)):
    """Yield (time, kind, text_without_time) for class control requests and interrupt-IN data."""
    pending, t0 = {}, None
    for btype, body in blocks(open(path, "rb").read()):
        if btype != 6:                    # Enhanced Packet Block
            continue
        caplen = struct.unpack_from("<I", body, 12)[0]
        pkt = body[20:20 + caplen]
        if len(pkt) < 64:
            continue
        (urb, typ, xtype, ep, devnum, _bus, fsetup, _fdata, sec, usec, status, _length,
         lencap) = struct.unpack_from("<QcBBBhccqiiII", pkt, 0)
        setup, data = pkt[40:48], pkt[64:64 + lencap]
        t = sec + usec / 1e6
        t0 = t if t0 is None else t0
        t -= t0
        if dev is not None and devnum != dev:
            continue
        typ = typ.decode()
        if xtype == 2:                                   # control
            if typ == "S" and fsetup == b"\x00":
                pending[urb] = (struct.unpack("<BBHHH", setup), t, data)
            elif typ == "C" and urb in pending:
                (bmrt, breq, wval, widx, _wlen), ts, outd = pending.pop(urb)
                if bmrt & 0x60 != 0x20:                  # class requests only
                    continue
                rtype = {1: "IN", 2: "OUT", 3: "FEAT"}.get(wval >> 8, wval >> 8)
                if breq == 0x09:
                    yield ts, "SET", f"SET {rtype} id={wval & 0xff:02x} if={widx}: {outd.hex(' ')}"
                elif breq == 0x01:
                    yield ts, "GET", f"GET {rtype} id={wval & 0xff:02x} if={widx}: {data.hex(' ')}"
                elif breq != 0x0a:                       # skip SET_IDLE
                    yield ts, "REQ", f"class request {breq:#x} wValue={wval:#x} if={widx} status={status}"
        elif xtype == 1 and typ == "C" and ep in show_eps and data:
            yield t, "INTR", f"INTR ep{ep:#04x}: {data.hex(' ')}"


def trim(hexstr):
    b = hexstr.split()
    while b and b[-1] == "00":
        b.pop()
    return " ".join(b)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("file")
    ap.add_argument("--dev", type=int, help="USB device address to keep")
    ap.add_argument("--ep", default="0x84", help="interrupt IN endpoint(s) to show, comma list (default 0x84)")
    ap.add_argument("--dedup", action="store_true", help="collapse identical consecutive lines")
    ap.add_argument("--summary", action="store_true", help="each distinct feature request once, with responses")
    a = ap.parse_args()
    eps = {int(x, 16) for x in a.ep.split(",") if x}
    recs = records(a.file, a.dev, eps)

    if a.summary:
        seen, order, pend = {}, [], None
        for t, kind, text in recs:
            m = re.match(r"(SET|GET) FEAT id=\w+ if=\d+: (.*)", text)
            if not m:
                continue
            payload = trim(m.group(2))
            if kind == "SET":
                pend = (t, payload)
            elif pend:
                key = pend[1]
                if key not in seen:
                    seen[key] = [pend[0], [payload], 1]; order.append(key)
                else:
                    seen[key][2] += 1
                    if payload not in seen[key][1]:
                        seen[key][1].append(payload)
                pend = None
        for k in order:
            t, resps, n = seen[k]
            print(f"{t:9.3f}  x{n:<4} REQ {k:<45} RESP {'  |  '.join(resps)}")
        return

    last, repeat = None, 0
    for t, _kind, text in recs:
        if a.dedup and text == last:
            repeat += 1
            continue
        if repeat:
            print(f"          ... repeated {repeat}x")
            repeat = 0
        last = text
        print(f"{t:9.3f} {text}")
    if repeat:
        print(f"          ... repeated {repeat}x")


if __name__ == "__main__":
    main()
