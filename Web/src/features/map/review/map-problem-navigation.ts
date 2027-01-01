import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {ProblemField} from '../../../shared/editor/problems.tsx';
import type {MapState} from '../state/map-state.ts';
import {sameEdition} from '../state/edition.ts';

const prefix = 'rundown-problem:';
interface LevelProblemTarget {
    expeditionId: string;
    field: ProblemField;
}
interface PendingTarget extends LevelProblemTarget {
    documentKey: string;
    project: MapProject;
    cleanup: () => void;
}
type NavigationState = Pick<MapState, 'doc' | 'closed' | 'openExpedition' | 'signal'>;
const pending = new WeakMap<NavigationState, PendingTarget>();

/** The outer address belongs to a Rundown level, never to an object in the currently open level. */
export function rundownProblemField(expeditionId: string, field: ProblemField): ProblemField {
    return {object: expeditionId, page: 'settings', field: prefix + JSON.stringify({expeditionId, field})};
}
const levelGlobalPrefix = 'level-global:';
/** The Level values dialog, opened on one level variable. */
export const levelGlobalField = (variableId: string): ProblemField => ({object: '', page: 'settings', field: levelGlobalPrefix + variableId});
/** The variable a Level values field names, or null when the field is another one. */
export const levelGlobalFieldId = (field: string | null): string | null =>
    field?.startsWith(levelGlobalPrefix) ? field.slice(levelGlobalPrefix.length) : null;
function targetOf(value: string): LevelProblemTarget | undefined {
    if (!value.startsWith(prefix)) return;
    try {
        const target = JSON.parse(value.slice(prefix.length)),
            field = target?.field;
        if (
            typeof target?.expeditionId === 'string' &&
            field &&
            (field.object === null || typeof field.object === 'string') &&
            ['appearance', 'values', 'settings', 'triggers', 'relations'].includes(field.page) &&
            typeof field.field === 'string'
        )
            return target;
    } catch {
        /* 定位串不是本页生成的格式或已损坏：不是 Rundown 问题定位，返回 undefined，由调用方当作普通定位 */
    }
}
export function openRundownProblem(state: NavigationState, rundown: MapRundown, field: string): boolean {
    const target = targetOf(field),
        key = state.doc.documentId;
    if (!target || !key || state.closed || !sameEdition(state.doc.rundown, rundown)) return false;
    const project = rundown.expeditions.find(level => level.id === target.expeditionId)?.project;
    if (!project) return false;
    cancelRundownProblem(state);
    const cancel = () => cancelRundownProblem(state),
        events = ['pointerdown', 'keydown', 'popstate'] as const;
    // A failed/cancelled navigation cannot leave a locator for a later manual visit. A newer user
    // action, Back/Forward or editor disposal cancels the handoff before that navigation starts.
    for (const event of events) globalThis.window?.addEventListener(event, cancel, true);
    state.signal.addEventListener('abort', cancel, {once: true});
    const cleanup = () => {
        for (const event of events) globalThis.window?.removeEventListener(event, cancel, true);
        state.signal.removeEventListener('abort', cancel);
    };
    pending.set(state, {...target, documentKey: key, project, cleanup});
    try {
        state.openExpedition(target.expeditionId);
    } catch (error) {
        cancelRundownProblem(state);
        throw error;
    }
    return true;
}
function cancelRundownProblem(state: NavigationState): void {
    const target = pending.get(state);
    pending.delete(state);
    target?.cleanup();
}
/** Only the destination editor can consume this, after its real expedition has been activated. */
export function takeRundownProblem(state: NavigationState, documentKey: string, expeditionId: string): ProblemField | undefined {
    const target = pending.get(state);
    if (!target) return;
    cancelRundownProblem(state);
    if (
        state.closed ||
        target.documentKey !== documentKey ||
        state.doc.documentId !== documentKey ||
        target.expeditionId !== expeditionId ||
        state.doc.expeditionId !== expeditionId ||
        !sameEdition(state.doc.project, target.project)
    )
        return;
    return target.field;
}
