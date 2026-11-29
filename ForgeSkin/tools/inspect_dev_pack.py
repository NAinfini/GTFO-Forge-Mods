"""Development: every inspect motion in Core/inspect as one skin pack, for a plugin built with -p:ForgeSkinInspectBuiltin=false.

    python inspect_dev_pack.py <out.forgeskin>

The pack keeps the motions' own names, so a hot reload of it replaces them all at once and a motion deleted from Core/inspect
leaves the game with the next reload."""
import json
import sys
import zipfile
from pathlib import Path

core = Path(__file__).resolve().parents[1] / "Core" / "inspect"
out = Path(sys.argv[1])
manifest = {"schema": 1, "id": "inspect-dev", "name": "检视动作（开发）", "version": "1.0.0", "target": {"gearId": 14},
            "materials": [], "attachments": [], "parts": [], "sounds": []}
clips = sorted(core.glob("*.json"))
out.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False))
    for f in clips:
        z.write(f, f"inspect/{f.name}")
print(f"{out}: {len(clips)} motions")
