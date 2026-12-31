#include "warp_mouse.h"
#include <cstdlib>
#include <vector>

namespace {
WarpMouseState* state = nullptr;
DWORD gamePid = 0;
LRESULT CALLBACK InputWindow(HWND window, UINT message, WPARAM wParam, LPARAM lParam)
{
    if (message == WM_INPUT && state && InterlockedCompareExchange(&state->enabled, 0, 0)) {
        DWORD foregroundPid = 0;
        GetWindowThreadProcessId(GetForegroundWindow(), &foregroundPid);
        if (foregroundPid == gamePid) {
            UINT bytes = 0;
            const auto input = reinterpret_cast<HRAWINPUT>(lParam);
            if (GetRawInputData(input, RID_INPUT, nullptr, &bytes, sizeof(RAWINPUTHEADER)) == 0 && bytes >= sizeof(RAWINPUT)) {
                std::vector<BYTE> data(bytes);
                if (GetRawInputData(input, RID_INPUT, data.data(), &bytes, sizeof(RAWINPUTHEADER)) == bytes) {
                    const auto& raw = *reinterpret_cast<const RAWINPUT*>(data.data());
                    if (raw.header.dwType == RIM_TYPEMOUSE && !(raw.data.mouse.usFlags & MOUSE_MOVE_ABSOLUTE)) {
                        const LONG x = raw.data.mouse.lLastX, y = raw.data.mouse.lLastY;
                        if (x || y) {
                            LARGE_INTEGER qpc{}; QueryPerformanceCounter(&qpc);
                            InterlockedIncrement(&state->serial);
                            const auto totalX = InterlockedAdd64(&state->x, x);
                            const auto totalY = InterlockedAdd64(&state->y, y);
                            state->history[state->historyCount++ % WarpMouseHistorySize] = {qpc.QuadPart, totalX, totalY};
                            InterlockedExchange64(&state->lastInputQpc, qpc.QuadPart);
                            InterlockedIncrement(&state->serial);
                        }
                    }
                }
            }
        }
    }
    return DefWindowProcW(window, message, wParam, lParam);
}
}
namespace {
HANDLE parentProcess = nullptr;
HANDLE mapping = nullptr;

void ReleaseInputObjects()
{
    if (state) {
        InterlockedExchange(&state->ready, 0);
        UnmapViewOfFile(state);
        state = nullptr;
    }
    if (mapping) { CloseHandle(mapping); mapping = nullptr; }
    if (parentProcess) { CloseHandle(parentProcess); parentProcess = nullptr; }
}

DWORD WINAPI InputThread(void*)
{
    WNDCLASSW wc{}; wc.lpfnWndProc = InputWindow; wc.hInstance = GetModuleHandleW(nullptr); wc.lpszClassName = L"ForgeFrameGenWarpInput";
    if (!RegisterClassW(&wc)) { ReleaseInputObjects(); return 5; }
    HWND window = CreateWindowExW(0, wc.lpszClassName, L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, wc.hInstance, nullptr);
    if (!window) { ReleaseInputObjects(); return 6; }
    RAWINPUTDEVICE mouse{1, 2, RIDEV_INPUTSINK, window};
    if (!RegisterRawInputDevices(&mouse, 1, sizeof(mouse))) { DestroyWindow(window); ReleaseInputObjects(); return 7; }
    InterlockedExchange(&state->ready, 1);
    while (MsgWaitForMultipleObjects(1, &parentProcess, FALSE, INFINITE, QS_ALLINPUT) == WAIT_OBJECT_0 + 1) {
        MSG msg{};
        while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
    DestroyWindow(window);
    ReleaseInputObjects();
    return 0;
}
}

// Runs inside ForgeFrameGen.Native.dll in the game process. Returns the raw-input
// listener thread handle (signalled if the listener fails), or null on failure.
HANDLE WINAPI StartWarpInput()
{
    if (state || parentProcess || mapping) return nullptr;
    gamePid = GetCurrentProcessId();
    parentProcess = OpenProcess(SYNCHRONIZE, FALSE, gamePid);
    mapping = OpenFileMappingW(FILE_MAP_ALL_ACCESS, FALSE, WarpMouseMappingName(gamePid).c_str());
    if (!parentProcess || !mapping) { ReleaseInputObjects(); return nullptr; }
    state = static_cast<WarpMouseState*>(MapViewOfFile(mapping, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(WarpMouseState)));
    if (!state) { ReleaseInputObjects(); return nullptr; }
    InterlockedExchange(&state->ready, 0);
    HANDLE thread = CreateThread(nullptr, 0, InputThread, nullptr, 0, nullptr);
    if (!thread) { ReleaseInputObjects(); return nullptr; }
    return thread;
}
