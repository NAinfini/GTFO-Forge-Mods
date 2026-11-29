"""Replay a session captured by Inspect.DevRecord and compare every captured frame."""
import argparse
import csv
import json
import math
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial.transform import Rotation

import inspect_trace as trace

def lines(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines() if line]

def vector(value, axes):
    return np.array([value[x] for x in axes]) if isinstance(value, dict) else np.asarray(value)

def difference(actual, expected):
    a, b = vector(actual["at"], "XYZ"), vector(expected["at"], "XYZ")
    x = Rotation.from_quat(vector(actual["rot"], "XYZW"))
    y = Rotation.from_quat(vector(expected["rot"], "XYZW"))
    return float(np.linalg.norm(a-b)*1000), float(np.rad2deg((x*y.inv()).magnitude()))

def bone(matrix, placement):
    m = np.reshape(matrix, (4, 4))
    rotation = m[:3, :3]/np.linalg.norm(m[:3, :3], axis=0)
    return {"at": m[:3, 3] - placement, "rot": Rotation.from_matrix(rotation).as_quat()}

def summarize(samples):
    if not samples:
        return [None] * 4
    return [*np.max(samples, axis=0), *np.mean(samples, axis=0)]

def compare(inputs, replay, report):
    if len(inputs) != len(replay):
        raise ValueError("offline frame count differs from take")
    with report.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["frame","time","group","max_mm","max_deg","mean_mm","mean_deg","count","game_fov",
                         "offline_fov","target_fov","projection_changed","shader_projection_error",
                         "grip_fingers_applied","off_fingers_applied"])
        digits = ("Thumb", "Index", "Middle", "Ring", "Pinky")
        for i,(actual,expected) in enumerate(zip(inputs,replay,strict=True)):
            def bones(names):
                return [difference(actual["bones"][name], bone(expected["bones"][name], expected["placement"]))
                        for name in names if name in actual["bones"] and name in expected["bones"]]

            result = {"gun":[difference(actual["gun"],expected["gun"])]}
            for p,(a,b) in enumerate(zip(actual["parts"] or [],expected["parts"])):
                result[f"part{p}"] = [difference(a,b)] if a is not None and a["shown"] and b["shown"] else []
            for side in ("Right", "Left"):
                for joint in ("Hand", "UpperArm", "LowerArm"):
                    result[side+joint] = bones((side+joint,))
                result[side+"Rolls"] = bones((side+"UpperArm_Roll", side+"LowerArm_Roll1", side+"LowerArm_Roll2"))
                result[side+"Tips"] = bones([side+d+"4" for d in digits])
                result[side+"Fingers"] = bones([side+d+str(k) for d in digits for k in range(1, 4)])
            fov=math.degrees(2*math.atan(expected["viewTanHalf"]))
            for group, values in result.items():
                writer.writerow([i,expected["time"],group,*summarize(values),len(values),actual["fov"],fov,
                                 actual["expectedFov"],actual["projectionChanged"],actual.get("projectionError"),
                                 actual["input"].get("GripFingersApplied"),actual["input"].get("OffFingersApplied")])

def store_arm_ik(row, arms):
    """Writes the arms' FinalIK calibration a captured row carries into the arm pose file, as Inspect.DevMask writes it."""
    pose=json.loads(arms.read_text(encoding="utf-8-sig"))
    i=row["input"]
    pose["ik"]={side:{"upperBasis":[i[rig]["UpperBasis"][k] for k in "XYZW"],"foreBasis":[i[rig]["ForeBasis"][k] for k in "XYZW"],
                      "foreNormalInUpper":[i[normal][k] for k in "XYZ"]}
                for side,rig,normal in (("grip","GripRig","GripForeNormalInUpper"),("off","OffRig","OffForeNormalInUpper"))}
    arms.write_text(json.dumps(pose,separators=(",",":")),encoding="utf-8")
    print(f"arm calibration of the take written into {arms}")

def store_gun_ik(row, gun):
    """Writes the forearm bend normals a captured row carries (FinalIK reads them off this gun's own hold animation, so they differ
    per gun) into the gun's read back, rig.gripArm/offArm.foreNormalInUpper, where the offline poser reads them before the arm pose
    file's."""
    doc=json.loads(gun.read_text(encoding="utf-8-sig"))
    i=row["input"]
    for arm,normal in (("gripArm","GripForeNormalInUpper"),("offArm","OffForeNormalInUpper")):
        if i.get(normal) is None:
            print(f"the take has no {normal}: {arm} keeps what it had")
            continue
        doc["rig"].setdefault(arm,{})["foreNormalInUpper"]=[i[normal][k] for k in "XYZ"]
    gun.write_text(json.dumps(doc,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print(f"forearm bend normals of the take written into {gun}")

def summary(report):
    """Prints, per bone group, the worst row's millimetres and degrees over the take, and the row of the worst angle (the first
    row's roll bones are aimed in game on the frame before the motion, which a take does not record)."""
    worst={}
    with report.open(encoding="utf-8-sig",newline="") as stream:
        for row in csv.DictReader(stream):
            if row["max_mm"]:
                mm,deg,at=worst.get(row["group"],(0.,0.,""))
                worst[row["group"]]=(max(mm,float(row["max_mm"])),*((float(row["max_deg"]),row["frame"]) if float(row["max_deg"])>deg else (deg,at)))
    print(report.parent.name+": "+"  ".join(f"{g} {mm:.1f}mm/{deg:.2f}deg@{at}" for g,(mm,deg,at) in worst.items()))

def media(inputs,take,output,gun,arms,arms_mesh,parts,posed):
    frames=output/"offline-frames"
    render_input=output/"render-input.jsonl"
    with render_input.open("w",encoding="utf-8") as f:
        for actual, offline in zip(inputs, lines(posed), strict=True):
            if "fpsGpuProjection" in actual:
                offline.update(fpsGpuProjection=actual["fpsGpuProjection"], nativeNear=actual["near"])
            f.write(json.dumps(offline)+"\n")
    command=[trace.blender(),"-b","--factory-startup","--python-exit-code","1","--python",
             str(trace.TOOLS/"inspect_render.py"),"--",str(gun),str(parts),str(arms_mesh),str(arms),
             str(render_input),str(frames),"960","540"]
    subprocess.run(command,check=True)
    sides=output/"pairs"
    sides.mkdir(exist_ok=True)
    shown=[i for i,row in enumerate(inputs) if (take/row["shot"]).is_file()]
    if len(shown)<len(inputs):
        print(f"{len(inputs)-len(shown)} of {len(inputs)} rows have no screenshot in the take (deleted after recording): only {len(shown)} pairs drawn")
    offsets=[]
    for i in shown:
        row=inputs[i]
        im=Image.new("RGB",(2880,576),"#171b22")
        d=ImageDraw.Draw(im)
        game,offline=take/row["shot"],frames/f"{i:04d}.png"
        for j,frame in enumerate((Image.open(game),Image.open(offline),trace.outline(game,offline))):
            im.paste(frame.convert("RGB").resize((960,540),Image.Resampling.LANCZOS),(j*960,36))
        found=trace.picture_offset(game,offline)
        line=f"row {i} t={row['input']['ClipTime']:.3f}: "+("nothing drawn offline" if found is None else
             "shift ({:+d}, {:+d}) px, outline to the game's edges median {:.1f} px, 90% {:.1f} px".format(*found))
        offsets.append(line)
        d.text((10,10),f"GTFO  {row['input']['Time']:.3f} s",fill="white")
        d.text((970,10),"Offline replay",fill="white")
        d.text((1930,10),"Offline outline on GTFO   "+line,fill="white")
        im.save(sides/f"{i:04d}.jpg",quality=94,subsampling=0)
    (output/"shots.txt").write_text("# (dx, dy): how far the offline picture moves to lie on the game's (right, down); pixels at 960 x 540\n"+"\n".join(offsets)+"\n",encoding="utf-8")
    print("\n".join(offsets))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("take",type=Path)
    parser.add_argument("motion",type=Path)
    parser.add_argument("gun",type=Path)
    parser.add_argument("rig",type=Path)
    parser.add_argument("arms",type=Path)
    parser.add_argument("out",type=Path)
    parser.add_argument("--backend",type=Path,required=True)
    parser.add_argument("--arms-mesh",type=Path)
    parser.add_argument("--parts",type=Path)
    parser.add_argument("--native-targets",action="store_true",
                        help="Replay a legacy build that let the native holder's targets win.")
    parser.add_argument("--store-arm-ik",action="store_true",
                        help="write the take's arm calibration into the arm pose file first (the offline poser reads it there)")
    parser.add_argument("--store-gun-ik",action="store_true",
                        help="write the take's forearm bend normals into the gun's read back first (they differ per gun)")
    a=parser.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    inputs=lines(a.take/"frames.jsonl")
    if not inputs:
        parser.error("take has no captured frames")
    if a.store_arm_ik:
        store_arm_ik(inputs[0],a.arms)
    if a.store_gun_ik:
        store_gun_ik(inputs[0],a.gun)
    def replay_take(directory, samples):
        directory.mkdir(exist_ok=True)
        replay=directory/"offline.jsonl"
        command=["dotnet",*[str(x) for x in (a.backend,"--trace-inspect",a.motion,a.gun,a.rig,a.arms,replay)]]
        if samples is None:  # what an authoring run without a capture plays: the clip's own times, the read-back hold
            command+=["--times",",".join(format(r["input"]["ClipTime"],".9f") for r in inputs),"--frames"]
        else:
            holder=directory/"holder-samples.json"
            holder.write_text(json.dumps(samples),encoding="utf-8")
            command+=["--times",",".join(format(r["input"]["Time"],".9f") for r in inputs),"--holder-samples",str(holder)]
        subprocess.run(command,check=True)
        compare(inputs,lines(replay),directory/"comparison.csv")
        summary(directory/"comparison.csv")
        return replay

    samples=[dict(r["input"],RecordedBones=r["bones"],ReplayNativeTargets=a.native_targets) for r in inputs]
    replay=replay_take(a.out,samples)
    if not a.native_targets:
        replay_take(a.out/"before-holder-only", [dict(row,After=None) for row in samples])
        replay_take(a.out/"no-capture", None)
    if a.arms_mesh and a.parts:
        media(inputs,a.take,a.out,a.gun,a.arms,a.arms_mesh,a.parts,replay)

if __name__=="__main__":
    main()
