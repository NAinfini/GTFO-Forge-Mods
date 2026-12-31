"""Prepare the local headless MFG 1.8.2.67 runtime for ForgeFrameGen.

Source: single_module.cpp OverlayAllowed() returns
gOwnsBackend && !optiscaler_host::UiHidden(). The pinned binary's function
starts at RVA 0x151DE0 (file offset 0x1511E0). Its conditional jump at
RVA 0x151DEE reaches the existing false-return epilogue. Force that branch,
preserving the function prologue, unwind metadata and all backend ownership.
"""
import argparse
import hashlib
from pathlib import Path

ORIGINAL_SHA256 = "b61d7f8441a369b2b2c795b73ed4a17d2ca379ed26ab48f45bd31c50a442089a"
FUNCTION_OFFSET = 0x1511E0
EXPECTED_FUNCTION = bytes.fromhex(
    "40 53 48 83 ec 20 32 db 38 1d 9a 26 99 00 74 0b e8 cb 38 f1 ff "
    "84 c0 75 02 b3 01 8a c3 48 83 c4 20 5b c3"
)
BRANCH_OFFSET = FUNCTION_OFFSET + 14

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.original.resolve() == args.output.resolve():
        raise SystemExit("Original and output must be different files.")
    data = bytearray(args.original.read_bytes())
    if hashlib.sha256(data).hexdigest() != ORIGINAL_SHA256:
        raise SystemExit("Unsupported MFG Unlocker binary. Original SHA-256 mismatch.")
    if data[FUNCTION_OFFSET:FUNCTION_OFFSET + len(EXPECTED_FUNCTION)] != EXPECTED_FUNCTION:
        raise SystemExit("OverlayAllowed function bytes differ from the verified build.")
    data[BRANCH_OFFSET] = 0xEB  # JE -> JMP to the unchanged false-return epilogue
    args.output.write_bytes(data)
    print(f"Headless MFG SHA-256: {hashlib.sha256(data).hexdigest()}")

if __name__ == "__main__":
    main()
