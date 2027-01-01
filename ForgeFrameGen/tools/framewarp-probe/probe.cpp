#include "latewarp.h"
#include <wrl/client.h>
#include <filesystem>
#include <cstdio>
#include <cstdarg>

using Microsoft::WRL::ComPtr;

void logf(const char* format, ...)
{
    va_list args;
    va_start(args, format);
    std::vprintf(format, args);
    std::puts("");
    va_end(args);
}

int wmain(int argc, wchar_t** argv)
{
    if (argc != 2) {
        std::puts("Usage: ForgeFrameGen.FrameWarpProbe.exe <runtime directory>");
        return 2;
    }
    const auto runtime = std::filesystem::absolute(argv[1]);
    ComPtr<IDXGIFactory6> factory;
    if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory)))) return 3;
    for (UINT index = 0;; ++index) {
        ComPtr<IDXGIAdapter1> adapter;
        if (FAILED(factory->EnumAdapterByGpuPreference(index, DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE, IID_PPV_ARGS(&adapter)))) break;
        DXGI_ADAPTER_DESC1 desc{};
        if (FAILED(adapter->GetDesc1(&desc)) || desc.VendorId != 0x10DE || (desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE)) continue;
        ComPtr<ID3D12Device> device;
        if (FAILED(D3D12CreateDevice(adapter.Get(), D3D_FEATURE_LEVEL_12_0, IID_PPV_ARGS(&device)))) continue;
        std::wprintf(L"Adapter: %ls\n", desc.Description);
        if (!std::filesystem::is_regular_file(runtime / L"nvngx_latewarp.dll")) {
            std::puts("Frame Warp runtime unavailable: nvngx_latewarp.dll is missing.");
            return 4;
        }
        Latewarp warp;
        const auto logs = std::filesystem::temp_directory_path() / L"ForgeFrameGen.FrameWarpProbe";
        const bool ready = warp.init(device.Get(), adapter.Get(), runtime.wstring(), logs.wstring());
        std::printf("NGX Frame Warp capability: %s\n", warp.status().c_str());
        return ready ? 0 : 5;
    }
    std::puts("No NVIDIA D3D12 adapter detected.");
    return 3;
}
