#pragma once
#include <windows.h>
#include <string>
#include <cstdint>

// Starts the in-process raw mouse listener compiled into the native bridge.
HANDLE WINAPI StartWarpInput();

struct WarpMouseReport { int64_t t, x, y; };
constexpr unsigned WarpMouseHistorySize = 64;
struct WarpMouseState {
    volatile LONG enabled;
    volatile LONG ready;
    volatile LONG serial;
    LONG reserved;
    volatile LONG64 x, y, lastInputQpc;
    unsigned historyCount;
    WarpMouseReport history[WarpMouseHistorySize];
};
inline std::wstring WarpMouseMappingName(DWORD pid) {
    return L"Local\\ForgeFrameGen.WarpInput." + std::to_wstring(pid);
}
struct WarpMouseSample {
    int64_t x = 0, y = 0, timestamp = 0;
    bool valid = false;
};
inline unsigned ReadWarpMouseHistory(WarpMouseState* state, WarpMouseReport (&reports)[WarpMouseHistorySize]) {
    if (!state || !InterlockedCompareExchange(&state->ready, 0, 0)) return 0;
    for (int attempt = 0; attempt < 4; ++attempt) {
        const auto before = InterlockedCompareExchange(&state->serial, 0, 0);
        if (before & 1) continue;
        const unsigned count = state->historyCount;
        const unsigned n = count < WarpMouseHistorySize ? count : WarpMouseHistorySize;
        for (unsigned i = 0; i < n; ++i) reports[i] = state->history[(count - i - 1) % WarpMouseHistorySize];
        if (before == InterlockedCompareExchange(&state->serial, 0, 0)) return n;
    }
    return 0;
}
inline WarpMouseSample ReadWarpMouse(WarpMouseState* state) {
    if (!state || !InterlockedCompareExchange(&state->ready, 0, 0)) return {};
    for (int i = 0; i < 4; ++i) {
        const auto before = InterlockedCompareExchange(&state->serial, 0, 0);
        if (before & 1) continue;
        WarpMouseSample result{InterlockedCompareExchange64(&state->x, 0, 0),
            InterlockedCompareExchange64(&state->y, 0, 0), InterlockedCompareExchange64(&state->lastInputQpc, 0, 0), true};
        if (before == InterlockedCompareExchange(&state->serial, 0, 0)) return result;
    }
    return {};
}
