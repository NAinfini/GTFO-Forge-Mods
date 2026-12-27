import {generationPlanRefusal} from './map-generation-compile.ts';
import {generationRefusalIssue, type MapGenerationIssue} from './map-generation-checks.ts';
import {
    GenerationRefusal,
    generationSha256,
    readMapGenerationPlan,
    writeMapGenerationPlan,
    mapGenerationPath,
    type MapGenerationPlan,
    type GenerationBlockRef
} from './map-generation-plan.ts';
import type {CompiledMapGeneration} from './map-generation-compile.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import {jsonFileText as json} from '../json.ts';
const encode = (value: string) => new TextEncoder().encode(value);
const text = (value: Uint8Array) => new TextDecoder().decode(value);
interface NativeSnapshot {
    blocks: {kind: string; id: number; data: NativeBlock}[];
}

/** Trusted package numbering rewrites block references, never seeds/counts/positions. The canonical writer alone writes the plan. */
export async function remapGenerationBundle(
    bundle: CompiledMapGeneration,
    context: {
        packageId: string;
        version: string;
        numberFor: (kind: string, id: number) => number;
        referenceFor: (reference: string) => string;
        rewriteNative?: (value: NativeBlock, kind: string) => NativeBlock;
    }
): Promise<CompiledMapGeneration> {
    const plan = structuredClone(bundle.plan),
        files: Record<string, string> = {};
    plan.package = {id: context.packageId, version: context.version};
    try {
        for (const input of plan.nativeInputs) {
            const captured = bundle.files[input.path];
            if (captured === undefined) throw new GenerationRefusal('gen-reference-missing', input.path);
            const original = encode(captured);
            if (original.length !== input.byteLength || (await generationSha256(original)) !== input.sha256)
                throw new GenerationRefusal('gen-pin-mismatch', input.path);
            const snapshot = JSON.parse(captured) as NativeSnapshot;
            for (const row of snapshot.blocks) {
                row.data = context.rewriteNative?.(row.data, row.kind) ?? row.data;
                row.id = context.numberFor(row.kind, row.id);
                row.data.persistentID = row.id;
            }
            for (const row of input.blocks) row.id = context.numberFor(row.kind, row.id);
            const value = json(snapshot);
            files[input.path] = value;
            input.ownerPackage = context.packageId;
            input.byteLength = encode(value).length;
            input.sha256 = await generationSha256(encode(value));
        }
        for (const dimension of plan.dimensions) dimension.levelGenConfig.owner.id = context.numberFor('ComplexResourceSet', dimension.levelGenConfig.owner.id);
        for (const level of plan.levels) level.reference = context.referenceFor(level.reference);
        return {plan: readMapGenerationPlan(writeMapGenerationPlan(plan)), files};
    } catch (error) {
        throw generationPlanRefusal(error, plan);
    }
}

export async function remapGenerationForExport(
    project: MapProject,
    bundle: CompiledMapGeneration,
    context: Parameters<typeof remapGenerationBundle>[1],
    language?: string
) {
    try {
        return {generation: await remapGenerationBundle(bundle, context), issues: [] as {projectId: string; issue: MapGenerationIssue}[]};
    } catch (error) {
        if (!(error instanceof GenerationRefusal)) throw error;
        return {generation: null, issues: [{projectId: project.id, issue: generationRefusalIssue(error, project, bundle.plan, language)}]};
    }
}

/** Combine authored levels after native numbering. Native snapshots and resource locators are deduplicated by their actual identities. */
async function mergeGenerationBundles(
    bundles: readonly CompiledMapGeneration[],
    source: {id: string; revision: string}
): Promise<CompiledMapGeneration | null> {
    if (!bundles.length) return null;
    if (bundles.length === 1) {
        const plan = structuredClone(bundles[0].plan);
        plan.source = source;
        for (const author of plan.authorMap) author.work = source;
        return {plan: readMapGenerationPlan(writeMapGenerationPlan(plan)), files: {...bundles[0].files}};
    }
    const plan = structuredClone(bundles[0].plan);
    for (const key of [
        'nativeInputs',
        'resources',
        'levels',
        'dimensions',
        'zones',
        'rooms',
        'connections',
        'unpairedExits',
        'areaRules',
        'sequences',
        'operations',
        'authorMap'
    ] as const)
        plan[key] = [];
    delete plan.links;
    plan.source = source;
    const snapshots: NativeSnapshot = {blocks: []},
        inputPath = `forge/generation-inputs/${source.revision}.forge`;
    const input: MapGenerationPlan['nativeInputs'][number] = {
        index: 0,
        id: source.id + '/native',
        path: inputPath,
        byteLength: 0,
        sha256: '0'.repeat(64),
        ownerPackage: plan.package.id,
        blocks: []
    };
    const resourceIds = new Map<string, number>(),
        resourceNames = new Set<string>();
    for (const bundle of bundles) {
        const old = bundle.plan,
            offset = {
                levels: plan.levels.length,
                dimensions: plan.dimensions.length,
                zones: plan.zones.length,
                rooms: plan.rooms.length,
                connections: plan.connections.length,
                unpairedExits: plan.unpairedExits.length,
                areaRules: plan.areaRules.length,
                sequences: plan.sequences.length,
                operations: plan.operations.length,
                authorMap: plan.authorMap.length
            };
        const blockMap = new Map<string, number>();
        for (const file of old.nativeInputs) {
            const capture = JSON.parse(bundle.files[file.path]) as NativeSnapshot;
            for (const item of file.blocks) {
                const value = capture.blocks.find(row => row.kind === item.kind && row.id === item.id);
                if (!value) throw new GenerationRefusal('gen-reference-missing', file.path);
                let index = input.blocks.findIndex(row => row.kind === item.kind && row.id === item.id);
                if (index < 0) {
                    index = input.blocks.length;
                    input.blocks.push({...item, index});
                    snapshots.blocks.push(structuredClone(value));
                } else if (JSON.stringify(snapshots.blocks[index]) !== JSON.stringify(value)) throw new GenerationRefusal('gen-plan-conflict', file.path);
                blockMap.set(file.index + ':' + item.index, index);
            }
        }
        const block = (ref: GenerationBlockRef): GenerationBlockRef => ({input: 0, block: blockMap.get(ref.input + ':' + ref.block)!});
        const id = (value: string) => value,
            internal = (value: string) => (old.levels[0]?.id ?? old.source.id) + '/' + value;
        const resources = new Map<number, number>();
        for (const original of old.resources) {
            const set = old.nativeInputs[original.complexResourceSet.input].blocks[original.complexResourceSet.block].id,
                key = JSON.stringify([set, original.subComplex, original.shard, original.prefabPath]);
            let index = resourceIds.get(key);
            if (index === undefined) {
                index = plan.resources.length;
                resourceIds.set(key, index);
                let resourceId = original.id;
                if (resourceNames.has(resourceId)) resourceId = original.id + '@resource-set:' + set;
                if (resourceNames.has(resourceId)) throw new GenerationRefusal('gen-plan-conflict', original.prefabPath);
                resourceNames.add(resourceId);
                plan.resources.push({...structuredClone(original), index, id: resourceId, complexResourceSet: block(original.complexResourceSet)});
            } else if (plan.resources[index].revision !== original.revision) throw new GenerationRefusal('gen-plan-conflict', original.prefabPath);
            resources.set(original.index, index);
        }
        // Instance identities are already authored and used by behavior/object locators.
        // Merging a Rundown changes table offsets, never those identities.
        for (const l of old.levels)
            plan.levels.push({
                ...l,
                index: l.index + offset.levels,
                nativeInputs: {start: 0, count: input.blocks.length ? 1 : 0},
                dimensions: {start: l.dimensions.start + offset.dimensions, count: l.dimensions.count},
                zones: {start: l.zones.start + offset.zones, count: l.zones.count},
                rooms: {start: l.rooms.start + offset.rooms, count: l.rooms.count},
                connections: {start: l.connections.start + offset.connections, count: l.connections.count},
                operations: {start: l.operations.start + offset.operations, count: l.operations.count}
            });
        for (const d of old.dimensions)
            plan.dimensions.push({
                ...d,
                index: d.index + offset.dimensions,
                id: id(d.id),
                level: d.level + offset.levels,
                dimensionBlock: d.dimensionBlock && block(d.dimensionBlock),
                resourceSet: block(d.resourceSet),
                levelGenConfig: {...d.levelGenConfig, input: 0},
                rootRoom: d.rootRoom + offset.rooms,
                extraResources: d.extraResources.map(i => resources.get(i)!),
                zones: {start: d.zones.start + offset.zones, count: d.zones.count}
            });
        for (const z of old.zones)
            plan.zones.push({
                ...z,
                index: z.index + offset.zones,
                id: id(z.id),
                dimension: z.dimension + offset.dimensions,
                layout: block(z.layout),
                rootRoom: z.rootRoom + offset.rooms,
                rooms: {start: z.rooms.start + offset.rooms, count: z.rooms.count},
                connections: {start: z.connections.start + offset.connections, count: z.connections.count},
                areaRules: {start: z.areaRules.start + offset.areaRules, count: z.areaRules.count},
                source: z.source ? {...z.source, room: z.source.room + offset.rooms} : null,
                stop: structuredClone(z.stop)
            });
        for (const r of old.rooms)
            plan.rooms.push({
                ...r,
                index: r.index + offset.rooms,
                id: id(r.id),
                zone: r.zone + offset.zones,
                resource: resources.get(r.resource)!,
                parentConnection: r.parentConnection === null ? null : r.parentConnection + offset.connections,
                rotation: r.rotation.mode === 'relative' ? {...r.rotation, sourceRoom: r.rotation.sourceRoom + offset.rooms} : r.rotation,
                areaRules: {start: r.areaRules.start + offset.areaRules, count: r.areaRules.count}
            });
        for (const c of old.connections)
            plan.connections.push({
                ...c,
                index: c.index + offset.connections,
                id: id(c.id),
                fromRoom: c.fromRoom + offset.rooms,
                toRoom: c.toRoom + offset.rooms,
                resource: c.resource === null ? null : resources.get(c.resource)!,
                directions: c.directions && {
                    forward: c.directions.forward === null ? null : resources.get(c.directions.forward)!,
                    right: c.directions.right === null ? null : resources.get(c.directions.right)!,
                    backward: c.directions.backward === null ? null : resources.get(c.directions.backward)!,
                    left: c.directions.left === null ? null : resources.get(c.directions.left)!
                }
            });
        for (const u of old.unpairedExits)
            plan.unpairedExits.push({
                ...u,
                index: u.index + offset.unpairedExits,
                id: id(u.id),
                room: u.room + offset.rooms,
                resource: u.resource === null ? null : resources.get(u.resource)!
            });
        for (const l of old.links ?? [])
            (plan.links ??= []).push({
                ...l,
                index: plan.links.length,
                fromRoom: l.fromRoom + offset.rooms,
                toRoom: l.toRoom + offset.rooms,
                resource: l.resource === null ? null : resources.get(l.resource)!
            });
        for (const a of old.areaRules) plan.areaRules.push({...a, index: a.index + offset.areaRules, id: id(a.id), room: a.room + offset.rooms});
        for (const s of old.sequences) {
            const shared = {index: s.index + offset.sequences, id: id(s.id), zone: s.zone + offset.zones};
            if (s.kind === 'room')
                plan.sequences.push({
                    ...s,
                    ...shared,
                    elements: s.elements.map(element => ({...structuredClone(element), resource: resources.get(element.resource)!}))
                });
            else plan.sequences.push({...s, ...shared, elements: s.kind === 'height' ? s.elements : s.elements.map(i => resources.get(i)!)});
        }
        for (const o of old.operations)
            plan.operations.push({
                ...o,
                index: o.index + offset.operations,
                id: internal(o.id),
                input: o.table === 'resources' ? resources.get(o.input)! : o.input + offset[o.table],
                ordinal: o.ordinal + offset.operations,
                author: o.author + offset.authorMap,
                prerequisites: {start: o.prerequisites.start + offset.operations, count: o.prerequisites.count}
            });
        for (const a of old.authorMap)
            plan.authorMap.push({
                ...a,
                index: a.index + offset.authorMap,
                id: internal(a.id),
                work: source,
                dimensionId: a.dimensionId && id(a.dimensionId),
                zoneId: a.zoneId && id(a.zoneId),
                roomId: a.roomId && id(a.roomId),
                connectionId: a.connectionId && id(a.connectionId)
            });
    }
    const files: Record<string, string> = {};
    if (input.blocks.length) {
        const value = json(snapshots);
        input.byteLength = encode(value).length;
        input.sha256 = await generationSha256(encode(value));
        plan.nativeInputs = [input];
        files[inputPath] = value;
    }
    // No stage reordering workaround: the format reader is authoritative, including multi-level stage refusals.
    try {
        return {plan: readMapGenerationPlan(writeMapGenerationPlan(plan)), files};
    } catch (error) {
        throw generationPlanRefusal(error, plan);
    }
}
export function generationExportFiles(bundle: CompiledMapGeneration, folder: string): Record<string, string> {
    const files: Record<string, string> = {};
    for (const [path, value] of Object.entries(bundle.files)) files[folder + '/' + path] = value;
    files[folder + '/' + mapGenerationPath] = text(writeMapGenerationPlan(bundle.plan));
    return files;
}

/** A format refusal becomes an author check item for every merged level. */
export async function mergeGenerationForExport(
    entries: readonly {project: MapProject; bundle: CompiledMapGeneration}[],
    source: {id: string; revision: string},
    language?: string
) {
    try {
        return {
            generation: await mergeGenerationBundles(
                entries.map(entry => entry.bundle),
                source
            ),
            issues: [] as {projectId: string; issue: MapGenerationIssue}[]
        };
    } catch (error) {
        if (!(error instanceof GenerationRefusal)) throw error;
        return {
            generation: null,
            issues: entries.map(entry => ({projectId: entry.project.id, issue: generationRefusalIssue(error, entry.project, undefined, language)}))
        };
    }
}
