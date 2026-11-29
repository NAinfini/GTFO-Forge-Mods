"""Offline screen-space hand rhythm on the runtime's projected pose."""
import csv
import json
import math
from pathlib import Path
import re
import subprocess

import numpy as np

SIZE = np.array([1920.,1080.])
RATES = (60,144)
HAND_BONE = re.compile(r"^(Left|Right)(Hand|(?:Thumb|Index|Middle|Ring|Pinky)[1-4])$")


def trace(job, motion, out, rate, executable="dotnet"):
    duration = json.loads(motion.read_text(encoding="utf-8-sig"))["gun"][-1]["t"]
    times = ",".join(f"{i/rate:.9f}" for i in range(int(duration*rate+1e-5)+1))
    subprocess.run([executable,job["backend"],"--trace-inspect",str(motion),job["gun"],job["rig"],
                    job["arms"],str(out),"--times",times,"--frames"],check=True)


def read_trace(path):
    with path.open(encoding="utf-8-sig") as f:
        return [json.loads(s) for s in f if s.strip()]


def pixels(x, tan):
    return SIZE*.5 + x[..., :2] * np.array([1.,-1.]) * (SIZE[1]/2) / (x[...,2:] * tan)


def hand_points(rows):
    names=[b for b in rows[0]["bones"] if HAND_BONE.fullmatch(b)]
    pos={b:np.asarray([r["bones"][b][3:12:4] for r in rows]) for b in names}
    for side in ("Left","Right"):
        across=np.mean([pos[side+n+"1"] for n in ("Index","Middle","Ring","Pinky")],axis=0)
        pos[side+"Palm"]=(pos[side+"Hand"]+across)/2
    return pos


def smooth_projection(x, rate):
    # Local cubic regression removes the intended path without following short reversals.
    radius=round(rate*.10)
    xaxis=np.linspace(-1,1,2*radius+1)
    vand=np.vstack([xaxis**i for i in range(4)]).T
    out=np.array([np.convolve(np.pad(x[:,j],radius,mode="edge"),np.linalg.pinv(vand)[0],"valid")
                  for j in range(2)]).T
    return out,radius


def measure(rows,rate):
    tan=np.array([[x["viewTanHalf"]] for x in rows])
    results={}
    for name,world in hand_points(rows).items():
        p=pixels(np.c_[world[:,:2],np.maximum(world[:,2],.06)],tan)
        expected,radius=smooth_projection(p,rate)
        residual=p-expected
        v=np.diff(p,axis=0,prepend=p[:1])
        acc=np.diff(v,axis=0,prepend=v[:1])*(rate/60)**2
        fast=np.diff(residual,n=2,axis=0,prepend=residual[:1].repeat(2,axis=0))*(rate/60)**2
        visible=np.all((p>=0)&(p<SIZE),axis=1)&(world[:,2]>.08)
        valid_depth=np.convolve((world[:,2]>.08).astype(int),np.ones(2*radius+1,dtype=int),"same")==2*radius+1
        valid=visible&valid_depth
        err=np.linalg.norm(residual,axis=1)
        jerk=np.linalg.norm(fast,axis=1)
        backwards=np.r_[False,np.einsum("ij,ij->i",fast[:-1],fast[1:])<0] & (jerk>.12)
        results[name]={"p":p,"v":v,"a":acc,"r":err,"j":jerk,"valid":valid,"reverse":backwards}
    return results


def metrics(series):
    keep=series["valid"]
    if not np.any(keep):
        return {"r99":0.,"a99":0.,"rpeak":0.,"apeak":0.,"reversals":0}
    return {"r99":float(np.quantile(series["r"][keep],.99)),
            "a99":float(np.quantile(series["j"][keep],.99)),
            "rpeak":float(series["r"][keep].max()),"apeak":float(series["j"][keep].max()),
            "reversals":int(np.count_nonzero(series["reverse"]&keep))}


def frame_csv(path,tracks,rate):
    with path.open("w",encoding="utf-8-sig",newline="") as f:
        writer=csv.writer(f)
        writer.writerow(["time","bone","on_screen","x_px","y_px","step_x_px","step_y_px",
                         "accel_x_px_per_60frame2","accel_y_px_per_60frame2","residual_px",
                         "high_accel_px_per_60frame2","accel_reversal"])
        for bone,s in tracks.items():
            for i,(p,v,a,r,j,visible,rev) in enumerate(zip(s["p"],s["v"],s["a"],s["r"],s["j"],s["valid"],s["reverse"],strict=True)):
                writer.writerow((round(i/rate,7),bone,int(visible),*p,*v,*a,r,j,int(rev)))



def region(bone):
    if bone.endswith("Hand"):
        return "wrist"
    if bone.endswith("Palm"):
        return "palm"
    return "finger"


def group_limits(tracks):
    return {g:{field:max(v[field] for b,v in tracks.items() if region(b)==g)
               for field in ("r99","a99")} for g in ("wrist","palm","finger")}


def compare(tracks, reference, rate):
    # The approved clip supplies the observed scale of ordinary movement in each region.
    # The 25% margin accounts for different silhouettes and the approved shorter handoff.
    limits={g:{k:max(.4,1.25*x) for k,x in v.items()} for g,v in reference.items()}
    failures=[]
    for bone,series in tracks.items():
        measured=metrics(series)
        for name,key in (("r99","r"),("a99","j")):
            limit=limits[region(bone)][name]
            if measured[name]<=limit:
                continue
            indices=np.flatnonzero(series["valid"]&(series[key]>limit))
            bands=np.split(indices,np.flatnonzero(np.diff(indices)>max(1,round(rate*.035)))+1)
            windows=[{"from":round(int(v[0])/rate,6),"to":round(int(v[-1])/rate,6),
                      "peakFrame":int(v[np.argmax(series[key][v])]),
                      "peak":float(series[key][v].max())} for v in bands if len(v)]
            failures.append({"bone":bone,"metric":name,"value":measured[name],"limit":limit,"windows":windows})
    return {"rate":rate,"status":"fail" if failures else "pass","thresholds":limits,"failures":failures,
            "summary":group_limits({b:metrics(v) for b,v in tracks.items()})}


def audit(job, out, motion, reference):
    reports=[]
    for rate in RATES:
        file=out/f"trace-{rate}.jsonl"
        if rate==60 and (out/"runtime-pose.jsonl").is_file():
            file=out/"runtime-pose.jsonl"
        else:
            trace(job,motion,file,rate)
        samples=measure(read_trace(file),rate)
        frame_csv(out/f"screen-joints-{rate}.csv",samples,rate)
        reports.append(compare(samples,reference[str(rate)],rate))
    return {"status":"pass" if all(r["status"]=="pass" for r in reports) else "fail","rates":reports}
