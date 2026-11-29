"""Build a motion's staged layer (MAG_STAGE) as it stands and write it: python layer_write_stage.py <motion>
Writes Core and saves the layer only if the motion and its saved layer are what they were when the run began (lay_common.finish)."""
import os, sys
from lay_common import L, PROJECT, finish, frame_at, motion_file, seen, im
im.usage(__doc__, 1)

if not os.environ.get("MAG_STAGE"):
    sys.exit("run with MAG_STAGE=1: this writes the staged layer")
m = sys.argv[1]
s0 = seen(m)
base, layer, base_bytes = L.base_of(PROJECT, m, motion_file(m))
finish(m, base, base_bytes, layer, frame_at(m), s0)
