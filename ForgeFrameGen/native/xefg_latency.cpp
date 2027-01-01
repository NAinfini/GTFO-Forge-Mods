#include "xefg_latency.h"
#include <tdh.h>
#include <algorithm>
#include <cstring>
#include <cmath>
#include <iterator>
#include <cwchar>
#include <vector>

namespace fg {
namespace {
const GUID dxgiProvider = {0xca11c036,0x0102,0x4a2d,{0xa6,0xad,0xf0,0x3c,0xfe,0xd5,0xd3,0xc9}};

template<class T> bool Property(EVENT_RECORD* record, const wchar_t* key, T& value)
{
    PROPERTY_DATA_DESCRIPTOR property{};
    property.PropertyName = reinterpret_cast<ULONGLONG>(key);
    property.ArrayIndex = ULONG_MAX;
    return TdhGetProperty(record, 0, nullptr, 1, &property, sizeof(value),
                          reinterpret_cast<PBYTE>(&value)) == ERROR_SUCCESS;
}

// ETW real-time sessions persist after a crashed or normally terminated process.
// Only reclaim sessions with our exact prefix and an exited owner PID; never
// stop another application's trace or a live GTFO session.
void ReclaimExitedTraces()
{
    constexpr wchar_t prefix[] = L"ForgeXeFG-Latency-";
    constexpr ULONG capacity = 128, bytes = sizeof(EVENT_TRACE_PROPERTIES) + 4096;
    std::vector<std::vector<unsigned char>> storage(capacity, std::vector<unsigned char>(bytes));
    std::vector<EVENT_TRACE_PROPERTIES*> entries(capacity);
    for (ULONG i = 0; i < capacity; ++i) {
        auto* entry = reinterpret_cast<EVENT_TRACE_PROPERTIES*>(storage[i].data());
        entry->Wnode.BufferSize = bytes;
        entry->LoggerNameOffset = sizeof(EVENT_TRACE_PROPERTIES);
        entry->LogFileNameOffset = sizeof(EVENT_TRACE_PROPERTIES) + 2048;
        entries[i] = entry;
    }
    ULONG count = 0;
    const ULONG status = QueryAllTracesW(entries.data(), capacity, &count);
    if (status != ERROR_SUCCESS && status != ERROR_MORE_DATA) return;
    for (ULONG i = 0; i < (std::min)(count, capacity); ++i) {
        auto* entry = entries[i];
        if (!entry->LoggerNameOffset || entry->LoggerNameOffset >= bytes) continue;
        const auto* name = reinterpret_cast<const wchar_t*>(storage[i].data() + entry->LoggerNameOffset);
        if (wcsncmp(name, prefix, _countof(prefix)-1) != 0) continue;
        wchar_t* end = nullptr;
        const DWORD pid = wcstoul(name + _countof(prefix)-1, &end, 10);
        if (!pid || pid == GetCurrentProcessId() || !end || (*end && *end != L'-')) continue;
        HANDLE owner = OpenProcess(SYNCHRONIZE, FALSE, pid);
        const bool exited = owner ? WaitForSingleObject(owner, 0) == WAIT_OBJECT_0 : GetLastError() == ERROR_INVALID_PARAMETER;
        if (owner) CloseHandle(owner);
        if (exited) ControlTraceW(0, name, entry, EVENT_TRACE_CONTROL_STOP);
    }
}

int64_t Frequency()
{
    static const int64_t frequency = [] { LARGE_INTEGER value{}; QueryPerformanceFrequency(&value); return value.QuadPart; }();
    return frequency;
}
}

bool DxgiOutputTrace::Start()
{
    if (session) return true;
    ReclaimExitedTraces();
    name = L"ForgeXeFG-Latency-" + std::to_wstring(GetCurrentProcessId()) + L"-" + std::to_wstring(reinterpret_cast<uintptr_t>(this));
    properties.assign(sizeof(EVENT_TRACE_PROPERTIES) + (name.size() + 1) * sizeof(wchar_t), 0);
    auto* config = reinterpret_cast<EVENT_TRACE_PROPERTIES*>(properties.data());
    config->Wnode.BufferSize = static_cast<ULONG>(properties.size());
    config->Wnode.Flags = WNODE_FLAG_TRACED_GUID;
    config->Wnode.ClientContext = 1; // raw QueryPerformanceCounter clock
    config->LogFileMode = EVENT_TRACE_REAL_TIME_MODE;
    config->BufferSize = 64;
    config->MinimumBuffers = 4;
    config->MaximumBuffers = 16;
    config->FlushTimer = 1;
    config->LoggerNameOffset = sizeof(EVENT_TRACE_PROPERTIES);
    if (StartTraceW(&session, name.c_str(), config) != ERROR_SUCCESS) { session = 0; return false; }
    DWORD pid = GetCurrentProcessId();
    EVENT_FILTER_DESCRIPTOR filter{reinterpret_cast<ULONGLONG>(&pid), sizeof(pid), EVENT_FILTER_TYPE_PID};
    ENABLE_TRACE_PARAMETERS params{};
    params.Version = ENABLE_TRACE_PARAMETERS_VERSION_2;
    params.EnableFilterDesc = &filter;
    params.FilterDescCount = 1;
    auto enabled = EnableTraceEx2(session, &dxgiProvider, EVENT_CONTROL_CODE_ENABLE_PROVIDER,
                                  TRACE_LEVEL_VERBOSE, 0x8000000000000002ULL, 0, 0, &params);
    if (enabled != ERROR_SUCCESS) { Stop(); return false; }

    EVENT_TRACE_LOGFILEW stream{};
    stream.LoggerName = name.data();
    stream.ProcessTraceMode = PROCESS_TRACE_MODE_REAL_TIME | PROCESS_TRACE_MODE_EVENT_RECORD | PROCESS_TRACE_MODE_RAW_TIMESTAMP;
    stream.EventRecordCallback = Event;
    stream.Context = this;
    consumer = OpenTraceW(&stream);
    if (consumer == INVALID_PROCESSTRACE_HANDLE) { Stop(); return false; }
    thread = CreateThread(nullptr, 0, Run, this, 0, nullptr);
    if (!thread) { Stop(); return false; }
    return true;
}

void DxgiOutputTrace::Stop()
{
    if (session) {
        auto* config = reinterpret_cast<EVENT_TRACE_PROPERTIES*>(properties.data());
        ControlTraceW(session, name.c_str(), config, EVENT_TRACE_CONTROL_STOP);
        session = 0;
    }
    if (consumer != INVALID_PROCESSTRACE_HANDLE) {
        CloseTrace(consumer);
        if (thread) WaitForSingleObject(thread, INFINITE);
        consumer = INVALID_PROCESSTRACE_HANDLE;
    }
    if (thread) { CloseHandle(thread); thread = nullptr; }
    std::lock_guard<std::mutex> guard(lock);
    pending.clear();
    completed.clear();
}

DWORD WINAPI DxgiOutputTrace::Run(void* context)
{
    auto* self = static_cast<DxgiOutputTrace*>(context);
    ProcessTrace(&self->consumer, 1, nullptr, nullptr);
    return 0;
}

void WINAPI DxgiOutputTrace::Event(EVENT_RECORD* record)
{
    if (!record || !record->UserContext || record->EventHeader.ProcessId != GetCurrentProcessId()) return;
    if (!IsEqualGUID(record->EventHeader.ProviderId, dxgiProvider)) return;
    try { static_cast<DxgiOutputTrace*>(record->UserContext)->OnEvent(record); }
    catch (...) { } // tracing must never bring down rendering
}

void DxgiOutputTrace::OnEvent(EVENT_RECORD* record)
{
    const auto id = record->EventHeader.EventDescriptor.Id;
    const auto threadId = record->EventHeader.ThreadId;
    const auto time = record->EventHeader.TimeStamp.QuadPart;
    if (id == 42 || id == 55) {
        uint64_t chain{};
        uint32_t flags{};
        if (!Property(record, L"pIDXGISwapChain", chain) || !Property(record, L"Flags", flags)) return;
        std::lock_guard<std::mutex> guard(lock);
        if (!chain || (flags & DXGI_PRESENT_TEST)) { pending.erase(threadId); return; }
        pending[threadId] = {chain, time};
    } else if (id == 43 || id == 56) {
        HRESULT result{};
        if (!Property(record, L"Result", result)) return;
        std::lock_guard<std::mutex> guard(lock);
        const auto found = pending.find(threadId);
        if (found == pending.end()) return;
        const auto stamp = found->second;
        pending.erase(found);
        if (result != S_OK || time < stamp.start) return;
        completed.push_back({stamp.chain, stamp.start, time});
        while (completed.size() > 4096) completed.pop_front();
    }
}

std::vector<OutputStamp> DxgiOutputTrace::Snapshot()
{
    std::lock_guard<std::mutex> guard(lock);
    return {completed.begin(), completed.end()};
}

int64_t XeFgLatency::Qpc()
{
    LARGE_INTEGER value{};
    QueryPerformanceCounter(&value);
    return value.QuadPart;
}

int XeFgLatency::ToUs(int64_t ticks)
{
    if (ticks < 0 || !Frequency()) return -1;
    return static_cast<int>(std::min<int64_t>(INT_MAX, static_cast<int64_t>(ticks * 1000000.0 / Frequency())));
}

void XeFgLatency::Start(IDXGISwapChain* chain)
{
    display = chain;
    ClearHistory();
    trace.Start();
    lastTraceAttempt = Qpc();
}
void XeFgLatency::Stop()
{
    display = nullptr;
    ClearHistory();
    trace.Stop();
}
void XeFgLatency::Pause() { if (anchored || !batches.empty()) ClearHistory(); }

void XeFgLatency::ClearHistory()
{
    batches.clear(); checkpoints.clear(); flips.clear();
    anchored = beforeValid = false; scheduledLast = lastFlip = 0;
    handover = simulation = lastEvaluation = input = camera = 0;
    fgUs = pcUs = inputUs = inputAdvanceUs = -1; fgSamples = pcSamples = 0; publishedAt = 0;
}

void XeFgLatency::Simulation(int frame) { SimulationAt(frame, Qpc()); }
void XeFgLatency::SimulationAt(int frame, int64_t qpc)
{
    if (frame <= 0) return;
    std::lock_guard<std::mutex> guard(simLock);
    sims[static_cast<unsigned>(frame) % sims.size()] = {frame, qpc};
}
void XeFgLatency::Check(uint32_t count, int64_t time)
{
    checkpoints.push_back({count, time});
    while (checkpoints.size() > 512) checkpoints.pop_front();
}

void XeFgLatency::PresentStart(int frame, int64_t inputQpc, int64_t cameraQpc)
{
    handover = simulation = 0;
    beforeValid = false;
    if (!display || frame <= 0) return;
    const auto now = Qpc();
    if (!trace.Active() && now - lastTraceAttempt > Frequency() * 5) { lastTraceAttempt = now; trace.Start(); }
    {
        std::lock_guard<std::mutex> guard(simLock);
        const auto stamp = sims[static_cast<unsigned>(frame) % sims.size()];
        if (stamp.frame == frame) simulation = stamp.time;
    }
    if (FAILED(display->GetLastPresentCount(&before))) return;
    handover = Qpc();
    if (!anchored || before > scheduledLast || scheduledLast - before > 24) {
        ClearHistory();
        // ClearHistory resets handover, but a trustworthy count at this boundary
        // can establish a new output sequence. The simulation stamp is read again.
        handover = Qpc();
        std::lock_guard<std::mutex> guard(simLock);
        const auto stamp = sims[static_cast<unsigned>(frame) % sims.size()];
        simulation = stamp.frame == frame ? stamp.time : 0;
        scheduledLast = before; anchored = true;
    }
    Check(before, handover);
    input = inputQpc > 0 && inputQpc <= handover ? inputQpc : 0;
    camera = input > 0 && cameraQpc > 0 && cameraQpc < input ? cameraQpc : 0;
    beforeValid = true;
}

void XeFgLatency::PresentEnd(int outputs, bool generated)
{
    if (!display || !beforeValid || outputs < 1 || outputs > 6) return;
    beforeValid = false;
    UINT after{};
    if (FAILED(display->GetLastPresentCount(&after))) return;
    const auto now = Qpc();
    if (after < before || after > scheduledLast + static_cast<unsigned>(outputs)
        || scheduledLast + static_cast<unsigned>(outputs) - after > 24) { ClearHistory(); return; }
    const auto first = scheduledLast + 1;
    scheduledLast += static_cast<unsigned>(outputs);
    if (simulation > 0 && handover >= simulation)
        batches.push_back({first, scheduledLast, simulation, handover, input, camera, generated});
    while (batches.size() > 256) batches.pop_front();
    Check(after, now);

    DXGI_FRAME_STATISTICS stats{};
    const auto hr = display->GetFrameStatistics(&stats);
    if (hr == DXGI_ERROR_FRAME_STATISTICS_DISJOINT) {
        flips.clear(); lastFlip = 0; pcUs = -1; pcSamples = 0;
    } else if (SUCCEEDED(hr) && stats.PresentCount > lastFlip && stats.PresentRefreshCount == stats.SyncRefreshCount
               && stats.SyncQPCTime.QuadPart > 0 && stats.SyncQPCTime.QuadPart <= now) {
        lastFlip = stats.PresentCount;
        flips.push_back({stats.PresentCount, stats.SyncQPCTime.QuadPart});
        while (flips.size() > 256) flips.pop_front();
    }
    if (!lastEvaluation || now - lastEvaluation >= Frequency() / 2) {
        lastEvaluation = now;
        Evaluate(now);
    }
}

void XeFgLatency::Evaluate(int64_t now)
{
    const auto recent = now - Frequency() * 3;
    int64_t displaySum = 0;
    int displayCount = 0;
    int64_t inputSum = 0, advanceSum = 0; int inputCount = 0, advanceCount = 0;
    uint32_t lastBatch = 0;
    for (const auto& flip : flips) {
        if (flip.time < recent) continue;
        for (const auto& batch : batches) {
            if (batch.first == lastBatch || flip.count < batch.first || flip.count > batch.last) continue;
            auto us = ToUs(flip.time - batch.sim);
            if (us >= 0 && us <= 250000) {
                displaySum += us; ++displayCount; lastBatch = batch.first;
                if (batch.input > 0 && flip.time >= batch.input) {
                    const int inputTime = ToUs(flip.time - batch.input);
                    if (inputTime >= 0 && inputTime <= 250000) {
                        inputSum += inputTime; ++inputCount;
                        if (batch.camera > 0 && batch.input > batch.camera) {
                            const int advance = ToUs(batch.input - batch.camera);
                            if (advance > 0 && advance <= 100000) { advanceSum += advance; ++advanceCount; }
                        }
                    }
                }
            }
            break;
        }
    }

    // Match the ETW chain and its successful Present event ordinals to the
    // proxy's actual DXGI output counts. Reject ambiguous chains and any
    // interval with lost events or a count discontinuity.
    auto events = trace.Snapshot();
    std::unordered_map<uint64_t, std::vector<OutputStamp>> byChain;
    for (const auto& event : events) {
        if (event.stop >= recent) byChain[event.chain].push_back(event);
    }
    int64_t validOffset = 0;
    const std::vector<OutputStamp>* validChain = nullptr;
    bool ambiguous = false;
    for (auto& pair : byChain) {
        auto& chain = pair.second;
        if (chain.size() < 8) continue;
        std::sort(chain.begin(), chain.end(), [](const auto& a, const auto& b) { return a.start < b.start; });
        // An async present can finish between GetLastPresentCount and the QPC
        // checkpoint. Vote on exact ordinal checkpoints rather than rejecting the
        // entire window on a single asynchronous boundary. Each sampled batch
        // is still required to occupy a verified contiguous output group.
        std::unordered_map<int64_t, int> votes;
        int exact = 0;
        size_t starts = 0, stops = 0;
        for (const auto& checkpoint : checkpoints) {
            if (checkpoint.time < chain.front().start || checkpoint.time > chain.back().stop) continue;
            while (starts < chain.size() && chain[starts].start <= checkpoint.time) ++starts;
            while (stops < chain.size() && chain[stops].stop <= checkpoint.time) ++stops;
            if (starts != stops) continue;
            ++votes[static_cast<int64_t>(checkpoint.count) - static_cast<int64_t>(starts)]; ++exact;
        }
        int matches = 0; int64_t offset = 0;
        for (const auto& vote : votes) if (vote.second > matches) { matches = vote.second; offset = vote.first; }
        if (matches >= 5 && matches * 4 >= exact * 3) {
            if (validChain) { ambiguous = true; break; }
            validChain = &chain; validOffset = offset;
        }
    }
    int64_t fgSum = 0;
    int fgCount = 0;
    if (validChain && !ambiguous) {
        for (const auto& batch : batches) {
            if (!batch.generated || batch.handover < recent) continue;
            const int64_t index = static_cast<int64_t>(batch.first) - validOffset - 1;
            if (index < 0 || index >= static_cast<int64_t>(validChain->size())) continue;
            const int64_t end = static_cast<int64_t>(batch.last) - validOffset - 1;
            if (end < index || end >= static_cast<int64_t>(validChain->size())) continue;
            const auto& output = (*validChain)[static_cast<size_t>(index)];
            const auto& last = (*validChain)[static_cast<size_t>(end)];
            if (output.start < batch.handover || last.start < output.start) continue;
            const int us = ToUs(output.start - batch.handover);
            if (us >= 0 && us <= 250000) { fgSum += us; ++fgCount; }
        }
    }
    fgUs = fgCount >= 3 ? static_cast<int>(fgSum / fgCount) : -1;
    fgSamples = fgCount; pcSamples = displayCount;
    pcUs = displayCount >= 3 ? static_cast<int>(displaySum / displayCount) : -1;
    inputUs = inputCount >= 3 ? static_cast<int>(inputSum / inputCount) : -1;
    inputAdvanceUs = advanceCount >= 3 ? static_cast<int>(advanceSum / advanceCount) : -1;
    publishedAt = now;
}

int XeFgLatency::ReadInputDelay() const { return Qpc() - publishedAt.load() <= Frequency() * 2 ? inputUs.load() : -1; }
int XeFgLatency::ReadInputAdvance() const { return Qpc() - publishedAt.load() <= Frequency() * 2 ? inputAdvanceUs.load() : -1; }

XeFgDelayMetrics XeFgLatency::Read() const
{
    if (Qpc() - publishedAt.load() > Frequency() * 2) return {};
    return {fgUs.load(), pcUs.load(), fgSamples.load(), pcSamples.load()};
}
}
