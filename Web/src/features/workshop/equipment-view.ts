import {itemAppearanceSlot} from '../../forge/equipment/consumable-data.ts';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {waitFor} from '../../shared/editor/assistant/assistant-host.ts';
import type {AssistantView, AssistantViewControl} from '../../shared/editor/assistant/assistant-view.ts';
import {afterStepFrames} from '../../shared/editor/assistant/assistant-workshop.ts';
import type {StageHandle} from './workshop-stage.tsx';

/** The stage calls a thing by its slot key, added part or model id; the body of a consumable has a key of its own. */
const slotOf = (id: string) => (id === 'item' ? itemAppearanceSlot : id);
const whole = (id: string) => id === 'whole' || id === 'root';

/** 装备工坊的视口交给 view_* 命令：武器与消耗品共用这一份，`controls` 是各自界面上能切的显示。 */
export function equipmentView<T extends EquipmentProject>({
    context,
    stage,
    signal,
    overview,
    controls
}: {
    context(): EditorContext<T>;
    stage(): StageHandle | null;
    signal: AbortSignal;
    /** Back to the orbit camera, before something is framed. */
    overview?(): void;
    controls(): Readonly<Record<string, AssistantViewControl>>;
}): AssistantView {
    const bounds = (objects: readonly string[] | null) => {
        const now = stage();
        if (!now) return null;
        if (!objects) return now.bounds(null);
        const boxes = objects.map(id => now.bounds(whole(id) ? null : slotOf(id)));
        return boxes.every(box => box !== null) ? boxes.reduce((sum, box) => sum.union(box)) : null;
    };
    const ready = async (stop: AbortSignal) => {
        const both = AbortSignal.any([signal, stop]);
        // The change just written reaches the stage with the next drawn frame.
        await afterStepFrames(both, 0);
        for (;;) {
            await stage()?.settled();
            if (stage()?.shot()) return;
            both.throwIfAborted();
            await waitFor(() => null, 200, both);
        }
    };
    return {
        stage: () => stage()?.shot() ?? null,
        bounds,
        ready,
        async focus(objects) {
            await ready(AbortSignal.timeout(60000));
            const ids = objects?.filter(id => !whole(id)) ?? [];
            if (!bounds(ids.length ? ids : null)) return false;
            overview?.();
            context().select(ids.length ? ids.filter(id => id !== 'item') : null);
            await afterStepFrames(signal, 0);
            const box = ids.length ? bounds(ids) : null;
            if (box) stage()?.frame(box);
            else stage()?.center();
            return true;
        },
        controls
    };
}
