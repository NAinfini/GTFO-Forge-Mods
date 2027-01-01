import {Box3, Vector3} from 'three';
import type {AssistantView, AssistantViewControl} from '../../shared/editor/assistant/assistant-view.ts';
import {afterStepFrames} from '../../shared/editor/assistant/assistant-workshop.ts';
import {expandGroups} from '../../forge/room/commands/room-command-context.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {blankRoomOpeningSceneId} from './blank-room-scene.ts';
import type {RoomCanvasApi} from './room-editor-canvas.tsx';
import {decorationScenePart} from './room-live-transform.ts';

// 房间视口交给看图工具的那一份：截图画的就是屏幕上的场景，对准与开关走按钮用的同一批函数。

export type RoomShown = 'all' | 'selection' | 'without-selection';
export interface RoomViewHost {
    document(): RoomDocument;
    canvas(): RoomCanvasApi | null;
    select(ids: readonly string[] | null): void;
    /** Brings a placement marker into view (it is a pin, not a part of the scene). */
    flyToMarker(id: string): void;
    shown: {get(): RoomShown; set(value: RoomShown): void};
}

/** The scene parts the named objects are drawn as and the placement markers among them; null when the room lacks one of them. */
export function roomSceneObjects(document: RoomDocument, objects: readonly string[]): {parts: string[]; markers: string[]} | null {
    const design = document.build,
        parts: string[] = [],
        markers: string[] = [];
    if (!design) return null;
    const pieces = new Set(design.parts.map(piece => piece.id));
    for (const id of expandGroups(design, objects)) {
        if (pieces.has(id)) parts.push(id);
        else if ([...design.exits, ...(design.interiorDoors ?? [])].some(row => row.id === id)) parts.push(blankRoomOpeningSceneId(id));
        else if (document.modelAttachments?.some(row => row.id === id)) parts.push(decorationScenePart(id));
        else if (design.markers?.some(row => row.id === id)) markers.push(id);
        else return null;
    }
    return {parts, markers};
}
/** Every object of the room that is drawn. */
const everything = (document: RoomDocument) => [
    ...(document.build?.parts ?? []).map(piece => piece.id),
    ...(document.modelAttachments ?? []).map(row => row.id)
];

/** Room metres to the scene, which shows the room's X mirrored. */
const sceneBox = (box: {min: readonly number[]; max: readonly number[]}) =>
    new Box3(new Vector3(-box.max[0]!, box.min[1], box.min[2]), new Vector3(-box.min[0]!, box.max[1], box.max[2]));

export function roomAssistantView(host: RoomViewHost): AssistantView {
    const scene = () => host.canvas()?.scene() ?? null;
    const drawn = (signal = new AbortController().signal) => afterStepFrames(signal, 0);
    const switched =
        <T>(change: (value: T) => void) =>
        async (value: unknown) => {
            change(value as T);
            await drawn();
        };
    return {
        stage: () => scene()?.stage() ?? null,
        async ready(signal) {
            // The scene is handed an edit one frame after it was made.
            await drawn(signal);
            for (;;) {
                signal.throwIfAborted();
                if (scene()?.settled()) return;
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        },
        bounds(objects) {
            const found = roomSceneObjects(host.document(), objects ?? everything(host.document()));
            if (!found) return null;
            const result = new Box3();
            for (const part of found.parts) {
                const box = scene()?.partBounds([part]);
                if (box) result.union(sceneBox(box));
                else if (objects) return null;
            }
            for (const id of found.markers) {
                const [x, y, z] = host.document().build!.markers!.find(row => row.id === id)!.position;
                result.union(sceneBox({min: [x - 1.5, y, z - 1.5], max: [x + 1.5, y + 2, z + 1.5]}));
            }
            const cut = host.canvas()?.controls().section ?? null;
            if (cut !== null && result.min.y < cut) result.max.y = Math.min(result.max.y, cut);
            return result;
        },
        async focus(objects) {
            const found = objects && roomSceneObjects(host.document(), objects);
            if (objects && !found) return false;
            host.select(objects && expandGroups(host.document().build!, objects));
            if (!found) scene()?.frame(null);
            else if (found.parts.length) scene()?.frame(found.parts);
            else host.flyToMarker(found.markers[0]!);
            await drawn();
            return true;
        },
        controls(): Record<string, AssistantViewControl> {
            const canvas = host.canvas()?.controls();
            if (!canvas) return {};
            return {
                view: {
                    summary:
                        'The way the room is looked at on screen: perspective (free camera) or a flat view from one side. From the top north (-Z) is up and east (+X) on the left.',
                    values: ['perspective', 'top', 'bottom', 'front', 'back', 'left', 'right'],
                    get: () => host.canvas()!.controls().view,
                    set: switched(value =>
                        host
                            .canvas()!
                            .controls()
                            .setView(value as typeof canvas.view)
                    )
                },
                cutaway: {
                    summary: 'Cuts off everything above a height, ceiling and lamps first, to look into the room from above; pictures are cut the same way.',
                    values: [true, false],
                    get: () => host.canvas()!.controls().section !== null,
                    set: switched(on =>
                        host
                            .canvas()!
                            .controls()
                            .setSection(on ? undefined : null)
                    )
                },
                cutHeight: {
                    summary: 'The height the room is cut at; setting it turns the cutaway on.',
                    values: {min: Math.ceil(canvas.floor * 100) / 100, max: Math.floor(canvas.ceiling * 100) / 100, unit: 'm'},
                    get: () => host.canvas()!.controls().section,
                    set: switched(value =>
                        host
                            .canvas()!
                            .controls()
                            .setSection(value as number)
                    )
                },
                shown: {
                    summary:
                        'What of the room is drawn: all of it, only the selected pieces and doorways, or everything without them (view_focus selects). Hides nothing in the game.',
                    values: ['all', 'selection', 'without-selection'],
                    get: () => host.shown.get(),
                    set: switched(value => host.shown.set(value as RoomShown))
                }
            };
        }
    };
}
