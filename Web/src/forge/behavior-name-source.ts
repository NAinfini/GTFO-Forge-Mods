import {requireRuntime, runtimeFields, runtimeText} from './runtime-fields.ts';

export type BehaviorNameSource = {kind: 'template'; id: string} | {kind: 'card'; id: string} | {kind: 'module'; documentId: string};
export function readBehaviorNameSource(value: unknown): BehaviorNameSource {
    runtimeFields(value, ['kind'], 'behavior name source', ['id', 'documentId']);
    requireRuntime(value.kind === 'template' || value.kind === 'card' || value.kind === 'module', 'Invalid behavior name source');
    if (value.kind === 'module') {
        runtimeFields(value, ['kind', 'documentId'], 'behavior module name source');
        runtimeText(value.documentId, 'source document');
        return {kind: 'module', documentId: value.documentId};
    }
    runtimeFields(value, ['kind', 'id'], 'behavior name source');
    runtimeText(value.id, 'name source id');
    requireRuntime(
        value.kind === 'template' ? /^t-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.id) : /^forge\.[a-z0-9._]+$/.test(value.id),
        'Invalid behavior name source id'
    );
    return {kind: value.kind, id: value.id};
}
