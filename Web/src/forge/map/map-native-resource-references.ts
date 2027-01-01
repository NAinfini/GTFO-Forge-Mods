import type {GraphResourceKind} from '../generated/wire.ts';
import type {JsonValue} from '../contracts.ts';
import {graphDocumentRegistry, resolvedNodeContracts, type GraphDocument} from '../graph-document.ts';
import {portCardinality, resolveGraphContract} from '../graph-schema.ts';
import {errorMessage, isRecord, deepCopyForgeJson} from '../json.ts';
import {hashResourceContent} from '../resource-schema.ts';
import {copyNativeAuthoredValue, stripNativeAuthorIds} from './map-native-codec.ts';
import {createNativeEditingView, submitNativeEdit} from './map-native-authoring.ts';
import {ownScan} from './map-scan-coverage.ts';
import type {MapObjectAddressSource} from './map-object-address.ts';
import type {MapProject} from './map-types.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapWaveResource} from './map-wave-resources.ts';
import {nativeObjects} from './map-native-values.ts';
import {authoredEnemyBlock, familyEnemyTypes, officialEnemyType, officialEnemyTypes} from './map-enemy-mounts.ts';
import {enemyFamilyNames} from './map-enemy-candidates.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {t} from '../../shared/i18n/i18n.ts';

const scanKinds: readonly GraphResourceKind[] = ['chained-puzzle'];
const nativeNumber = /^[1-9][0-9]*$/;
/** An authored enemy reference is the level's own Enemy block id; a decimal id is a vanilla enemy and needs no allocation. */
const authoredEnemyLiteral = (value: JsonValue | undefined): boolean => {
    const id = typeof value === 'string' ? value : isRecord(value) && typeof value.id === 'string' ? value.id : null;
    return id !== null && !nativeNumber.test(id);
};

/** The host/placement already has a creation identity. Its current puzzle reference owns the target. */
function placedScanReferences(project: MapProject): {id: string; reference: JsonValue; name: string; nameZh: string}[] {
    const rows: {id: string; reference: JsonValue; name: string; nameZh: string}[] = [],
        present = (value: JsonValue | undefined): value is JsonValue => value !== undefined && value !== null && value !== 0;
    for (const zone of project.zones) {
        const door = project.doors.find(row => row.id === zone.entryDoorId),
            puzzle = zone.nativeFields.ChainedPuzzleToEnter;
        if (door && present(puzzle))
            rows.push({
                id: door.id,
                reference: puzzle,
                name: t('mapPackageUi.authoredDoorScanName', {name: door.name}, 'en'),
                nameZh: t('mapPackageUi.authoredDoorScanName', {name: door.name}, 'zh')
            });
        for (const [index, scan] of nativeObjects(zone.nativeFields.WorldEventChainedPuzzleDatas).entries())
            if (typeof scan.authorId === 'string' && present(scan.ChainedPuzzle))
                rows.push({
                    id: scan.authorId,
                    reference: scan.ChainedPuzzle,
                    name: t('mapPackageUi.authoredSceneScanName', {zone: zoneTitle(project, zone.id), n: index + 1}, 'en'),
                    nameZh: t('mapPackageUi.authoredSceneScanName', {zone: zoneTitle(project, zone.id), n: index + 1}, 'zh')
                });
    }
    return rows;
}

/** A selected placement must not share a runtime resource id with another use of its preset.
 * Only the export copy changes; authored references continue naming the door or scene placement. */
export async function prepareAuthoredScanReferences(project: MapProject, data: NativeGameData, documents: readonly GraphDocument[]): Promise<MapProject> {
    const placements = placedScanReferences(project),
        ids = new Set(placements.map(row => row.id)),
        selected = new Set<string>();
    for (const document of documents) {
        const registry = graphDocumentRegistry(document);
        for (const node of document.graph.nodes) {
            const graph = registry.getCapability(node.capabilityId)?.graph;
            if (!graph) continue;
            const contract = resolveGraphContract(graph, node.parameters, node.promotions);
            const visit = (value: JsonValue | undefined) => {
                const id = typeof value === 'string' ? value : isRecord(value) && typeof value.id === 'string' ? value.id : null;
                if (id && ids.has(id)) selected.add(id);
                if (Array.isArray(value)) value.forEach(visit);
            };
            for (const field of contract.parameters) if (field.resourceKind === 'chained-puzzle') visit(node.parameters[field.id]);
            for (const field of contract.inputs) if (field.resourceKind === 'chained-puzzle') visit(node.inputs?.[field.id]);
        }
    }
    if (!selected.size) return project;
    const view = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(view);
    let changed = false;
    for (const id of selected) {
        const zone = project.zones.find(row => row.entryDoorId === id),
            binding = zone ? view.bindings.zones[zone.id] : undefined;
        const owned = ownScan(
            project,
            draft,
            data,
            binding ? {kind: 'door', layoutId: view.bindings.layouts[binding.layoutId].id, zoneIndex: binding.index} : {kind: 'scene', placementId: id}
        );
        if (Object.hasOwn(view.bindings.blocks, owned)) continue;
        changed = true;
        const hash = await hashResourceContent({level: project.id, scan: id});
        const owner = `block:${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
        const native = draft.bindings.blocks[owned],
            block = draft.blocks.ChainedPuzzle!.find(row => row.persistentID === native.id)!;
        Object.assign(block, copyNativeAuthoredValue(stripNativeAuthorIds(block), owner));
        delete draft.bindings.blocks[owned];
        draft.bindings.blocks[owner] = native;
    }
    return changed ? submitNativeEdit(project, view, draft, data, project.id) : project;
}

/** Export projections retain their source block identity; multiple native targets are an explicit ambiguity. */
export function authoredScanExportTargets(game: NativeEditingDocument, resources: readonly MapWaveResource[]): ReadonlyMap<string, readonly string[]> {
    const targets = new Map<string, Set<string>>();
    for (const resource of resources) {
        if (resource.puzzleId === undefined || resource.puzzleOwner === undefined) continue;
        for (const [id, binding] of Object.entries(game.bindings.blocks))
            if (binding.type === 'ChainedPuzzle' && binding.id === resource.puzzleId) {
                const rows = targets.get(id) ?? new Set<string>();
                rows.add(resource.puzzleOwner);
                targets.set(id, rows);
            }
    }
    return new Map([...targets].map(([id, rows]) => [id, [...rows]]));
}

/** ChainedPuzzle resources use the block's creation identity, as native fields and project copies do. */
export async function authoredScanResources(project: MapProject) {
    const placements = await Promise.all(
        placedScanReferences(project).map(async ({reference, ...row}) => ({...row, revision: await hashResourceContent(reference)}))
    );
    const definitions = await Promise.all(
        (project.native?.blocks ?? [])
            .filter(block => block.type === 'ChainedPuzzle')
            .map(async (block, index) => ({
                id: block.id,
                revision: await hashResourceContent(stripNativeAuthorIds(block.fields)),
                name:
                    typeof block.fields.PublicAlarmName === 'string' && block.fields.PublicAlarmName.trim()
                        ? block.fields.PublicAlarmName
                        : typeof block.fields.name === 'string' && block.fields.name.trim()
                          ? block.fields.name
                          : t('mapPackageUi.authoredScanName', {n: index + 1}, 'en'),
                nameZh:
                    typeof block.fields.PublicAlarmName === 'string' && block.fields.PublicAlarmName.trim()
                        ? block.fields.PublicAlarmName
                        : typeof block.fields.name === 'string' && block.fields.name.trim()
                          ? block.fields.name
                          : t('mapPackageUi.authoredScanName', {n: index + 1}, 'zh')
            }))
    );
    return [...placements, ...definitions];
}

/** Enemy works of this level: the Enemy blocks the Enemy Workshop put into the project, named by the author. */
export async function authoredEnemyResources(project: MapProject) {
    return Promise.all(
        (project.native?.blocks ?? [])
            .filter(block => block.type === 'Enemy' && authoredEnemyBlock(project, block.id))
            .map(async block => {
                const name = typeof block.fields.name === 'string' && block.fields.name.trim() ? block.fields.name : block.id;
                return {id: block.id, revision: await hashResourceContent(stripNativeAuthorIds(block.fields)), name, nameZh: name};
            })
    );
}

/** One kind of enemy (`family:<model family>`): the model families `Tools/Models/catalog.json` declares, as the published
 *  `enemy-types.json` carries them. Export expands it into every enemy of that family the plan can meet (`enemyFamilyMembers`). */
export const enemyFamilyPrefix = 'family:';
/** A kind of enemy expands into several enemies, so only a field that holds a list can take one. The behavior command,
 *  the level check and the export all ask this, so a single-enemy field never reaches the export with a kind in it. */
export function enemyFamilyMisfit(value: JsonValue | undefined, many: boolean): string | null {
    if (many) return null;
    const id = typeof value === 'string' ? value : isRecord(value) && typeof value.id === 'string' ? value.id : null;
    return id?.startsWith(enemyFamilyPrefix) ? t('mapPackageUi.enemyFamilySingleField') : null;
}
export async function enemyFamilyResources() {
    const families = [...new Set(officialEnemyTypes().flatMap(type => (type.family ? [type.family] : [])))];
    return Promise.all(
        families.map(async family => {
            const members = familyEnemyTypes(family),
                label = enemyFamilyNames()[family];
            return {
                id: enemyFamilyPrefix + family,
                revision: await hashResourceContent({family}),
                name: label?.en ?? members[0]!.name,
                nameZh: label?.zh ?? members[0]!.name,
                aliases: members.map(type => type.name)
            };
        })
    );
}

/** Scan literals (vanilla ones too, which must pass through the same final native allocator) and authored enemy works. */
export function hasNativeScanResources(document: GraphDocument): boolean {
    const registry = graphDocumentRegistry(document);
    const needs = (kind: GraphResourceKind | undefined, value: JsonValue | undefined) =>
        value !== undefined && (kind === 'enemy' ? (Array.isArray(value) ? value : [value]).some(authoredEnemyLiteral) : !!kind && scanKinds.includes(kind));
    return document.graph.nodes.some(node => {
        const graph = registry.getCapability(node.capabilityId)?.graph;
        if (!graph) return false;
        const contract = resolveGraphContract(graph, node.parameters, node.promotions);
        return (
            contract.parameters.some(row => row.type === 'resource' && needs(row.resourceKind, node.parameters[row.id])) ||
            contract.inputs.some(row => row.type === 'resource' && needs(row.resourceKind, node.inputs?.[row.id]))
        );
    });
}

/** The card fields whose saved scan or enemy choice does not resolve the way the export will resolve it. Authoring keeps
 *  creation references intact and allocates no native id; the identity, scope, type and list-or-single checks are the
 *  export's own (`resolveNativeScanResource`), so the behavior panel and the level check see the refusal before export does. */
export function nativeResourceReferenceProblems(
    document: GraphDocument,
    sources: readonly MapObjectAddressSource[],
    levels?: readonly string[]
): {target: {node: string; parameter?: string; port?: {side: 'inputs'; id: string}}; message: string}[] {
    const rows: ReturnType<typeof nativeResourceReferenceProblems> = [];
    const check = (kind: GraphResourceKind | undefined, value: JsonValue | undefined, many: boolean, target: (typeof rows)[number]['target']) => {
        if (value === undefined || value === null || (kind !== 'enemy' && !(kind && scanKinds.includes(kind)))) return;
        try {
            for (const literal of Array.isArray(value) ? value : [value])
                resolveNativeScanResource(kind!, literal, sources, levels, undefined, 'authoring', many);
        } catch (error) {
            rows.push({target, message: errorMessage(error)});
        }
    };
    for (const {node, contract} of resolvedNodeContracts(document)) {
        for (const parameter of contract.parameters)
            if (parameter.type === 'resource') check(parameter.resourceKind, node.parameters[parameter.id], false, {node: node.id, parameter: parameter.id});
        for (const input of contract.inputs)
            if (input.type === 'resource')
                check(input.resourceKind, node.inputs?.[input.id], portCardinality(input) === 'many', {node: node.id, port: {side: 'inputs', id: input.id}});
    }
    return rows;
}

/** An authored enemy resource is the level's own Enemy block: same level scope and export allocation as a scan block. */
function resolveAuthoredEnemyResource(
    value: JsonValue,
    sources: readonly MapObjectAddressSource[],
    levels: readonly string[] | undefined,
    numberFor: ((type: string, id: number) => number) | undefined,
    phase: 'authoring' | 'export'
): JsonValue {
    if (!authoredEnemyLiteral(value)) return value;
    const id = typeof value === 'string' ? value : ((value as Record<string, JsonValue>).id as string);
    const as = (number: number | string): JsonValue =>
        typeof value === 'string' ? String(number) : {...(value as Record<string, JsonValue>), id: String(number)};
    if (id.startsWith(enemyFamilyPrefix)) {
        const family = id.slice(enemyFamilyPrefix.length),
            vanilla = familyEnemyTypes(family);
        if (!vanilla.length) throw Error(t('mapPackageUi.enemyFamilyUnknown'));
        if (phase === 'authoring') return value;
        // The kind's vanilla enemies, then the level's own works made from one of them, under the numbers this export gives them.
        const own = (levels?.length ? sources.filter(source => levels.includes(source.project.id)) : sources).flatMap(source =>
            (source.project.native?.blocks ?? [])
                .filter(block => block.type === 'Enemy' && officialEnemyType(block.sourceId)?.family === family)
                .map(block => exportedEnemyNumber(source, block.id, numberFor))
        );
        return [...new Set([...vanilla.map(type => Number(type.enemyId)), ...own])].map(as);
    }
    let matches = sources.filter(source => authoredEnemyBlock(source.project, id));
    // The same work can ship in several levels of one Rundown; a graph uses the copy in the level it runs in.
    const inLevels = levels?.length ? matches.filter(source => levels.includes(source.project.id)) : [];
    if (matches.length > 1 && inLevels.length) matches = inLevels;
    if (matches.length > 1) throw Error(t('mapPackageUi.authoredEnemyReferenceAmbiguous'));
    const match = matches[0];
    if (!match) throw Error(t('mapPackageUi.authoredEnemyReferenceMissing'));
    if (levels?.some(level => level !== match.project.id)) throw Error(t('mapPackageUi.authoredEnemyReferenceOtherLevel'));
    if (phase === 'authoring') return value;
    return as(exportedEnemyNumber(match, id, numberFor));
}
/** The game number an authored Enemy block of this level gets in this export. */
function exportedEnemyNumber(source: MapObjectAddressSource, id: string, numberFor: ((type: string, id: number) => number) | undefined): number {
    const binding = source.bindings.blocks[id];
    if (binding?.type !== 'Enemy') throw Error(t('mapPackageUi.authoredEnemyReferenceUnresolved'));
    let nativeId = binding.id;
    if (source.exportedIds) {
        const exported = source.exportedIds.get('Enemy:' + nativeId);
        if (exported === undefined) throw Error(t('mapPackageUi.authoredEnemyReferenceUnresolved'));
        nativeId = exported;
    }
    const resolved = numberFor ? numberFor('Enemy', nativeId) : nativeId;
    if (!Number.isSafeInteger(resolved) || resolved <= 0 || resolved > 0xffffffff) throw Error(t('mapPackageUi.authoredEnemyReferenceUnresolved'));
    return resolved;
}

/** Authoring checks the same identity, scope and target type without pretending it has an export allocation.
 * Export is the default and always requires the real native binding for an authored block. */
export function resolveNativeScanResource(
    kind: GraphResourceKind,
    value: JsonValue,
    sources: readonly MapObjectAddressSource[],
    levels?: readonly string[],
    numberFor?: (type: string, id: number) => number,
    phase: 'authoring' | 'export' = 'export',
    many = false
): JsonValue {
    if (kind === 'enemy') {
        const misfit = enemyFamilyMisfit(value, many);
        if (misfit) throw Error(misfit);
        return resolveAuthoredEnemyResource(value, sources, levels, numberFor, phase);
    }
    if (!scanKinds.includes(kind)) return value;
    const id = typeof value === 'string' ? value : isRecord(value) && typeof value.id === 'string' ? value.id : null;
    if (id === null) return value;
    let nativeId: number;
    if (/^[1-9][0-9]*$/.test(id)) nativeId = Number(id);
    else {
        const matches = sources.flatMap(source => [
            ...(source.project.native?.blocks ?? [])
                .filter(block => block.id === id)
                .map(block => ({source, reference: {$ref: 'block', id: block.id} as JsonValue, definition: true, type: block.type})),
            ...placedScanReferences(source.project)
                .filter(row => row.id === id)
                .map(row => ({source, reference: row.reference, definition: false, type: 'ChainedPuzzle'}))
        ]);
        if (matches.length > 1) throw Error(t('mapPackageUi.authoredScanReferenceAmbiguous'));
        const match = matches[0];
        if (!match) throw Error(t('mapPackageUi.authoredScanReferenceMissing'));
        if (levels?.some(level => level !== match.source.project.id)) throw Error(t('mapPackageUi.authoredScanReferenceOtherLevel'));
        if (match.type !== 'ChainedPuzzle') throw Error(t('mapPackageUi.authoredScanReferenceUnresolved'));
        if (typeof match.reference === 'number') nativeId = match.reference;
        else {
            if (!isRecord(match.reference) || match.reference.$ref !== 'block' || typeof match.reference.id !== 'string')
                throw Error(t('mapPackageUi.authoredScanReferenceUnresolved'));
            const targets = match.definition ? match.source.scanTargets?.get(match.reference.id) : undefined;
            if (targets && targets.length !== 1) throw Error(t('mapPackageUi.authoredScanReferenceAmbiguous'));
            const targetId = targets ? targets[0] : match.reference.id,
                binding = match.source.bindings.blocks[targetId];
            const targetsInProject = match.source.project.native?.blocks.filter(block => block.id === targetId) ?? [];
            if (targetsInProject.length > 1) throw Error(t('mapPackageUi.authoredScanReferenceAmbiguous'));
            if (targetsInProject[0]?.type !== 'ChainedPuzzle') throw Error(t('mapPackageUi.authoredScanReferenceUnresolved'));
            if (phase === 'authoring') return value;
            if (binding?.type !== 'ChainedPuzzle') throw Error(t('mapPackageUi.authoredScanReferenceUnresolved'));
            nativeId = binding.id;
        }
        if (match.source.exportedIds) {
            const exported = match.source.exportedIds.get('ChainedPuzzle:' + nativeId);
            if (exported !== undefined) nativeId = exported;
            else if (typeof match.reference !== 'number') throw Error(t('mapPackageUi.authoredScanReferenceUnresolved'));
        }
    }
    const resolved = numberFor ? numberFor('ChainedPuzzle', nativeId) : nativeId;
    if (!Number.isSafeInteger(resolved) || resolved <= 0 || resolved > 0xffffffff) throw Error(t('mapPackageUi.authoredScanReferenceUnresolved'));
    return phase === 'authoring' ? value : typeof value === 'string' ? String(resolved) : {...(value as Record<string, JsonValue>), id: String(resolved)};
}
