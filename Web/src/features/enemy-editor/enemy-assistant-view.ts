import type {Box3} from 'three';
import type {EnemyDraft} from '../../forge/enemy/enemy-editor-model.ts';
import {enemyForgeFields} from '../../forge/enemy/enemy-forge-fields.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import type {AssistantView, AssistantViewControl, ViewValue} from '../../shared/editor/assistant/assistant-view.ts';
import {afterStepFrames} from '../../shared/editor/assistant/assistant-workshop.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {attachmentSelection, fieldId, type EnemyEdit, type EnemyUi} from './enemy-editing.ts';
import {RING_FIELDS} from './enemy-stage-rings.ts';

// 敌人视口交给看图命令的那一份：截图画的就是屏幕上的场景，对准与开关走按钮用的同一批函数。

const modes = ['stats', 'attack', 'appearance'] as const;
const glowStates = () =>
    enemyForgeFields()
        .filter(field => field.block === 'forge.eec.Model.Glow' && field.type === 'color' && field.path !== 'DefaultColor')
        .map(field => field.path);

export function enemyAssistantView({
    context,
    ui,
    work,
    signal
}: {
    context(): EditorContext<EnemyDraft>;
    ui(): EnemyUi;
    /** The enemy as it is right now. */
    work(): EnemyEdit;
    signal: AbortSignal;
}): AssistantView {
    const preview = () => ui().preview();
    /** The selection id of a part, a limb (`limb:<number>`) or a hung model (its id); null when the enemy has no such object. */
    const selectionOf = (id: string): string | null => {
        const now = work(),
            key = now.attachments().some(row => row.id === id) ? attachmentSelection(id) : id,
            object = now.objectOf(key);
        return object && (object.kind === 'limb' || object.kind === 'attachment' || (object.kind === 'part' && !now.isRemoved(object.part))) ? key : null;
    };
    const boundsOf = (id: string): Box3 | null => {
        const now = work(),
            object = now.objectOf(selectionOf(id));
        if (object?.kind === 'attachment') return preview()?.drawnBounds({attachment: object.row.id}) ?? null;
        // Also the limbs that are only places to hang a model on.
        if (id.startsWith('limb:')) {
            const bone = now.partHost(id);
            return bone && (preview()?.drawnBounds({bone}) ?? null);
        }
        const region = object?.kind === 'part' ? now.previewRegion(object.part) : null;
        return region && (preview()?.drawnBounds({region}) ?? null);
    };
    const bounds = (objects: readonly string[] | null): Box3 | null => {
        if (!objects) return preview()?.drawnBounds(null) ?? null;
        const boxes = objects.map(boundsOf);
        return boxes.every(box => box !== null) ? boxes.reduce((sum, box) => sum.union(box)) : null;
    };
    const ready = async (stop: AbortSignal) => {
        // The change just written reaches the stage with the next drawn frame.
        await afterStepFrames(AbortSignal.any([signal, stop]), 0);
        const stage = preview();
        if (!stage) throw Error(t('enemy.previewUnavailable'));
        await Promise.race([stage.whenLoaded(), new Promise((_, reject) => stop.addEventListener('abort', () => reject(stop.reason as Error), {once: true}))]);
        if (!stage.shotStage()) throw Error(t('enemy.previewUnavailable'));
    };
    const switched =
        <T extends ViewValue>(change: (value: T) => void) =>
        async (value: ViewValue) => {
            change(value as T);
            await afterStepFrames(signal, 0);
            await preview()?.whenLoaded();
        };
    return {
        stage: () => preview()?.shotStage() ?? null,
        bounds,
        ready,
        async focus(objects) {
            await ready(AbortSignal.timeout(60000));
            if (objects && !objects.every(id => selectionOf(id) !== null || boundsOf(id))) return false;
            const box = objects && bounds(objects);
            context().select(objects ? objects.flatMap(id => selectionOf(id) ?? []) : null);
            await afterStepFrames(signal, 0);
            // A limb the model has no bone of is selected, with the whole enemy in view.
            if (box) preview()?.frameBounds(box);
            else preview()?.frame();
            return true;
        },
        controls(): Record<string, AssistantViewControl> {
            const stage = preview();
            if (!stage) return {};
            const {options, selected} = stage.animation(),
                playing = options.find(row => row.id === selected),
                picked = context().selection.at(-1),
                cracked = work()
                    .attachments()
                    .find(row => attachmentSelection(row.id) === picked),
                stages = cracked?.hit?.crackAt.length ?? 0;
            return {
                mode: {
                    summary:
                        'Which page of the inspector is open: stats (health, parts), attack or appearance. The glow of the enemy is drawn only in appearance.',
                    values: modes,
                    get: () => context().mode ?? null,
                    set: switched<string>(value => context().showLibrary(value))
                },
                original: {
                    summary: 'Draws the original enemy instead of the changed one, as holding the Original button does; set it back to false after looking.',
                    values: [true, false],
                    get: () => ui().showOriginal,
                    set: switched<boolean>(value => ui().setShowOriginal(value))
                },
                wire: {
                    summary: 'Draws the model as wireframe.',
                    values: [true, false],
                    get: () => ui().wire,
                    set: switched<boolean>(value => ui().setWire(value))
                },
                ...(playing
                    ? {
                          animation: {
                              summary: 'The motion the model plays; choosing one starts it.',
                              values: options.map(row => row.id),
                              get: () => stage.animation().selected,
                              set: switched<string>(value => stage.setAnimation(value))
                          },
                          playing: {
                              summary: 'Plays or pauses the motion.',
                              values: [true, false],
                              get: () => stage.animation().playing,
                              set: switched<boolean>(value => stage.setAnimationPlaying(value))
                          },
                          time: {
                              summary: 'The point of the motion that is shown; setting it pauses the motion there, so a picture shows exactly that pose.',
                              values: {min: 0, max: Math.round(playing.duration * 1000) / 1000, unit: 's'},
                              get: () => Math.round(stage.animation().time * 1000) / 1000,
                              set: switched<number>(value => stage.holdAnimationAt(value))
                          }
                      }
                    : {}),
                glowState: {
                    summary: 'The state whose glow colour is drawn (mode appearance): default or one of the states a glow colour can be set for.',
                    values: ['default', ...glowStates()],
                    get: () => ui().glowState ?? 'default',
                    set: switched<string>(value => ui().setGlowState(value === 'default' ? null : value))
                },
                rings: {
                    summary: 'Draws a distance field of the enemy as a ring on the ground around it, by field id; none takes it away.',
                    values: ['none', ...Object.keys(RING_FIELDS).filter(id => work().parameter(id))],
                    get: () => Object.keys(RING_FIELDS).find(id => ui().focusField === fieldId.parameter(id)) ?? 'none',
                    set: switched<string>(value => ui().setFocusField(value === 'none' ? null : fieldId.parameter(value)))
                },
                ...(cracked && stages
                    ? {
                          crack: {
                              summary: 'How far the selected model part (view_focus) is drawn cracked: 0 is whole, each step one of its crackAt stages.',
                              values: Array.from({length: stages + 1}, (_, stage) => stage),
                              get: () => (ui().crack?.id === cracked.id ? ui().crack!.stage : 0),
                              set: switched<number>(value => ui().setCrack(value ? {id: cracked.id, stage: value} : null))
                          }
                      }
                    : {})
            };
        }
    };
}
