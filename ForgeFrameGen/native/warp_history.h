#pragma once
#include "frame_generation_backend.h"
#include <array>

namespace fg {
// Only edge disocclusions with a geometrically verified historical sample are filled.
class WarpHistory {
public:
    bool Record(ID3D12Device* device, ID3D12GraphicsCommandList* list, unsigned slot, const SlotInputs& inputs,
                ID3D12Resource* output, const float* currentView);
    void Reset();
private:
    struct Picture {
        Microsoft::WRL::ComPtr<ID3D12Resource> color, depth, mask;
        FrameParams camera{};
        float view[16]{};
        bool valid = false;
    };
    struct Work {
        Microsoft::WRL::ComPtr<ID3D12DescriptorHeap> heap;
        Microsoft::WRL::ComPtr<ID3D12Resource> constants;
    };
    bool Prepare(ID3D12Device* device, const SlotInputs& inputs);
    std::array<Picture, 3> history{};
    std::array<Work, 4> work{};
    Microsoft::WRL::ComPtr<ID3D12RootSignature> root;
    Microsoft::WRL::ComPtr<ID3D12PipelineState> pipeline;
    unsigned next = 0, width = 0, height = 0;
    int lastFrame = -1;
};
}
