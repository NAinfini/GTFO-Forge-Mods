// ForgeFrameGen XeSS-FG backend. The dynamic count controller is from
// dashdogy/MFG-Unlocker, commit e9ac94c53d5785a8c4e6d45859c49cab6e99d3e1 (MIT).
#include "frame_generation_backend.h"
#include "xefg_latency.h"
#include "vendor/nvapi/nvapi.h"
#include "vendor/intel-xess/xefg_swapchain_d3d12.h"
#include "vendor/mfg-unlocker/xefg_dynamic_count.h"
#include "vendor/mfg-unlocker/xefg_dynamic_cap.h"
#include "vendor/intel-xess/xell_d3d12.h"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstring>
#include <stdexcept>

using Microsoft::WRL::ComPtr;
namespace fg {
namespace {
std::atomic<int> wantedMultiplier{3}, targetFps{0}, outputLimit{0};
std::atomic<bool> capTarget{false};
std::atomic<int> wantedLatencyMode{0}, actualLatencyMode{0}, renderLatencyUs{-1};
std::atomic<int> baseFpsMilli{0}, outputFpsMilli{0}, simToPresentUs{-1};
XeFgLatency outputTiming;
std::atomic<int> syncMode{0};

#define XE_FUNCTIONS(X) \
    X(xefgSwapChainD3D12CreateContext) X(xefgSwapChainGetProperties) \
    X(xefgSwapChainD3D12InitFromSwapChainDesc) X(xefgSwapChainD3D12GetSwapChainPtr) \
    X(xefgSwapChainDestroy) X(xefgSwapChainSetEnabled) X(xefgSwapChainSetPresentId) \
    X(xefgSwapChainTagFrameConstants) X(xefgSwapChainD3D12TagFrameResource) \
    X(xefgSwapChainSetNumInterpolatedFrames) X(xefgSwapChainSetUiCompositionState) \
    X(xefgSwapChainGetLastPresentStatus) X(xefgSwapChainSetLatencyReduction)
struct Api {
#define FIELD(name) decltype(&name) name = nullptr;
    XE_FUNCTIONS(FIELD)
#undef FIELD
};

void RequireXe(xefg_swapchain_result_t result, const char* operation)
{
    if (result < 0) throw std::runtime_error(std::string(operation) + ": XeFG error " + std::to_string(result));
}

class XeFg final : public Backend {
    HMODULE module = nullptr, latencyModule = nullptr, mfgModule = nullptr;
    std::wstring runtimeFolder;
    bool mfgActive = false;
    decltype(&xellD3D12CreateContext) createLatency = nullptr;
    decltype(&xellDestroyContext) destroyLatency = nullptr;
    decltype(&xellSetSleepMode) setSleep = nullptr;
    decltype(&xellSleep) sleep = nullptr;
    decltype(&xellAddMarkerData) marker = nullptr;
    decltype(&xellGetFramesReports) reports = nullptr;
    std::chrono::steady_clock::time_point sampleStarted{};
    unsigned sampleBase = 0, sampleOutput = 0;
    xell_context_handle_t latency = nullptr;
    std::mutex latencyLock;
    Api api{};
    ComPtr<ID3D12Device> device;
    xefg_swapchain_handle_t handle = nullptr;
    UINT frameId = 0, maximum = 1, current = 1;
    std::atomic<bool> on{false};
    bool resetHistory = true;
    bool invertedDepth = true, releasePending = false;
    std::chrono::steady_clock::time_point previous{};
    XeFG_DynamicCount controller;
    XeFG_DynamicCap capController;
    std::atomic<double> sleepMs{0.0};
    uint32_t limitIntervalUs = 0;
    int appliedLatencyMode = -1;
    bool nvapiInitialized = false;
    bool nvidiaAdapter = false;
    bool reflexEnabled = false;
    int reflexWarmup = 0;
    int reflexRejected = -1;
    int lastTarget = 0;
    bool lastCap = false;

    // Public MfgXeMFGProviderApi version 1 (MFG Unlocker 1.8.2). The Vulkan
    // functions are unused; on Windows x64 their ABI slots are pointers.
    struct ProviderApi {
        uint32_t size, version;
        void (*vulkan[5])();
        uint32_t (*maxGenerated)();
        uint32_t (*refusal)(char*, uint32_t);
        int32_t (*d3d12Init)(ID3D12Device*);
    };
    static_assert(sizeof(ProviderApi) == 72, "MFG provider API v1 D3D12 prefix");

    void ResolveSdk()
    {
#define RESOLVE(name) api.name = reinterpret_cast<decltype(api.name)>(GetProcAddress(module, #name)); if (!api.name) throw std::runtime_error("XeFG export missing: " #name);
        XE_FUNCTIONS(RESOLVE)
#undef RESOLVE
        createLatency = reinterpret_cast<decltype(createLatency)>(GetProcAddress(latencyModule, "xellD3D12CreateContext"));
        destroyLatency = reinterpret_cast<decltype(destroyLatency)>(GetProcAddress(latencyModule, "xellDestroyContext"));
        setSleep = reinterpret_cast<decltype(setSleep)>(GetProcAddress(latencyModule, "xellSetSleepMode"));
        sleep = reinterpret_cast<decltype(sleep)>(GetProcAddress(latencyModule, "xellSleep"));
        reports = reinterpret_cast<decltype(reports)>(GetProcAddress(latencyModule, "xellGetFramesReports"));
        marker = reinterpret_cast<decltype(marker)>(GetProcAddress(latencyModule, "xellAddMarkerData"));
        reports = reinterpret_cast<decltype(reports)>(GetProcAddress(latencyModule, "xellGetFramesReports"));
        if (!createLatency || !destroyLatency || !setSleep || !sleep || !marker) throw std::runtime_error("XeLL API incomplete");
    }

    void InitMfg()
    {
        const auto path = runtimeFolder + L"\\MFGUnlocker.dll";
        if (GetFileAttributesW(path.c_str()) == INVALID_FILE_ATTRIBUTES) return;
        mfgModule = LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
        if (!mfgModule) throw std::runtime_error("MFG Unlocker DLL could not load");
        auto getApi = reinterpret_cast<const ProviderApi*(*)(uint32_t)>(GetProcAddress(mfgModule, "MfgXeMFGProviderGetApi"));
        if (!getApi) throw std::runtime_error("MFG Unlocker lacks public provider API (requires 1.8.2 or compatible)");
        auto provider = getApi(1);
        if (!provider || provider->version != 1 || provider->size < sizeof(ProviderApi) || !provider->d3d12Init || !provider->maxGenerated || !provider->refusal)
            throw std::runtime_error("MFG provider API version mismatch");
        // The upstream DLL starts its discovery worker outside the loader lock.
        // Initializing too early permanently refuses the runtime route (tested).
        Sleep(2000);
        int32_t result = provider->d3d12Init(device.Get());
        char reason[256]{};
        if (result != 1 || provider->refusal(reason, sizeof reason) || provider->maxGenerated() == 0)
            throw std::runtime_error(std::string("MFG XeFG provider initialization failed: ") + reason + " (" + std::to_string(result) + ")");
        mfgActive = true;
        ResolveSdk();
        BridgeLog(LogInfo, "MFG Unlocker provider initialized; reported capacity %u generated frames. CUDA status is recorded by its own runtime log.", provider->maxGenerated());
    }

    void Tag(xefg_swapchain_resource_type_t type, const Shared& input)
    {
        xefg_swapchain_d3d12_resource_data_t resource{};
        resource.type = type;
        resource.validity = XEFG_SWAPCHAIN_RV_UNTIL_NEXT_PRESENT;
        resource.resourceSize = {input.width, input.height};
        resource.pResource = input.texture12.Get();
        resource.incomingState = D3D12_RESOURCE_STATE_COMMON;
        RequireXe(api.xefgSwapChainD3D12TagFrameResource(handle, nullptr, frameId, &resource), "tagging XeFG resource");
    }
    void DisableReflex()
    {
        if (!reflexEnabled) return;
        NV_SET_SLEEP_MODE_PARAMS options{}; options.version = NV_SET_SLEEP_MODE_PARAMS_VER;
        NvAPI_D3D_SetSleepMode(device.Get(), &options);
        reflexEnabled = false; actualLatencyMode = 0;
    }
    void ConfigurePacing(int requested, uint32_t interval)
    {
        DisableReflex();
        if (requested != appliedLatencyMode) reflexRejected = -1;
        bool reflex = requested != 0 && nvidiaAdapter && reflexRejected != requested;
        if (reflex && !nvapiInitialized) nvapiInitialized = NvAPI_Initialize() == NVAPI_OK;
        if (reflex && nvapiInitialized) {
            NV_SET_SLEEP_MODE_PARAMS options{}; options.version = NV_SET_SLEEP_MODE_PARAMS_VER;
            options.bLowLatencyMode = 1; options.bLowLatencyBoost = requested == 2; options.bUseMarkersToOptimize = 1;
            const auto status = NvAPI_D3D_SetSleepMode(device.Get(), &options);
            if (status == NVAPI_OK) {
                reflexEnabled = true;
                reflexWarmup = 0;
            }
            if (!reflexEnabled) BridgeLog(LogFailure, "XeFG Reflex setup refused (NVAPI %d); reverting to XeLL.", int(status));
        }
        xell_sleep_params_t mode{}; mode.bLowLatencyMode = reflexEnabled ? 0 : 1; mode.minimumIntervalUs = interval;
        if (setSleep(latency, &mode) < 0) {
            DisableReflex(); mode.bLowLatencyMode = 1; setSleep(latency, &mode);
        }
        actualLatencyMode = 0;
        appliedLatencyMode = requested; limitIntervalUs = interval;
        BridgeLog(LogInfo, "XeFG pacing: %s (requested %d), XeLL attached for FG timing/cap, interval %u us.", reflexEnabled ? (requested == 2 ? "Reflex Boost" : "Reflex") : "XeLL", requested, interval);
    }
    void ReflexMarker(NV_LATENCY_MARKER_TYPE type, int frame)
    {
        if (!reflexEnabled || frame <= 0) return;
        NV_LATENCY_MARKER_PARAMS data{}; data.version = NV_LATENCY_MARKER_PARAMS_VER; data.frameID = frame; data.markerType = type;
        if (NvAPI_D3D_SetLatencyMarker(device.Get(), &data) != NVAPI_OK) {
            reflexRejected = appliedLatencyMode;
            ConfigurePacing(appliedLatencyMode, limitIntervalUs);
        }
    }
    void Destroy()
    {
        if (!handle) return;
        outputTiming.Stop();
        auto result = api.xefgSwapChainDestroy(handle);
        if (result < 0) {
            BridgeLog(LogFailure, "XeFG destroy returned %d; context retained until the swap chain releases.", int(result));
            return;
        }
        handle = nullptr;
        std::lock_guard<std::mutex> lock(latencyLock);
        DisableReflex();
        if (latency) { destroyLatency(latency); latency = nullptr; }
    }
public:
    bool Start(const wchar_t* folder, IDXGIAdapter* adapter, std::string& why) override
    {
        runtimeFolder = folder;
        DXGI_ADAPTER_DESC adapterDesc{};
        nvidiaAdapter = adapter && SUCCEEDED(adapter->GetDesc(&adapterDesc)) && adapterDesc.VendorId == 0x10DE;
        const std::wstring path = runtimeFolder + L"\\libxess_fg.dll";
        module = LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
        if (!module) { why = "libxess_fg.dll not found beside the native bridge"; return false; }
#define LOAD(name) api.name = reinterpret_cast<decltype(api.name)>(GetProcAddress(module, #name)); if (!api.name) { why = "XeFG export missing: " #name; FreeLibrary(module); module = nullptr; return false; }
        XE_FUNCTIONS(LOAD)
#undef LOAD
        const std::wstring llPath = std::wstring(folder) + L"\\libxell.dll";
        latencyModule = LoadLibraryExW(llPath.c_str(), nullptr, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
        if (!latencyModule) { why = "libxell.dll not found beside the native bridge"; FreeLibrary(module); module = nullptr; return false; }
        createLatency = reinterpret_cast<decltype(createLatency)>(GetProcAddress(latencyModule, "xellD3D12CreateContext"));
        destroyLatency = reinterpret_cast<decltype(destroyLatency)>(GetProcAddress(latencyModule, "xellDestroyContext"));
        setSleep = reinterpret_cast<decltype(setSleep)>(GetProcAddress(latencyModule, "xellSetSleepMode"));
        sleep = reinterpret_cast<decltype(sleep)>(GetProcAddress(latencyModule, "xellSleep"));
        marker = reinterpret_cast<decltype(marker)>(GetProcAddress(latencyModule, "xellAddMarkerData"));
        if (!createLatency || !destroyLatency || !setSleep || !sleep || !marker) { why = "XeLL API incomplete"; FreeLibrary(latencyModule); FreeLibrary(module); latencyModule = module = nullptr; return false; }
        return true;
    }
    void Bind(ID3D12Device* bound) override { device = bound; }
    void Upgrade(ID3D12Device* bound, ID3D12Device** queueDevice, IDXGIFactory2** factory) override
    {
        if (FAILED(CreateDXGIFactory2(0, IID_PPV_ARGS(factory)))) throw std::runtime_error("XeFG DXGI factory");
        bound->AddRef();
        *queueDevice = bound;
    }
    bool CreateDisplay(ID3D12CommandQueue* queue, HWND window, const DXGI_SWAP_CHAIN_DESC1* desc,
        const DXGI_SWAP_CHAIN_FULLSCREEN_DESC* fullscreen, IDXGIFactory2* factory, IDXGISwapChain1** chain) override
    {
        Destroy();
        if (handle) throw std::runtime_error("previous XeFG swap chain still in use");
        if (fullscreen && !fullscreen->Windowed) throw std::runtime_error("XeFG requires windowed/borderless mode");
        if (!mfgModule) InitMfg();
        RequireXe(api.xefgSwapChainD3D12CreateContext(device.Get(), &handle), "creating XeFG context");
        try {
            {
                std::lock_guard<std::mutex> lock(latencyLock);
                if (createLatency(device.Get(), &latency) < 0 || !latency) throw std::runtime_error("creating XeLL context" );
                xell_sleep_params_t mode{}; mode.bLowLatencyMode = 1;
                if (setSleep(latency, &mode) < 0) throw std::runtime_error("setting XeLL low latency mode");
                RequireXe(api.xefgSwapChainSetLatencyReduction(handle, latency), "attaching XeLL");
            }
            xefg_swapchain_properties_t properties{};
            RequireXe(api.xefgSwapChainGetProperties(handle, &properties), "querying XeFG capacity");
            if (!properties.maxSupportedInterpolations) throw std::runtime_error("XeFG reports no supported interpolation");
            maximum = std::min(properties.maxSupportedInterpolations, 5u);
            xefg_swapchain_d3d12_init_params_t init{};
            init.initFlags = XEFG_SWAPCHAIN_INIT_FLAG_INVERTED_DEPTH;
            init.maxInterpolatedFrames = maximum;
            init.creationNodeMask = init.visibleNodeMask = 1;
            init.uiMode = XEFG_SWAPCHAIN_UI_MODE_AUTO;
            RequireXe(api.xefgSwapChainD3D12InitFromSwapChainDesc(handle, window, desc, fullscreen, queue, factory, &init), "initializing XeFG swap chain");
            RequireXe(api.xefgSwapChainD3D12GetSwapChainPtr(handle, __uuidof(IDXGISwapChain1), reinterpret_cast<void**>(chain)), "getting XeFG swap chain");
            outputTiming.Start(*chain);
            BridgeLog(LogInfo, "XeFG output timing: DXGI ETW %s; exact DXGI display statistics enabled.", outputTiming.TraceActive() ? "active" : "unavailable");
            baseFpsMilli = 0; outputFpsMilli = 0; simToPresentUs = -1; sampleStarted = {}; sampleBase = sampleOutput = 0;
            on = false; resetHistory = true; frameId = 0; current = 0; previous = {}; controller = {}; capController.Reset(); sleepMs = 0; limitIntervalUs = 0; appliedLatencyMode = -1; lastTarget = 0; lastCap = false;
            BridgeLog(LogInfo, "XeFG SDK reports up to %uX output; %s backend.", maximum + 1, mfgActive ? "MFG Unlocker" : "stock SDK");
            return true;
        } catch (...) { Destroy(); throw; }
    }
    void ReleaseDisplay() override { Off(true); outputTiming.Stop(); releasePending = true; }
    void DisplayReleased() override { if (releasePending) { Destroy(); releasePending = false; } }
    int Kind() const override { return 3; }
    bool On() const override { return on; }
    void Admit(const SlotInputs& inputs, int frame, unsigned, Skip& why, const char*& off, char*, size_t) override
    {
        if (inputs.params.frame != frame) { why = SkipOtherFrame; off = "XeFG inputs belong to another frame"; }
        else if ((inputs.params.depthInverted != 0) != invertedDepth) { why = SkipUnsupported; off = "XeFG requires reversed-Z depth"; }
    }
    void Off(bool = false) override
    {
        if (on && handle) {
            const auto result = api.xefgSwapChainSetEnabled(handle, 0);
            if (result < 0) BridgeLog(LogFailure, "Disabling XeFG returned %d", int(result));
        }
        if (on) outputTiming.Pause();
        renderLatencyUs = -1;
        on = false; resetHistory = true; previous = {};
        sampleStarted = {}; sampleBase = sampleOutput = 0;
    }
    void Marker(int type, int frame) override
    {
        std::lock_guard<std::mutex> lock(latencyLock);
        if (!latency || frame <= 0) return;
        if (type == 0) {
            const int target = targetFps.load();
            const int fps = capTarget.load() && target > 0 ? target : outputLimit.load();
            // The MFG/XeLL API interprets this as output-frame interval; the runtime
            // accounts for the number of generated frames (same as upstream host).
            const uint32_t interval = fps > 0 ? static_cast<uint32_t>((1000000u + fps - 1) / fps) : 0;
            const int requested = on.load() ? wantedLatencyMode.load() : 0;
            if (interval != limitIntervalUs || appliedLatencyMode != requested) ConfigurePacing(requested, interval);
            auto begin = std::chrono::steady_clock::now();
            if (reflexEnabled) {
                const auto slept = NvAPI_D3D_Sleep(device.Get());
                if (slept != NVAPI_OK) {
                    BridgeLog(LogFailure, "XeFG Reflex sleep refused (%d).", int(slept));
                    reflexRejected = requested; ConfigurePacing(requested, interval);
                } else if (++reflexWarmup == 10 || reflexWarmup % 120 == 0) {
                    NV_GET_SLEEP_STATUS_PARAMS readback{}; readback.version = NV_GET_SLEEP_STATUS_PARAMS_VER;
                    const auto status = NvAPI_D3D_GetSleepStatus(device.Get(), &readback);
                    BridgeLog(LogInfo, "XeFG Reflex driver status %d, lowLatency=%d, gameSleep=%d.", int(status), int(readback.bLowLatencyMode), int(readback.bUseGameSleep));
                    if (status == NVAPI_OK && readback.bLowLatencyMode && readback.bUseGameSleep) actualLatencyMode = requested;
                    else { reflexRejected = requested; ConfigurePacing(requested, interval); }
                }
            }
            // XeLL remains attached and receives every sleep/marker. In Reflex
            // mode its low-latency queue reduction is off; it still owns the FG cap.
            sleep(latency, static_cast<UINT>(frame));
            sleepMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - begin).count();
        }
        if (type == 0) outputTiming.Simulation(frame);
        marker(latency, static_cast<UINT>(frame), type == 0 ? XELL_SIMULATION_START : XELL_SIMULATION_END);
        ReflexMarker(type == 0 ? SIMULATION_START : SIMULATION_END, frame);
    }
    void RenderSubmitStart(int frame) override { std::lock_guard<std::mutex> lock(latencyLock); if (latency && frame > 0) { marker(latency, static_cast<UINT>(frame), XELL_RENDERSUBMIT_START); ReflexMarker(RENDERSUBMIT_START, frame); } }
    void PresentMarker(bool start) override
    {
        std::lock_guard<std::mutex> lock(latencyLock);
        if (latency && frameId) {
            if (start) { marker(latency, frameId, XELL_RENDERSUBMIT_END); ReflexMarker(RENDERSUBMIT_END, frameId); }
            marker(latency, frameId, start ? XELL_PRESENT_START : XELL_PRESENT_END);
            ReflexMarker(start ? PRESENT_START : PRESENT_END, frameId);
            if (start) outputTiming.PresentStart(static_cast<int>(frameId), FrameInputStamp(static_cast<int>(frameId)));
        }
    }
    void LeaveOut(int frame, const DXGI_SWAP_CHAIN_DESC1&, ID3D12Resource*) override
    {
        if (handle) { frameId = frame > 0 ? static_cast<UINT>(frame) : frameId + 1; api.xefgSwapChainSetPresentId(handle, frameId); }
    }
    void Use(const SlotInputs& inputs, unsigned, const DXGI_SWAP_CHAIN_DESC1&, UINT, ID3D12Resource*) override
    {
        if (!handle) throw std::runtime_error("XeFG has no swap chain");
        auto now = std::chrono::steady_clock::now();
        double ms = previous.time_since_epoch().count() ? std::chrono::duration<double, std::milli>(now - previous).count() : 16.667;
        previous = now;
        const UINT cap = std::min(maximum, static_cast<UINT>(std::clamp(wantedMultiplier.load(), 2, 6) - 1));
        UINT count = cap;
        const int target = targetFps.load();
        const bool capped = capTarget.load() && target > 0;
        if (target != lastTarget || capped != lastCap) {
            controller = {};
            capController.Reset();
            lastTarget = target;
            lastCap = capped;
        }
        if (target > 0 && current) {
            const double nowMs = std::chrono::duration<double, std::milli>(now.time_since_epoch()).count();
            if (capped) {
                XeFG_DynamicCap::Sample sample{};
                sample.nowMs = nowMs; sample.frameMs = ms; sample.sleepMs = sleepMs.load();
                sample.targetFps = target; sample.maxCount = cap; sample.currentCount = current;
                count = static_cast<UINT>(capController.Update(sample));
            } else {
                XeFG_DynamicCount::Sample sample{};
                sample.nowMs = nowMs; sample.frameMs = ms; sample.waitMs = sleepMs.load();
                sample.targetFps = target; sample.maxCount = cap; sample.currentCount = current; sample.minCount = 1;
                count = static_cast<UINT>(controller.Update(sample));
            }
        }
        if (count != current) {
            RequireXe(api.xefgSwapChainSetNumInterpolatedFrames(handle, count), "setting XeFG frame count");
            current = count;
        }
        const auto& p = inputs.params;
        xefg_swapchain_frame_constant_data_t constants{};
        std::copy(p.viewToClip, p.viewToClip + 16, constants.projectionMatrix);
        const float* r = p.cameraRight; const float* u = p.cameraUp; const float* f = p.cameraForward; const float* pos = p.cameraPosition;
        auto dot = [pos](const float* a) { return a[0]*pos[0]+a[1]*pos[1]+a[2]*pos[2]; };
        const float view[16] = {r[0],u[0],-f[0],0,r[1],u[1],-f[1],0,r[2],u[2],-f[2],0,-dot(r),-dot(u),dot(f),1};
        std::copy(view, view + 16, constants.viewMatrix);
        constants.jitterOffsetX = p.jitterX; constants.jitterOffsetY = p.jitterY;
        constants.motionVectorScaleX = p.motionScaleX * p.renderWidth;
        constants.motionVectorScaleY = p.motionScaleY * p.renderHeight;
        constants.resetHistory = resetHistory || p.reset || ms > 250;
        constants.frameRenderTime = static_cast<float>(std::clamp(ms, 1.0, 250.0));
        frameId = static_cast<UINT>(std::max(p.frame, 1));
        RequireXe(api.xefgSwapChainTagFrameConstants(handle, frameId, &constants), "tagging XeFG constants");
        Tag(XEFG_SWAPCHAIN_RES_DEPTH, inputs.depth);
        Tag(XEFG_SWAPCHAIN_RES_MOTION_VECTOR, inputs.motion);
        if (g_hudWanted) Tag(XEFG_SWAPCHAIN_RES_HUDLESS_COLOR, inputs.hudless);
        RequireXe(api.xefgSwapChainSetUiCompositionState(handle, g_hudWanted ? XEFG_SWAPCHAIN_UI_COMPOSITION_STATE_ENABLED : XEFG_SWAPCHAIN_UI_COMPOSITION_STATE_DISABLED), "setting XeFG HUD composition");
        RequireXe(api.xefgSwapChainSetPresentId(handle, frameId), "setting XeFG present ID");
        if (!on) {
            std::lock_guard<std::mutex> lock(latencyLock);
            // XeFG validates its XeLL low-latency capability during every enable.
            // Keep XeLL in its required mode until the swap chain is active.
            if (appliedLatencyMode != 0) ConfigurePacing(0, limitIntervalUs);
            RequireXe(api.xefgSwapChainSetEnabled(handle, 1), "enabling XeFG");
            on = true;
        }
        resetHistory = false;
    }
    void After() override
    {
        if (!handle) return;
        if (!on) { outputTiming.PresentEnd(1, false); return; }
        xefg_swapchain_present_status_t status{};
        if (api.xefgSwapChainGetLastPresentStatus(handle, &status) != XEFG_SWAPCHAIN_RESULT_SUCCESS) return;
        if (status.frameGenResult == XEFG_SWAPCHAIN_RESULT_ERROR_LATENCY_REDUCTION_UNSUPPORTED) {
            std::lock_guard<std::mutex> lock(latencyLock);
            if (reflexEnabled) { reflexRejected = appliedLatencyMode; ConfigurePacing(appliedLatencyMode, limitIntervalUs); }
        }
        outputTiming.PresentEnd(static_cast<int>(status.framesPresented), status.frameGenResult >= 0 && status.framesPresented > 1);
        g_lastPresented = status.framesPresented;
        ++g_frames;
        if (status.frameGenResult >= 0 && status.framesPresented > 1) g_generated += status.framesPresented - 1;
        const auto now = std::chrono::steady_clock::now();
        if (sampleStarted.time_since_epoch().count() == 0) sampleStarted = now;
        ++sampleBase;
        sampleOutput += status.framesPresented;
        const auto elapsed = std::chrono::duration<double>(now - sampleStarted).count();
        if (elapsed >= 0.5) {
            baseFpsMilli = static_cast<int>(1000.0 * sampleBase / elapsed);
            outputFpsMilli = static_cast<int>(1000.0 * sampleOutput / elapsed);
            sampleStarted = now; sampleBase = sampleOutput = 0;
            std::lock_guard<std::mutex> lock(latencyLock);
            xell_frame_report_t frames[64]{};
            uint64_t total = 0, gpuTotal = 0; unsigned count = 0, gpuCount = 0;
            if (reflexEnabled) {
                NV_LATENCY_RESULT_PARAMS result{};
                result.version = NV_LATENCY_RESULT_PARAMS_VER;
                if (NvAPI_D3D_GetLatency(device.Get(), &result) == NVAPI_OK) {
                    for (const auto& report : result.frameReport) {
                        if (!report.simStartTime || report.frameID > frameId || frameId - report.frameID > 64) continue;
                        if (report.gpuRenderEndTime > report.simStartTime && report.gpuRenderEndTime - report.simStartTime <= 250000) {
                            gpuTotal += report.gpuRenderEndTime - report.simStartTime; ++gpuCount;
                        }
                        if (report.presentStartTime <= report.simStartTime) continue;
                        const auto span = report.presentStartTime - report.simStartTime;
                        if (span <= 250000) { total += span * 1000; ++count; }
                    }
                }
            } else if (latency && reports && reports(latency, frames) >= 0) {
                for (const auto& report : frames) {
                    if (!report.m_sim_start_ts || report.m_present_start_ts <= report.m_sim_start_ts) continue;
                    const auto span = report.m_present_start_ts - report.m_sim_start_ts;
                    if (span <= 250000000) { total += span; ++count; }
                }
            }
            simToPresentUs = count ? static_cast<int>(total / count / 1000) : -1;
            renderLatencyUs = gpuCount ? static_cast<int>(gpuTotal / gpuCount) : -1;
        }
    }
};
}
void SetXeFgVSync(int mode) { syncMode = std::clamp(mode, 0, 2); }
void ApplyXeFgVSync(UINT& interval, UINT& flags, UINT chainFlags)
{
    const int mode = syncMode.load();
    if (mode == 0) return;
    interval = mode == 2 ? 1 : 0;
    if (interval || !(chainFlags & DXGI_SWAP_CHAIN_FLAG_ALLOW_TEARING)) flags &= ~DXGI_PRESENT_ALLOW_TEARING;
    else flags |= DXGI_PRESENT_ALLOW_TEARING;
}
int ReadXeFgInputUs() { return outputTiming.ReadInputDelay(); }
Backend& XeFgBackend() { static XeFg backend; return backend; }
void SetXeFgOptions(int multiplier, int target) { wantedMultiplier = std::clamp(multiplier, 2, 6); targetFps = std::clamp(target, 0, 300); }
void SetXeFgLatencyMode(int mode) { wantedLatencyMode = std::clamp(mode, 0, 2); }
int ReadXeFgLatencyMode() { return actualLatencyMode.load(); }
int ReadXeFgRenderLatency() { return renderLatencyUs.load(); }
void SetXeFgCap(bool enabled) { capTarget = enabled; }
void SetXeFgLimit(int fps) { outputLimit = std::clamp(fps, 0, 300); }
void ReadXeFgMetrics(int* base, int* output, int* latency) { *base = baseFpsMilli; *output = outputFpsMilli; *latency = simToPresentUs; }
void ReadXeFgDelay(int* fgUs, int* pcUs, int* fgSamples, int* pcSamples)
{
    const auto measured = outputTiming.Read();
    *fgUs = measured.fgSubmitUs; *pcUs = measured.pcDisplayUs;
    *fgSamples = measured.submissionSamples; *pcSamples = measured.displaySamples;
}
}
