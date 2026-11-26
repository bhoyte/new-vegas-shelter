"""Census of a Bethesda TES4-format master (FalloutNV.esm): editor IDs, form IDs and names of chosen record types.

Read-only. Start of the census that templates will need (S-05); for now it finds IDs to spawn with.
  python tools/esm-census.py "<game>/Data/FalloutNV.esm" --types NPC_,WEAP --out .agent/out/census-fnv.json
  python tools/esm-census.py <esm> --types NPC_ --grep PowderGanger

Format (FNV TES4): record header 24 bytes = type, dataSize, flags, formID, vc1, vc2(2+2); group header 24 bytes =
"GRUP", groupSize (incl. header), label, groupType, stamp. Record flag 0x00040000 = data zlib-compressed (first 4
bytes = decompressed size). Subrecord = type (4), size (2), data; XXXX (size 4) precedes oversized subrecords.
"""
import argparse
import json
import struct
import sys
import zlib


def subrecords(data):
    i, big = 0, None
    while i + 6 <= len(data):
        t = data[i:i + 4].decode("latin-1")
        n = struct.unpack_from("<H", data, i + 4)[0]
        i += 6
        if t == "XXXX":
            big = struct.unpack_from("<I", data, i)[0]
            i += n
            continue
        if big is not None:
            n, big = big, None
        yield t, data[i:i + n]
        i += n


def zstr(b):
    return b.split(b"\0", 1)[0].decode("cp1252", "replace")


def walk(buf, start, end, want, out):
    i = start
    while i + 24 <= end:
        t = buf[i:i + 4].decode("latin-1")
        size = struct.unpack_from("<I", buf, i + 4)[0]
        if t == "GRUP":
            label = buf[i + 8:i + 12].decode("latin-1")
            gtype = struct.unpack_from("<I", buf, i + 12)[0]
            if gtype != 0 or label in want:  # top-level groups: only the wanted types; nested groups: always
                walk(buf, i + 24, i + size, want, out)
            i += size
            continue
        flags, fid = struct.unpack_from("<II", buf, i + 8)
        data = buf[i + 24:i + 24 + size]
        if t in want:
            if flags & 0x00040000:
                data = zlib.decompress(data[4:])
            rec = {"type": t, "form_id": f"{fid:08X}", "flags": flags}
            for st, sd in subrecords(data):
                if st == "EDID":
                    rec["edid"] = zstr(sd)
                elif st == "FULL" and "name" not in rec:
                    rec["name"] = zstr(sd)
                elif st == "SNAM" and t == "NPC_":  # faction memberships: formid(4) rank(1) ...
                    rec.setdefault("factions", []).append(f"{struct.unpack_from('<I', sd, 0)[0]:08X}")
                elif st == "TPLT" and t == "NPC_":  # template (leveled character): base it inherits from
                    rec["template"] = f"{struct.unpack_from('<I', sd, 0)[0]:08X}"
            out.append(rec)
        i += 24 + size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("esm")
    ap.add_argument("--types", default="NPC_")
    ap.add_argument("--grep", default="")
    ap.add_argument("--out", default="")
    a = ap.parse_args()
    want = set(a.types.split(","))
    buf = open(a.esm, "rb").read()
    out = []
    first = struct.unpack_from("<I", buf, 4)[0] + 24  # skip the TES4 header record
    walk(buf, first, len(buf), want | {"FACT"} if "NPC_" in want else want, out)
    facts = {r["form_id"]: r.get("edid", "") for r in out if r["type"] == "FACT"}
    out = [r for r in out if r["type"] in want]
    for r in out:
        if "factions" in r:
            r["factions"] = [facts.get(f, f) for f in r["factions"]]
    if a.out:
        json.dump(out, open(a.out, "w", encoding="utf8"), indent=1)
        print(f"{len(out)} records -> {a.out}", file=sys.stderr)
    if a.grep:
        g = a.grep.lower()
        for r in out:
            if g in r.get("edid", "").lower() or g in r.get("name", "").lower():
                print(r["type"], r["form_id"], r.get("edid", ""), "|", r.get("name", ""), "|", ",".join(r.get("factions", [])[:4]), "| tplt", r.get("template", ""))


if __name__ == "__main__":
    main()
