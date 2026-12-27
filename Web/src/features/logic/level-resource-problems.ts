import type {GraphResourceKind} from '../../forge/generated/wire.ts';
import {graphDocumentRegistry, resolvedNodeContracts, type GraphDocument} from '../../forge/graph-document.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {teleportAreaResourceId} from '../../forge/map/map-teleport-areas.ts';
import {parseWaveResourceAddress} from '../../forge/map/map-wave-data.ts';
import {isRecord} from '../../forge/json.ts';
import {resourceHash} from '../../forge/resource-schema.ts';
import type {LogicErrorTarget} from './logic-errors.ts';
import {cardPortLabel, nodeNames, nodeTerm} from '../../forge/logic-node-copy.ts';
import {t} from '../../shared/i18n/i18n.ts';

export type LevelWaveReadState = {status: 'loading'} | {status: 'failed'; error: unknown} | {status: 'ready'};
interface LevelResourceProblem {
    kind: GraphResourceKind;
    target: LogicErrorTarget;
    state: 'missing' | 'loading' | 'failed';
    reason?: 'revision';
    error?: unknown;
}
export interface LevelResourceScope {
    id: string;
    project: MapProject;
    /** 当前关卡实际生成的波次表；没有读到时不能证明引用已解析。 */
    waves?: readonly {id: string}[];
    /** The existing scope's actual read outcome, never a second cache or inferred empty table. */
    waveRead?: LevelWaveReadState;
}
export type LevelResourceCatalog = Partial<Record<'area_field' | 'wave', readonly {id: string; revision?: string}[]>> & {areaRead?: LevelWaveReadState};
const levelKind = (kind: GraphResourceKind | undefined): kind is 'area_field' | 'wave' => kind === 'area_field' || kind === 'wave';

/** 从合同读取所有关卡资源字段，不按引用前缀跳过未知值。缺省的必填输入由图检查器报告；
 *  已填写的引用必须指到本关实际存在的对象。地图检查、行为检查与包 writer 共用此判定。 */
export function missingLevelResources(document: GraphDocument, level: LevelResourceScope | null, unhosted?: LevelResourceCatalog): LevelResourceProblem[] {
    const rows: LevelResourceProblem[] = [];
    const areaEntries: readonly {id: string; revision?: string}[] | undefined = level
        ? (level.project.teleportAreas ?? []).map(area => ({id: teleportAreaResourceId(level.id, area.id)}))
        : unhosted?.area_field;
    const areas = new Set(areaEntries?.map(row => row.id)),
        waveEntries = level ? level.waves : unhosted?.wave,
        waves = new Set(waveEntries?.map(row => row.id));
    const check = (kind: 'area_field' | 'wave', value: JsonValue | undefined, target: LogicErrorTarget, literal: boolean) => {
        if (value === undefined) return;
        const id = literal
            ? isRecord(value) && typeof value.id === 'string' && typeof value.revision === 'string' && resourceHash.test(value.revision)
                ? value.id
                : null
            : typeof value === 'string'
              ? value
              : null;
        const addressed = id && (kind === 'area_field' ? id.startsWith('teleport-area:') : !!parseWaveResourceAddress(id));
        const areaRead = level ? undefined : unhosted?.areaRead;
        const unknown =
            addressed &&
            (kind === 'area_field'
                ? !areaEntries || (!!areaRead && areaRead.status !== 'ready')
                : level?.waveRead?.status !== 'ready' && (!waveEntries || !!level?.waveRead));
        if (unknown) {
            const failure =
                kind === 'wave' && level?.waveRead?.status === 'failed'
                    ? level.waveRead
                    : kind === 'area_field' && areaRead?.status === 'failed'
                      ? areaRead
                      : undefined;
            rows.push({kind, target, state: failure ? 'failed' : 'loading', ...(failure ? {error: failure.error} : {})});
        } else if (!id || !(kind === 'area_field' ? areas : waves).has(id)) rows.push({kind, target, state: 'missing'});
        else if (kind === 'area_field' && !level && literal) {
            const current = areaEntries?.find(entry => entry.id === id);
            if (current?.revision !== undefined && (!isRecord(value) || value.revision !== current.revision))
                rows.push({kind, target, state: 'missing', reason: 'revision'});
        }
    };
    for (const {node, contract} of resolvedNodeContracts(document)) {
        for (const parameter of contract.parameters)
            if (parameter.type === 'resource' && levelKind(parameter.resourceKind))
                check(parameter.resourceKind, node.parameters[parameter.id], {node: node.id, parameter: parameter.id}, false);
        for (const port of contract.inputs)
            if (port.type === 'resource' && levelKind(port.resourceKind)) {
                if (document.graph.edges.some(edge => edge.to.node === node.id && edge.to.port === port.id)) continue;
                const value = node.inputs?.[port.id],
                    target = {node: node.id, port: {side: 'inputs' as const, id: port.id}};
                if (value === null && port.nullable) continue;
                if (port.cardinality === 'many' && Array.isArray(value)) {
                    const start = rows.length;
                    for (const item of value) check(port.resourceKind, item, target, true);
                    if (rows.length > start + 1) rows.splice(start + 1);
                } else check(port.resourceKind, value, target, true);
            }
    }
    return rows;
}

export function levelResourceProblemText(document: GraphDocument, problem: LevelResourceProblem, language?: string): string {
    const registry = graphDocumentRegistry(document),
        names = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames);
    if (problem.reason === 'revision') return t('logic.authoredResource.changed', {}, language);
    // The field is named the way its card names it (a teleport's area, an enemy move's area), else by its resource kind.
    const capabilityId = document.graph.nodes.find(node => node.id === problem.target.node)?.capabilityId,
        field = capabilityId && problem.target.port ? cardPortLabel(capabilityId, problem.target.port.id, language) : null;
    return t(
        problem.state === 'loading'
            ? 'logic.authoredResource.referenceLoadingProblem'
            : problem.state === 'failed'
              ? 'logic.authoredResource.referenceFailedProblem'
              : 'logic.authoredResource.referenceMissingProblem',
        {
            node: names.get(problem.target.node) ?? problem.target.node,
            resource: field ?? nodeTerm('resourceKind', problem.kind, language),
            detail: problem.error instanceof Error ? problem.error.message : String(problem.error ?? '')
        },
        language
    );
}
