import type {ForgeGraphEdge} from '../contracts.ts';
import {graphDocumentRevision, type GraphDocument} from '../graph-document.ts';
import {buildSystemBehavior, type SystemBehaviorNode} from '../system-behavior.ts';
import {ticksFromSeconds} from '../tick-time.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import type {MapProject} from './map-types.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapWaveResource} from './map-wave-resources.ts';
import {waveHostRuntimeReason, type WaveHostProgram} from './map-wave-program.ts';
import {waveHostAuthorName, waveHostLabels, waveHostNativeRows} from './map-wave-hosts.ts';
import {restoreWaveHost} from './map-wave-data.ts';
import {addBehaviorUsage, mapLevelAttachments, type BehaviorUsage} from './map-forge-plans.ts';

/** Generated hosts are ordinary authoring graphs: one entry per list entry, so a refused start does not
 * swallow the others. An entry started by the host follows the host's trigger (scans only; other hosts start
 * natively and get no entry); an entry started by an earlier entry listens to that entry's ordinary
 * wave fact (started / exhausted / cleared) with the same Trigger → delay → `wave_start` chain. */
export function waveHostBehaviorDocument(
    program: WaveHostProgram,
    resources: readonly MapWaveResource[],
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData
): GraphDocument {
    const resource = resources.find(row => row.address === program.steps[0].wave.id);
    if (!resource?.assignment) throw Error(t('mapProject.wave_host_missing'));
    const step = (ordinal: number) => resources.find(row => row.address === program.steps[ordinal].wave.id);
    const nodes: SystemBehaviorNode[] = [],
        edges: ForgeGraphEdge[] = [],
        entrypoints: string[] = [];
    const host = restoreWaveHost(game, resource.assignment.host),
        where = waveHostAuthorName(host);
    let hostEntry: ((ordinal: number, id: (part: string) => string) => [string, string]) | undefined;
    if (program.readiness === 'runtime-required') {
        const rows = waveHostNativeRows(host, game, data, project);
        const context = waveHostLabels(project, resource.assignment.host, rows[0]?.event, getLanguage());
        const names = program.steps.map((_, ordinal) => step(ordinal)?.composition?.name ?? resource.name);
        const refuse = (reason: string): never => {
            throw Error(
                t('mapWaves.check.cannotExport', {
                    wave: [...new Set(names)].join('、'),
                    host: context.object,
                    trigger: context.trigger,
                    reason: t('mapWaves.hostRuntimeReason.' + reason)
                })
            );
        };
        const reason = waveHostRuntimeReason(host, rows);
        if (reason) refuse(reason);
        if (!rows.length) throw Error(t('mapProject.wave_host_missing'));
        if (host.kind !== 'scan' && host.kind !== 'chained-puzzle') refuse('event');
        const puzzleOwner = resource.puzzleOwner ?? resource.members?.[0]?.puzzleOwner;
        const parameters = {resource: puzzleOwner === undefined ? resource.assignment.host.owner : puzzleOwner};
        const scanIndex = host.kind === 'scan' ? host.scanIndex! : 0,
            delay = host.delay ?? 0;
        hostEntry = (_ordinal, id) => {
            const event = id('event');
            entrypoints.push(event);
            nodes.push({id: event, capabilityId: 'forge.trigger.objective.scan_started', parameters});
            let flow: [string, string] = [event, 'next'];
            const control = (part: string, capabilityId: string, options: Omit<SystemBehaviorNode, 'id' | 'capabilityId'> = {}, next = 'next') => {
                const node = id(part);
                nodes.push({id: node, capabilityId, ...options});
                link(...flow, node, 'in');
                flow = [node, next];
                return node;
            };
            const present = control('index-present', 'forge.control.flow.present', {parameters: {value_type: 'integer'}}, 'present');
            link(event, 'scan_index', present, 'value');
            const compare = id('index');
            nodes.push({
                id: compare,
                capabilityId: 'forge.condition.predicate.compare',
                parameters: {value_type: 'integer'},
                inputs: {operator: 'eq', right: scanIndex}
            });
            link(present, 'value', compare, 'left');
            const gate = control('index-match', 'forge.control.flow.branch', {}, 'then');
            link(compare, 'value', gate, 'condition');
            if (delay > 0) control('wait', 'forge.control.flow.delay', {inputs: {duration: ticksFromSeconds(delay)}});
            return flow;
        };
    }
    const link = (from: string, port: string, to: string, input: string) => edges.push({from: {node: from, port}, to: {node: to, port: input}});
    program.steps.forEach((current, ordinal) => {
        const id = (part: string) => `wave-${ordinal}-${part}`,
            after = step(ordinal)?.after;
        let flow: [string, string];
        if (after) {
            const event = id('after');
            entrypoints.push(event);
            nodes.push({id: event, capabilityId: 'forge.trigger.objective.wave_' + after.when, parameters: {resource: program.steps[after.ordinal].wave.id}});
            flow = [event, 'next'];
            if (after.seconds > 0) {
                const wait = id('wait');
                nodes.push({id: wait, capabilityId: 'forge.control.flow.delay', inputs: {duration: ticksFromSeconds(after.seconds)}});
                link(...flow, wait, 'in');
                flow = [wait, 'next'];
            }
        } else if (hostEntry) flow = hostEntry(ordinal, id);
        else return;
        const start = id('start');
        nodes.push({id: start, capabilityId: current.capabilityId, inputs: {wave: {...current.wave}}});
        link(...flow, start, 'in');
    });
    return buildSystemBehavior({
        id: 'wave-host:' + resource.address.split('/').at(-2),
        name: t('mapWaves.hostBehavior', {where, wave: resource.composition?.name ?? resource.name}),
        domain: 'map',
        nodes,
        edges,
        entrypoints
    });
}

/** Runtime hosts and every host list with an entry started by an earlier entry get one generated behavior. */
export async function collectWaveHostBehaviors(
    usage: BehaviorUsage,
    programs: readonly WaveHostProgram[],
    resources: readonly MapWaveResource[],
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData
): Promise<void> {
    for (const program of programs) {
        const chained = program.steps.some(step => resources.find(row => row.address === step.wave.id)?.after);
        if (program.readiness === 'native' && !chained) continue;
        const document = waveHostBehaviorDocument(program, resources, project, game, data);
        if (
            document.graph.nodes.some(
                node => ['forge.trigger.objective.scan_started', 'forge.trigger.interaction.door_scan'].includes(node.capabilityId) && !node.bindingId
            )
        )
            throw Error(t('mapWaves.hostRuntimeUnsupported', {where: waveHostAuthorName(program.host), reason: t('mapWaves.hostRuntimeReason.scanPort')}));
        const reference = {id: document.id, revision: await graphDocumentRevision(document)};
        addBehaviorUsage(usage, 'map', {document, reference}, mapLevelAttachments(program.level));
    }
}
