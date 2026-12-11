# ForgeFrameGen

Adds DLSS / FSR upscaling and frame generation to GTFO: NVIDIA® DLSS Super Resolution on NVIDIA RTX cards, AMD FSR™ upscaling on other DirectX 12 cards, NVIDIA® DLSS Frame Generation on RTX 40/50 series, and AMD FSR™ Frame Generation on other DirectX 12 cards. Settings are at the end of **Video > Advanced Graphics** and apply immediately (Frame Generation requires windowed or borderless mode).

Other mods can supply custom world colour, depth, motion vectors, and HUD presentation through `ForgeFrameGen.WorldSource.Register(...)` — see the [developer guide](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeFrameGen/DEVELOPERS.md).

## NVIDIA® DLSS & AMD FSR™

- NVIDIA® DLSS (`nvngx_dlss.dll`, `nvngx_dlssg.dll`) under `NVIDIA-RTX-SDKs-LICENSE.txt`, Streamline (`sl.*.dll`) under `NVIDIA-Streamline-LICENSE.txt`, and Reflex (`sl.reflex.dll`) under `NVIDIA-Reflex-LICENSE.txt`. Loaded only from this mod's folder.
- AMD FidelityFX SDK (`amd_fidelityfx_loader_dx12.dll`, `amd_fidelityfx_upscaler_dx12.dll`, `amd_fidelityfx_framegeneration_dx12.dll`) under `AMD-FSR-SDK-LICENSE.txt`. See `NOTICE`. This mod is not an NVIDIA or AMD product.

---

## 中文说明

为 GTFO 提供 DLSS / FSR 超分辨率与帧生成：NVIDIA RTX 显卡支持 DLSS 超分（RTX 40/50 系支持 DLSS 帧生成与 Reflex），其余 DirectX 12 显卡支持 AMD FSR 超分与 FSR 帧生成。安装后可在游戏内 **Video > Advanced Graphics** 底部实时调整（帧生成需窗口化或无边框窗口模式）。

第三方模组可通过 `ForgeFrameGen.WorldSource.Register(...)` 接入自定义世界画面、深度、运动矢量与 HUD 合成（详见上方[开发者文档](https://github.com/NAinfini/GTFO-Forge-Mods/blob/main/ForgeFrameGen/DEVELOPERS.md)）。
