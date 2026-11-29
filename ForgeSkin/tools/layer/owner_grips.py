"""所有者在动作台亲手调过的左手握法，按别的枪的部件盒子重新落位，给做动作的代理当起始握法。

    python Mods/ForgeSkin/tools/layer/owner_grips.py fit <motion> <type> [--like <样板>] [--part P] [--time T] [--turn DEG [--axis x|y|z]] [--apply OUT]
    python Mods/ForgeSkin/tools/layer/owner_grips.py list
    python Mods/ForgeSkin/tools/layer/owner_grips.py check

<type>（握法类）：
  bolt   侧面拉机柄（拳握，拇指和食指卡机柄）           部件 handle
  mag    展示弹匣，按盒子自动分 box 短宽 / slim 细长 / drum 弹鼓   部件 @mag
  pull   拔弹匣时抓匣（掌贴匣前面，四指绕右侧）         部件 @mag
  slap   拍匣底到位（手腕在枪托一侧、手指朝枪口，掌心朝上拍）  部件 @mag（插在枪里那一刻）
  pinch  重武器拔出/插回时捏弹匣                        部件 @mag
  push   拇指把弹壳/子弹推进装弹口（四指握拳、拇指伸出）  部件 shell / @round（在装弹口那一刻）
  shell  两指夹弹壳（拇指尖和食指尖夹实）                部件 shell，写的是部件在左手里的键
  round  两指夹子弹（同上，步枪子弹）                    部件 @round

输出：手类（bolt mag pull slap pinch push）是一条左手关键帧，写在部件帧（in = 部件，pos/rot 按动作手键的写法，fingers 原样）；
夹类（shell round）是部件在左手里的键（move.<部件>，in = off）加左手手指。--apply OUT 写一份套好的动作：手类用动作台的修正层
（layer.py）把那一刻所在的整段握持换掉（先按离线回放把部件帧换成那一段手键原来的帧，段首段尾平滑接上，肘键不动）；夹类把那一刻
所在的、部件跟着左手的整段键换掉，手指同段换掉。--time 不给时取左手握这个部件那一段中间的键（pull、slap、push 这种瞬间的握法
一定要给 --time）。--turn DEG [--axis x|y|z] 把手绕过部件盒子中心的部件轴转（默认竖轴 y），按前臂扭转挑（规则：不定手心朝哪，按扭转选，±45° 内）。

落位：部件帧的轴就是枪的轴（x 右、y 上、z 朝枪口），手的转向照抄；位置 = 目标部件盒子的锚点 + 样板那把枪上手到锚点的同一段毫米
（手不随部件缩放）。弹匣类（mag pull slap pinch）在弹匣自己的轴里落位：斜插的弹匣先按节点转向换回自己的轴再取锚点。手指照抄。握着的东西和手穿一点是对的，不推开手指。

check：把同类样板互相套到对方的枪上，和所有者在那把枪上调的比（毫米、度）：这套落位规则在他自己的枪之间差多少。
"""
import argparse
import copy
import glob
import json
import math
import sys
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
import inspect_motion as im  # noqa: E402

# 所有者调的握法（11-26、11-27 动作台）。lo/hi：那把枪上这个部件的网格盒子（部件帧，米）；pos/rot：左手键（部件帧）；
# elbow：他那一刻的肘目标（部件帧，拉机柄有）；partInHand：夹类部件在左手里的键；push 的 pos/rot 写在「部件中心、枪的轴」里（部件自己绕长轴转多少不算）。long-mag-42/62 是他调的原样（之后按扭转规则又被转过，见 GUIDE.md）。
OWNER = {
    "long-chamber-14": {"gear": 14, "type": "bolt", "time": 1.55, "in": "handle", "lo": [-0.05854, -0.01747, -0.09814], "hi": [-0.01274, 0.03226, 0.01847], "pos": [-0.08459, -0.13325, 0.03225], "rot": [0.7446582, -0.6643989, -0.040092, -0.049506], "fingers": {"index": [0.5695, 0.7919, 1.0], "little": [0.479, 0.7479, 0.521], "middle": [0.6612, 0.7659, 0.8717], "oppose": 0.0, "ring": [0.6234, 0.8528, 0.758], "splay": [0.0, 0.0, 0.0, 0.1493], "spread": 0.15, "thumb": [0.1, 0.15, 0.3362]}, "elbow": [-0.02932, -0.49005, 0.01436]},
    "long-chamber-42": {"gear": 42, "type": "bolt", "time": 1.55, "in": "handle", "lo": [-0.05381, -0.01263, -0.08892], "hi": [-0.0115, 0.01741, 0.04147], "pos": [-0.11492, -0.11921, 0.05501], "rot": [0.7073262, -0.6981432, 0.0470916, -0.1003395], "fingers": {"index": [0.8191, 0.4894, 0.7152], "little": [0.9473, 0.5951, 0.1416], "middle": [1.0, 0.5774, 0.7724], "oppose": 0.0, "ring": [1.0, 0.7408, 0.4439], "splay": [0.0576, 0.0, 0.56, 0.157], "spread": 0.2138, "thumb": [0.1, 0.15, 0.1]}, "elbow": [-0.12606, -0.48275, 0.05979]},
    "long-chamber-62": {"gear": 62, "type": "bolt", "time": 1.55, "in": "handle", "lo": [-0.06328, 0.00642, -0.10022], "hi": [-0.01358, 0.03092, -0.00023], "pos": [-0.0992, -0.1326, 0.01988], "rot": [0.698027, -0.7093254, 0.0051967, -0.0979224], "fingers": {"index": [0.5302, 0.9056, 0.4727], "little": [1.0, 0.3779, 0.4849], "middle": [1.0, 0.5351, 0.647], "oppose": 0.0, "ring": [1.0, 0.5036, 0.6667], "splay": [0.0, 0.0, 1.0, 0.3809], "spread": 0.15, "thumb": [0.0, 0.15, 0.1]}, "elbow": [-0.04675, -0.48908, -0.00552]},
    "rifle-round-catch-5": {"gear": 5, "type": "bolt", "time": 0.783, "in": "handle", "lo": [-0.01627, -0.01048, -0.03084], "hi": [0.01627, 0.01048, 0.03084], "pos": [-0.08549, -0.13453, 0.08307], "rot": [0.5735902, -0.8109911, -0.0863597, 0.0763527], "fingers": {"index": [0.075, 1.0, 0.7], "little": [0.95, 1.0, 0.75], "middle": [0.85, 1.0, 0.75], "oppose": 0.35, "ring": [0.9, 1.0, 0.75], "spread": 0.15, "thumb": [0.2, 0.1339, 0.3]}, "elbow": [-0.101, -0.421, 0.041]},
    "compact-charge-60@1.617": {"gear": 60, "type": "bolt", "time": 1.617, "in": "ch", "lo": [-0.01213, -0.00932, -0.05955], "hi": [0.01347, 0.01938, 0.00932], "pos": [-0.152436, -0.067183, 0.002128], "rot": [0.3372839, -0.9304048, -0.0987061, -0.1041331], "fingers": {"thumb": [0.0, 0.6331, 0.45], "index": [0.3436, 0.8, 0.6], "middle": [0.9, 0.85, 0.6], "ring": [0.92, 0.85, 0.6], "little": [0.95, 0.85, 0.6], "splay": [-0.247, 0.0, 0.0, 0.0], "spread": 0.2017, "oppose": 0.8594}, "elbow": [-0.42979, -0.30133, 0.0444]},
    "long-mag-42": {"gear": 42, "type": "box", "time": 1.897, "in": "@mag", "lo": [-0.02303, -0.1686, -0.12265], "hi": [0.02311, 0.01089, 0.00451], "pos": [-0.09377, -0.19901, -0.11083], "rot": [-0.239599, 0.093565, 0.966197, -0.017351], "fingers": {"index": [0.5093, 0.3, 0.18], "little": [0.3463, 0.38, 0.24], "middle": [0.5149, 0.35, 0.2], "oppose": 0.15, "ring": [0.4624, 0.38, 0.22], "splay": [0.5318, 0.0, 0.2015, -0.3995], "spread": 0.4, "thumb": [0.0, 0.25, 0.1]}},
    "long-mag-62": {"gear": 62, "type": "box", "time": 1.897, "in": "@mag", "lo": [-0.02303, -0.1686, -0.12265], "hi": [0.02311, 0.01089, 0.00451], "pos": [-0.07726, -0.20965, -0.1202], "rot": [-0.273175, 0.011575, 0.958844, -0.07655], "fingers": {"index": [0.4006, 0.3, 0.18], "little": [0.6386, 0.2539, 0.0], "middle": [0.4823, 0.3276, 0.2], "oppose": 0.9742, "ring": [0.4883, 0.2915, 0.22], "splay": [0.6853, 0.0, 0.0, 0.0], "spread": 0.3173, "thumb": [0.0, 0.0333, 0.6272]}},
    "rifle-mag-check-5": {"gear": 5, "type": "slim", "time": 1.963, "in": "@mag", "lo": [-0.02026, -0.20955, -0.07073], "hi": [0.02026, 0.00536, 0.00861], "pos": [0.07509, -0.18464, -0.09436], "rot": [0.6743821, -0.2129936, 0.217457, -0.6727221], "fingers": {"index": [0.4275, 0.4985, 0.25], "little": [0.7116, 0.0, 0.3], "middle": [0.5721, 0.3698, 0.4854], "oppose": 0.1, "ring": [0.6071, 0.42, 0.25], "splay": [1.0, 0.0, 0.2142, -1.0], "spread": 0.55, "thumb": [0.1, 0.1, 0.4302]}},
    "rifle-mag-check-12": {"gear": 12, "type": "drum", "time": 1.963, "in": "@mag", "lo": [-0.07369, -0.21553, -0.08432], "hi": [0.07365, 0.00437, 0.0253], "pos": [-0.01361, -0.27577, -0.09108], "rot": [0.6830127, -0.1830129, -0.6830126, 0.1830129], "fingers": {"index": [0.3024, 0.3, 0.15], "little": [0.0, 0.3, 0.2], "middle": [0.2707, 0.3, 0.15], "oppose": 0.5231, "ring": [0.1766, 0.3, 0.15], "splay": [0.4172, 0.0, 0.0, 0.0], "spread": 1.0, "thumb": [0.3789, 0.3, 0.2]}},
    "highcal-mag-check-63@0.7": {"gear": 63, "type": "pull", "time": 0.7, "in": "@mag", "lo": [-0.01388, -0.12948, -0.08238], "hi": [0.01388, 0.01897, 0.01165], "pos": [-0.01549, -0.13501, 0.03624], "rot": [0.090315, -0.527974, -0.661148, 0.525328], "fingers": {"index": [0.4909, 0.4285, 0.2109], "little": [0.4834, 0.3758, 0.185], "middle": [0.4693, 0.3977, 0.1935], "oppose": 0.1435, "ring": [0.4726, 0.385, 0.19], "spread": 0.465, "thumb": [0.0935, 0.2176, 0.1176]}},
    "highcal-mag-check-63@3.45": {"gear": 63, "type": "slap", "time": 3.45, "in": "@mag", "lo": [-0.01388, -0.12948, -0.08238], "hi": [0.01388, 0.01897, 0.01165], "pos": [0.01856, -0.21837, -0.0336], "rot": [0.370656, 0.077043, -0.885703, 0.268718], "fingers": {"index": [0.251, 0.282, 0.201], "little": [0.314, 0.214, 0.152], "middle": [0.268, 0.244, 0.167], "oppose": 0.046, "ring": [0.303, 0.203, 0.139], "splay": [-0.132, -0.113, -0.075, -0.03], "spread": 0.325, "thumb": [0.081, 0.33, 0.158]}},
    "heavy-magtoss-16@0.767": {"gear": 16, "type": "pinch", "time": 0.767, "in": "@mag", "lo": [-0.02026, -0.26096, -0.0852], "hi": [0.02026, 0.00648, 0.05033], "pos": [-0.07429, -0.24801, 0.00539], "rot": [-0.627362, 0.732287, 0.264625, 0.012068], "fingers": {"index": [0.4869, 0.3684, 0.6005], "little": [0.8448, 0.0765, 0.0], "middle": [0.5369, 0.3821, 1.0], "oppose": 0.0, "ring": [0.5869, 0.5391, 0.6227], "splay": [0.0, 0.0, 0.0, -0.7779], "spread": 0.1, "thumb": [0.0, 0.0, 0.0]}},
    "heavy-magtoss-16@3.467": {"gear": 16, "type": "pinch", "time": 3.467, "in": "@mag", "lo": [-0.02026, -0.26096, -0.0852], "hi": [0.02026, 0.00648, 0.05033], "pos": [-0.04699, -0.26662, 0.03868], "rot": [0.499699, -0.671944, -0.48068, 0.260267], "fingers": {"index": [0.5706, 0.3684, 0.1874], "little": [0.8052, 0.4058, 0.2311], "middle": [0.7166, 0.3821, 0.2074], "oppose": 0.0, "ring": [0.7963, 0.3387, 0.4026], "splay": [-0.2662, -0.9561, -0.7374, 0.1172], "spread": 0.1, "thumb": [0.0878, 0.0, 0.0]}},
    "shotgun-shell-13@1.083": {"gear": 13, "type": "shell", "time": 1.083, "in": "shell", "lo": [-0.01239, -0.01321, -0.0325], "hi": [0.01239, 0.01321, 0.0325], "pos": [-0.1105, -0.00719, 0.17654], "rot": [0.548616, -0.548616, 0.446117, 0.446118], "fingers": {"index": [0.38, 0.3, 0.15], "little": [1.0, 0.9, 0.6], "middle": [0.9, 0.9, 0.6], "oppose": 0.8, "ring": [0.95, 0.9, 0.6], "spread": 0.6, "thumb": [0.2, 0.6088, 0.3]}, "partInHand": {"pos": [-0.1743, -0.1105, 0.02896], "rot": [0.548616, -0.548616, 0.446117, -0.446117]}},
    "shotgun-shell-13@2.467": {"gear": 13, "type": "push", "time": 2.467, "in": "shell", "lo": [-0.01239, -0.01321, -0.0325], "hi": [0.01239, 0.01321, 0.0325], "pos": [-0.08851, -0.142, 0.02316], "rot": [0.735178, -0.677056, 0.031066, 0.012004], "fingers": {"index": [1.0, 1.0, 1.0], "little": [1.0, 0.9, 0.6], "middle": [0.9, 1.0, 0.6], "oppose": 0.8, "ring": [0.95, 0.9, 0.6], "spread": 0.6, "thumb": [0.2, 0.3429, 0.3]}},
    "rifle-round-catch-5@2.267": {"gear": 5, "type": "round", "time": 2.267, "in": "@round", "lo": [0.0, 0.0, 0.0], "hi": [0.0, 0.0, 0.0], "pos": [0.15372, 0.09112, -0.06512], "rot": [-1e-06, -0.0, -0.0, 1.0], "fingers": {"index": [0.3, 0.4, 0.2], "little": [0.9, 1.0, 0.7], "middle": [0.9, 1.0, 0.7], "oppose": 1.0, "ring": [0.9, 1.0, 0.7], "splay": [1.0, 0.2, 0.0, -0.2], "spread": 0.6, "thumb": [0.6, 0.1, 0.1]}, "partInHand": {"pos": [-0.15372, -0.09112, 0.06512], "rot": [0.0, 0.0, 0.0, 1.0]}},
    "rifle-round-catch-12@1.85": {"gear": 12, "type": "round", "time": 1.85, "in": "@round", "lo": [0.0, 0.0, 0.0], "hi": [0.0, 0.0, 0.0], "pos": [0.15306, 0.0948, -0.05974], "rot": [-0.0, -0.0, -0.0, 1.0], "fingers": {"index": [0.3, 0.4, 0.2], "little": [0.9, 1.0, 0.7], "middle": [0.9, 1.0, 0.7], "oppose": 1.0, "ring": [0.9, 1.0, 0.7], "splay": [1.0, 0.2, 0.0, -0.2], "spread": 0.6, "thumb": [0.6, 0.1, 0.1]}, "partInHand": {"pos": [-0.15306, -0.0948, 0.05974], "rot": [0.0, 0.0, 0.0, 1.0]}},
    "rifle-round-catch-50@1.85": {"gear": 50, "type": "round", "time": 1.85, "in": "@round", "lo": [0.0, 0.0, 0.0], "hi": [0.0, 0.0, 0.0], "pos": [0.15289, 0.09462, -0.0611], "rot": [-1e-06, -0.0, -0.0, 1.0], "fingers": {"index": [0.3, 0.4, 0.2], "little": [0.9, 1.0, 0.7], "middle": [0.9, 1.0, 0.7], "oppose": 1.0, "ring": [0.9, 1.0, 0.7], "splay": [1.0, 0.2, 0.0, -0.2], "spread": 0.6, "thumb": [0.6, 0.1, 0.1]}, "partInHand": {"pos": [-0.15289, -0.09462, 0.0611], "rot": [0.0, 0.0, 0.0, 1.0]}},
    "rifle-mag-check-41@1.967": {"gear": 41, "type": "box", "time": 1.967, "in": "@mag", "lo": [-0.02026, -0.19027, -0.15875], "hi": [0.02026, 0.03712, 0.01011], "pos": [-0.08593, -0.16225, -0.082114], "rot": [-0.3207726, 0.3138592, 0.8936221, -0.0060728], "fingers": {"thumb": [0.249, 0.1, 0.4302], "index": [0.5583, 0.4985, 0.25], "middle": [0.5721, 0.3698, 0.4854], "ring": [0.6071, 0.42, 0.25], "little": [0.7116, 0.0, 0.3], "splay": [0.3519, 0.0, 0.2142, -1.0], "spread": 0.8669, "oppose": 0.864}},
}
# 锚点（盒子里的份额，0 = lo、1 = hi）。None：拉机柄取朝外那一面（机柄在左侧是 lo）。
ANCHOR = {"bolt": (None, 0.5, 0.5), "box": (0.5, 0.0, 0.5), "drum": (0.5, 0.0, 0.5), "slim": (0.5, 0.5, 0.0), "pull": (0.5, 0.5, 1.0),
          "slap": (0.5, 0.0, 0.5), "pinch": (0.0, 0.5, 0.5), "push": (0.5, 0.5, 0.0)}
DEFAULT = {"bolt": {"long-": "long-chamber-62", "shotgun-": "long-chamber-62", "compact-": "compact-charge-60@1.617", "heavy-": "compact-charge-60@1.617", "": "rifle-round-catch-5"}, "box": {"": "long-mag-42"}, "slim": {"": "rifle-mag-check-5"},
           "drum": {"": "rifle-mag-check-12"}, "pull": {"": "highcal-mag-check-63@0.7"}, "slap": {"": "highcal-mag-check-63@3.45"},
           "pinch": {"": "heavy-magtoss-16@0.767"}, "push": {"": "shotgun-shell-13@2.467"}, "shell": {"": "shotgun-shell-13@1.083"},
           "round": {"": "rifle-round-catch-5@2.267"}}
PART = {"bolt": None, "mag": "@mag", "box": "@mag", "slim": "@mag", "drum": "@mag", "pull": "@mag", "slap": "@mag", "pinch": "@mag",
        "push": None, "shell": None, "round": None}
HELD = ("shell", "round")  # 夹类：写部件在手里的键


def motion_path(name):
    p = Path(name)
    return p if p.suffix == ".json" and p.exists() else TOOLS.parent / "Core/inspect" / f"{name}.json"


def gun_read(gear):
    import inspect_trace as trace
    found = glob.glob(str(trace.source_root() / "forge-skin/inspect-rigs/guns" / f"gun-{gear}-*.json"))
    if not found:
        sys.exit(f"needs local resources, not run: no read back of gear {gear} (Source/forge-skin/inspect-rigs/guns)")
    return json.loads(Path(found[0]).read_text(encoding="utf-8"))


def part_box(gear, spec):
    """部件的网格盒子（部件帧：原点是部件的支点，轴是枪的轴）和支点在枪里的位置。蒙皮挂件不算；弹匣里的子弹不算。
    游戏自己的子弹模型（@round）没有读回：盒子是一个点（支点），落位不按盒子调。"""
    g = gun_read(gear)
    nodes, names, first = g["nodes"], set(), None
    for n in spec["nodes"]:
        if n.startswith("@") and n not in g["special"]:
            print(f"note: gear {gear} has no read back of {n}: its box is a point at the pivot", file=sys.stderr)
            return np.zeros(3), np.zeros(3), np.zeros(3)
        root = nodes[g["special"][n]] if n.startswith("@") else next((x for x in nodes if x["name"] == n), None)
        if root is None:
            continue
        first = first or root
        names.add(root["name"])
        grew = True
        while grew:
            grew = False
            for x in nodes:
                if x["parent"] in names and x["name"] not in names:
                    names.add(x["name"])
                    grew = True
    ms = [m for m in g["meshes"] if (m["under"] in names or m["renderer"] in names) and "ForgeSkin" not in m["mesh"]]
    ms = [m for m in ms if "Cartridge" not in m["mesh"]] or ms
    if not ms:
        sys.exit(f"gear {gear}: no mesh under {spec['nodes']}")
    lo, hi = np.min([m["lo"] for m in ms], axis=0), np.max([m["hi"] for m in ms], axis=0)
    pivot = np.array(first["at"], float) if spec.get("pivot") == "node" else (lo + hi) / 2
    return lo - pivot, hi - pivot, pivot


def node_turn(gear, spec):
    """部件节点在枪里的转向（弹匣斜插在枪里时不是单位转向）；按盒子中心落位、或节点读不到时是单位转向。"""
    if spec.get("pivot") != "node":
        return np.array([0.0, 0.0, 0.0, 1.0])
    g = gun_read(gear)
    n = spec["nodes"][0]
    node = g["nodes"][g["special"][n]] if n.startswith("@") and n in g["special"] else next((x for x in g["nodes"] if x["name"] == n), None)
    return np.array(node["turn"] if node else [0.0, 0.0, 0.0, 1.0], float)


def own_box(lo, hi, q):
    """枪轴里的部件盒子换回部件自己的轴（节点只绕 x 斜：弹匣前后斜插）。斜插的盒子在枪轴里量出来更大，把斜角从 y、z 上解回去。
    绕别的轴转的节点不解，原样返回并记一行。"""
    if abs(q[1]) > 1e-3 or abs(q[2]) > 1e-3:
        print(f"note: the part's node turns about more than x ({np.round(q, 4)}): its box stays in the gun's axes", file=sys.stderr)
        return lo, hi
    th = 2 * math.atan2(q[0], q[3])
    c, s = abs(math.cos(th)), abs(math.sin(th))
    if s < 1e-4:
        return lo, hi
    H, D = hi[1] - lo[1], hi[2] - lo[2]
    h = (H * c - D * s) / (c * c - s * s)
    d = (D - h * s) / c
    m = im.qrot(im.qinv(q), (lo + hi) / 2)
    return np.array([lo[0], m[1] - h / 2, m[2] - d / 2]), np.array([hi[0], m[1] + h / 2, m[2] + d / 2])


def mag_type(lo, hi):
    w, h, d = hi - lo
    return "drum" if w > 0.09 else "box" if d / h > 0.55 else "slim"


def anchor(kind, lo, hi, pivot):
    fx, fy, fz = ANCHOR[kind]
    if fx is None:  # 机柄朝外那一面：盒子中心在枪中线哪一侧
        if (lo[0] + hi[0]) / 2 + pivot[0] > 0:
            sys.exit("the handle sits on the gun's right side: the owner's grip is a left-hand grip on a left-side handle, not learned for this")
        fx = 0.0
    return lo + (hi - lo) * np.array([fx, fy, fz])


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]


def qmat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def mat_q(R):
    from scipy.spatial.transform import Rotation
    q = Rotation.from_matrix(R).as_quat()
    return q if q[3] >= 0 else -q


def pose4(pos, rot):
    T = np.eye(4)
    T[:3, :3], T[:3, 3] = qmat(rot), pos
    return T


def refit(tpl, kind, lo, hi, pivot, turn=0.0, axis="y", q=None):
    """样板的左手键（部件帧）落到目标盒子上；turn：再绕过盒子中心的部件轴 axis（x 左右、y 竖、z 前后）转几度。
    q：目标部件节点在枪里的转向（node_turn）。弹匣类按弹匣自己的轴落位：样板和目标都先把盒子、手换到各自节点的轴里，锚点取在
    自己的盒子上，再转回目标的枪轴（弹匣斜插的枪按枪轴盒子落位会差 5 厘米：41 斜 27°，样板 63 斜 17°）。"""
    t = OWNER[tpl]
    if q is not None and PART.get(kind) == "@mag":
        spec = json.loads(motion_path(tpl.split("@")[0]).read_text(encoding="utf-8"))["parts"][t["in"]]
        qt = node_turn(t["gear"], spec)
        a_t = anchor(kind, *own_box(np.array(t["lo"]), np.array(t["hi"]), qt), np.zeros(3))
        a_g = anchor(kind, *own_box(lo, hi, q), pivot)
        pos = im.qrot(q, a_g + im.qrot(im.qinv(qt), np.array(t["pos"]) - im.qrot(qt, a_t)))
        rot = list(im.qmul(q, im.qmul(im.qinv(qt), t["rot"])))
    else:
        a_t = anchor(kind, np.array(t["lo"]), np.array(t["hi"]), np.array([-1.0, 0, 0]) if kind == "bolt" else np.zeros(3))
        pos = anchor(kind, lo, hi, pivot) + (np.array(t["pos"]) - a_t)
        rot = list(t["rot"])
    mq = q if PART.get(kind) == "@mag" else None
    pos, rot = turn_round(pos, rot, turn, axis, lo, hi, mq)
    out = {"pos": [round(float(x), 5) for x in pos], "rot": [round(float(x), 6) for x in rot], "fingers": copy.deepcopy(t["fingers"])}
    if "elbow" in t:  # 肘目标跟手一起落位（部件帧）；--apply 时换成画面坐标
        el = turn_round(anchor(kind, lo, hi, pivot) + (np.array(t["elbow"]) - a_t), rot, turn, axis, lo, hi, mq)[0]
        out["elbowInPart"] = [round(float(x), 5) for x in el]
    return out


def turn_round(pos, rot, turn, axis, lo, hi, q=None):
    """部件帧里的手（pos, rot）绕过部件盒子中心的部件轴 axis（x 左右、y 竖、z 前后）转 turn 度。给了 q（弹匣节点的转向）就按弹匣
    自己的轴和自己的盒子中心转（斜插弹匣的竖轴是它自己的长轴）。"""
    if not turn:
        return np.asarray(pos, float), rot
    e = {"x": [1.0, 0, 0], "y": [0, 1.0, 0], "z": [0, 0, 1.0]}[axis] if isinstance(axis, str) else axis
    if q is None:
        c, ax = (lo + hi) / 2, e
    else:
        olo, ohi = own_box(lo, hi, q)
        c, ax = im.qrot(q, (olo + ohi) / 2), im.qrot(q, e)
    r = im.axis(ax, turn)
    return c + im.qrot(r, np.asarray(pos, float) - c), list(im.qmul(r, rot))


def layer_module():
    return im.motion_table()[0]  # 动作台的修正层（--apply 用它，不另写一套）


def hold_time(clip, part, time, track="off"):
    L = layer_module()
    keys = sorted(clip.get("off", []) if track == "off" else clip.get("move", {}).get(part, []), key=lambda k: k["t"])
    want = part if track == "off" else "off"
    segs = [(keys[i]["t"], keys[j]["t"], [k["t"] for k in keys[i:j + 1]]) for i, j in L.segments(keys) if keys[i].get("in") == want]
    if time is not None or not segs:
        return time, segs
    t0, t1, ts = max(segs, key=lambda s: s[1] - s[0])
    return min(ts, key=lambda t: abs(t - (t0 + t1) / 2)), segs


def frames_at(motion, gear, t):
    """离线回放 t 秒：每个手键帧（view、gun、各部件）在画面里的 4x4。"""
    import inspect_motion as M
    clip, rows, _ = M._replay(str(motion), gear, f"{t}", "owner-grips")
    row = rows[0]
    R = qmat(row["gun"]["rot"])
    F = {"view": np.eye(4), "gun": pose4(np.array(row["gun"]["at"]) + R @ np.array(row["ctl"]["rig"]["gripIn"]), row["gun"]["rot"])}
    for name, p in zip(clip.get("parts", {}), row["parts"]):
        F[name] = pose4(p["at"], p["rot"])
    return F


def apply_hand(clip, path, gear, entry):
    """左手这一刻改成 entry（部件帧），换成那一段原来的帧再交给修正层。"""
    L = layer_module()
    key = L.value_at(clip.get("off", []), entry["time"])
    if key is None:
        sys.exit(f"the off hand is not keyed at {entry['time']} s (between holds): give a --time inside a hold")
    frame = key.get("in", "view")
    F = frames_at(path, gear, entry["time"]) if frame != entry["in"] or "elbowInPart" in entry else None
    if "elbowInPart" in entry:
        entry = {**entry, "elbow": [round(float(x), 5) for x in (F[entry["in"]] @ np.array([*entry["elbowInPart"], 1.0]))[:3]]}
    entry = {k: v for k, v in entry.items() if k != "elbowInPart"}
    if frame != entry["in"]:
        K = np.linalg.inv(F[frame]) @ F[entry["in"]] @ pose4(entry["pos"], entry["rot"])
        entry = {**entry, "in": frame, "pos": [round(float(x), 5) for x in K[:3, 3]], "rot": [round(float(x), 6) for x in mat_q(K[:3, :3])]}
        print(f"# the hold at {entry['time']} s is written in {frame}: the grip goes in as {json.dumps({k: entry[k] for k in ('in', 'pos', 'rot')})}")
    return L.build(clip, [entry], log=lambda s: print("layer:", s, file=sys.stderr))


def apply_held(clip, part, t, key, fingers, ramp=0.15):
    """夹类：部件跟着左手的那一段键都换成 key；左手同一段的手指换成 fingers（段首段尾 ramp 秒内平滑接上）。"""
    _, segs = hold_time(clip, part, t, track="move")
    span = next(((a, b) for a, b, _ in segs if a - 1e-4 <= t <= b + 1e-4), None) or sys.exit(f"{part} does not ride the off hand at {t} s")
    out = copy.deepcopy(clip)
    for k in out["move"][part]:
        if span[0] - 1e-4 <= k["t"] <= span[1] + 1e-4 and k.get("in") == "off":
            k["pos"], k["rot"] = list(key["pos"]), list(key["rot"])
    for k in out.get("off", []):
        if span[0] - 1e-4 <= k["t"] <= span[1] + 1e-4 and "pos" in k:
            w = min(1.0, (k["t"] - span[0]) / ramp, (span[1] - k["t"]) / ramp) if ramp > 0 else 1.0
            w = w * w * (3 - 2 * w)
            f = k.setdefault("fingers", {})
            for n, v in fingers.items():
                cur = f.get(n, [0.0] * len(v) if isinstance(v, list) else 0.0)
                f[n] = [round(c + (x - c) * w, 4) for c, x in zip(cur, v)] if isinstance(v, list) else round(cur + (v - cur) * w, 4)
    return out, span


def angle(q1, q2):
    n = math.sqrt(sum(a * a for a in q1) * sum(b * b for b in q2))
    return math.degrees(2 * math.acos(min(1.0, abs(sum(a * b for a, b in zip(q1, q2))) / n)))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="mode", required=True)
    f = sub.add_parser("fit")
    f.add_argument("motion")
    f.add_argument("type", choices=["bolt", "mag", "box", "slim", "drum", "pull", "slap", "pinch", "push", "shell", "round"])
    f.add_argument("--like", help="which owner grip to start from (list shows them)")
    f.add_argument("--part")
    f.add_argument("--gear", type=int)
    f.add_argument("--time", type=float)
    f.add_argument("--turn", type=float, default=0.0, help="turn the hand about the part box centre, degrees")
    f.add_argument("--axis", choices=["x", "y", "z"], default="y", help="the part axis --turn turns about")
    f.add_argument("--apply", help="write the motion with this grip over the whole hold to this file")
    sub.add_parser("check")
    sub.add_parser("list")
    a = ap.parse_args()

    if a.mode == "list":
        for k, t in OWNER.items():
            print(f"{k:28s} {t['type']:5s} gear {t['gear']:3d} t {t['time']} in {t['in']}  box mm {np.round(1000 * (np.array(t['hi']) - np.array(t['lo'])))}")
        return
    if a.mode == "check":
        for k, t in OWNER.items():
            if t["type"] in HELD:
                continue
            for other, o in OWNER.items():
                if o["type"] != t["type"]:
                    continue
                spec = json.loads(motion_path(other.split("@")[0]).read_text(encoding="utf-8"))["parts"][o["in"]]
                lo, hi, pivot = part_box(o["gear"], spec)
                g = refit(k, t["type"], lo, hi, pivot, q=node_turn(o["gear"], spec))
                d = 1000 * np.linalg.norm(np.array(g["pos"]) - np.array(o["pos"]))
                print(f"{k:28s} -> {other:28s} pos off {d:6.1f} mm  turn off {angle(g['rot'], o['rot']):5.1f} deg" + ("   (his own)" if k == other else ""))
        return

    path = motion_path(a.motion)
    clip = json.loads(path.read_text(encoding="utf-8"))
    gear = a.gear or (clip.get("gear") or [None])[0] or sys.exit("which gun? give --gear")
    parts = clip.get("parts", {})
    part = a.part or PART[a.type] or next((p for p in parts if p in (("handle", "ch") if a.type == "bolt" else ("shell", "@round", "round"))), None)
    if part not in parts:
        sys.exit(f"{path.name} has no part {part} (parts: {list(parts)}); give --part")
    lo, hi, pivot = part_box(gear, parts[part])
    kind = a.type if a.type != "mag" else mag_type(lo, hi)
    tpl = a.like or next(v for p, v in DEFAULT[kind].items() if path.stem.startswith(p))
    if OWNER[tpl]["type"] != kind:
        sys.exit(f"{tpl} is a {OWNER[tpl]['type']} grip, not {kind}")
    if kind == "pinch" and hi[0] - lo[0] > 0.06:
        sys.exit(f"the part is {1000 * (hi[0] - lo[0]):.0f} mm wide: pinch is the owner's grip of a thin magazine (41 mm); a drum or wide box takes drum or box")

    if kind in HELD:
        t, segs = hold_time(clip, part, a.time, track="move")
        key = {"t": t, "in": "off", **OWNER[tpl]["partInHand"]}
        print(f"# {path.stem} gear {gear}: {kind} from {tpl}; spans where {part} rides the off hand: " + ", ".join(f"{s[0]:.3f}-{s[1]:.3f}" for s in segs))
        print(json.dumps({"move." + part: key, "offFingers": OWNER[tpl]["fingers"]}))
        if a.apply:
            if t is None:
                sys.exit(f"{part} never rides the off hand in {path.name}: nothing to apply")
            out, span = apply_held(clip, part, t, key, OWNER[tpl]["fingers"])
            Path(a.apply).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
            print(f"# written {a.apply} (span {span[0]:.3f}-{span[1]:.3f})")
        return

    g = refit(tpl, kind, lo, hi, pivot, a.turn, a.axis, q=node_turn(gear, parts[part]))
    if kind in ("pull", "slap", "push") and a.time is None:
        sys.exit(f"{kind} is a grip of one moment: give --time")
    t, segs = hold_time(clip, part, a.time)
    if t is None:
        print(f"note: the off hand has no hold on {part} in {path.name}; give --time where it should hold it", file=sys.stderr)
    entry = {"time": t, "hand": "off", "in": part, **g, "elbow": None}
    if kind == "push":  # 部件中心、枪的轴 -> 枪帧
        F = frames_at(path, gear, t)
        A = F["gun"].copy()
        A[:3, 3] = F[part][:3, 3]
        K = np.linalg.inv(F["gun"]) @ A @ pose4(g["pos"], g["rot"])
        entry.update({"in": "gun", "pos": [round(float(x), 5) for x in K[:3, 3]], "rot": [round(float(x), 6) for x in mat_q(K[:3, :3])]})
    print(f"# {path.stem} gear {gear}: {kind} grip from {tpl}; part box mm {np.round(1000 * (hi - lo))}; holds of the off hand on {part}: "
          + (", ".join(f"{s[0]:.3f}-{s[1]:.3f}" for s in segs) or "none"))
    print(json.dumps(entry))
    if a.apply:
        if t is None:
            sys.exit("no time to apply at")
        out = apply_hand(clip, path, gear, entry)
        Path(a.apply).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"# written {a.apply}")


if __name__ == "__main__":
    main()
