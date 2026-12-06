"""Read packages (PACK) and combat styles (CSTY) out of a Fallout: New Vegas master file, read only, to JSON.
Usage: python esm-dump.py <FalloutNV.esm> PACK,CSTY > out.json   (wiki/holding-ground.md)"""
import struct, sys, zlib, json
TYPES = {0:"Find",1:"Follow",2:"Escort",3:"Eat",4:"Sleep",5:"Wander",6:"Travel",7:"Accompany",8:"UseItemAt",9:"Ambush",10:"FleeNotCombat",12:"Sandbox",13:"Patrol",14:"Guard",15:"Dialogue",16:"UseWeapon"}
GF = {0x1:"offers",0x2:"mustReach",0x4:"mustComplete",0x200:"continueIfPCNear",0x400:"oncePerDay",0x1000:"skipFOBehavior",0x2000:"alwaysRun",0x20000:"alwaysSneak",0x40000:"swim",0x80000:"falls",0x100000:"headTrackOff",0x200000:"weaponsUnequipped",0x400000:"defensiveCombat",0x800000:"weaponDrawn",0x1000000:"noIdleAnims",0x2000000:"pretendInCombat",0x4000000:"continueDuringCombat",0x8000000:"noCombatAlert",0x10000000:"noWarnAttack"}
LT = {0:"nearRef",1:"inCell",2:"nearCurrent",3:"nearEditor",4:"objectID",5:"objectType",6:"nearLinkedRef",7:"atPackageLoc"}
def subs(d):
    i=0; big=None
    while i+6<=len(d):
        t=d[i:i+4]; n=struct.unpack_from("<H",d,i+4)[0]; i+=6
        if t==b"XXXX": big=struct.unpack_from("<I",d,i)[0]; i+=n; continue
        if big is not None: n,big=big,None
        yield t,d[i:i+n]; i+=n
buf=open(sys.argv[1],"rb").read(); want=set(sys.argv[2].split(","))
out=[]; i=0
while i+24<=len(buf):
    t=buf[i:i+4]
    if t==b"GRUP": i+=24; continue
    size,flags,fid=struct.unpack_from("<III",buf,i+4); data=buf[i+24:i+24+size]; i+=24+size
    if t.decode('latin1') not in want: continue
    if flags & 0x40000:
        try: data=zlib.decompress(data[4:])
        except: continue
    r={"type":t.decode(),"id":f"{fid:08X}"}
    for st,sd in subs(data):
        s=st.decode('latin1')
        if s=="EDID": r["edid"]=sd.rstrip(b"\0").decode('latin1')
        elif t==b"PACK" and s=="PKDT" and len(sd)>=8:
            g,ty,_,fo=struct.unpack_from("<IBBH",sd); r["pt"]=TYPES.get(ty,ty); r["flags"]=[v for k,v in GF.items() if g&k]
            if len(sd)>=10: r["tflags"]=struct.unpack_from("<H",sd,8)[0]
        elif t==b"PACK" and s in("PLDT","PLD2") and len(sd)>=12:
            lt,ld,rad=struct.unpack_from("<IIi",sd); r.setdefault("loc",[]).append([LT.get(lt,lt),f"{ld:08X}",rad])
        elif t==b"PACK" and s in("PTDT","PTD2") and len(sd)>=12:
            tt,td,cd=struct.unpack_from("<iIi",sd); r.setdefault("tgt",[]).append([tt,f"{td:08X}",cd])
        elif t==b"PACK" and s=="CNAM" and len(sd)>=4: r["csty"]=f"{struct.unpack_from('<I',sd)[0]:08X}"
        elif t==b"CSTY" and s=="CSSD" and len(sd)>=64:
            v=struct.unpack_from("<9f",sd); r["coverRadius"],r["coverChance"]=v[0],v[1]
            # CSSD: 9 floats (cover radius/chance, timers, range mult min), 4 unused, weapon restrictions u32 @40,
            # range mult max @44, max targeting FOV @48, combat radius @52 (fopdoc FalloutNV CSTY)
            rr=struct.unpack_from("<fff",sd,44); r["rangeMax"],r["maxFOV"],r["combatRadius"]=rr[0],rr[1],rr[2]
        elif t==b"CSTY" and s=="CSTD" and len(sd)>=0x52:
            r["cflags"]=struct.unpack_from("<H",sd,0x50)[0]
    out.append(r)
json.dump(out,sys.stdout)
