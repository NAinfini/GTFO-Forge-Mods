"""Build the ForgeHUD Thunderstore zip from the Release build output; never publishes.

    python Mods/ForgeHUD/tools/package_release.py --artifacts-path <dotnet artifacts> --output <folder>

The zip carries the DLL, its lang folder and the metadata below. Then check the whole release set with Mods/Build/verify_release.py.
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "Build"))
import package_common


METADATA = ("manifest.json", "icon.png", "README.md", "DEVELOPERS.md", "CHANGELOG.md", "LICENSE", "NOTICE")


def extra(folder: Path, built: Path) -> dict[str, Path]:
    return package_common.lang_files(folder)


if __name__ == "__main__":
    raise SystemExit(package_common.main("ForgeHUD", ("ForgeHUD.dll",), extra, METADATA))
