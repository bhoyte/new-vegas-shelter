"""Map markers from a Fallout: New Vegas master file (read only): name, type, position, worldspace.

Tower names an outdoor place by the nearest marker ("north-east of Goodsprings", host 2026-12-05). The game's own
data is read here once and written to tower/data/map-markers.json (git-ignored: derived from the game's files).
Usage: python map-markers.py <FalloutNV.esm> [more .esm ...] <out.json>
Format (TES4-style, FNV): record header 24 bytes (type, size, flags, formid, ...), group header 24 bytes ("GRUP",
size incl. header, label, type, ...); flag 0x00040000 = zlib-compressed data (u32 size first). A map marker is a REFR
whose base (NAME) is 0x00000010 (MapMarker); XMRK starts its marker data: FULL name, TNAM type. DATA = pos xyz, rot xyz.
"""
import json, struct, sys, zlib

MARKER_BASE = 0x10
TYPES = {0: "none", 1: "city", 2: "settlement", 3: "encampment", 4: "natural landmark", 5: "cave", 6: "factory",
         7: "monument", 8: "military", 9: "office", 10: "ruins (town)", 11: "ruins (urban)", 12: "ruins (sewer)",
         13: "metro", 14: "vault", 15: "landmark"}

def subrecords(data):
    i, big = 0, None
    while i + 6 <= len(data):
        t, n = data[i:i + 4], struct.unpack_from("<H", data, i + 4)[0]
        i += 6
        if t == b"XXXX":
            big = struct.unpack_from("<I", data, i)[0]; i += n; continue
        if big is not None: n, big = big, None
        yield t, data[i:i + n]
        i += n

def scan(buf, plugin, out):
    worlds = []  # stack of (end offset, world formid)
    i = 0
    while i + 24 <= len(buf):
        while worlds and i >= worlds[-1][0]: worlds.pop()
        t = buf[i:i + 4]
        if t == b"GRUP":
            size, label, gtype = struct.unpack_from("<IIi", buf, i + 4)
            if gtype == 1: worlds.append((i + size, label))  # world children
            i += 24
            continue
        size, flags, fid = struct.unpack_from("<III", buf, i + 4)
        data = buf[i + 24:i + 24 + size]
        i += 24 + size
        if t != b"REFR": continue
        if flags & 0x00040000:
            try: data = zlib.decompress(data[4:])
            except zlib.error: continue
        base = name = mtype = pos = None
        marker = False
        for st, sd in subrecords(data):
            if st == b"NAME" and len(sd) >= 4: base = struct.unpack_from("<I", sd)[0]
            elif st == b"XMRK": marker = True
            elif st == b"FULL" and marker: name = sd.split(b"\0")[0].decode("cp1252", "replace")
            elif st == b"TNAM" and marker and sd: mtype = sd[0]
            elif st == b"DATA" and len(sd) >= 12: pos = struct.unpack_from("<fff", sd)
        if base == MARKER_BASE and name and pos:
            out.append({"name": name, "type": TYPES.get(mtype, str(mtype)), "x": round(pos[0], 1), "y": round(pos[1], 1), "z": round(pos[2], 1),
                        "world": f"{worlds[-1][1]:08X}" if worlds else None, "plugin": plugin, "ref": f"{fid:08X}"})

def main():
    *files, out_path = sys.argv[1:]
    out = []
    for f in files:
        with open(f, "rb") as fh: buf = fh.read()
        n = len(out); scan(buf, f.replace("\\", "/").split("/")[-1], out)
        print(f"{f}: {len(out) - n} map markers", file=sys.stderr)
    with open(out_path, "w", encoding="utf-8") as fh: json.dump(out, fh, indent=0, ensure_ascii=False)

if __name__ == "__main__": main()
