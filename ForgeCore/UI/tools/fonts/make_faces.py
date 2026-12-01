"""Cuts the variable Noto Serif fonts to the fixed weights the kit's Serif face uses: NotoSerifRegular.ttf (400) and NotoSerifSemiBold.ttf
(600), and Noto Serif SC at the same weights cut down to the characters of Glow Sans SC Condensed (common) plus ASCII, like the kit's other
Chinese face. Checks first that every downloaded font is a TrueType file. Run by build_fonts.ps1:
    python Mods/ForgeCore/UI/tools/fonts/make_faces.py <Source/mods folder> <output folder>
Inputs (local only, never in Git): fonts-notoserif/NotoSerif-VF.ttf, fonts-notoserifsc/NotoSerifSC-VF.ttf, fonts-zh/GlowSansSC-Condensed-Medium-common.ttf.
Needs fontTools."""
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer


def cut(source, axes, name, out, characters=None):
    font = instancer.instantiateVariableFont(TTFont(source), axes)
    if characters is not None:
        options = subset.Options()
        options.layout_features = ["*"]
        options.name_IDs = ["*"]
        options.notdef_outline = True
        cutter = subset.Subsetter(options)
        cutter.populate(unicodes=characters)
        cutter.subset(font)
    file = name.replace(" ", "")
    for record in font["name"].names:
        if record.nameID in (1, 4, 16):
            record.string = name
        elif record.nameID == 6:
            record.string = file
    font.save(out / (file + ".ttf"))


def main(sources, out):
    out.mkdir(parents=True, exist_ok=True)
    for path in sources.glob("fonts-*/*.ttf"):
        with open(path, "rb") as handle:
            if handle.read(4) != b"\x00\x01\x00\x00":
                raise SystemExit(str(path) + " is not a TrueType font")
    common = set(TTFont(sources / "fonts-zh/GlowSansSC-Condensed-Medium-common.ttf").getBestCmap()) | set(range(32, 127))
    serif = sources / "fonts-notoserif/NotoSerif-VF.ttf"
    serif_sc = sources / "fonts-notoserifsc/NotoSerifSC-VF.ttf"
    cut(serif, {"wght": 400, "wdth": 100}, "NotoSerif Regular", out)
    cut(serif, {"wght": 600, "wdth": 100}, "NotoSerif SemiBold", out)
    cut(serif_sc, {"wght": 400}, "NotoSerifSC Regular common", out, common)
    cut(serif_sc, {"wght": 600}, "NotoSerifSC SemiBold common", out, common)
    print("FACES_CUT " + str(out))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
