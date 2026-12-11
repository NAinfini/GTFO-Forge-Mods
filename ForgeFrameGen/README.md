# ForgeFrameGen

Adds NVIDIA DLSS Super Resolution / Frame Generation (+ Reflex) and AMD FSR 3.1 / 4 upscaling / Frame Generation to GTFO. Configure live under **Video > Advanced Graphics** (Frame Generation requires windowed or borderless mode).

- **Upscaling**: DLSS on NVIDIA RTX GPUs, FSR 4 / 3.1 on other DX12 GPUs.
- **Frame Generation**: DLSS FG (+ Reflex) on RTX 40/50 with HAGS enabled; FSR FG on other DX12 GPUs.
- **Mod API**: Custom camera mods can supply frames via `ForgeFrameGen.WorldSource.Register(...)` ([Developer Guide](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeFrameGen/DEVELOPERS.md)).

Client-side mod (no teammates required). Uses NVIDIA RTX/Streamline/Reflex and AMD FidelityFX SDKs under their respective bundled licenses (`NOTICE`). Not an NVIDIA or AMD product.

---

## 中文说明

为 GTFO 加入 NVIDIA DLSS / AMD FSR 超分辨率与帧生成。安装后在游戏 **Video > Advanced Graphics** 底部实时开关与调节（帧生成需窗口化或无边框窗口模式）。仅客户端需要安装。
