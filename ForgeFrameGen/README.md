# ForgeFrameGen

Adds NVIDIA DLSS Super Resolution / Frame Generation (+ Reflex) and AMD FSR 3.1 / 4 upscaling / Frame Generation to GTFO. Configure it under **Video > Advanced Graphics**.

- **Upscaling** — DLSS on NVIDIA RTX GPUs, FSR 4 / 3.1 on other DX12 GPUs.
- **Frame Generation** is off by default. Turn on an upscaler, then choose **Auto**, **DLSS** or **FSR**. Auto uses DLSS with Reflex on RTX 40/50 GPUs with Windows hardware-accelerated GPU scheduling enabled, and FSR on other supported DX12 systems.
- Use a windowed, borderless or embedded Unity player window. Frame generation pauses in menus, on the map and at terminals.
- **Mod API** — Custom camera mods can supply frames via `ForgeFrameGen.WorldSource.Register(...)` ([Developer Guide](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeFrameGen/DEVELOPERS.md)).

Client-side mod (no teammates required). Uses NVIDIA RTX/Streamline/Reflex and AMD FidelityFX SDKs under their respective bundled licenses (`NOTICE`). Not an NVIDIA or AMD product.

---

## 中文说明

为 GTFO 加入 NVIDIA DLSS 和 AMD FSR 超分辨率与帧生成。仅本机需要安装。帧生成默认关闭，在 **Video > Advanced Graphics** 先打开超分辨率，再选 **Auto**、**DLSS** 或 **FSR**。支持窗口、无边框和嵌入式 Unity 窗口。打开菜单、地图或使用终端时，帧生成会暂停。
