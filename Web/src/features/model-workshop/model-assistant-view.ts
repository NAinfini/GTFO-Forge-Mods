import {Box3, Vector3} from 'three';
import type {ComposedModel} from '../../forge/composed-model.ts';
import type {AssistantView} from '../../shared/editor/assistant/assistant-view.ts';
import {afterStepFrames} from '../../shared/editor/assistant/assistant-workshop.ts';
import {modelGroupParts} from './model-workshop-editing.ts';
import type {ModelStageHandle, ModelView} from './model-workshop-stage.tsx';

// 模型视口交给看图工具的那一份：截图画的就是屏幕上的场景，对准与视角走按钮用的同一批函数。

/** The parts these ids stand for (a group is all its parts), or null when the work lacks one of them. */
export function modelParts(model: ComposedModel, ids: readonly string[]): string[] | null {
    const found = ids.map(id => (model.parts.some(part => part.id === id) ? [id] : modelGroupParts(model, id)));
    return found.every(rows => rows.length) ? [...new Set(found.flat())] : null;
}

export function modelAssistantView(host: {
    model(): ComposedModel;
    stage(): ModelStageHandle | null;
    select(ids: readonly string[] | null): void;
}): AssistantView {
    const drawn = (signal = new AbortController().signal) => afterStepFrames(signal, 0);
    return {
        stage: () => host.stage()?.shot() ?? null,
        async ready(signal) {
            // The stage is handed an edit one frame after it was made, and it is mounted once the part library is read.
            await drawn(signal);
            for (;;) {
                signal.throwIfAborted();
                const settled = host.stage()?.settled();
                if (settled)
                    return await Promise.race([settled, new Promise<void>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))]);
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        },
        bounds(objects) {
            const parts = objects && modelParts(host.model(), objects),
                boxes = (parts ?? (objects ? [] : [null])).map(id => host.stage()?.box(id) ?? null),
                result = new Box3();
            if (!boxes.length || boxes.includes(null)) return objects ? null : result;
            // The stage shows the work's X mirrored.
            for (const box of boxes)
                result.union(new Box3(new Vector3(-box!.max[0], box!.min[1], box!.min[2]), new Vector3(-box!.min[0], box!.max[1], box!.max[2])));
            return result;
        },
        async focus(objects) {
            const parts = objects && modelParts(host.model(), objects);
            if (objects && !parts) return false;
            host.select(parts);
            await drawn();
            host.stage()?.frame(!!parts);
            await drawn();
            return true;
        },
        controls: () => ({
            view: {
                summary:
                    'Looks at the whole model on screen from a raised corner (perspective), above, the front (its +Z side) or the side. From the front and from above +X is on the left.',
                values: ['perspective', 'top', 'front', 'side'] satisfies ModelView[],
                // The camera turns freely afterwards, so there is no value to read back.
                get: () => null,
                set: value => host.stage()?.view(value as ModelView)
            }
        })
    };
}
