#include "frame_generation_backend.h"
#include <cstdio>
#include <cstdarg>
#include <stdexcept>
#include <chrono>
using Microsoft::WRL::ComPtr;
void BridgeLog(int, const char* format, ...) { va_list args; va_start(args, format); vprintf(format, args); va_end(args); puts(""); }
namespace fg { int64_t FrameInputStamp(int) { return 0; } std::atomic<long long> g_presents{0},g_frames{0},g_generated{0},g_markerRefusals{0}; std::atomic<int> g_lastPresented{0}; std::atomic<bool> g_hudWanted{true}; }
int wmain(int argc, wchar_t** argv) {
    if (argc < 2 || argc > 4) { puts("Usage: ForgeFrameGen.XeFGSmoke <runtime-directory> [nvidia|amd]"); return 2; }
    const bool resume = argc == 4 && wcscmp(argv[3], L"resume") == 0;
    const bool compare = resume || (argc == 4 && wcscmp(argv[3], L"compare") == 0);
    UINT requestedVendor = argc >= 3 && wcscmp(argv[2], L"amd") == 0 ? 0x1002 : argc >= 3 && wcscmp(argv[2], L"nvidia") == 0 ? 0x10DE : 0;
    ComPtr<IDXGIFactory1> factory; ComPtr<IDXGIAdapter1> adapter; ComPtr<ID3D12Device> device;
    if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory)))) return 3;
    for (UINT i=0; factory->EnumAdapters1(i,&adapter) != DXGI_ERROR_NOT_FOUND; ++i,adapter.Reset()) {
        DXGI_ADAPTER_DESC1 d{}; adapter->GetDesc1(&d); if (d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) continue;
        if (requestedVendor && d.VendorId != requestedVendor) continue;
        wprintf(L"GPU: %ls\n",d.Description);
        if (SUCCEEDED(D3D12CreateDevice(adapter.Get(),D3D_FEATURE_LEVEL_11_0,IID_PPV_ARGS(&device)))) break;
    }
    if (!device) return 4;
    auto& backend=fg::XeFgBackend(); std::string why;
    if (!backend.Start(argv[1],adapter.Get(),why)) { printf("runtime load failed: %s\n",why.c_str()); return 5; }
    puts("runtime exports resolved");
    backend.Bind(device.Get());
    ComPtr<IDXGIFactory2> df; ComPtr<ID3D12Device> qd; backend.Upgrade(device.Get(),&qd,&df);
    D3D12_COMMAND_QUEUE_DESC qc{}; ComPtr<ID3D12CommandQueue> queue; if (FAILED(qd->CreateCommandQueue(&qc,IID_PPV_ARGS(&queue)))) return 6;
    HWND window=CreateWindowExW(0,L"STATIC",L"XeFG smoke",WS_OVERLAPPEDWINDOW,0,0,1280,720,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    if (!window) return 7;
    DXGI_SWAP_CHAIN_DESC1 desc{}; desc.Width=1280;desc.Height=720;desc.Format=DXGI_FORMAT_R8G8B8A8_UNORM;desc.SampleDesc.Count=1;desc.BufferUsage=DXGI_USAGE_RENDER_TARGET_OUTPUT;desc.BufferCount=3;desc.SwapEffect=DXGI_SWAP_EFFECT_FLIP_DISCARD;
    ComPtr<IDXGISwapChain1> chain;
    try { backend.CreateDisplay(queue.Get(),window,&desc,nullptr,df.Get(),&chain); puts("XeFG swap chain initialized"); }
    catch (const std::exception& e) { printf("XeFG initialization failed: %s\n",e.what()); DestroyWindow(window); return 8; }
    ShowWindow(window, SW_SHOWNA);
    ComPtr<IDXGISwapChain3> swap3; if (FAILED(chain.As(&swap3))) return 9;
    ComPtr<ID3D12DescriptorHeap> rtvs; D3D12_DESCRIPTOR_HEAP_DESC hd{}; hd.Type=D3D12_DESCRIPTOR_HEAP_TYPE_RTV; hd.NumDescriptors=6;
    if (FAILED(device->CreateDescriptorHeap(&hd,IID_PPV_ARGS(&rtvs)))) return 10;
    const auto stride=device->GetDescriptorHandleIncrementSize(D3D12_DESCRIPTOR_HEAP_TYPE_RTV);
    auto rtv=[&](UINT i){auto h=rtvs->GetCPUDescriptorHandleForHeapStart();h.ptr+=i*stride;return h;};
    ComPtr<ID3D12Resource> back[3]; for(UINT i=0;i<3;++i){if(FAILED(swap3->GetBuffer(i,IID_PPV_ARGS(&back[i]))))return 11;device->CreateRenderTargetView(back[i].Get(),nullptr,rtv(i));}
    fg::SlotInputs inputs; inputs.filled=true;
    auto texture=[&](Shared& item,DXGI_FORMAT fmt,UINT index){D3D12_HEAP_PROPERTIES heap{};heap.Type=D3D12_HEAP_TYPE_DEFAULT;heap.CreationNodeMask=heap.VisibleNodeMask=1;D3D12_RESOURCE_DESC td{};td.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;td.Width=1280;td.Height=720;td.DepthOrArraySize=td.MipLevels=1;td.Format=fmt;td.SampleDesc.Count=1;td.Flags=D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET; if(FAILED(device->CreateCommittedResource(&heap,D3D12_HEAP_FLAG_NONE,&td,D3D12_RESOURCE_STATE_COMMON,nullptr,IID_PPV_ARGS(&item.texture12))))throw std::runtime_error("texture");item.width=1280;item.height=720;item.format=fmt;device->CreateRenderTargetView(item.texture12.Get(),nullptr,rtv(index));};
    texture(inputs.depth,DXGI_FORMAT_R32_FLOAT,3);texture(inputs.motion,DXGI_FORMAT_R16G16_FLOAT,4);texture(inputs.hudless,DXGI_FORMAT_R8G8B8A8_UNORM,5);
    ComPtr<ID3D12CommandAllocator> alloc;ComPtr<ID3D12GraphicsCommandList> list;ComPtr<ID3D12Fence> fence;
    if(FAILED(device->CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT,IID_PPV_ARGS(&alloc)))||FAILED(device->CreateCommandList(0,D3D12_COMMAND_LIST_TYPE_DIRECT,alloc.Get(),nullptr,IID_PPV_ARGS(&list)))||FAILED(device->CreateFence(0,D3D12_FENCE_FLAG_NONE,IID_PPV_ARGS(&fence))))return 12;
    list->Close(); HANDLE event=CreateEventW(nullptr,FALSE,FALSE,nullptr); if(!event)return 13;
    auto transition=[&](ID3D12Resource* res,D3D12_RESOURCE_STATES old,D3D12_RESOURCE_STATES next){ D3D12_RESOURCE_BARRIER b{};b.Type=D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;b.Transition={res,D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES,old,next};list->ResourceBarrier(1,&b); };
    auto& p=inputs.params;p.renderWidth=p.outputWidth=1280;p.renderHeight=p.outputHeight=720;p.depthInverted=1;p.motionScaleX=-1;p.motionScaleY=1;p.cameraRight[0]=1;p.cameraUp[1]=1;p.cameraForward[2]=-1;p.cameraNear=.1f;p.cameraFar=100;p.cameraFov=1.f;p.cameraAspect=1280.f/720.f;
    p.viewToClip[0]=1.f;p.viewToClip[5]=1.777f;p.viewToClip[10]=0.001f;p.viewToClip[11]=-1.f;p.viewToClip[14]=0.1f;
    fg::SetXeFgOptions(6,0);
    try {
        std::chrono::steady_clock::time_point capStart{}; int64_t cappedOutput = 0;
        for(UINT frame=1;frame<=(compare ? 420u : 440u);++frame){
            if (compare && (frame == 1 || frame == 141 || frame == 281)) {
                fg::SetXeFgOptions(4,0); fg::SetXeFgLimit(240); fg::SetXeFgLatencyMode(resume ? 1 : frame == 1 ? 0 : frame == 141 ? 1 : 2);
                cappedOutput = 0;
            }
            if (compare && (frame == 41 || frame == 181 || frame == 321)) capStart = std::chrono::steady_clock::now();
            if (!compare) {
            if(frame==11) fg::SetXeFgOptions(2,0);
            if(frame==21) fg::SetXeFgOptions(3,0);
            if(frame==31) fg::SetXeFgOptions(4,0);
            if(frame==41) fg::SetXeFgOptions(5,0);
            if(frame==51) { fg::SetXeFgOptions(6,120); fg::SetXeFgCap(true); }
            if(frame==81) capStart = std::chrono::steady_clock::now();
            if(frame==231) {
                const double elapsed = std::chrono::duration<double>(std::chrono::steady_clock::now() - capStart).count();
                printf("dynamic cap test: %lld submitted output frames in %.2f s (%.1f FPS, target 120)\n",cappedOutput,elapsed,cappedOutput/elapsed);
                fg::SetXeFgOptions(2,0); fg::SetXeFgCap(false); fg::SetXeFgLimit(90);
                cappedOutput=0;
            }
            if(frame==251) capStart = std::chrono::steady_clock::now();
            if(frame==301) {
                const double elapsed = std::chrono::duration<double>(std::chrono::steady_clock::now() - capStart).count();
                printf("fixed cap test: %lld submitted output frames in %.2f s (%.1f FPS, target 90)\n",cappedOutput,elapsed,cappedOutput/elapsed);
                fg::SetXeFgVSync(2);
            }
            if(frame==321) {
                puts("VSync On: 20 frames presented with sync interval 1");
                fg::SetXeFgVSync(1); fg::SetXeFgOptions(6,0); fg::SetXeFgLimit(300);
                cappedOutput=0;
            }
            if(frame==351) capStart = std::chrono::steady_clock::now();
            }
            MSG msg;while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);}
            if (resume && (frame == 71 || frame == 211 || frame == 351)) { backend.Off(); puts("FG disabled for resume test"); }
            backend.Marker(0,frame);backend.Marker(1,frame);backend.RenderSubmitStart(frame);
            const UINT idx=swap3->GetCurrentBackBufferIndex(); if(idx>=3)throw std::runtime_error("back buffer index");
            if(FAILED(alloc->Reset())||FAILED(list->Reset(alloc.Get(),nullptr)))throw std::runtime_error("reset");
            float background[4]={.08f,.12f,.17f,1.f},box[4]={.8f,.2f,.1f,1.f},depth[4]={.5f,0,0,0},motion[4]={0,0,0,0};D3D12_RECT rect{LONG(60+frame*2),250,LONG(210+frame*2),400};
            for(auto* item:{inputs.depth.texture12.Get(),inputs.motion.texture12.Get(),inputs.hudless.texture12.Get()})transition(item,D3D12_RESOURCE_STATE_COMMON,D3D12_RESOURCE_STATE_RENDER_TARGET);
            transition(back[idx].Get(),D3D12_RESOURCE_STATE_PRESENT,D3D12_RESOURCE_STATE_RENDER_TARGET);
            list->ClearRenderTargetView(rtv(3),depth,0,nullptr);list->ClearRenderTargetView(rtv(4),motion,0,nullptr);
            for(UINT i:{idx,5u}){list->ClearRenderTargetView(rtv(i),background,0,nullptr);list->ClearRenderTargetView(rtv(i),box,1,&rect);}
            for(auto* item:{inputs.depth.texture12.Get(),inputs.motion.texture12.Get(),inputs.hudless.texture12.Get()})transition(item,D3D12_RESOURCE_STATE_RENDER_TARGET,D3D12_RESOURCE_STATE_COMMON);
            transition(back[idx].Get(),D3D12_RESOURCE_STATE_RENDER_TARGET,D3D12_RESOURCE_STATE_PRESENT);list->Close();ID3D12CommandList* commands[]={list.Get()};queue->ExecuteCommandLists(1,commands);
            p.frame=frame;p.reset=frame==1;backend.Use(inputs,idx,desc,0,back[idx].Get());
            UINT beforeCount=0, afterCount=0;
            const auto beforeHr=chain->GetLastPresentCount(&beforeCount);
            backend.PresentMarker(true);UINT interval=0, flags=0; fg::ApplyXeFgVSync(interval,flags,desc.Flags); auto result=chain->Present(interval,flags);backend.PresentMarker(false);if(FAILED(result))throw std::runtime_error("present failed");backend.After();
            const auto afterHr=chain->GetLastPresentCount(&afterCount);
            DXGI_FRAME_STATISTICS stats{};
            const auto statsHr=chain->GetFrameStatistics(&stats);
            if(frame<=20 || frame%30==0) printf("DXGI timing frame=%u before=%u (%08lx) after=%u (%08lx) outputs=%d stats=%08lx present=%u refresh=%u sync=%u qpc=%lld\n",
                frame,beforeCount,static_cast<unsigned long>(beforeHr),afterCount,static_cast<unsigned long>(afterHr),fg::g_lastPresented.load(),static_cast<unsigned long>(statsHr),stats.PresentCount,stats.PresentRefreshCount,stats.SyncRefreshCount,stats.SyncQPCTime.QuadPart);
            if(FAILED(queue->Signal(fence.Get(),frame))||FAILED(fence->SetEventOnCompletion(frame,event))||WaitForSingleObject(event,10000)!=WAIT_OBJECT_0)throw std::runtime_error("gpu fence");
            if (frame <= 50 || frame % 30 == 0) printf("frame %u: presented=%d total_generated=%lld\n",frame,fg::g_lastPresented.load(),fg::g_generated.load());
            if(frame%30==0) {
                int fgUs=-1, pcUs=-1, fgSamples=0, pcSamples=0;
                fg::ReadXeFgDelay(&fgUs,&pcUs,&fgSamples,&pcSamples);
                printf("latency sample: frame=%u FG=%.3f ms (%d) PC=%.3f ms (%d), SIM-to-GPU=%.3f ms\n", frame,fgUs/1000.0,fgSamples,pcUs/1000.0,pcSamples,fg::ReadXeFgRenderLatency()/1000.0);
            }
            if (!compare && ((frame >= 81 && frame <= 230) || (frame >= 251 && frame <= 300) || frame >= 351)) cappedOutput += fg::g_lastPresented.load();
            const int expected = frame <= 10 ? 6 : frame <= 20 ? 2 : frame <= 30 ? 3 : frame <= 40 ? 4 : 5;
            if (!compare && frame > 2 && frame <= 50 && fg::g_lastPresented != expected) throw std::runtime_error("requested multiplier not presented");
            if (compare) {
                const UINT phase = (frame - 1) % 140 + 1;
                if (phase >= 41) cappedOutput += fg::g_lastPresented.load();
                if (phase == 140) {
                    const double elapsed = std::chrono::duration<double>(std::chrono::steady_clock::now() - capStart).count();
                    int f=-1, pc=-1, fs=0, ps=0;
                    fg::ReadXeFgDelay(&f,&pc,&fs,&ps);
                    printf("PACING COMPARISON requested=%u actual=%d base=%.2f output=%.2f FG=%.3f ms (%d) PC=%.3f ms (%d), SIM-to-GPU=%.3f ms\n",
                           resume ? 1u : (frame-1)/140, fg::ReadXeFgLatencyMode(), 100/elapsed, cappedOutput/elapsed, f/1000.0, fs, pc/1000.0, ps, fg::ReadXeFgRenderLatency()/1000.0);
                }
            }
            Sleep(12);
        }
        const double cap300Elapsed = std::chrono::duration<double>(std::chrono::steady_clock::now() - capStart).count();
        if (!compare) printf("300 FPS cap test: %lld submitted output frames in %.2f s (%.1f FPS, target 300)\n",cappedOutput,cap300Elapsed,cappedOutput/cap300Elapsed);
        int fgUs=-1, pcUs=-1, fgSamples=0, pcSamples=0;
        fg::ReadXeFgDelay(&fgUs,&pcUs,&fgSamples,&pcSamples);
        printf("actual delay: FG submission %.3f ms (%d samples), PC display %.3f ms (%d samples)\n", fgUs/1000.0,fgSamples,pcUs/1000.0,pcSamples);
        int baseMilli=0, outputMilli=0, latencyUs=-1;
        fg::ReadXeFgMetrics(&baseMilli,&outputMilli,&latencyUs);
        printf("XeFG metrics: base %.1f FPS, submitted %.1f FPS, simulation-to-Present %.3f ms (negative = unavailable)\n",baseMilli/1000.0,outputMilli/1000.0,latencyUs/1000.0);
        if(baseMilli<=0 || outputMilli<=0) throw std::runtime_error("XeFG metrics missing");
        struct MfgStatus {
            uint32_t size,version,owner,duplicate,dxgi,vulkan,visible,failures,key,binding;
            uint64_t dxgiFrames,vulkanFrames,rendered;
            uint32_t install,reason,activated,suspended;
        } status{};
        static_assert(sizeof(MfgStatus)==80);
        status.size=sizeof(status);
        auto module=GetModuleHandleW(L"MFGUnlocker.dll");
        auto query=module ? reinterpret_cast<BOOL(WINAPI*)(MfgStatus*)>(GetProcAddress(module,"MfgUnlockSingleModuleQuery")) : nullptr;
        if(query && query(&status)) {
            printf("MFG status: owner=%u overlay_visible=%u overlay_rendered=%llu input_targets=%u install=%u\n",
                status.owner,status.visible,static_cast<unsigned long long>(status.rendered),status.activated,status.install);
            if (!status.owner || status.visible || status.rendered || status.activated) throw std::runtime_error("MFG headless verification failed");
        } else throw std::runtime_error("MFG status query unavailable");
    }catch(const std::exception& e){printf("render probe failed: %s\n",e.what());return 14;}
    CloseHandle(event);for(auto& b:back)b.Reset();swap3.Reset();backend.ReleaseDisplay();chain.Reset();backend.DisplayReleased();DestroyWindow(window);
    printf("generated frames=%lld\n",fg::g_generated.load()); return fg::g_generated>0?0:15;
}


