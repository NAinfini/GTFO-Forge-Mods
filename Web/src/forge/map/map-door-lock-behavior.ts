import type {ForgeGraphEdge} from '../contracts.ts';
import {buildSystemBehavior, type SystemBehaviorNode} from '../system-behavior.ts';
import {graphDocumentRevision, type GraphDocument} from '../graph-document.ts';
import {doorLockRuntimeRows, type DoorLockRuntimeRow} from './map-door-locks.ts';
import {addBehaviorUsage, mapLevelAttachments, type BehaviorUsage} from './map-forge-plans.ts';
import type {MapBehaviorLevel} from './map-behaviors.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {mountDefinition} from './map-mounts.ts';
import {DoorLockError} from './map-door-locks.ts';

/** 普通图 + 内核关卡变量；没有第二个门条件执行器或状态表。 */
export function doorLockDocument(row: DoorLockRuntimeRow): GraphDocument {
    const nodes: SystemBehaviorNode[] = [],
        edges: ForgeGraphEdge[] = [],
        entrypoints: string[] = [];
    const wire = (from: string, out: string, to: string, input: string) => edges.push({from: {node: from, port: out}, to: {node: to, port: input}});
    nodes.push({id: 'door', capabilityId: 'forge.selector.target.map_object', parameters: {address: row.door}});
    row.conditions.forEach((condition, index) =>
        nodes.push({
            id: 'condition-' + index,
            capabilityId: 'forge.variable.store.declare',
            parameters: {name: condition.label, value_type: 'boolean', scope: 'level'},
            inputs: {initial: false}
        })
    );
    const release = (prefix: string, flow: [string, string]) => {
        const unlock = prefix + '-unlock';
        nodes.push({id: unlock, capabilityId: 'forge.action.map.door_lock', parameters: {operation: 'unlock'}});
        wire(...flow, unlock, 'in');
        wire('door', 'target', unlock, 'doors');
    };
    const evaluate = (prefix: string, flow: [string, string]) => {
        const reads: string[] = [];
        row.conditions.forEach((_, index) => {
            const id = prefix + '-read-' + index;
            reads.push(id);
            nodes.push({id, capabilityId: 'forge.variable.store.read', parameters: {value_type: 'boolean'}});
            wire('condition-' + index, 'variable', id, 'variable');
            wire(...flow, id, 'in');
            flow = [id, 'next'];
        });
        const aggregate = prefix + '-aggregate',
            gate = prefix + '-ready',
            unlock = prefix + '-unlock';
        if (reads.length > 1)
            nodes.push({
                id: aggregate,
                capabilityId: 'forge.condition.predicate.all',
                parameters: {operation: row.rule === 'all' ? 'all' : 'any', input_count: reads.length}
            });
        nodes.push(
            {id: gate, capabilityId: 'forge.control.flow.branch'},
            {id: unlock, capabilityId: 'forge.action.map.door_lock', parameters: {operation: 'unlock'}}
        );
        if (reads.length > 1) reads.forEach((id, index) => wire(id, 'value', aggregate, index < 2 ? ['a', 'b'][index] : 'input_' + (index + 1)));
        wire(...flow, gate, 'in');
        wire(reads.length > 1 ? aggregate : reads[0], 'value', gate, 'condition');
        wire(gate, 'then', unlock, 'in');
        wire('door', 'target', unlock, 'doors');
    };
    row.conditions.forEach((condition, index) => {
        const p = 'c' + index,
            event = p + '-event',
            target = p + '-target',
            same = p + '-same',
            gate = p + '-source',
            write = p + '-complete';
        nodes.push(
            {id: event, capabilityId: condition.kind === 'generator' ? 'forge.trigger.map.generator_cell' : 'forge.trigger.interaction.terminal_command'},
            {id: target, capabilityId: 'forge.selector.target.map_object', parameters: {address: condition.address}},
            {id: same, capabilityId: 'forge.condition.predicate.compare', parameters: {value_type: 'entity'}, inputs: {operator: 'eq'}},
            {id: gate, capabilityId: 'forge.control.flow.branch'},
            {id: write, capabilityId: 'forge.variable.store.write', parameters: {value_type: 'boolean'}, inputs: {value: true}}
        );
        entrypoints.push(event);
        wire(event, condition.kind === 'generator' ? 'generator' : 'terminal', same, 'left');
        wire(target, 'target', same, 'right');
        wire(event, 'next', gate, 'in');
        wire(same, 'value', gate, 'condition');
        let flow: [string, string] = [gate, 'then'];
        const fact = p + '-fact';
        nodes.push({id: fact, capabilityId: 'forge.control.flow.branch'});
        wire(...flow, fact, 'in');
        flow = [fact, 'then'];
        if (condition.kind === 'generator') wire(event, 'inserted', fact, 'condition');
        else {
            const match = p + '-command';
            nodes.push({
                id: match,
                capabilityId: 'forge.condition.predicate.compare',
                parameters: {value_type: 'string'},
                inputs: {operator: 'eq', right: condition.command!}
            });
            wire(event, 'command', match, 'left');
            wire(match, 'value', fact, 'condition');
        }
        wire(...flow, write, 'in');
        wire('condition-' + index, 'variable', write, 'variable');
        // 任一条件的原版事件 2 路径直接提交，不等其它条件，也不做汇总。
        if (row.rule === 'any') release(p, [write, 'next']);
        else evaluate(p, [write, 'next']);
    });
    if (row.rule === 'all')
        for (const [id, capabilityId] of [
            ['start', 'forge.trigger.session.expedition_started'],
            ['restore', 'forge.trigger.session.checkpoint_restored']
        ] as const) {
            nodes.push({id, capabilityId});
            entrypoints.push(id);
            evaluate(id, [id, 'next']);
        }
    return buildSystemBehavior({id: row.planId, name: t('mapInspector.multiLocks.title'), domain: 'map', nodes, edges, entrypoints});
}
export async function collectDoorLockBehaviors(usage: BehaviorUsage, levels: readonly MapBehaviorLevel[]): Promise<void> {
    for (const level of levels)
        for (const row of doorLockRuntimeRows(level.project, level.bindings, level.slot.reference)) {
            if (!row.conditions.length) continue;
            if (level.project.behaviors?.definitions.some(entry => entry.document.id === row.planId)) {
                if (
                    !level.project.mounts.some(
                        mount =>
                            mountDefinition(level.project, mount.behavior)?.document.id === row.planId &&
                            level.project.levelObjects.some(host => host.id === mount.host && host.category === 'level')
                    )
                )
                    throw new DoorLockError('door-lock-behavior-unmounted', t('mapInspector.multiLocks.missingSource'));
                continue;
            }
            const document = doorLockDocument(row);
            addBehaviorUsage(
                usage,
                'map',
                {document, reference: {id: document.id, revision: await graphDocumentRevision(document)}, mapObjectLevels: [level.project.id]},
                mapLevelAttachments(level.slot.reference)
            );
        }
}
