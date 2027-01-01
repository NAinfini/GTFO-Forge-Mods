#include "warp_history.h"
#include <DirectXMath.h>
#include <d3dcompiler.h>
#include <cstring>
#include <cmath>
using Microsoft::WRL::ComPtr;
using namespace DirectX;
namespace fg {
namespace {
const char* Shader = R"(
cbuffer Warp : register(b0) { row_major float4x4 targetToCurrent; row_major float4x4 currentToTarget; };
cbuffer History : register(b1) {
    row_major float4x4 currentToHistory0; row_major float4x4 history0ToCurrent;
    row_major float4x4 currentToHistory1; row_major float4x4 history1ToCurrent;
    uint2 size; uint valid; uint reversed;
};
Texture2D<float4> hud : register(t0);
Texture2D<float> mask : register(t1);
Texture2D<float4> color0 : register(t2); Texture2D<float> depth0 : register(t3); Texture2D<float> mask0 : register(t4);
Texture2D<float4> color1 : register(t5); Texture2D<float> depth1 : register(t6); Texture2D<float> mask1 : register(t7);
RWTexture2D<float4> result : register(u0);
float2 uv(float4 v) { return v.xy / v.w * float2(.5,-.5) + .5; }
bool inside(float2 q) { return all(q >= 0.0) && all(q < 1.0); }
float4 clip(float2 q, float z) { return float4(q * float2(2,-2) + float2(-1,1),z,1); }
float4 candidate(float2 target, row_major float4x4 toHistory, row_major float4x4 fromHistory, uint n) {
    float4 h = mul(mul(clip(target,reversed ? .001 : .999), targetToCurrent), toHistory);
    if (h.w <= 0 || !inside(uv(h))) return 0;
    int2 p = min(int2(uv(h)*size),int2(size)-1);
    float depth = n == 0 ? depth0.Load(int3(p,0)) : depth1.Load(int3(p,0));
    if (depth <= .000001 || depth >= .999999) return 0;
    if ((n == 0 ? mask0.Load(int3(p,0)) : mask1.Load(int3(p,0))) > .01) return 0;
    float4 current = mul(clip((float2(p)+.5)/size,depth),fromHistory);
    if (current.w <= 0 || inside(uv(current))) return 0;
    float4 targetAgain = mul(current,currentToTarget);
    if (targetAgain.w <= 0 || any(abs((uv(targetAgain)-target)*size) > 1.5)) return 0;
    float3 c = n == 0 ? color0.Load(int3(p,0)).rgb : color1.Load(int3(p,0)).rgb;
    return float4(c,1);
}
[numthreads(8,8,1)] void main(uint3 id:SV_DispatchThreadID) {
    if (any(id.xy >= size)) return;
    if (hud.Load(int3(id.xy,0)).a > .005 || mask.Load(int3(id.xy,0)) > .01) return;
    float2 q=(float2(id.xy)+.5)/size;
    float4 nearP=mul(clip(q,.999),targetToCurrent), farP=mul(clip(q,.001),targetToCurrent);
    if (nearP.w <= 0 || farP.w <= 0) return;
    float2 a=uv(nearP), b=uv(farP);
    // A pixel outside the rendered image for both ends of its depth ray cannot
    // have valid current coverage. Interior depth discontinuities are not guessed.
    if (!(any(max(a,b)<0) || any(min(a,b)>=1))) return;
    float4 x=valid & 1 ? candidate(q,currentToHistory0,history0ToCurrent,0) : 0;
    float4 y=valid & 2 ? candidate(q,currentToHistory1,history1ToCurrent,1) : 0;
    if (x.a > 0 && y.a > 0) {
        if (any(abs(x.rgb-y.rgb) > .12)) return;
        result[id.xy]=float4((x.rgb+y.rgb)*.5,1);
    } else if (x.a > 0) result[id.xy]=x;
    else if (y.a > 0) result[id.xy]=y;
}
)";
struct Constants { float to0[16], from0[16], to1[16], from1[16]; UINT width,height,valid,reversed; };
D3D12_RESOURCE_BARRIER Transition(ID3D12Resource* resource, D3D12_RESOURCE_STATES a,D3D12_RESOURCE_STATES b) {
    D3D12_RESOURCE_BARRIER barrier{}; barrier.Type=D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;
    barrier.Transition={resource,D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES,a,b}; return barrier;
}
bool Texture(ID3D12Device* device, ID3D12Resource* source, ComPtr<ID3D12Resource>& dest) {
    auto desc=source->GetDesc(); desc.Flags=D3D12_RESOURCE_FLAG_NONE;
    D3D12_HEAP_PROPERTIES heap{}; heap.Type=D3D12_HEAP_TYPE_DEFAULT; heap.CreationNodeMask=heap.VisibleNodeMask=1;
    return SUCCEEDED(device->CreateCommittedResource(&heap,D3D12_HEAP_FLAG_NONE,&desc,D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE,nullptr,IID_PPV_ARGS(&dest)));
}
void MatrixPair(float* to,float* from,const FrameParams& current,const float* currentView,const FrameParams& old,const float* oldView) {
    auto vp=[](const FrameParams& c,const float* v){ return XMLoadFloat4x4(reinterpret_cast<const XMFLOAT4X4*>(v))*XMLoadFloat4x4(reinterpret_cast<const XMFLOAT4X4*>(c.viewToClip)); };
    const XMMATRIX m=XMMatrixInverse(nullptr,vp(current,currentView))*vp(old,oldView);
    XMStoreFloat4x4(reinterpret_cast<XMFLOAT4X4*>(to),m); XMStoreFloat4x4(reinterpret_cast<XMFLOAT4X4*>(from),XMMatrixInverse(nullptr,m));
}
}
void WarpHistory::Reset() { *this=WarpHistory{}; }
bool WarpHistory::Prepare(ID3D12Device* device,const SlotInputs& inputs) {
    if (pipeline) return width==inputs.warpDepth.width && height==inputs.warpDepth.height;
    if (!inputs.warpMask.texture12) return false;
    D3D12_DESCRIPTOR_RANGE range[2]{};
    range[0]={D3D12_DESCRIPTOR_RANGE_TYPE_SRV,8,0,0,0}; range[1]={D3D12_DESCRIPTOR_RANGE_TYPE_UAV,1,0,0,8};
    D3D12_ROOT_PARAMETER params[3]{};
    params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV; params[0].Descriptor.ShaderRegister=0;
    params[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV; params[1].Descriptor.ShaderRegister=1;
    params[2].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE; params[2].DescriptorTable={2,range};
    D3D12_ROOT_SIGNATURE_DESC signature{}; signature.NumParameters=3; signature.pParameters=params;
    ComPtr<ID3DBlob> bytes,errors,shader;
    if (FAILED(D3D12SerializeRootSignature(&signature,D3D_ROOT_SIGNATURE_VERSION_1,&bytes,&errors)) ||
        FAILED(device->CreateRootSignature(0,bytes->GetBufferPointer(),bytes->GetBufferSize(),IID_PPV_ARGS(&root)))) return false;
    if (FAILED(D3DCompile(Shader,strlen(Shader),"ForgeWarpHistory",nullptr,nullptr,"main","cs_5_1",D3DCOMPILE_OPTIMIZATION_LEVEL3,0,&shader,&errors))) {
        if(errors) BridgeLog(LogFailure,"Warp history shader: %s", static_cast<const char*>(errors->GetBufferPointer())); return false;
    }
    D3D12_COMPUTE_PIPELINE_STATE_DESC pso{}; pso.pRootSignature=root.Get(); pso.CS={shader->GetBufferPointer(),shader->GetBufferSize()};
    ComPtr<ID3D12PipelineState> made;
    if(FAILED(device->CreateComputePipelineState(&pso,IID_PPV_ARGS(&made)))) return false;
    for (auto& picture:history) {
        if(!Texture(device,inputs.hudless.texture12.Get(),picture.color) || !Texture(device,inputs.warpDepth.texture12.Get(),picture.depth) || !Texture(device,inputs.warpMask.texture12.Get(),picture.mask)) return false;
    }
    for(auto& slot:work){
        D3D12_DESCRIPTOR_HEAP_DESC desc{}; desc.Type=D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV; desc.NumDescriptors=9; desc.Flags=D3D12_DESCRIPTOR_HEAP_FLAG_SHADER_VISIBLE;
        D3D12_HEAP_PROPERTIES heap{}; heap.Type=D3D12_HEAP_TYPE_UPLOAD; heap.CreationNodeMask=heap.VisibleNodeMask=1;
        D3D12_RESOURCE_DESC buffer{}; buffer.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER; buffer.Width=512; buffer.Height=1; buffer.DepthOrArraySize=1; buffer.MipLevels=1; buffer.SampleDesc.Count=1; buffer.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
        if(FAILED(device->CreateDescriptorHeap(&desc,IID_PPV_ARGS(&slot.heap))) || FAILED(device->CreateCommittedResource(&heap,D3D12_HEAP_FLAG_NONE,&buffer,D3D12_RESOURCE_STATE_GENERIC_READ,nullptr,IID_PPV_ARGS(&slot.constants)))) return false;
    }
    width=inputs.warpDepth.width; height=inputs.warpDepth.height; pipeline=made; return true;
}
bool WarpHistory::Record(ID3D12Device* device,ID3D12GraphicsCommandList* list,unsigned slot,const SlotInputs& in,ID3D12Resource* output,const float* view) {
    if(!in.warpMask.texture12 || slot>=work.size() || !Prepare(device,in)) return false;
    const bool repeated = lastFrame == in.params.frame;
    if((!repeated && lastFrame+1!=in.params.frame) || in.params.reset) for(auto& item:history)item.valid=false;
    auto& old0=history[(next+(repeated ? 1 : 2))%3]; auto& old1=history[(next+(repeated ? 0 : 1))%3]; auto& fresh=history[next];
    auto& w=work[slot]; Constants c{}; c.width=width;c.height=height;c.reversed=in.params.depthInverted!=0;
    if(old0.valid && old0.camera.frame==in.params.frame-1 && old0.camera.cameraAspect==in.params.cameraAspect){c.valid|=1; MatrixPair(c.to0,c.from0,in.params,view,old0.camera,old0.view);}
    if(old1.valid && old1.camera.frame==in.params.frame-2 && old1.camera.cameraAspect==in.params.cameraAspect){c.valid|=2; MatrixPair(c.to1,c.from1,in.params,view,old1.camera,old1.view);}
    if(c.valid){
        void* map=nullptr; D3D12_RANGE read{0,0}; if(FAILED(w.constants->Map(0,&read,&map))) return false;
        memcpy(map,&c,sizeof c); w.constants->Unmap(0,nullptr);
        auto handle=w.heap->GetCPUDescriptorHandleForHeapStart(); const auto step=device->GetDescriptorHandleIncrementSize(D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
        auto srv=[&](ID3D12Resource* r){D3D12_SHADER_RESOURCE_VIEW_DESC desc{}; desc.Format=r->GetDesc().Format; desc.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D; desc.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING; desc.Texture2D.MipLevels=1; device->CreateShaderResourceView(r,&desc,handle); handle.ptr+=step;};
        srv(in.hud.texture12.Get());srv(in.warpMask.texture12.Get());srv(old0.color.Get());srv(old0.depth.Get());srv(old0.mask.Get());srv(old1.color.Get());srv(old1.depth.Get());srv(old1.mask.Get());
        D3D12_UNORDERED_ACCESS_VIEW_DESC uav{};uav.Format=output->GetDesc().Format;uav.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2D;device->CreateUnorderedAccessView(output,nullptr,&uav,handle);
        D3D12_RESOURCE_BARRIER barrier{}; barrier.Type=D3D12_RESOURCE_BARRIER_TYPE_UAV; barrier.UAV.pResource=output; list->ResourceBarrier(1,&barrier);
        ID3D12DescriptorHeap* heaps[]={w.heap.Get()};list->SetDescriptorHeaps(1,heaps);list->SetComputeRootSignature(root.Get());list->SetPipelineState(pipeline.Get());
        list->SetComputeRootConstantBufferView(0,in.warpMatrix->GetGPUVirtualAddress());list->SetComputeRootConstantBufferView(1,w.constants->GetGPUVirtualAddress());list->SetComputeRootDescriptorTable(2,w.heap->GetGPUDescriptorHandleForHeapStart());
        list->Dispatch((width+7)/8,(height+7)/8,1);list->ResourceBarrier(1,&barrier);
    }
    if(repeated) return true;
    auto copy=[&](ID3D12Resource* source,ID3D12Resource* dest){
        D3D12_RESOURCE_BARRIER transitions[]={Transition(source,D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE,D3D12_RESOURCE_STATE_COPY_SOURCE),Transition(dest,D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE,D3D12_RESOURCE_STATE_COPY_DEST)};
        list->ResourceBarrier(2,transitions);list->CopyResource(dest,source);for(auto& barrier:transitions)std::swap(barrier.Transition.StateBefore,barrier.Transition.StateAfter);list->ResourceBarrier(2,transitions);
    };
    copy(in.hudless.texture12.Get(),fresh.color.Get());copy(in.warpDepth.texture12.Get(),fresh.depth.Get());copy(in.warpMask.texture12.Get(),fresh.mask.Get());
    fresh.camera=in.params;memcpy(fresh.view,view,sizeof fresh.view);fresh.valid=true;next=(next+1)%3;lastFrame=in.params.frame;return true;
}
}
