#include "screen_pass.h"
#include <wrl/client.h>
#include <cstdio>
#include <vector>
#include <cmath>
using Microsoft::WRL::ComPtr;
int main()
{
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, nullptr, 0,
                                 D3D11_SDK_VERSION, &device, nullptr, &context))) return 1;
    pass::Prepare(device.Get());
    constexpr UINT width = 192, height = 108;
    for (const auto scale : {1.0f, .67f, .58f, .50f, .33f}) {
        const UINT rw = static_cast<UINT>(width * scale), rh = static_cast<UINT>(height * scale);
        std::vector<float> depth(rw * rh);
        for (UINT y = 0; y < rh; ++y)
            for (UINT x = 0; x < rw; ++x)
                depth[y * rw + x] = x < rw / 2 ? (y < rh / 2 ? .125f : .25f) : (y < rh / 2 ? .75f : .875f);
        D3D11_TEXTURE2D_DESC inputDesc{};
        inputDesc.Width = rw; inputDesc.Height = rh; inputDesc.MipLevels = inputDesc.ArraySize = 1;
        inputDesc.Format = DXGI_FORMAT_R32_FLOAT; inputDesc.SampleDesc.Count = 1;
        inputDesc.BindFlags = D3D11_BIND_SHADER_RESOURCE;
        D3D11_SUBRESOURCE_DATA sourceData{depth.data(), rw * sizeof(float), 0};
        ComPtr<ID3D11Texture2D> source, target, staging;
        if (FAILED(device->CreateTexture2D(&inputDesc, &sourceData, &source))) return 2;
        auto outputDesc = inputDesc; outputDesc.Width = width; outputDesc.Height = height;
        outputDesc.BindFlags = D3D11_BIND_RENDER_TARGET;
        if (FAILED(device->CreateTexture2D(&outputDesc, nullptr, &target))) return 3;
        ComPtr<ID3D11RenderTargetView> rtv;
        if (FAILED(device->CreateRenderTargetView(target.Get(), nullptr, &rtv))) return 4;
        auto stagingDesc = outputDesc; stagingDesc.BindFlags = 0; stagingDesc.Usage = D3D11_USAGE_STAGING; stagingDesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        if (FAILED(device->CreateTexture2D(&stagingDesc, nullptr, &staging))) return 5;
        for (const bool flip : {false, true}) {
            { pass::Scope scope(context.Get()); scope.Draw(pass::DepthNearest, flip, pass::Depth, source.Get(), pass::Depth, nullptr, rtv.Get(), width, height); }
            context->CopyResource(staging.Get(), target.Get());
            D3D11_MAPPED_SUBRESOURCE mapped{};
            if (FAILED(context->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &mapped))) return 6;
            unsigned errors = 0;
            for (UINT y = 0; y < height; ++y) {
                const auto* row = reinterpret_cast<const float*>(static_cast<const char*>(mapped.pData) + y * mapped.RowPitch);
                for (UINT x = 0; x < width; ++x) {
                    const auto sx = (2 * x + 1) * rw / (2 * width);
                    const auto sy = (2 * (flip ? height - y - 1 : y) + 1) * rh / (2 * height);
                    const float expected = depth[sy * rw + sx];
                    // Float rounding at a nearest-neighbour tie may select the adjacent sample; no interpolated depth may be created.
                    if (row[x] != depth[0] && row[x] != depth[rw - 1] && row[x] != depth[(rh - 1)*rw] && row[x] != depth.back()) ++errors;
                    else if (row[x] != expected && x % 2 != 0 && std::abs(int(x) - int(width / 2)) > 2 && std::abs(int(y) - int(height/2)) > 2) ++errors;
                }
            }
            context->Unmap(staging.Get(), 0);
            std::printf("%ux%u -> %ux%u, flip=%d, invalid samples=%u\n", rw, rh, width, height, int(flip), errors);
            if (errors) return 7;
        }
        pass::Forget(pass::Depth, pass::Depth);
    }
    std::puts("Depth scaling GPU test: PASS");
}
