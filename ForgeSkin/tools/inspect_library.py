"""Build a local ForgeSkin inspect motion from a standard-library FBX (tools/README.md "Library animations from Blender").

    python inspect_library.py <candidate> <gear> --candidates <list.csv | index.csv> --out artifacts/<folder>
        [--approved-reference <folder with view-reference.json and screen-reference.json>] [--sheet] [--preview] ...
"""
import argparse
import csv
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import zipfile

sys.dont_write_bytecode = True
import inspect_trace as trace

TOOLS = Path(__file__).resolve().parent
ARTIFACTS = TOOLS.parents[2] / "artifacts"
APPROVED_VIEW = ARTIFACTS / "reports/inspect-library/batch/approved-framing"


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def write(path, data):
    Path(path).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def replay(options, job, motion, posed, audit=None):
    args = ("--trace-inspect", motion, job["gun"], job["rig"], job["arms"], posed,
            "--times", ",".join(f"{i / 60:.9f}" for i in range(job["frames"])), "--frames")
    if audit is not None:
        args = (*args, "--inspect-audit", audit)
    result = subprocess.run(["dotnet", str(options.backend), *map(str, args)])
    if result.returncode != 2 or audit is None or not audit.is_file():
        result.check_returncode()
    return result.returncode == 0


def previews(job, out, ffmpeg):
    from PIL import Image, ImageDraw

    source = job["reference"]
    frames = out / "frames"
    selection = job["stages"]
    sheet = Image.new("RGB", (1920, len(selection) * 580), "#17191d")
    draw = ImageDraw.Draw(sheet)
    for row, index in enumerate(selection):
        still = frames / f"reference-{index:04}.png"
        subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", source,
                        "-vf", f"select=eq(n\\,{index}),scale=960:540", "-frames:v", "1", str(still)], check=True)
        for col, path in enumerate((still, frames / f"{index:04}.png")):
            with Image.open(path) as im:
                sheet.paste(im.resize((960, 540), Image.Resampling.LANCZOS), (960 * col, row * 580 + 40))
        draw.text((20, row * 580 + 14), f"REFERENCE    {index / 60:.3f} s", fill="white")
        draw.text((980, row * 580 + 14), f"FORGESKIN    {index / 60:.3f} s", fill="white")
    sheet.save(out / "reference-five.jpg", quality=96, subsampling=0)
    layout = ("[0:v]fps=60,scale=960:540,setsar=1[a];[1:v]scale=960:540,setsar=1[b];"
              "[a][b]hstack=shortest=1,pad=1920:1080:0:270:color=0x17191d")
    subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", source, "-framerate", "60",
                    "-i", str(frames / "%04d.png"), "-filter_complex", layout, "-an", "-c:v", "libx264",
                    "-crf", "15", "-pix_fmt", "yuv420p", str(out / "reference.mp4")], check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("candidate")
    ap.add_argument("gear", type=int)
    ap.add_argument("--candidates", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--library", type=Path, help="override the directory containing the standard FBX")
    ap.add_argument("--source-root", type=Path, help="override Forge's read-only Source root")
    ap.add_argument("--backend", type=Path, default=ARTIFACTS / "dotnet/bin/ForgeSkin.Backend/release_win-x64/ForgeSkin.Backend.dll",
                    help="use an existing ForgeSkin.Backend.dll")
    ap.add_argument("--blender")
    ap.add_argument("--magnification", type=float, default=1.35)
    ap.add_argument("--intro", type=float, default=.3)
    ap.add_argument("--return-seconds", type=float, default=.90)
    ap.add_argument("--calibration", type=Path, help="reuse a previously authored upstream pose and framing")
    ap.add_argument("--name", help="unique local package and clip ID when authoring multiple clips on one gear")
    ap.add_argument("--preview", action="store_true")
    ap.add_argument("--sheet", action="store_true", help="render the five catalog stages only; audit still covers every frame")
    ap.add_argument("--standoff", type=float, default=0., help="mid-clip axial standoff for different target weapon proportions, metres")
    ap.add_argument("--motion", type=Path, help="fit contacts on an existing authored clip without changing gun or camera tracks")
    ap.add_argument("--contact-passes", type=int, default=3)
    ap.add_argument("--contact-seed", type=Path, help="polish residual contacts from a verified intermediate; compare to --motion")
    ap.add_argument("--support-guide", type=Path, help="local correction to free a view of the supporting hand")
    ap.add_argument("--contacts", type=Path, help="seated palm contacts on the target weapon for an authored phase")
    ap.add_argument("--grip-map", type=Path, help="part-local palm contacts and contact phases for an existing motion")
    ap.add_argument("--visual-baseline", type=Path, help="compare new non-contact events to a saved audit")
    ap.add_argument("--source-width", type=Path, help="optional source silhouette and visibility data for the audit")
    ap.add_argument("--approved-reference", type=Path, default=APPROVED_VIEW,
                    help="directory with view-reference.json and screen-reference.json from the approved replay")
    ap.add_argument("--visible-guides", type=Path, help="phase corrections for contacts reviewed in the item camera")
    ap.add_argument("--reframe", action="store_true", help="reframe --motion without running the contact solver")
    ap.add_argument("--ffmpeg", default="ffmpeg")
    opts = ap.parse_args()
    if not all(math.isfinite(x) and x > 0 for x in (opts.intro, opts.return_seconds, opts.magnification)):
        ap.error("timing and magnification must be positive and finite")
    if opts.contact_passes < 0 or (opts.contact_passes == 0 and not opts.contact_seed):
        ap.error("zero contact passes requires --contact-seed")
    if opts.grip_map and (not opts.motion or opts.contact_seed or opts.support_guide):
        ap.error("--grip-map requires --motion and its own contact solve")
    if not 0 <= opts.standoff <= .15:
        ap.error("--standoff expects 0 to 0.15 metres")
    if opts.reframe and not opts.motion:
        ap.error("--reframe requires --motion")
    approved = opts.approved_reference.resolve()
    if not all((approved / name).is_file() for name in ("view-reference.json", "screen-reference.json")):
        ap.error("approved reference replay required; generate it with the Blender worker reference stage")
    out = opts.out.resolve()
    if not out.is_relative_to(ARTIFACTS) or out == ARTIFACTS:
        ap.error("--out must be a directory under this checkout's artifacts/")
    # Either a selection list (编号, 标准FBX, 60fps视频帧数, 竖直FOV_deg, 许可, 参考视频, 五格帧号) or the standard library's own
    # index.csv beside its FBX files (文件, 60fps帧数, 竖直视角_deg, 许可), where the candidate is the FBX file name.
    candidates = opts.candidates.resolve()
    with candidates.open(encoding="utf-8-sig", newline="") as f:
        match = next((r for r in csv.DictReader(f) if opts.candidate in (r.get("编号"), r.get("文件"), Path(r.get("文件") or "-").stem)), None)
    if not match:
        ap.error("candidate not found")
    if "编号" not in match:
        match = {"编号": opts.candidate, "标准FBX": str(candidates.parent / match["文件"]), "60fps视频帧数": match["60fps帧数"],
                 "竖直FOV_deg": match["竖直视角_deg"], "许可": match["许可"], "参考视频": "", "五格帧号": ""}
    if not match["五格帧号"]:  # five stages for the preview sheet, evenly through the clip
        last = int(match["60fps视频帧数"]) - 1
        match["五格帧号"] = " ".join(str(round(last * k / 4)) for k in range(5))
    ref = Path(match["标准FBX"])
    if opts.library:
        ref = opts.library.resolve() / ref.name
    root = opts.source_root.resolve() if opts.source_root else trace.source_root()
    gun, rig = trace.gun_files(root, opts.gear)
    arm_root = root / "forge-skin/inspect-rigs"
    frames = int(match["60fps视频帧数"])
    if frames < 4:
        ap.error("at least four 60 FPS frames are needed")
    opts.backend = opts.backend.resolve()
    paths = [ref, Path(gun), Path(rig), arm_root / "arms-pose.json", arm_root / "arms-mesh.json"]
    if opts.preview and not match["参考视频"]:
        ap.error("--preview needs a reference video (the selection list's 参考视频); the standard index has none")
    if opts.preview:
        paths.append(Path(match["参考视频"]))
    for p in (*paths, opts.backend):
        if not p.is_absolute() or not p.is_file():
            ap.error(f"missing absolute local input: {p}")
    name = opts.name or f"look-{opts.gear}-local"
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name):
        ap.error("--name uses lowercase ASCII letters, digits and hyphens")
    started = time.perf_counter()
    out.mkdir(parents=True, exist_ok=True)
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    os.environ["BLENDER_USER_RESOURCES"] = str(out / "blender-user")
    job = {"candidate": opts.candidate, "name": name, "gear": opts.gear, "out": str(out), "source": str(ref), "gun": gun,
           "rig": str(rig), "arms": str(paths[3]), "mesh": str(paths[4]), "parts": str(root / "game-models/GearParts"),
           "frames": frames, "fov": float(match["竖直FOV_deg"]), "license": match["许可"],
           "reference": match["参考视频"], "stages": [int(i) for i in match["五格帧号"].split()],
           "magnification": opts.magnification, "intro": opts.intro, "return": opts.return_seconds,
           "calibration": str(opts.calibration.resolve()) if opts.calibration else None, "preview": opts.preview,
           "viewReference": str(approved / "view-reference.json"), "screenReference": str(approved / "screen-reference.json")}
    if opts.visible_guides:
        job["visibleGuides"] = read(opts.visible_guides.resolve())
    if opts.source_width:
        measure = read(opts.source_width.resolve())
        if len(measure["width"]) != frames or any(not 0 < x <= 1 for x in measure["width"]):
            ap.error("--source-width requires one normalized width per 60 fps frame")
        write(out / "source-width.json", measure)
    job["sheet"] = opts.sheet
    job["backend"] = str(opts.backend)
    job["contactPasses"] = opts.contact_passes
    if opts.contact_seed:
        job["contactSeed"] = str(opts.contact_seed.resolve())
        job["residualPolish"] = True
    if opts.support_guide:
        job["supportShift"] = read(opts.support_guide.resolve())
    job["standoff"] = opts.standoff
    job["contacts"] = str(opts.contacts.resolve()) if opts.contacts else None
    if opts.grip_map:
        job["gripMap"] = read(opts.grip_map.resolve())
    jobfile = out / "job.json"
    write(jobfile, job)
    blender = opts.blender or trace.blender()

    def worker(stage):
        with (out / f"{stage}.log").open("w", encoding="utf-8") as log:
            result = subprocess.run([blender, "-b", "--factory-startup", "--python-exit-code", "1",
                                     "--python", str(TOOLS / "inspect_library_blender.py"),
                                     "--", stage, str(jobfile)], stdout=log, stderr=subprocess.STDOUT)
        if result.returncode:
            raise RuntimeError(f"Blender stage {stage} failed: {out / (stage + '.log')}")

    hold = out / "hold.json"
    stock_fov = math.degrees(2 * math.atan(float(read(rig)["rig"]["tanHalf"])))
    write(hold, {"gear": [opts.gear], "fov": stock_fov, "gun": [{"t": 0}, {"t": (frames - 1) / 60}]})
    replay(opts, job, hold, out / "hold.jsonl")
    worker("pose")
    draft = out / "draft.json"
    if opts.motion:
        previous = read(opts.motion.resolve())
        if previous.get("gear") != [opts.gear] or len(previous["gun"]) != frames:
            ap.error("--motion does not match the target gear or source duration")
        if opts.reframe:
            previous.pop("placementXY", None)
            previous.pop("itemFovScale", None)
        write(draft, previous)
    if (not opts.motion or opts.reframe) and "placementXY" not in read(draft):
        replay(opts, job, draft, out / "draft.jsonl")
    motion = out / f"{name}.json"
    if opts.motion and not opts.reframe:
        write(motion, read(draft))
    else:
        worker("view")
    if not opts.reframe:
        replay(opts, job, motion, out / "runtime-pose-before.jsonl")
        worker("contact")
    shared_audit = out / "shared-audit.json"
    shared_pass = replay(opts, job, motion, out / "runtime-pose.jsonl", shared_audit)
    worker("scene")
    if opts.preview:
        previews(job, out, opts.ffmpeg)
    audit_path = out / "audit.json"
    audit = read(audit_path)
    if opts.visual_baseline:
        baseline = read(opts.visual_baseline.resolve())
        thresholds = {name: value for name, value in audit["thresholds"].items()
                      if name != "foreground" or name in baseline["thresholds"]}
        if (baseline["candidate"], baseline["gear"], len(baseline["frames"]), baseline["thresholds"]) != (
                audit["candidate"], audit["gear"], len(audit["frames"]), thresholds):
            ap.error("--visual-baseline must match the candidate, capture, and thresholds")
        def event(item):
            return item["frame"], item["rule"], item["region"]
        contact_rules = {"penetration", "hands_overlap"}
        known = {event(failure) for failure in baseline["failures"]}
        audit["newVisualEvents"] = [failure for failure in audit["failures"]
                                    if failure["rule"] not in contact_rules and event(failure) not in known]
        write(audit_path, audit)
    contact_rules = {"penetration", "hands_overlap"}
    if opts.visual_baseline:
        passed = (audit["status"] != "incomplete" and not audit["newVisualEvents"]
                  and not any(p["rule"] in contact_rules for p in audit["failures"])
                  and audit["screenRhythm"]["status"] == "pass")
    else:
        passed = audit["status"] == "pass"
    passed = passed and shared_pass
    audit_status = "pass" if passed else "fail"
    label = "本机检视"
    manifest = {"schema": 1, "id": name, "name": f"{opts.gear} · {label}", "version": "1.0.0",
                "target": {"gearId": opts.gear}, "materials": [], "attachments": [], "parts": [], "sounds": []}
    if passed:
        with zipfile.ZipFile(out / f"{name}.forgeskin", "w", zipfile.ZIP_DEFLATED) as bundle:
            bundle.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False))
            bundle.write(motion, f"inspect/{motion.name}")
    moving_parts = read(out / "source-readings.json")["partsNeedingContactReview"]
    if moving_parts and not opts.calibration:
        print("Local draft: review unbound source parts: " + ", ".join(moving_parts), file=sys.stderr)
    write(out / "receipt.json", {"candidate": opts.candidate, "gear": opts.gear,
                                 "license": job["license"], "unmappedParts": list(moving_parts) if not opts.calibration else [],
                                 "calibrated": bool(opts.calibration), "auditStatus": audit_status,
                                 "visibleContactCandidates": audit.get("visibleContact", {}).get("candidates", 0),
                                 "seconds": time.perf_counter() - started})
    print(out)


if __name__ == "__main__":
    main()

