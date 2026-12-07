"""The Mojave as the engine stores it, read once from FalloutNV.esm (read only) for Tower's own sense of place.

Writes (both git-ignored, derived from the game's files):
  <out>/world-land.json   ground height: per exterior cell, 33 x 33 heights (game units) on a 128-unit grid
  <out>/world-cells.json  per exterior cell: relief, what is placed there (statics by size, actors, creatures, doors,
                          navmesh, map markers)
Usage: python world-map.py <FalloutNV.esm> <out dir> [world formid, default 000DA726 = WastelandNV]

Format (TES4-style, FNV): record header 24 bytes (type, size, flags, formid, vc), group header 24 bytes ("GRUP", size
incl. header, label, type, stamp); flag 0x00040000 = zlib data (u32 size first). Group types: 1 world children,
4/5 exterior block / sub-block, 6 cell children (label = cell), 8 persistent, 9 temporary. An exterior CELL has XCLC
(grid x, y). A cell is 4096 units. LAND's VHGT: float offset, then 33 x 33 signed deltas: the first in each row adds
to the row before's first, the rest add along the row; height = sum x 8 (offset included). REFR/ACHR/ACRE: NAME =
base, DATA = pos xyz + rot xyz, XSCL = scale. Bases keep OBND (x1 y1 z1 x2 y2 z2, int16) for their size.
"""
import base64, json, struct, sys, zlib
from array import array

CELL = 4096
def subrecords(data):
    i, big = 0, None
    while i + 6 <= len(data):
        t, n = data[i:i + 4], struct.unpack_from("<H", data, i + 4)[0]
        i += 6
        if t == b"XXXX": big = struct.unpack_from("<I", data, i)[0]; i += n; continue
        if big is not None: n, big = big, None
        yield t, data[i:i + n]
        i += n

def body(buf, i, size, flags):
    data = buf[i + 24:i + 24 + size]
    if flags & 0x00040000:
        try: return zlib.decompress(data[4:])
        except zlib.error: return b""
    return data

def main():
    esm, out_dir = sys.argv[1], sys.argv[2]
    world = int(sys.argv[3], 16) if len(sys.argv) > 3 else 0x000DA726
    buf = open(esm, "rb").read()
    bases = {}      # fid -> (type, edid, height, area, name)
    refs = []       # (kind, base, x, y, z, scale)
    land = {}       # (gx, gy) -> heights
    navm = {}       # (gx, gy) -> count
    stack = []      # (end, gtype, label)
    cell_grid = {}  # cell fid -> (gx, gy)
    cell_water = {} # (gx, gy) -> water height, where the cell has water
    world_water = None
    cur_cell = None
    i = 0
    WANT_BASE = {b"STAT", b"SCOL", b"MSTT", b"TREE", b"ACTI", b"FURN", b"CONT", b"DOOR", b"NPC_", b"CREA", b"LVLN",
                 b"LVLC", b"LIGH", b"MISC", b"TACT", b"TERM", b"IDLM", b"PWAT", b"STAT", b"WEAP", b"ARMO"}
    while i + 24 <= len(buf):
        while stack and i >= stack[-1][0]: stack.pop()
        t = buf[i:i + 4]
        if t == b"GRUP":
            size, label, gtype = struct.unpack_from("<IIi", buf, i + 4)
            stack.append((i + size, gtype, label))
            if gtype == 6: cur_cell = label
            i += 24; continue
        size, flags, fid = struct.unpack_from("<III", buf, i + 4)
        in_world = any(g == 1 and l == world for _, g, l in stack)
        if t == b"WRLD" and fid == world:
            for st, sd in subrecords(body(buf, i, size, flags)):
                if st == b"DNAM" and len(sd) >= 8: world_water = struct.unpack_from("<ff", sd)[1]
        if t in WANT_BASE and not in_world and fid not in bases:
            edid, h, area, name = "", 0, 0, ""
            for st, sd in subrecords(body(buf, i, size, flags)):
                if st == b"EDID": edid = sd.split(b"\0")[0].decode("cp1252", "replace")
                elif st == b"FULL": name = sd.split(b"\0")[0].decode("cp1252", "replace")
                elif st == b"OBND" and len(sd) >= 12:
                    x1, y1, z1, x2, y2, z2 = struct.unpack_from("<6h", sd); h = z2 - z1; area = (x2 - x1) * (y2 - y1)
            bases[fid] = (t.decode(), edid, h, area, name)
        elif in_world:
            if t == b"CELL":
                grid = wflag = wh = None
                for st, sd in subrecords(body(buf, i, size, flags)):
                    if st == b"XCLC" and len(sd) >= 8: grid = struct.unpack_from("<ii", sd)
                    elif st == b"DATA" and sd: wflag = sd[0] & 0x02
                    elif st == b"XCLW" and len(sd) >= 4: wh = struct.unpack_from("<f", sd)[0]
                if grid is not None:
                    cell_grid[fid] = grid
                    if wflag: cell_water[grid] = wh  # None = the world's default
            elif t == b"LAND" and cur_cell in cell_grid:
                for st, sd in subrecords(body(buf, i, size, flags)):
                    if st == b"VHGT" and len(sd) >= 4 + 1089:
                        off = struct.unpack_from("<f", sd)[0]
                        d = struct.unpack_from("<1089b", sd, 4)
                        hs, row0 = array("h"), off
                        for r in range(33):
                            row0 += d[r * 33]; v = row0; hs.append(int(round(v * 8 / 4)))  # stored as game units / 4
                            for c in range(1, 33): v += d[r * 33 + c]; hs.append(int(round(v * 8 / 4)))
                        land[cell_grid[cur_cell]] = hs
            elif t == b"NAVM" and cur_cell in cell_grid:
                g = cell_grid[cur_cell]; navm[g] = navm.get(g, 0) + 1
            elif t in (b"REFR", b"ACHR", b"ACRE"):
                base = pos = None; scale = 1.0; marker = None; teleport = False
                for st, sd in subrecords(body(buf, i, size, flags)):
                    if st == b"NAME" and len(sd) >= 4: base = struct.unpack_from("<I", sd)[0]
                    elif st == b"DATA" and len(sd) >= 12: pos = struct.unpack_from("<fff", sd)
                    elif st == b"XSCL" and len(sd) >= 4: scale = struct.unpack_from("<f", sd)[0]
                    elif st == b"XTEL": teleport = True
                    elif st == b"FULL": marker = sd.split(b"\0")[0].decode("cp1252", "replace")
                if base is not None and pos:
                    refs.append((t.decode(), base, pos[0], pos[1], pos[2], scale, marker, teleport, fid))
        i += 24 + size
    cells = {}
    def cellof(x, y): return (int(x // CELL), int(y // CELL))
    def c(g):
        if g not in cells:
            hs = land.get(g)
            cells[g] = {"gx": g[0], "gy": g[1], "land": hs is not None, "navm": navm.get(g, 0),
                        "hmin": min(hs) * 4 if hs else None, "hmax": max(hs) * 4 if hs else None,
                        "water": (cell_water[g] if cell_water[g] is not None and cell_water[g] < 1e6 else world_water) if g in cell_water else None,
                        "tall": 0, "small": 0, "trees": 0, "cover": 0, "doors": [], "actors": [], "creatures": [], "markers": [], "furniture": [], "idles": 0}
        return cells[g]
    for g in land: c(g)
    for g in navm: c(g)
    for kind, b, x, y, z, s, marker, tel, fid in refs:
        cc = c(cellof(x, y))
        bt, edid, h, area, name = bases.get(b, ("?", "", 0, 0, ""))
        if b == 0x10: cc["markers"].append(marker or "?"); continue
        if kind == "ACHR": cc["actors"].append(edid or f"{b:08X}"); continue
        if kind == "ACRE": cc["creatures"].append(edid or f"{b:08X}"); continue
        if bt == "DOOR" and tel: cc["doors"].append(name or edid); continue
        if bt == "TREE": cc["trees"] += 1; continue
        if bt == "FURN": cc["furniture"].append([edid, round(x), round(y), round(z)])  # chairs, benches, beds, workbenches: what a sandbox uses
        if bt == "IDLM": cc["idles"] += 1; continue  # idle markers: spots where a sandboxing actor leans, smokes, sits on the ground
        if bt in ("STAT", "SCOL", "MSTT", "ACTI", "FURN", "CONT", "TACT", "TERM"):
            hh = h * s; aa = area * s * s
            if hh >= 150 or aa >= 200 * 200: cc["tall"] += 1; cc["cover"] += int(aa)
            elif hh > 0: cc["small"] += 1
    print(f"world default water {world_water}", file=sys.stderr)
    head = {"world": f"{world:08X}", "cell": CELL, "grid": 33, "step": 128, "unit": 4,
            "note": "heights in game units / 4, row-major from the cell's south-west corner (rows go north)"}
    with open(f"{out_dir}/world-land.json", "w") as fh:
        json.dump({**head, "cells": {f"{gx},{gy}": base64.b64encode(hs.tobytes()).decode() for (gx, gy), hs in land.items()}}, fh)
    with open(f"{out_dir}/world-cells.json", "w", encoding="utf-8") as fh:
        json.dump({"world": f"{world:08X}", "cells": sorted(cells.values(), key=lambda v: (v["gy"], v["gx"]))}, fh, ensure_ascii=False)
    print(f"bases {len(bases)}, refs {len(refs)}, land cells {len(land)}, navmesh cells {len(navm)}, cells {len(cells)}", file=sys.stderr)

if __name__ == "__main__": main()
