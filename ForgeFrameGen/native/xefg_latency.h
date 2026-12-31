#pragma once
#include <Windows.h>
#include <dxgi.h>
#include <evntrace.h>
#include <evntcons.h>
#include <array>
#include <atomic>
#include <deque>
#include <mutex>
#include <vector>
#include <string>
#include <unordered_map>

namespace fg {
struct OutputStamp { uint64_t chain; int64_t start, stop; };

// Real DXGI Present events, local to this process. Never hooks the SDK or the
// display swap chain. Present-start/stop pairs are checked against DXGI counts
// before any submission timestamp is associated with a game frame.
class DxgiOutputTrace {
public:
    bool Start();
    void Stop();
    std::vector<OutputStamp> Snapshot();
    bool Active() const { return session != 0; }
private:
    struct Pending { uint64_t chain; int64_t start; };
    static void WINAPI Event(EVENT_RECORD* record);
    static DWORD WINAPI Run(void* context);
    void OnEvent(EVENT_RECORD* record);
    std::wstring name;
    std::vector<unsigned char> properties;
    TRACEHANDLE session = 0;
    TRACEHANDLE consumer = INVALID_PROCESSTRACE_HANDLE;
    HANDLE thread = nullptr;
    std::mutex lock;
    std::unordered_map<DWORD, Pending> pending;
    std::deque<OutputStamp> completed;
};

struct XeFgDelayMetrics {
    int fgSubmitUs = -1;
    int pcDisplayUs = -1;
    int submissionSamples = 0;
    int displaySamples = 0;
};

// Render-thread collector; receives real frame simulation markers, each
// handover's output count, and exact DXGI scanout timestamps.
class XeFgLatency {
public:
    void Start(IDXGISwapChain* chain);
    void Stop();
    void Pause();
    void Simulation(int frame);
    void SimulationAt(int frame, int64_t qpc);
    void PresentStart(int frame, int64_t inputQpc = 0, int64_t cameraQpc = 0);
    int ReadInputDelay() const;
    int ReadInputAdvance() const;
    void PresentEnd(int outputs, bool generated);
    XeFgDelayMetrics Read() const;
    bool TraceActive() const { return trace.Active(); }
private:
    struct SimStamp { int frame = -1; int64_t time = 0; };
    struct Batch { uint32_t first, last; int64_t sim, handover, input, camera; bool generated; };
    struct Checkpoint { uint32_t count; int64_t time; };
    struct Flip { uint32_t count; int64_t time; };
    static int64_t Qpc();
    static int ToUs(int64_t ticks);
    void ClearHistory();
    void Check(uint32_t count, int64_t time);
    void Evaluate(int64_t now);
    IDXGISwapChain* display = nullptr; // borrowed until ReleaseDisplay
    DxgiOutputTrace trace;
    std::mutex simLock;
    std::array<SimStamp, 256> sims{};
    std::deque<Batch> batches;
    std::deque<Checkpoint> checkpoints;
    std::deque<Flip> flips;
    uint32_t scheduledLast = 0;
    uint32_t before = 0;
    uint32_t lastFlip = 0;
    bool anchored = false, beforeValid = false;
    int64_t lastTraceAttempt = 0;
    int64_t handover = 0, simulation = 0, lastEvaluation = 0, input = 0, camera = 0;
    std::atomic<int> fgUs{-1}, pcUs{-1}, fgSamples{0}, pcSamples{0}, inputUs{-1}, inputAdvanceUs{-1};
    std::atomic<int64_t> publishedAt{0};
};
}
