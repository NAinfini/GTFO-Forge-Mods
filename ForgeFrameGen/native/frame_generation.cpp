// ForgeFrameGen frame generation (Docs/forge-upscale/PLAN.md §3.3, stage 4b): the layer both backends share. See frame_generation.h and
// frame_generation_backend.h. Here: which backends started and which one runs (the player's frame generation setting picks it while the
// game runs), the frame's inputs drawn into the slot's shared textures, why a present is left out (with the hold after repeated defects),
// the readback, the counters and the log lines.
//
// Portions adapted from RiskOfRainUpscaling (https://github.com/xanderfrangos/RiskOfRainUpscaling, commit
// 2bea5e1e1122751264ff2512ca66d646112e24eb: native/FrameGeneration/DlssFrameGenerator.cpp, FrameGenerationSpace.h).
// Copyright (c) 2026 Xander Frangos. MIT License; the full text ships as RiskOfRainUpscaling-LICENSE.txt.
#include "frame_generation_backend.h"
#include "screen_pass.h"
#include "xefg_latency.h"
#include "warp_history.h"
#include "../tools/framewarp-probe/latewarp.h"
#include <cmath>
#include <cstdarg>
#include <DirectXMath.h>
#include "warp_input/warp_mouse.h"
#include "vendor/reflex2warp/draw_ahead.h"
#include <algorithm>
#include <array>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <set>
#include <mutex>
#include <stdexcept>
#include <string>

using Microsoft::WRL::ComPtr;

void logf(const char* format, ...) {
    char message[512]{}; va_list args; va_start(args, format); vsnprintf(message, sizeof message, format, args); va_end(args);
    BridgeLog(LogInfo, "%s", message);
}

namespace fg
{
std::atomic<long long> g_presents{0}, g_frames{0}, g_generated{0}, g_markerRefusals{0};
std::atomic<int> g_lastPresented{0};
std::atomic<bool> g_hudWanted{true};

namespace
{
constexpr uint32_t kParamsVersion = 3;
XeFgLatency g_displayTiming;
std::atomic<bool> g_warpEnabled{false};
std::atomic<int> g_warpStatus{1};
std::atomic<long long> g_warpEvaluated{0};
std::atomic<int> g_warpGpuUs{-1};
std::atomic<int64_t> g_warpGpuAt{0};
std::atomic<int> g_warpReason{0}, g_warpRendered{0}, g_warpTarget{0};
std::mutex g_warpCameraLock;
FrameParams g_warpCamera{};
WarpMouseState* g_warpMouse = nullptr;
HANDLE g_warpMouseMap = nullptr, g_warpMouseProcess = nullptr;
WarpMouseSample g_cameraMouse{}, g_simMouse{};
r2w::ahead::Hand g_prediction{};
struct AxisFit {
    double xx = 0, xy = 0, yy = 0;
    unsigned samples = 0;
    void Add(double counts, double radians) {
        if (std::abs(counts) < 2 || std::abs(counts) > 2000 || !std::isfinite(radians) || std::abs(radians) > 0.2 || std::abs(radians) < 0.0001) return;
        xx = xx * .95 + counts * counts; xy = xy * .95 + counts * radians; yy = yy * .95 + radians * radians;
        ++samples;
    }
    double Scale() const {
        if (samples < 4 || xx < 64 || yy <= 0 || std::abs(xy) / std::sqrt(xx * yy) < .7) return 0;
        const double scale = xy / xx;
        return std::abs(scale) >= .000001 && std::abs(scale) <= .02 ? scale : 0;
    }
};
AxisFit g_yawFit, g_pitchFit;
std::atomic<long long> g_warpCorrections{0};
float g_warpHorizontal = 0, g_warpVertical = 0;
int g_warpMovementFrame = 0;
float g_warpVelocity[3]{};
int64_t g_cameraQpc = 0, g_warpInputQpc = 0, g_warpReferenceQpc = 0;
struct WarpCameraStamp { int frame = -1; int64_t qpc = 0; };
std::array<WarpCameraStamp, 256> g_warpCameraStamps{};
Latewarp g_warp;
WarpHistory g_warpHistory;
std::atomic<bool> g_historyEnabled{false};
uint32_t g_warpWidth = 0, g_warpHeight = 0;
std::atomic<int> g_timingKind{0};

std::atomic<Backend *> g_backend{nullptr}; // the backend that runs (switched on the render thread, read by the main thread too)
Backend *g_started[4]{};                   // by kind (1 DLSS, 2 AMD FSR): the backends that started
bool g_broken[4]{};                        // could not start, or failed to take over the display swap chain: not wanted again
std::atomic<int> g_preferred{0};           // the plugin's Method (the preloader, then the plugin whenever the setting changes)
std::atomic<bool> g_bound{false}, g_failed{false};
std::wstring g_folder;
ComPtr<IDXGIAdapter> g_adapter;
ComPtr<ID3D12Device> g_device;
ComPtr<ID3D12Device> g_queueDevice[4]; // by kind: the device for the present queue and the factory for the display swap chain
ComPtr<IDXGIFactory2> g_factory[4];
std::mutex g_switchLock;               // held by a switch; the main thread's markers wait for it
int g_targetFor = -1, g_target = 0;    // render thread: the pick Target last answered, and its answer
std::atomic<int> g_lastMarked{0};      // the last frame the main thread marked
int g_graceUntil = 0;                  // render thread: frames up to this one were marked before the last switch
// The plugin says it is there when it loads, before the game's first present. Without it nothing gives frame generation its inputs or
// its settings, so at the first present the bridge parks: the running backend is unloaded and the display is a plain swap chain.
std::atomic<bool> g_pluginConnected{false}, g_parked{false};

const char *Name(int kind) { return kind == 1 ? "DLSS Frame Generation" : kind == 2 ? "AMD FSR Frame Generation" : "XeSS Frame Generation"; }
Backend &Of(int kind) { return kind == 1 ? DlssBackend() : kind == 2 ? FsrBackend() : XeFgBackend(); }

// Readback.
std::mutex g_reasonLock;
std::string g_reason = "not started";
int g_dlssMissing = DlssRuns; // why DLSS Frame Generation did not start (DlssMissing), with g_dlssWhy; both under g_reasonLock
std::string g_dlssWhy;

constexpr const char *kSkipNames[SkipCount] = {"no-inputs", "switched-off", "menu", "resizing", "unsupported", "switching", "other-frame", "markers-missing", "no-token", "status"};
std::atomic<long long> g_switches{0}, g_skips[SkipCount]{};
std::atomic<bool> g_skipReported[SkipCount]{};
std::set<std::string> g_reasonsSeen;
std::atomic<int> g_presenting{0}; // the frame whose render submission started last (render thread)
struct FrameTiming {
    std::atomic<int> frame{-1};
    std::atomic<int64_t> startUs{0}, inputQpc{0};
};
std::array<FrameTiming, 256> g_timing{};
std::atomic<int> g_commonLatencyUs{-1};
std::atomic<int64_t> g_commonLatencyAtUs{0};
int64_t NowUs()
{
    return std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}
void TrackSimulationStart(int frame)
{
    if (frame <= 0) return;
    auto& sample = g_timing[static_cast<unsigned>(frame) % g_timing.size()];
    sample.frame.store(-1, std::memory_order_release);
    sample.startUs.store(NowUs(), std::memory_order_relaxed);
    int64_t input = 0;
    {
        std::lock_guard<std::mutex> lock(g_warpCameraLock);
        const auto mouse = ReadWarpMouse(g_warpMouse);
        LARGE_INTEGER now{}, frequency{}; QueryPerformanceCounter(&now); QueryPerformanceFrequency(&frequency);
        if (mouse.valid && g_simMouse.valid && mouse.timestamp > g_simMouse.timestamp &&
            now.QuadPart >= mouse.timestamp && now.QuadPart - mouse.timestamp < frequency.QuadPart / 20) input = mouse.timestamp;
        g_simMouse = mouse;
    }
    sample.inputQpc.store(input, std::memory_order_relaxed);
    sample.frame.store(frame, std::memory_order_release);
}
int64_t LookupFrameInputStamp(int frame)
{
    if (frame <= 0) return 0;
    const auto& sample = g_timing[static_cast<unsigned>(frame) % g_timing.size()];
    if (sample.frame.load(std::memory_order_acquire) != frame) return 0;
    const auto input = sample.inputQpc.load(std::memory_order_relaxed);
    return sample.frame.load(std::memory_order_acquire) == frame ? input : 0;
}

std::array<SlotInputs, 4> g_slots;
// RequestRelease bumps the epoch; each slot drops its shared inputs at its next present, once the present that last used them is over.
std::atomic<unsigned> g_releaseEpoch{0};
bool g_releaseOff = false; // render thread: the resources frame generation kept while off are to go too
std::mutex g_pendingLock;
FrameParams g_pending{};
bool g_hasPending = false;

// A defect that leaves one present out is tried again at the next present. A second defect within 120 presents of the last holds
// frame generation off for 120 presents (about a second or two) before the next try, so a defect on every other present cannot
// switch frame generation on and off present by present: each switch back to plain presenting can cost a displayed frame.
constexpr long long kDefectWindow = 120;
long long g_lastDefect = -kDefectWindow, g_heldUntil = 0;
Skip g_heldFor = SkipOtherFrame;
} // namespace

// The reason shown in the readback and on the settings screen (empty: on). A change is a developer line the first time that reason
// occurs and for the first sixteen changes: a present-by-present alternation must not fill the log, and the counters carry the totals.
void SetReason(const char *reason)
{
    std::lock_guard<std::mutex> lock(g_reasonLock);
    if (g_reason == reason) return;
    bool switched = g_reason.empty() != !*reason; // on to off or off to on, not one reason for another
    g_reason = reason;
    bool first = g_reasonsSeen.insert(g_reason).second;
    if (++g_switches > 16 && !first) return;
    char counters[512] = "";
    if (switched) Counters(counters, sizeof counters);
    if (*reason) BridgeLog(LogInfo, "Frame generation off: %s.%s%s", reason, switched ? " So far: " : "", counters);
    else BridgeLog(LogInfo, "Frame generation on. So far: %s", counters);
}

// Counts a present that went out without a generated frame; a defect is written to the error log the first time, with what was seen.
void Skipped(Skip why, const char *detail)
{
    ++g_skips[why];
    if (why < SkipOtherFrame || g_skipReported[why].exchange(true)) return;
    BridgeLog(LogSkipped, "Frame generation left a present out (%s): %s. Later ones of this kind are only counted.", kSkipNames[why],
              detail ? detail : "no detail");
}

void Defect(Skip why)
{
    long long now = g_presents;
    if (now - g_lastDefect < kDefectWindow) g_heldUntil = now + kDefectWindow, g_heldFor = why;
    g_lastDefect = now;
}

void Fail(const char *what)
{
    if (g_failed.exchange(true)) return;
    // Any thread: the render thread switches frame generation off at its next present.
    BridgeLog(LogFailure, "Frame generation stopped: %s; the game keeps presenting without it.", what);
    SetReason(what);
}

void Prefer(int method) { g_preferred = method; }

namespace
{
// The backend the player's pick wants among those that can run: AMD's first for FSR, else DLSS's first. AMD's starts the first time it
// is wanted once the device exists (Streamline cannot start that late, so DLSS's started with the swap chain or never).
int Want()
{
    const int first = g_preferred == 3 ? 3 : g_preferred == 2 ? 2 : 1;
    for (int kind : {first, first == 1 ? 2 : 1, first == 3 ? 2 : 3})
    {
        if (g_broken[kind]) continue;
        if (!g_started[kind] && kind != 1 && g_bound)
        {
            std::string reason;
            try
            {
                if (!Of(kind).Start(g_folder.c_str(), g_adapter.Get(), reason)) throw std::runtime_error(reason);
                Of(kind).Bind(g_device.Get());
                g_started[kind] = &Of(kind);
            }
            catch (const std::exception &error)
            {
                Broken(kind, error.what());
                continue;
            }
        }
        if (g_started[kind]) return kind;
    }
    return 0;
}
} // namespace

bool Start(const wchar_t *folder, IDXGIAdapter *adapter)
{
    // Once per process: a second swap chain gets the first answer.
    static int attempted = 0;
    if (attempted) return attempted == 1;
    attempted = 2;
    g_folder = folder;
    g_adapter = adapter;
    // Streamline must start before the bridge's D3D12 device is made, so DLSS Frame Generation starts now wherever it can run, whatever
    // the player picked, and stays ready for a switch. AMD's starts now when it is picked or DLSS's cannot run, else when first picked.
    // The adapter is the one the game's D3D11 device renders on, whatever other adapters the PC has.
    UINT vendor = 0;
    std::string card = AdapterText(adapter, vendor);
    const std::string otherNvidia = vendor == 0x10DE ? std::string() : OtherNvidiaCard(adapter);
    if (!otherNvidia.empty()) card += ", not this PC's " + otherNvidia + " (Windows' graphics settings choose the card)";
    std::string why[4];
    // Only an NVIDIA card tries DLSS Frame Generation (plan §1): elsewhere Streamline is not started at all, so nothing of NVIDIA's
    // runs in the game before AMD FSR's swap chain is made.
    if (vendor != 0x10DE) why[1] = "the game's graphics card is not NVIDIA's";
    else if (DlssBackend().Start(folder, adapter, why[1])) g_started[1] = &DlssBackend();
    if (!g_started[1]) g_broken[1] = true;
    {
        std::lock_guard<std::mutex> lock(g_reasonLock);
        g_dlssMissing = g_started[1] ? DlssRuns : vendor == 0x10DE ? DlssStartMissing() : otherNvidia.empty() ? DlssNotNvidia : DlssOtherCard;
        g_dlssWhy = g_started[1] ? std::string() : why[1] + " on " + card;
    }
    if (g_preferred == 2 || !g_started[1])
    {
        if (FsrBackend().Start(folder, adapter, why[2])) g_started[2] = &FsrBackend();
        else g_broken[2] = true;
    }
    if (g_preferred == 3 || (!g_started[1] && !g_started[2]))
    {
        if (XeFgBackend().Start(folder, adapter, why[3])) g_started[3] = &XeFgBackend();
        else g_broken[3] = true;
    }
    const int first = g_preferred == 3 ? 3 : g_preferred == 2 ? 2 : 1, kind = Want();
    if (!kind)
    {
        std::string reason = std::string("DLSS: ") + why[1] + "; AMD FSR: " + why[2] + "; XeFG: " + why[3];
        BridgeLog(LogFailure, "Frame generation is not available (%s). The game presents without it.", reason.c_str());
        SetReason(reason.c_str());
        g_failed = true;
        return false;
    }
    // The player's warning for a fallback is the plugin's (framegen-frame-generation-fallback, from DlssMissing); this is the developer line.
    if (kind != first) BridgeLog(LogInfo, "%s is not available on %s (%s); %s runs.", Name(first), card.c_str(), why[first].c_str(), Name(kind));
    else BridgeLog(LogInfo, "Frame generation starts with %s on %s.", Name(kind), card.c_str());
    g_backend = g_started[kind];
    attempted = 1;
    SetReason("waiting for the first frame");
    return true;
}

void Bind(ID3D12Device *device)
{
    g_device = device;
    Backend *running = g_backend;
    running->Bind(device);
    g_bound = true;
    // The other backend that started is bound too, and kept out of the way until a switch: DLSS Frame Generation unloaded, Reflex off.
    for (int kind = 1; kind <= 3; kind++)
    {
        if (!g_started[kind] || g_started[kind] == running) continue;
        try
        {
            g_started[kind]->Bind(device);
            g_started[kind]->Unload();
        }
        catch (const std::exception &error)
        {
            Broken(kind, error.what());
        }
    }
}

int Target()
{
    if (!g_backend.load() || !g_bound || g_failed) return Kind();
    if (!g_pluginConnected) return 0;
    const int preferred = g_preferred;
    if (preferred == g_targetFor) return g_target;
    g_targetFor = preferred;
    const int wanted = Want();
    g_target = wanted ? wanted : g_backend.load()->Kind();
    return g_target;
}

void Upgrade(int kind, ID3D12Device *device, ID3D12Device **queueDevice, IDXGIFactory2 **factory)
{
    if (!g_queueDevice[kind]) Of(kind).Upgrade(device, &g_queueDevice[kind], &g_factory[kind]);
    g_queueDevice[kind].CopyTo(queueDevice);
    g_factory[kind].CopyTo(factory);
}

bool CreateDisplay(int kind, ID3D12CommandQueue *queue, HWND window, const DXGI_SWAP_CHAIN_DESC1 *desc, const DXGI_SWAP_CHAIN_FULLSCREEN_DESC *fullscreen,
                   IDXGIFactory2 *factory, IDXGISwapChain1 **chain)
{
    return Of(kind).CreateDisplay(queue, window, desc, fullscreen, factory, chain);
}

void ReleaseDisplay()
{
    if (Backend *running = g_backend; running && g_bound && !g_parked) running->ReleaseDisplay();
}

void DisplayReleased() { g_displayTiming.Stop(); g_timingKind = 0; XeFgBackend().DisplayReleased(); }
void TrackDisplay(IDXGISwapChain* chain, int kind) { g_timingKind = kind; if (kind != 3) g_displayTiming.Start(chain); }
void ReadOutputDelay(int* fgUs, int* pcUs, int* fgSamples, int* pcSamples) {
    if (g_timingKind == 3) { ReadXeFgDelay(fgUs, pcUs, fgSamples, pcSamples); return; }
    const auto measured = g_displayTiming.Read();
    *fgUs = measured.fgSubmitUs; *pcUs = measured.pcDisplayUs; *fgSamples = measured.submissionSamples; *pcSamples = measured.displaySamples;
}

void PluginConnected() { g_pluginConnected = true; }

bool Unclaimed() { return g_backend.load() && g_bound && !g_failed && !g_parked && !g_pluginConnected; }

bool Parked() { return g_parked; }

bool Connected() { return g_pluginConnected; }

std::mutex &SwitchLock() { return g_switchLock; }

void Leave()
{
    if (Backend *running = g_backend; running && g_bound && !g_parked) running->Unload();
}

void Enter(int kind)
{
    g_targetFor = -1;
    if (!kind)
    {
        g_parked = true;
        BridgeLog(LogFailure, "The plugin did not load before the game's first frame (a missing dependency or a load error, see above); frame generation is "
                              "not used and the bridge passes the game's frames through to a plain swap chain.");
        SetReason("the plugin did not load");
        return;
    }
    g_parked = false;
    g_backend = g_started[kind];
    // The frames the main thread marked before now carry no markers of the new backend: their presents are left out as switching.
    g_graceUntil = g_lastMarked;
    g_heldUntil = 0;
    g_started[kind]->Load();
}

void Broken(int kind, const char *why)
{
    g_broken[kind] = true;
    g_targetFor = -1;
    BridgeLog(LogSwitchFailed, "%s could not take over (%s); frame generation stays with what runs, and %s is not tried again until the game restarts.", Name(kind), why,
              Name(kind));
}

int FallbackAfterXeFgFailure(const char *why)
{
    Broken(3, why);
    Leave();
    int kind = Want();
    if (kind) Enter(kind);
    return kind;
}

int Kind()
{
    Backend *running = g_backend;
    return running && g_bound && !g_failed && !g_parked ? running->Kind() : 0;
}

int64_t FrameInputStamp(int frame) { return LookupFrameInputStamp(frame); }

bool Running() { return g_backend.load() && g_bound && !g_failed && !g_parked; }

void Submit(const FrameParams *params)
{
    if (!Running() || !params) return;
    if (params->size != sizeof(FrameParams) || params->version != kParamsVersion) return Fail("the plugin and the native bridge disagree on the frame layout");
    std::lock_guard<std::mutex> lock(g_pendingLock);
    g_pending = *params;
    g_hasPending = true;
}

// Reflex belongs to DLSS Frame Generation; the setting is kept there whichever backend runs.
void SetReflex(int boost, int frameLimit) { DlssBackend().SetReflex((boost ? 1u : 0u) | ((unsigned)std::max(frameLimit, 0) << 1)); }

void SetHud(int on) { g_hudWanted = on != 0; }

void RenderSubmitStart(int frame)
{
    g_presenting = frame;
    if (!Running()) return;
    g_backend.load()->RenderSubmitStart(frame);
}

void Marker(int marker, int frame)
{
    if (marker == 0) { TrackSimulationStart(frame); if (g_timingKind != 3) g_displayTiming.Simulation(frame); }
    if (!Running()) return;
    // Main thread: not while the render thread switches backends (Streamline asks for no other graphics call meanwhile).
    std::lock_guard<std::mutex> lock(g_switchLock);
    g_lastMarked = frame;
    g_backend.load()->Marker(marker, frame);

}

bool BeforeSignal(ID3D11Device *device11, ID3D11DeviceContext *context, ID3D12Device *device12, unsigned slot, const DXGI_SWAP_CHAIN_DESC1 &desc)
{
    if (!Running() || slot >= g_slots.size()) return false;
    // Whatever this present brings, the slot's inputs of two presents ago are over: a present without a new frame of the world camera
    // must not find them and tag them as this frame's.
    auto &inputs = g_slots[slot];
    // The bridge has waited for this slot's consumer fence before reaching here.
    if (inputs.warpTimingPending && inputs.warpTimingReadback && inputs.warpTimingFrequency) {
        D3D12_RANGE read{0, sizeof(uint64_t) * 2};
        void* mapped = nullptr;
        if (SUCCEEDED(inputs.warpTimingReadback->Map(0, &read, &mapped))) {
            const auto* ticks = static_cast<const uint64_t*>(mapped);
            if (ticks[1] > ticks[0]) {
                const double us = (ticks[1] - ticks[0]) * 1000000.0 / inputs.warpTimingFrequency;
                if (us <= 250000) { g_warpGpuUs = static_cast<int>(us); g_warpGpuAt = NowUs(); }
            }
            D3D12_RANGE written{0, 0}; inputs.warpTimingReadback->Unmap(0, &written);
        }
        inputs.warpTimingPending = false;
    }
    if (const unsigned epoch = g_releaseEpoch.load(); inputs.epoch != epoch)
    {
        inputs = SlotInputs{};
        inputs.epoch = epoch;
        g_releaseOff = true;
        pass::Forget(pass::Depth, pass::HudOnWhite);
    }
    inputs.filled = inputs.hasHud = false;
    inputs.empty = SkipNoInputs;
    FrameParams params;
    {
        std::lock_guard<std::mutex> lock(g_pendingLock);
        if (!g_hasPending)
        {
            // No frame of the world camera: the views on the plugin's textures go, so textures the plugin has released are freed.
            pass::Forget(pass::Depth, pass::HudOnWhite);
            return false;
        }
        params = g_pending;
        g_hasPending = false;
    }
    const bool warpOnly = params.enabled == 0 && g_warpEnabled && params.hudOnBlack && params.hudOnWhite;
    if (params.enabled != 1 && !warpOnly)
    {
        if (params.enabled == 0)
        {
            // Switched off by the player: this slot's shared inputs go (its previous present is over), and with them the views on the plugin's textures.
            const unsigned epoch = inputs.epoch;
            inputs = SlotInputs{};
            inputs.epoch = epoch;
            pass::Forget(pass::Depth, pass::HudOnWhite);
        }
        inputs.empty = params.enabled == 2 ? SkipMenu : SkipSwitchedOff;
        return false;
    }
    if (!params.depth || !params.motion || !params.hudless) return false;
    // The game's picture fills its back buffer at the back buffer's size, or scaled up from a smaller resolution in a borderless window
    // (1920x1080 on a 3840x2160 screen): the screen-size inputs are then drawn up to the back buffer's size, as the game scales its picture.
    // A picture of another shape (more than a pixel's rounding, as 1366x768 on 1920x1080) is a resize under way, or one the game
    // letterboxes, which these inputs cannot describe.
    const int64_t across = int64_t(params.outputWidth) * desc.Height, down = int64_t(params.outputHeight) * desc.Width;
    if (!params.outputWidth || !params.outputHeight || std::llabs(across - down) > int64_t(std::max(desc.Width, desc.Height)))
    {
        inputs.empty = SkipResizing;
        return false;
    }
    try
    {
        pass::Prepare(device11);
        EnsureShared(inputs.depth, device11, device12, params.renderWidth, params.renderHeight, DXGI_FORMAT_R32_FLOAT);
        EnsureShared(inputs.motion, device11, device12, params.renderWidth, params.renderHeight, DXGI_FORMAT_R16G16_FLOAT);
        EnsureShared(inputs.hudless, device11, device12, desc.Width, desc.Height, DXGI_FORMAT_R8G8B8A8_UNORM);
        bool hud = params.hudOnBlack && params.hudOnWhite;
        if (hud) EnsureShared(inputs.hud, device11, device12, desc.Width, desc.Height, DXGI_FORMAT_R8G8B8A8_UNORM);
        else pass::Forget(pass::HudOnBlack, pass::HudOnWhite);
        bool flip = params.flipRows != 0;
        pass::Scope scope(context);
        scope.Draw(pass::Copy, flip, pass::Depth, params.depth, pass::Depth, nullptr, inputs.depth.target.Get(), inputs.depth.width, inputs.depth.height);
        scope.Draw(pass::Copy, flip, pass::Motion, params.motion, pass::Motion, nullptr, inputs.motion.target.Get(), inputs.motion.width, inputs.motion.height);
        scope.Draw(params.encodeSrgb ? pass::EncodeSrgb : pass::Copy, flip, pass::Hudless, params.hudless, pass::Hudless, nullptr, inputs.hudless.target.Get(),
                   inputs.hudless.width, inputs.hudless.height);
        if (hud)
            scope.Draw(pass::Hud, flip, pass::HudOnBlack, params.hudOnBlack, pass::HudOnWhite, params.hudOnWhite, inputs.hud.target.Get(), inputs.hud.width,
                       inputs.hud.height);
        if (warpOnly) {
            EnsureShared(inputs.warpDepth, device11, device12, desc.Width, desc.Height, DXGI_FORMAT_R32_FLOAT);
            scope.Draw(pass::DepthNearest, flip, pass::Depth, params.depth, pass::Depth, nullptr, inputs.warpDepth.target.Get(), desc.Width, desc.Height);
            if (params.weaponMask) {
                EnsureShared(inputs.warpMask, device11, device12, desc.Width, desc.Height, DXGI_FORMAT_R8_UNORM);
                scope.Draw(pass::WeaponSilhouette, flip, pass::WeaponMaskInput, params.weaponMask, pass::WeaponMaskInput, nullptr,
                           inputs.warpMask.target.Get(), desc.Width, desc.Height);
            } else {
            // A depth-based near-field protection mask keeps the very closest
            // weapon/arm pixels fixed. HUD is already a separate alpha layer.
            constexpr float distance = .65f;
            const float w = -distance * params.viewToClip[11] + params.viewToClip[15];
            if (std::abs(w) > .000001f) {
                const float threshold = (-distance * params.viewToClip[10] + params.viewToClip[14]) / w;
                if (std::isfinite(threshold) && threshold > 0 && threshold < 1) {
                    EnsureShared(inputs.warpMask, device11, device12, desc.Width, desc.Height, DXGI_FORMAT_R8_UNORM);
                    scope.Draw(pass::WarpNearMask, flip, pass::Depth, params.depth, pass::Depth, nullptr, inputs.warpMask.target.Get(), desc.Width, desc.Height, threshold, params.depthInverted != 0);
                } else inputs.warpMask = {};
            } else inputs.warpMask = {};
            pass::Forget(pass::WeaponMaskInput, pass::WeaponMaskInput);
            }
        }
        inputs.hasHud = hud;
    }
    catch (const std::exception &error)
    {
        Fail(error.what());
        return false;
    }
    inputs.params = params;
    inputs.filled = true;
    g_releaseOff = false;
    return true;
}

void StartWarpMouse()
{
    if (g_warpMouseProcess && WaitForSingleObject(g_warpMouseProcess, 0) == WAIT_TIMEOUT) return;
    if (g_warpMouseProcess) { CloseHandle(g_warpMouseProcess); g_warpMouseProcess = nullptr; }
    if (!g_warpMouseMap) {
        g_warpMouseMap = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(WarpMouseState), WarpMouseMappingName(GetCurrentProcessId()).c_str());
        if (!g_warpMouseMap) return;
        g_warpMouse = static_cast<WarpMouseState*>(MapViewOfFile(g_warpMouseMap, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(WarpMouseState)));
    }
    if (!g_warpMouse) return;
    InterlockedExchange(&g_warpMouse->ready, 0);
    g_warpMouseProcess = StartWarpInput();
}
void SetWarpHistory(int enabled) { g_historyEnabled = enabled != 0; }
void SetFrameWarp(int enabled)
{
    g_warpEnabled = enabled != 0;
    { std::lock_guard<std::mutex> lock(g_warpCameraLock);
      StartWarpMouse();
      if (enabled) { g_cameraMouse = {}; g_warpCamera = {}; g_yawFit = {}; g_pitchFit = {}; g_warpCameraStamps = {}; g_prediction = {}; }
      if (g_warpMouse) InterlockedExchange(&g_warpMouse->enabled, 1); }
    g_warpStatus = 1;
    g_warpReason = 0;
    g_warpGpuUs = -1; g_warpGpuAt = 0;
}
void SetInputCapture(int enabled)
{
    std::lock_guard<std::mutex> lock(g_warpCameraLock);
    if (g_warpMouse) InterlockedExchange(&g_warpMouse->enabled, enabled != 0);
    if (!enabled) g_simMouse = {};
}
void PublishWarpCamera(const FrameParams* params)
{
    if (!params) return;
    std::lock_guard<std::mutex> lock(g_warpCameraLock);
    LARGE_INTEGER qpc{}, frequency{}; QueryPerformanceCounter(&qpc); QueryPerformanceFrequency(&frequency);
    if (g_cameraQpc > 0 && frequency.QuadPart > 0 && params->frame == g_warpCamera.frame + 1 && !params->reset) {
        const double elapsed = static_cast<double>(qpc.QuadPart - g_cameraQpc) / frequency.QuadPart;
        if (elapsed > 0 && elapsed < .1) {
            for (int i = 0; i < 3; ++i) g_warpVelocity[i] = static_cast<float>((params->cameraPosition[i] - g_warpCamera.cameraPosition[i]) / elapsed);
        }
    } else { for (auto& velocity : g_warpVelocity) velocity = 0; }
    g_cameraQpc = qpc.QuadPart;
    if (params->frame > 0) g_warpCameraStamps[static_cast<unsigned>(params->frame) % g_warpCameraStamps.size()] = {params->frame, g_cameraQpc};
    const auto mouse = ReadWarpMouse(g_warpMouse);
    if (params->reset) { g_yawFit = {}; g_pitchFit = {}; }
    if (g_cameraMouse.valid && mouse.valid && params->frame == g_warpCamera.frame + 1 && !params->reset) {
        double right = 0, up = 0, forward = 0;
        for (int i = 0; i < 3; ++i) {
            right += params->cameraForward[i] * g_warpCamera.cameraRight[i];
            up += params->cameraForward[i] * g_warpCamera.cameraUp[i];
            forward += params->cameraForward[i] * g_warpCamera.cameraForward[i];
        }
        if (forward > .98) {
            g_yawFit.Add(static_cast<double>(mouse.x - g_cameraMouse.x), std::atan2(right, forward));
            g_pitchFit.Add(static_cast<double>(mouse.y - g_cameraMouse.y), std::atan2(up, forward));
        }
    }
    if (params->frame > 0) {
        auto& timing = g_timing[static_cast<unsigned>(params->frame) % g_timing.size()];
        double turn = 0;
        for (int i = 0; i < 3; ++i) { const double d = params->cameraForward[i] - g_warpCamera.cameraForward[i]; turn += d*d; }
        if (timing.frame.load() == params->frame && (params->reset || g_warpCamera.frame + 1 != params->frame || turn < 1e-10)) timing.inputQpc = 0;
    }
    g_cameraMouse = mouse;
    g_warpCamera = *params;
}
int FrameWarpStatus() { return g_warpStatus.load(); }
void FrameWarpDiagnostics(long long* evaluated, int* reason, int* rendered, int* target) {
    *evaluated = g_warpEvaluated.load(); *reason = g_warpReason.load(); *rendered = g_warpRendered.load(); *target = g_warpTarget.load();
}

void PublishWarpMovement(int frame, float horizontal, float vertical)
{
    std::lock_guard<std::mutex> lock(g_warpCameraLock);
    g_warpMovementFrame = frame;
    g_warpHorizontal = horizontal; g_warpVertical = vertical;
}

long long ReadFrameWarpCorrections() { return g_warpCorrections.load(); }
int ReadFrameWarpInputUs() { return g_warpEnabled ? g_displayTiming.ReadInputDelay() : -1; }
int ReadInputDisplayUs() { return g_timingKind == 3 ? ReadXeFgInputUs() : g_displayTiming.ReadInputDelay(); }
int ReadFrameWarpAdvanceUs() { return g_warpEnabled ? g_displayTiming.ReadInputAdvance() : -1; }
int ReadFrameWarpGpuUs() { return g_warpEnabled && NowUs() - g_warpGpuAt.load() <= 2000000 ? g_warpGpuUs.load() : -1; }

bool LatestWarpTarget(const FrameParams& rendered, FrameParams& target, int64_t& inputQpc, bool& corrected)
{
    target = {};
    inputQpc = 0;
    WarpMouseSample baseMouse{}, latest{};
    double yawScale = 0, pitchScale = 0, predictYaw = 0;
    int64_t cameraQpc = 0; float movementX = 0, movementY = 0, velocity[3]{};
    {
        std::lock_guard<std::mutex> lock(g_warpCameraLock);
        target = g_warpCamera;
        baseMouse = g_cameraMouse;
        latest = ReadWarpMouse(g_warpMouse);
        yawScale = g_yawFit.Scale(); pitchScale = g_pitchFit.Scale();
        WarpMouseReport reports[WarpMouseHistorySize]{};
        const auto count = ReadWarpMouseHistory(g_warpMouse, reports);
        LARGE_INTEGER frequency{}, now{}; QueryPerformanceFrequency(&frequency); QueryPerformanceCounter(&now);
        if (count >= 4 && frequency.QuadPart > 0 && latest.valid && reports[0].t == latest.timestamp && yawScale != 0) {
            if (g_prediction.t != reports[0].t)
                r2w::ahead::observe(g_prediction, [&](uint64_t i) { return reports[i]; }, count, frequency.QuadPart);
            const double since = double(now.QuadPart - g_prediction.t) / frequency.QuadPart;
            if (since >= 0 && !r2w::ahead::rests(g_prediction, since)) {
                const double maximum = .005 / std::abs(yawScale);
                const double lead = r2w::ahead::lead(g_prediction.x, since, .002, 0, maximum);
                if (lead * (latest.x - baseMouse.x) > 0) predictYaw = std::clamp(lead * yawScale, -.005, .005);
            }
        }
        cameraQpc = g_cameraQpc;
        if (g_warpMovementFrame == target.frame) {
            movementX = g_warpHorizontal; movementY = g_warpVertical;
            std::copy(std::begin(g_warpVelocity), std::end(g_warpVelocity), velocity);
        }
    }
    g_warpRendered = rendered.frame; g_warpTarget = target.frame;
    if (target.frame < rendered.frame || target.frame - rendered.frame > 2 || target.reset ||
        target.renderWidth != rendered.renderWidth || target.renderHeight != rendered.renderHeight ||
        target.cameraAspect != rendered.cameraAspect) { g_warpReason = 2; return false; }
    // The latest camera may be the same simulated frame. Apply only mouse
    // motion observed after that camera snapshot, using a calibrated mapping.
    LARGE_INTEGER now{}, frequency{}; QueryPerformanceCounter(&now); QueryPerformanceFrequency(&frequency);
    if (latest.valid && baseMouse.valid && latest.timestamp > baseMouse.timestamp && frequency.QuadPart > 0 &&
        now.QuadPart >= latest.timestamp && now.QuadPart - latest.timestamp < frequency.QuadPart / 20) {
        using namespace DirectX;
        const float actualYaw = static_cast<float>(std::clamp((latest.x - baseMouse.x) * yawScale, -.06, .06));
        const float yaw = static_cast<float>(std::clamp(actualYaw + predictYaw, -.06, .06));
        const float pitch = static_cast<float>(std::clamp((latest.y - baseMouse.y) * pitchScale, -.06, .06));
        if (std::abs(actualYaw) + std::abs(pitch) > .00001f) inputQpc = latest.timestamp;
        auto right = XMLoadFloat3(reinterpret_cast<const XMFLOAT3*>(target.cameraRight));
        auto up = XMLoadFloat3(reinterpret_cast<const XMFLOAT3*>(target.cameraUp));
        auto forward = XMLoadFloat3(reinterpret_cast<const XMFLOAT3*>(target.cameraForward));
        auto yawRotation = XMQuaternionRotationAxis(up, yaw);
        right = XMVector3Rotate(right, yawRotation); forward = XMVector3Rotate(forward, yawRotation);
        auto pitchRotation = XMQuaternionRotationAxis(right, -pitch);
        up = XMVector3Rotate(up, pitchRotation); forward = XMVector3Rotate(forward, pitchRotation);
        XMStoreFloat3(reinterpret_cast<XMFLOAT3*>(target.cameraRight), right);
        XMStoreFloat3(reinterpret_cast<XMFLOAT3*>(target.cameraUp), up);
        XMStoreFloat3(reinterpret_cast<XMFLOAT3*>(target.cameraForward), forward);
    }
    // Only extrapolate a measured horizontal movement while the game reports a
    // held movement axis. Do not invent displacement from a key press alone.
    if (cameraQpc > 0 && frequency.QuadPart > 0 && now.QuadPart >= cameraQpc &&
        (std::abs(movementX) + std::abs(movementY) > .1f)) {
        float vx = velocity[0], vz = velocity[2];
        const float speed = std::sqrt(vx*vx + vz*vz);
        const float wishX = movementX * target.cameraRight[0] + movementY * target.cameraForward[0];
        const float wishZ = movementX * target.cameraRight[2] + movementY * target.cameraForward[2];
        const float wishLength = std::sqrt(wishX*wishX + wishZ*wishZ);
        if (std::isfinite(speed) && speed > .1f && speed < 12.f && wishLength > .1f &&
            (vx*wishX + vz*wishZ)/(speed*wishLength) > .5f) {
            const float seconds = static_cast<float>(std::min(.015, static_cast<double>(now.QuadPart - cameraQpc)/frequency.QuadPart));
            const float length = std::min(.08f, speed*seconds);
            target.cameraPosition[0] += vx/speed*length;
            target.cameraPosition[2] += vz/speed*length;
        }
    }
    // Limit displacement to small camera changes; a reset or teleport has no valid source view.
    float turn = 0.f, distance = 0.f;
    for (int i = 0; i < 3; ++i) {
        turn += target.cameraForward[i] * rendered.cameraForward[i];
        const float delta = target.cameraPosition[i] - rendered.cameraPosition[i];
        distance += delta * delta;
    }
    if (!std::isfinite(turn) || !std::isfinite(distance) || turn < 0.985f || distance > 0.25f) { g_warpReason = 3; return false; }
    corrected = turn < .999999f || distance > .000001f;
    return true;
}
void WarpView(const FrameParams& camera, float* m) {
        // Unity's row-vector matrix is the transpose of its column-vector view.
        for (int i = 0; i < 3; ++i) {
            m[i * 4] = camera.cameraRight[i];
            m[i * 4 + 1] = camera.cameraUp[i];
            m[i * 4 + 2] = -camera.cameraForward[i];
            m[i * 4 + 3] = 0.f;
        }
        m[12] = m[13] = m[14] = 0.f; m[15] = 1.f;
        for (int i = 0; i < 3; ++i) {
            m[12] -= camera.cameraPosition[i] * camera.cameraRight[i];
            m[13] -= camera.cameraPosition[i] * camera.cameraUp[i];
            m[14] += camera.cameraPosition[i] * camera.cameraForward[i];
        }
}

bool WriteWarpMatrix(SlotInputs& inputs, const FrameParams& target)
{
    float renderedView[16]{}, targetView[16]{};
    WarpView(inputs.params, renderedView); WarpView(target, targetView);
    float matrices[32]{};
    Latewarp::buildMatrixBuffer(matrices, targetView, target.viewToClip, renderedView, inputs.params.viewToClip);
    D3D12_RANGE read{0,0}; void* mapped = nullptr;
    if (FAILED(inputs.warpMatrix->Map(0, &read, &mapped))) return false;
    memcpy(mapped, matrices, sizeof matrices);
    D3D12_RANGE written{0,sizeof matrices}; inputs.warpMatrix->Unmap(0,&written);
    return true;
}
void QueueWarpGate(unsigned slot, ID3D12CommandQueue* queue)
{
    auto& inputs = g_slots[slot];
    if (inputs.warpGate && queue) {
        ++inputs.warpGateValue;
        inputs.warpGateArmed = SUCCEEDED(queue->Wait(inputs.warpGate.Get(), inputs.warpGateValue));
        if (!inputs.warpGateArmed) --inputs.warpGateValue;
    }
}
void LatchWarpCamera(unsigned slot)
{
    auto& inputs = g_slots[slot];
    if (!inputs.warpGateArmed) return;
    inputs.warpGateArmed = false;
    // Signal unconditionally even when the final camera is invalid; the
    // previously recorded safe matrix remains available.
    struct Release { SlotInputs& inputs; ~Release() { if (inputs.warpGate) inputs.warpGate->Signal(inputs.warpGateValue); } } release{inputs};
    FrameParams target{}; int64_t inputQpc = 0; bool corrected = false;
    if (LatestWarpTarget(inputs.params, target, inputQpc, corrected) && WriteWarpMatrix(inputs, target)) {
        g_warpInputQpc = inputQpc;
        g_warpReferenceQpc = 0;
        if (inputQpc > 0 && inputs.params.frame > 0) {
            std::lock_guard<std::mutex> lock(g_warpCameraLock);
            const auto stamp = g_warpCameraStamps[static_cast<unsigned>(inputs.params.frame) % g_warpCameraStamps.size()];
            if (stamp.frame == inputs.params.frame && stamp.qpc < inputQpc) g_warpReferenceQpc = stamp.qpc;
        }
        if (corrected) ++g_warpCorrections;
    }
}
bool RecordFrameWarp(unsigned slot, ID3D12GraphicsCommandList* list, ID3D12CommandQueue* queue, ID3D12Resource* source, ID3D12Resource* backbuffer)
{
    g_warpInputQpc = 0; g_warpReferenceQpc = 0;
    if (!g_warpEnabled || g_warpStatus == 3 || slot >= g_slots.size()) return false;
    g_warpStatus = 1;
    if (Kind() != 1) { g_warpReason = 6; return false; }
    auto& inputs = g_slots[slot];
    if (!inputs.filled || inputs.params.enabled != 0 || inputs.params.reset || !inputs.hasHud) { g_warpReason = 1; return false; }
    const auto& rendered = inputs.params;
    FrameParams target{}; int64_t inputQpc = 0; bool corrected = false;
    if (!LatestWarpTarget(rendered, target, inputQpc, corrected)) return false;
    const auto desc = backbuffer->GetDesc();
    if (desc.Format != DXGI_FORMAT_R8G8B8A8_UNORM || !inputs.warpDepth.texture12 || desc.Width != inputs.warpDepth.width || desc.Height != inputs.warpDepth.height) { g_warpReason = 4; return false; }
    if (g_warpWidth && (g_warpWidth != desc.Width || g_warpHeight != desc.Height)) return false;
    if (!g_warp.ready()) {
        wchar_t temp[MAX_PATH]{};
        if (!GetTempPathW(MAX_PATH, temp) || !g_warp.init(g_device.Get(), g_adapter.Get(), g_folder, std::wstring(temp) + L"ForgeFrameGen.FrameWarp")) {
            g_warpStatus = 3;
            BridgeLog(LogFailure, "Frame Warp initialization failed: %s", g_warp.status().c_str());
            return false;
        }
    }
    if (!inputs.warpOutput) {
        D3D12_HEAP_PROPERTIES heap{};
        heap.Type = D3D12_HEAP_TYPE_DEFAULT;
        heap.CreationNodeMask = heap.VisibleNodeMask = 1;
        D3D12_RESOURCE_DESC outputDesc = desc;
        outputDesc.Flags = D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        if (FAILED(g_device->CreateCommittedResource(&heap, D3D12_HEAP_FLAG_NONE, &outputDesc,
                    D3D12_RESOURCE_STATE_UNORDERED_ACCESS, nullptr, IID_PPV_ARGS(&inputs.warpOutput)))) {
            g_warpStatus = 3;
            return false;
        }
    }
    if (!inputs.warpMatrix || !inputs.warpGate) {
        D3D12_HEAP_PROPERTIES heap{}; heap.Type = D3D12_HEAP_TYPE_UPLOAD; heap.CreationNodeMask = heap.VisibleNodeMask = 1;
        D3D12_RESOURCE_DESC buffer{}; buffer.Dimension = D3D12_RESOURCE_DIMENSION_BUFFER; buffer.Width = 256;
        buffer.Height = buffer.DepthOrArraySize = buffer.MipLevels = 1; buffer.SampleDesc.Count = 1; buffer.Layout = D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
        if (FAILED(g_device->CreateCommittedResource(&heap, D3D12_HEAP_FLAG_NONE, &buffer, D3D12_RESOURCE_STATE_GENERIC_READ, nullptr, IID_PPV_ARGS(&inputs.warpMatrix))) ||
            FAILED(g_device->CreateFence(0, D3D12_FENCE_FLAG_NONE, IID_PPV_ARGS(&inputs.warpGate)))) {
            inputs.warpMatrix.Reset(); inputs.warpGate.Reset(); return false;
        }
    }
    if (!WriteWarpMatrix(inputs, target)) return false;
    // The shared texture contents have already been produced by D3D11; the
    // command queue waits on the producer fence before executing this list.
    auto barrier = [](ID3D12Resource* resource, D3D12_RESOURCE_STATES before, D3D12_RESOURCE_STATES after) {
        D3D12_RESOURCE_BARRIER b{};
        b.Type = D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;
        b.Transition = {resource, D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES, before, after};
        return b;
    };
    std::vector<D3D12_RESOURCE_BARRIER> read = {
        barrier(inputs.hudless.texture12.Get(), D3D12_RESOURCE_STATE_COMMON, D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE),
        barrier(inputs.warpDepth.texture12.Get(), D3D12_RESOURCE_STATE_COMMON, D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE),
        barrier(inputs.hud.texture12.Get(), D3D12_RESOURCE_STATE_COMMON, D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE),
        barrier(source, D3D12_RESOURCE_STATE_COPY_SOURCE, D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE)
    };
    if (inputs.warpMask.texture12) read.push_back(barrier(inputs.warpMask.texture12.Get(), D3D12_RESOURCE_STATE_COMMON, D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE));
    if (!inputs.warpTimingHeap && queue) {
        D3D12_QUERY_HEAP_DESC queries{}; queries.Type = D3D12_QUERY_HEAP_TYPE_TIMESTAMP; queries.Count = 2;
        D3D12_HEAP_PROPERTIES heap{}; heap.Type = D3D12_HEAP_TYPE_READBACK; heap.CreationNodeMask = heap.VisibleNodeMask = 1;
        D3D12_RESOURCE_DESC buffer{}; buffer.Dimension = D3D12_RESOURCE_DIMENSION_BUFFER;
        buffer.Width = sizeof(uint64_t) * 2; buffer.Height = buffer.DepthOrArraySize = buffer.MipLevels = 1;
        buffer.SampleDesc.Count = 1; buffer.Layout = D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
        if (FAILED(queue->GetTimestampFrequency(&inputs.warpTimingFrequency)) ||
            FAILED(g_device->CreateQueryHeap(&queries, IID_PPV_ARGS(&inputs.warpTimingHeap))) ||
            FAILED(g_device->CreateCommittedResource(&heap, D3D12_HEAP_FLAG_NONE, &buffer, D3D12_RESOURCE_STATE_COPY_DEST, nullptr, IID_PPV_ARGS(&inputs.warpTimingReadback)))) {
            inputs.warpTimingHeap.Reset(); inputs.warpTimingReadback.Reset();
        }
    }
    const bool timed = inputs.warpTimingHeap && inputs.warpTimingReadback && inputs.warpTimingFrequency;
    if (timed) list->EndQuery(inputs.warpTimingHeap.Get(), D3D12_QUERY_TYPE_TIMESTAMP, 0);
    list->ResourceBarrier(static_cast<UINT>(read.size()), read.data());
    WarpInputs warp{};
    warp.hudless = inputs.hudless.texture12.Get();
    warp.depth = inputs.warpDepth.texture12.Get();
    warp.uiColorAlpha = inputs.hud.texture12.Get();
    warp.backbuffer = source;
    warp.noWarpMask = inputs.warpMask.texture12.Get();
    warp.output = inputs.warpOutput.Get();
    warp.width = static_cast<uint32_t>(desc.Width);
    warp.height = desc.Height;
    warp.depthInverted = rendered.depthInverted != 0;
    warp.premultipliedUIAlpha = true;
    warp.matrixBuffer = inputs.warpMatrix.Get();
    const bool ok = g_warp.evaluate(list, warp);
    if (ok && g_historyEnabled) { float view[16]{}; WarpView(rendered, view); g_warpHistory.Record(g_device.Get(), list, slot, inputs, warp.output, view); }
    for (auto& b : read) std::swap(b.Transition.StateBefore, b.Transition.StateAfter);
    list->ResourceBarrier(static_cast<UINT>(read.size()), read.data());
    if (!ok) {
        g_warpStatus = 3;
        BridgeLog(LogFailure, "Frame Warp evaluation failed: %s", g_warp.status().c_str());
        return false;
    }
    g_warpWidth = warp.width; g_warpHeight = warp.height;
    auto copy = barrier(warp.output, D3D12_RESOURCE_STATE_UNORDERED_ACCESS, D3D12_RESOURCE_STATE_COPY_SOURCE);
    list->ResourceBarrier(1, &copy);
    list->CopyResource(backbuffer, warp.output);
    std::swap(copy.Transition.StateBefore, copy.Transition.StateAfter);
    list->ResourceBarrier(1, &copy);
    if (timed) {
        list->EndQuery(inputs.warpTimingHeap.Get(), D3D12_QUERY_TYPE_TIMESTAMP, 1);
        list->ResolveQueryData(inputs.warpTimingHeap.Get(), D3D12_QUERY_TYPE_TIMESTAMP, 0, 2, inputs.warpTimingReadback.Get(), 0);
        inputs.warpTimingPending = true;
    }
    g_warpStatus = 2;
    g_warpReason = 5;
    ++g_warpEvaluated;
    g_warpInputQpc = 0;
    return true;
}

void Prepare(unsigned slot, const DXGI_SWAP_CHAIN_DESC1 &desc, UINT interval, ID3D12Resource *backbuffer)
{
    Backend *backend = g_backend;
    if (!backend || !g_bound || g_parked) return;
    if (g_failed)
    {
        backend->Off();
        return;
    }
    try
    {
        ++g_presents;
        int frame = g_presenting;
        backend->PresentBegins(frame);
        const SlotInputs *inputs = slot < g_slots.size() ? &g_slots[slot] : nullptr;
        Skip why = SkipCount;
        const char *off = nullptr;
        char detail[224]{};
        if (!inputs || !inputs->filled)
        {
            why = inputs ? inputs->empty : SkipNoInputs;
            off = why == SkipSwitchedOff ? "frame generation is switched off"
                  : why == SkipMenu      ? "frame generation suppressed by the world source or focus state"
                  : why == SkipResizing  ? "the window is being resized"
                                         : "the world camera draws no frame (a menu, loading, or DLSS off)";
            g_heldUntil = 0; // a pause ends a hold: the next frame with inputs tries again
        }
        else if (inputs->params.enabled != 1) { why = SkipSwitchedOff; off = "frame generation is switched off"; }
        else
        {
            backend->Admit(*inputs, frame, slot, why, off, detail, sizeof detail);
            // A frame the main thread marked before the switch has no markers of the new backend: not a defect.
            if (off && why >= SkipOtherFrame && inputs->params.frame <= g_graceUntil && frame <= g_graceUntil)
                why = SkipSwitching, off = "the frame generation backend is being switched";
        }
        backend->Supported(desc, interval, why, off);
        bool held = !off && g_presents < g_heldUntil;
        if (held) why = g_heldFor, off = "held off after repeated defects (the error log names the first)";
        if (off)
        {
            Skipped(why, detail);
            if (why >= SkipOtherFrame && !held) Defect(why);
            backend->LeaveOut(frame, desc, backbuffer);
            backend->Off(why == SkipSwitchedOff || g_releaseOff);
            SetReason(off);
            return;
        }
        backend->Use(*inputs, slot, desc, interval, backbuffer);
        SetReason("");
    }
    catch (const std::exception &error)
    {
        Fail(error.what());
    }
}

void PresentMarker(bool start)
{
    if (start && g_timingKind != 3) g_displayTiming.PresentStart(g_presenting.load(), g_warpEnabled && g_warpInputQpc > 0 ? g_warpInputQpc : FrameInputStamp(g_presenting.load()), g_warpEnabled ? g_warpReferenceQpc : 0);
    if (start) {
        const int frame = g_presenting.load();
        if (frame > 0) {
            auto& sample = g_timing[static_cast<unsigned>(frame) % g_timing.size()];
            const int before = sample.frame.load(std::memory_order_acquire);
            const auto timestamp = sample.startUs.load(std::memory_order_relaxed);
            const int after = sample.frame.load(std::memory_order_acquire);
            const auto duration = NowUs() - timestamp;
            if (before == frame && after == frame && duration >= 0 && duration <= 250000) {
                const int previous = g_commonLatencyUs.load();
                g_commonLatencyUs = previous < 0 ? static_cast<int>(duration) : static_cast<int>((previous * 7LL + duration) / 8);
                g_commonLatencyAtUs = NowUs();
            }
        }
    }
    if (Running()) g_backend.load()->PresentMarker(start);
}

void After()
{
    const bool active = Running() && g_backend.load()->On();
    if (Running()) g_backend.load()->After();
    if (g_timingKind != 3) {
        const int outputs = active ? g_lastPresented.load() : 1;
        g_displayTiming.PresentEnd(outputs, active && outputs > 1);
    }
}

void Suspend()
{
    Backend *backend = g_backend;
    if (!backend || !g_bound || g_parked) return;
    backend->Off();
    g_heldUntil = 0;
    std::lock_guard<std::mutex> lock(g_pendingLock);
    g_hasPending = false;
}

void RequestRelease() { ++g_releaseEpoch; }
int ReadFrameLatency() { return NowUs() - g_commonLatencyAtUs.load() <= 3000000 ? g_commonLatencyUs.load() : -1; }

void ReleaseInputs()
{
    g_warp.releaseFeature(); g_warpHistory.Reset(); g_warpWidth = g_warpHeight = 0;
    for (auto &slot : g_slots) slot = SlotInputs{};
}

int State(char *reason, int capacity, long long *frames, long long *generated, int *lastPresented)
{
    if (reason && capacity > 0)
    {
        std::lock_guard<std::mutex> lock(g_reasonLock);
        int length = (int)std::min<size_t>(g_reason.size(), (size_t)capacity - 1);
        std::memcpy(reason, g_reason.data(), length);
        reason[length] = '\0';
    }
    if (frames) *frames = g_frames;
    if (generated) *generated = g_generated;
    if (lastPresented) *lastPresented = g_lastPresented;
    if (!Running()) return 0;
    return g_backend.load()->On() ? 2 : 1;
}

int WhyNoDlss(char *why, int capacity)
{
    std::lock_guard<std::mutex> lock(g_reasonLock);
    if (why && capacity > 0)
    {
        int length = (int)std::min<size_t>(g_dlssWhy.size(), (size_t)capacity - 1);
        std::memcpy(why, g_dlssWhy.data(), length);
        why[length] = '\0';
    }
    return g_dlssMissing;
}

int Counters(char *text, int capacity)
{
    if (!text || capacity <= 0) return 0;
    int length = std::snprintf(text, (size_t)capacity, "presents %lld, with frame generation on %lld, generated %lld, reason changes %lld, markers refused %lld; left out:",
                               g_presents.load(), g_frames.load(), g_generated.load(), g_switches.load(), g_markerRefusals.load());
    for (int why = 0; why < SkipCount && length > 0 && length < capacity; why++)
        length += std::snprintf(text + length, (size_t)(capacity - length), " %s %lld", kSkipNames[why], g_skips[why].load());
    for (Backend *started : g_started)
        if (started && length > 0 && length < capacity) length += started->CountersTail(text + length, capacity - length);
    return std::min(length, capacity - 1);
}
} // namespace fg
