import {Box3} from 'three';
import type {AssistantView, AssistantViewControl} from '../../../shared/editor/assistant/assistant-view.ts';
import {afterStepFrames} from '../../../shared/editor/assistant/assistant-workshop.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {levelRowId, sceneScanSelection} from '../../../forge/map/map-selection.ts';
import {extractionPoint, extractionPointId} from '../../../forge/map/map-extraction.ts';
import {mapExportIssueTarget} from '../review/map-export-issues.ts';
import {decodeSelection, type MapScope, type MapSelection} from '../state/map-selection.ts';
import type {MapLayout, MapState} from '../state/map-state.ts';

/** 地图画布交给看图工具的那一份：截图画的就是 3D 视口里的场景，对准、版式和走进房间用按钮的同一批函数。 */

/** Metres around an object that a picture of it takes in. */
const surroundings = 1.5;

/** What an id of the level selects: the ids the reads and commands return, or the selection a problem of `forge.check` names (its `object`). */
export function mapObjectSelection(project: MapProject, id: string): MapSelection | null {
    const named = decodeSelection(id);
    if (named) return named;
    const target = mapExportIssueTarget(project, id);
    if (target) return {id: target.id, type: target.type as MapSelection['type'], roomId: target.roomId, zoneId: target.zoneId};
    const model = project.placedModels?.find(row => row.id === id);
    if (model) return {type: 'model', id, roomId: model.roomId};
    const landing = project.rooms.find(room => room.dimensionLandings?.some(row => row.id === id));
    if (landing) return {type: 'dimension-landing', id, roomId: landing.id};
    const zone = project.zones.find(row => row.enemies.some(rule => rule.id === id));
    if (zone) return {type: 'enemy-budget', id, zoneId: zone.id};
    const rule = project.placedModelRules?.find(row => row.id === id);
    if (rule) return {type: 'model-rule', id, zoneId: rule.zoneIds[0]};
    const wave = project.waves?.find(row => row.id === id);
    if (wave)
        return wave.spawn.kind === 'point' ? {type: 'wave-point', id, roomId: wave.spawn.roomId} : {type: 'level-row', id: levelRowId('reinforcements', id)};
    const exit = extractionPoint(project);
    if (exit && (id === extractionPointId || id === 'extraction')) return {type: 'extraction-point', id: extractionPointId, roomId: exit.roomId};
    return sceneScanSelection(project, id) ?? null;
}

export function mapAssistantView(state: MapState): AssistantView {
    const scene = () => state.view.viewBridge?.scene?.() ?? null;
    const drawn = (signal: AbortSignal = state.signal) => afterStepFrames(signal, 0);
    const ready = async (signal: AbortSignal) => {
        if (state.view.shown === '2d') state.show3D();
        if (!state.view.previewRequested) state.view.requestPreview();
        // The scene is handed an edit one frame after it was made.
        await drawn(signal);
        for (;;) {
            signal.throwIfAborted();
            state.signal.throwIfAborted();
            const view = scene();
            if (view && !view.stats.loading && !state.doc.native?.generationPreview()?.pending) return;
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    };
    const targets = (objects: readonly string[]) => {
        const project = state.doc.project!,
            found = objects.map(id => mapObjectSelection(project, id));
        return found.every(row => row !== null) ? found : null;
    };
    const control = (row: Omit<AssistantViewControl, 'set'> & {set(value: never): void | Promise<void>}): AssistantViewControl => ({
        ...row,
        async set(value) {
            await row.set(value as never);
            await drawn();
        }
    });
    return {
        stage: () => scene()?.shot() ?? null,
        ready,
        // The plan has north (+Z) up; looking along it from the south is the front.
        front: [0, 1],
        bounds(objects) {
            const view = scene();
            if (!view || !state.doc.project) return null;
            if (!objects) return view.boundsOf(null);
            const selections = targets(objects),
                result = new Box3();
            if (!selections) return null;
            for (const selection of selections) {
                const target = state.view.viewBridge?.focusTarget?.(selection),
                    whole = selection.type === 'room' || selection.type === 'zone',
                    box = target && view.boundsOf(target);
                if (!box) return null;
                // An object is shown with the floor it stands on and what is next to it.
                result.union(whole ? box : box.expandByScalar(surroundings));
            }
            return result;
        },
        async focus(objects) {
            if (!state.doc.project) return false;
            if (!objects) {
                if (!(await state.clearSelection())) return false;
                state.view.frameView();
                await drawn();
                return true;
            }
            const selections = targets(objects);
            if (!selections) return false;
            await state.focusSelection(selections.at(-1)!);
            await drawn();
            return true;
        },
        controls: () => ({
            layout: control({
                summary: 'What the canvas shows: the 2D structure plan, the 3D view, or both side by side (split).',
                values: state.view.narrow ? ['2d', '3d'] : ['2d', '3d', 'split'],
                get: () => state.view.shown,
                set: (value: MapLayout) => state.setLayout(value, false)
            }),
            camera: control({
                summary:
                    'Moves the 3D camera: top looks straight down with +Z up and +X to the right as on the 2D plan, level looks at the whole level from a corner, selection frames what is selected (view_focus selects). Then take view_capture with angle current.',
                values: ['top', 'level', 'selection'],
                get: () => null,
                set: async (value: 'top' | 'level' | 'selection') => {
                    await ready(AbortSignal.timeout(60000));
                    if (value === 'selection') state.view.frameView();
                    else scene()?.[value === 'top' ? 'top' : 'frame']();
                }
            }),
            insideRoom: control({
                summary:
                    'Walks into a room: the 3D camera stands at eye height where a player enters it. The value is the room id; view_capture with angle current shows what a player sees.',
                values: state.doc.project?.rooms.map(room => room.id) ?? [],
                get: () => state.view.viewBridge?.currentRoomId?.() ?? null,
                set: async (value: string) => {
                    await state.jumpToRoom(value);
                    await ready(AbortSignal.timeout(60000));
                    await drawn();
                }
            }),
            scope: control({
                summary: 'How much of the level the canvas shows: the whole map, or only the selected zone or room (select one with view_focus first).',
                values: ['map', 'zone', 'room'],
                get: () => state.sel.scope,
                set: (value: MapScope) => state.setScope(value)
            })
        })
    };
}
