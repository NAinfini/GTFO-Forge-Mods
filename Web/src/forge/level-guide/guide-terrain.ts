/** 实机地形与机位合同。坐标保持 Unity 世界坐标（米，Y 向上），四元数为 XYZW；
 *  只有渲染适配层做坐标系转换。这里没有从 2D 示意布局推算位置的路径。 */
import {z} from 'zod';
import {guideUplinkBindings} from './guide-uplink.ts';
import {guideObservedItemId} from './guide-observations.ts';
import {guideSourcePrefab, guideSourceInstances, normalizeGuideSourcePrefab} from './guide-source-prefab.ts';
import {guideDoorSnapshot} from './guide-door-snapshot.ts';
import {guideSourceCoverage} from './guide-coverage.ts';
import {jsonEqual} from '../json.ts';

const guideVector = z.tuple([z.number(), z.number(), z.number()]).describe('Unity 世界坐标 [x,y,z]，米，Y 向上；不得从区域示意图推算');
const guideRotation = z.tuple([z.number(), z.number(), z.number(), z.number()]).describe('Unity 世界朝向，单位四元数 [x,y,z,w]');
const id = z.string().trim().min(1);
const zoneId = z.string().regex(/^zone\/(?:\d+\/[0-2]\/\d+|22\/[0-2]\/\d+\/arena\/\d+)\/zone$/);
const transform = {position: guideVector, rotation: guideRotation, scale: guideVector};
const guideTerrainZone = z.strictObject({
    id: zoneId,
    dimension: z.int().nonnegative(),
    layer: z.int().min(0).max(2),
    localIndex: z.int().nonnegative(),
    arenaInstance: z.int().nonnegative().nullable(),
    center: guideVector
});
const guideTerrainPiece = z.strictObject({
    id,
    zoneId,
    dimension: z.int().nonnegative(),
    areaUid: z.int(),
    prefab: id,
    sourcePrefab: guideSourcePrefab.optional(),
    ...transform
});
const guideTerrainDoor = z.strictObject({
    id,
    kind: id,
    doorType: id,
    prefab: id,
    sourcePrefab: guideSourcePrefab.optional(),
    bloodDoor: z.boolean().nullable(),
    zoneIds: z.tuple([zoneId.nullable(), zoneId.nullable()]),
    ...transform,
    facing: guideVector
});
const guideTerrainObject = z.strictObject({
    id,
    kind: id,
    zoneId: zoneId.nullable(),
    ...transform,
    prefab: z.string().optional(),
    sourcePrefab: guideSourcePrefab.optional()
});
const guideTerrainPoint = z.strictObject({
    id,
    kind: id,
    zoneId: zoneId.nullable(),
    position: guideVector,
    rotation: guideRotation,
    function: z.string().nullable(),
    captureStage: z.enum(['areaMarkerCreation', 'objectiveSelectionPrefix', 'factoryDoneRemaining', 'factoryDone', 'elevatorLanded'])
});

/** 俯视平面上的点列 [x0,z0,x1,z1,…]（Unity 世界坐标，米）。 */
const planLine = (min: number) =>
    z
        .array(z.number())
        .min(min)
        .refine(values => values.length % 2 === 0, '平面点列必须成对');
/** 区域的真实楼层占地：原版地形块里各 LG_Area 的网格在俯视平面上的投影（1 米栅格），按导出对象的所属区域归区。
 *  rings 为外轮廓与内洞（奇偶填充）；interior 是占地内最大的轴向矩形 [minX,minZ,maxX,maxZ]，图上的标注与队员站位只放在这里面。 */
const terrainFootprint = z.strictObject({rings: z.array(planLine(6)).min(1), interior: z.tuple([z.number(), z.number(), z.number(), z.number()])});
/** footprint 为 null 是合法状态：这个区域没有可发布的占地（地形块没有模板，或导出位置不足以归区），coverage 记 terrain-footprint / terrain-template。
 *  攻略用到的区域也可能为 null；消费者不得补画轮廓，只能用 center（游戏给出的区域中心）等真实位置标出占位，或只在列表里列出。 */
const publicTerrainZone = guideTerrainZone.extend({footprint: terrainFootprint.nullable()});
/** 进区门：guideDoor 是攻略里同一扇门的地址；path 从父区域 interior 中心沿真实楼层经过门走到子区域 interior 中心（门是其中一个顶点）。
 *  guideDoor 为 null 是合法状态：这扇门没有可证明的地形路线（任一侧缺占地，或沿真实楼层走不通），coverage 记 terrain-path；
 *  门本身的位置、朝向与两侧区域（zoneIds）仍是实机值。消费者在这扇门处断开路线，不得用直线或区域中心连线代替。 */
const publicTerrainDoor = guideTerrainDoor.extend({
    snapshot: guideDoorSnapshot.optional(),
    guideDoor: z.strictObject({address: id, path: planLine(6)}).nullable()
});
/** 没有归到任何区域的地形块部分（无导出对象落在其中）：只作为结构底图。 */
const terrainStructure = z.strictObject({dimension: z.int().nonnegative(), rings: z.array(planLine(6))});
const terrainBounds = z.strictObject({dimension: z.int().nonnegative(), min: z.tuple([z.number(), z.number()]), max: z.tuple([z.number(), z.number()])});
/** 只保留门钥匙外键所需的本代身份；完整箱柜、物品观察留在本机原件中。 */
const guideDoorKeyEvidence = z.strictObject({
    gameRevision: z.int().positive(),
    gameBuild: id,
    generationId: id,
    sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
    seed: z.int().nonnegative(),
    capturedAtUtc: z.string().datetime({offset: true}),
    items: z.array(z.strictObject({id, nativePath: id, zoneId: zoneId.nullable()}))
});

type SourceLinked = {sourcePrefab?: z.infer<typeof guideSourcePrefab> | undefined};
/** 公开地形引用到的来源实例：公开对象本身、公开对象与地形块和门的直接装配根、门电源指向的发电机。
 *  公开地形的 sourceInstances 只带这些；整代的装饰物件留在本机原件里，不发布。 */
export function guideSourceReferences(terrain: {
    pieces: readonly SourceLinked[];
    doors: readonly (SourceLinked & {snapshot?: z.infer<typeof guideDoorSnapshot> | undefined})[];
    objects: readonly {id: string}[];
    sourceInstances?: {objects: readonly ({id: string} & SourceLinked)[]} | undefined;
}): Set<string> {
    const ids = new Set(terrain.objects.map(row => row.id));
    for (const door of terrain.doors) {
        const power = door.snapshot?.powerRequirement;
        if (power?.status === 'observed' && power.value?.terrainObjectId) ids.add(power.value.terrainObjectId);
    }
    const instances = new Map((terrain.sourceInstances?.objects ?? []).map(row => [row.id, row]));
    for (const row of [...terrain.pieces, ...terrain.doors, ...[...ids].flatMap(value => instances.get(value) ?? [])]) {
        const root = row.sourcePrefab?.rootId;
        if (root) ids.add(root);
    }
    return ids;
}

const identity = {format: z.literal('gtfo-forge-guide-terrain'), gameRevision: z.int().positive(), level: id};
const publicCoverage = z.strictObject({status: z.enum(['complete', 'partial']), missing: z.array(z.strictObject({kind: id, count: z.int().positive()}))});
/** 本代实际任务位置。候选功能标记、模型和同类设施均不能作为任务身份依据。 */
export const guideTaskLocations = z
    .strictObject({
        schemaVersion: z.literal('1.0.0'),
        sourceSha256: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .nullable(),
        locations: z.array(
            z.strictObject({
                target: id,
                itemKeys: z.array(id).min(1),
                kind: z.enum(['hsu', 'hsuActivator', 'reactor', 'terminal', 'generator', 'generatorCluster', 'keycard', 'power-cell', 'objective-item']),
                basis: z.enum(['warden-objective', 'gather-item', 'terminal-role', 'door-key']),
                nativePath: id,
                terrainObjectId: id.nullable(),
                zoneId,
                roomId: id.nullable(),
                position: guideVector,
                rotation: guideRotation.nullable()
            })
        ),
        missing: z.array(z.strictObject({itemKey: id, target: id, reason: id}))
    })
    .superRefine((value, ctx) => {
        const seen = new Set<string>();
        value.locations.forEach((entry, index) => {
            const key = JSON.stringify([entry.target, entry.nativePath]);
            if (seen.has(key)) ctx.addIssue({code: 'custom', path: ['locations', index], message: '任务位置原生身份重复'});
            seen.add(key);
            if (value.sourceSha256 === null) ctx.addIssue({code: 'custom', path: ['sourceSha256'], message: '任务位置必须保留落地原件哈希'});
            if (new Set(entry.itemKeys).size !== entry.itemKeys.length)
                ctx.addIssue({code: 'custom', path: ['locations', index, 'itemKeys'], message: '任务物品组引用重复'});
        });
    });
export type GuideTaskLocations = z.infer<typeof guideTaskLocations>;
export const publicGuideTerrain = z
    .discriminatedUnion('status', [
        z.strictObject({...identity, status: z.literal('missing'), coverage: publicCoverage.optional(), sourceCoverage: guideSourceCoverage.optional()}),
        z.strictObject({
            ...identity,
            status: z.literal('ready'),
            gameBuild: id,
            generationId: id,
            bounds: z.array(terrainBounds).min(1),
            structure: z.array(terrainStructure),
            zones: z.array(publicTerrainZone),
            pieces: z.array(guideTerrainPiece),
            doors: z.array(publicTerrainDoor),
            objects: z.array(guideTerrainObject.extend({guideRole: z.enum(['facility', 'candidate', 'task']).optional()})),
            points: z.array(guideTerrainPoint),
            /** 同一次生成落地原件的直接终端引用；不代表跨局固定对象，也不补写地形对象编号。 */
            uplinkBindings: guideUplinkBindings.optional(),
            /** 本代门钥匙身份校验，不公开完整箱柜库存。 */
            keyEvidence: guideDoorKeyEvidence.optional(),
            /** 原始地形组装阶段尚无此投影；发布器在任务裁剪时必须生成，缺位置时显式列 missing。 */
            taskLocations: guideTaskLocations.optional(),
            /** 已核对原件的本代实例来源清单；固定对象是其合格子集，装饰实例不被提升为跨局固定。 */
            sourceInstances: guideSourceInstances.optional(),
            /** Exact provenance gaps; these do not describe missing geometry or labels. */
            sourceCoverage: guideSourceCoverage.optional(),
            /** partial：ready 地形里有局部缺口（missing 逐类计数，例如 terrain-path、terrain-footprint、terrain-template）；可用部分照常使用。 */
            coverage: publicCoverage
        })
    ])
    .superRefine((terrain, ctx) => {
        if (terrain.status !== 'ready') return;
        if (terrain.taskLocations) {
            const tasks = terrain.taskLocations;
            tasks.locations.forEach((entry, index) => {
                if (terrain.zones.filter(zone => zone.id === entry.zoneId).length !== 1)
                    ctx.addIssue({code: 'custom', path: ['taskLocations', 'locations', index, 'zoneId'], message: '任务位置必须唯一属于本代区域'});
            });
            if (terrain.keyEvidence && tasks.sourceSha256 !== null && tasks.sourceSha256 !== terrain.keyEvidence.sourceSha256)
                ctx.addIssue({code: 'custom', path: ['taskLocations', 'sourceSha256'], message: '任务位置与本代物品观察的落地原件不一致'});
            terrain.objects.forEach((object, index) => {
                if (object.guideRole !== 'task' || !['hsu', 'hsuActivator', 'reactor', 'terminal', 'generator', 'generatorCluster'].includes(object.kind))
                    return;
                if (
                    !tasks.locations.some(
                        entry =>
                            entry.terrainObjectId === object.id &&
                            entry.kind === object.kind &&
                            entry.zoneId === object.zoneId &&
                            entry.position.every((value, axis) => Math.abs(value - object.position[axis]!) <= 0.006)
                    )
                )
                    ctx.addIssue({code: 'custom', path: ['objects', index, 'guideRole'], message: '任务设备必须有本代原生任务引用，不能由模型或数量推断'});
            });
        }
        if (terrain.sourceInstances) {
            const source = terrain.sourceInstances;
            for (const key of ['gameRevision', 'gameBuild', 'generationId'] as const)
                if (source[key] !== terrain[key])
                    ctx.addIssue({code: 'custom', path: ['sourceInstances', key], message: '实例来源与当前地形生成或游戏版本不一致'});
            if (terrain.keyEvidence)
                for (const key of ['seed', 'capturedAtUtc'] as const)
                    if (source[key] !== terrain.keyEvidence[key])
                        ctx.addIssue({code: 'custom', path: ['sourceInstances', key], message: '同代原件与落地观察的采集身份不一致'});
            const zones = new Map<string, number>();
            for (const zone of terrain.zones) zones.set(zone.id, (zones.get(zone.id) ?? 0) + 1);
            const objects = new Map(source.objects.map(row => [row.id, row]));
            const referenced = guideSourceReferences(terrain);
            source.objects.forEach((row, index) => {
                if (row.zoneId !== null && zones.get(row.zoneId) !== 1)
                    ctx.addIssue({code: 'custom', path: ['sourceInstances', 'objects', index, 'zoneId'], message: '来源实例区域必须唯一指向本代区域'});
                if (!referenced.has(row.id))
                    ctx.addIssue({
                        code: 'custom',
                        path: ['sourceInstances', 'objects', index, 'id'],
                        message: '公开地形只带被公开对象、装配根或门电源引用的来源实例'
                    });
            });
            const round = (value: number, step: number) => Number((Math.round(value / step) * step).toFixed(Math.max(0, -Math.floor(Math.log10(step))))) + 0;
            terrain.objects.forEach((row, index) => {
                const original = objects.get(row.id);
                if (!original) {
                    ctx.addIssue({code: 'custom', path: ['objects', index, 'id'], message: '公开对象必须来自同代原件实例清单'});
                    return;
                }
                for (const key of ['kind', 'zoneId', 'prefab'] as const)
                    if (row[key] !== original[key]) ctx.addIssue({code: 'custom', path: ['objects', index, key], message: '公开对象身份与同代原件实例不一致'});
                if (!jsonEqual(normalizeGuideSourcePrefab(row.sourcePrefab), normalizeGuideSourcePrefab(original.sourcePrefab)))
                    ctx.addIssue({code: 'custom', path: ['objects', index, 'sourcePrefab'], message: '公开对象来源与同代原件实例不一致'});
                for (const [key, step] of [
                    ['position', 0.01],
                    ['rotation', 1e-5],
                    ['scale', 1e-4]
                ] as const)
                    if (!row[key].every((value, i) => value === original[key][i] || value === round(original[key][i]!, step)))
                        ctx.addIssue({code: 'custom', path: ['objects', index, key], message: '公开对象位姿与同代原件实例不一致'});
            });
        }
        const roots = new Map<string, Array<{sourcePrefab?: z.infer<typeof guideSourcePrefab>}>>();
        for (const row of [...terrain.pieces, ...terrain.doors, ...(terrain.sourceInstances?.objects ?? terrain.objects)]) {
            const matches = roots.get(row.id) ?? [];
            matches.push(row);
            roots.set(row.id, matches);
        }
        for (const [family, values] of [
            ['pieces', terrain.pieces],
            ['doors', terrain.doors],
            ['objects', terrain.sourceInstances?.objects ?? terrain.objects]
        ] as const)
            values.forEach((row, index) => {
                const evidence = row.sourcePrefab;
                if (evidence?.rootId == null) return;
                const sourcePath =
                    family === 'objects' && terrain.sourceInstances ? ['sourceInstances', 'objects', index, 'sourcePrefab'] : [family, index, 'sourcePrefab'];
                const matches = roots.get(evidence.rootId),
                    root = matches?.[0];
                if (matches?.length !== 1) ctx.addIssue({code: 'custom', path: [...sourcePath, 'rootId'], message: '来源装配根必须唯一指向本代实例'});
                else if (
                    root?.sourcePrefab?.relation !== 'direct' ||
                    root.sourcePrefab.rootId !== evidence.rootId ||
                    root.sourcePrefab.relativePath !== '' ||
                    (evidence.relation === 'descendant' && evidence.rootId === row.id)
                )
                    ctx.addIssue({code: 'custom', path: [...sourcePath, 'rootId'], message: '来源必须指向本代直接装配根，不能递归或自指后代'});
                else if (evidence.status === 'observed' && (root?.sourcePrefab?.status !== 'observed' || root.sourcePrefab.prefab !== evidence.prefab))
                    ctx.addIssue({code: 'custom', path: sourcePath, message: '实例选中来源必须与直接装配根证据一致'});
            });
        const doorIds = new Set<string>(),
            doorPaths = new Set<string>();
        terrain.doors.forEach((door, index) => {
            if (doorIds.has(door.id)) ctx.addIssue({code: 'custom', path: ['doors', index, 'id'], message: '公开门编号重复'});
            doorIds.add(door.id);
            const value = door.snapshot;
            if (!value) return;
            const issue = (field: string, message: string) => ctx.addIssue({code: 'custom', path: ['doors', index, 'snapshot', field], message});
            if (value.terrainDoorId !== door.id) issue('terrainDoorId', '快照必须引用此最终地形门');
            for (const key of ['gameRevision', 'gameBuild', 'generationId'] as const) if (value[key] !== terrain[key]) issue(key, '门快照不属于当前地形生成');
            if (value.nativePath !== null) {
                if (doorPaths.has(value.nativePath)) issue('nativePath', '同一个原生门不能绑定多个地形门');
                doorPaths.add(value.nativePath);
            }
            for (const source of [terrain.keyEvidence, terrain.sourceInstances])
                if (source) for (const key of ['seed', 'capturedAtUtc'] as const) if (value[key] !== source[key]) issue(key, '本代门快照与来源采集身份不一致');
            if (terrain.keyEvidence && value.sourceSha256 !== null && value.sourceSha256 !== terrain.keyEvidence.sourceSha256)
                issue('sourceSha256', '门与物品观察来源哈希不一致');
            const required = value.requiredKey;
            if (required.status === 'observed' && required.value !== null) {
                const key = required.value;
                if (key.zoneId !== null && terrain.zones.filter(zone => zone.id === key.zoneId).length !== 1)
                    issue('requiredKey', '门钥匙区域必须唯一指向本代区域');
                if (key.itemId !== null) {
                    const matches = terrain.keyEvidence?.items.filter(item => item.id === key.itemId) ?? [],
                        item = matches[0];
                    if (
                        matches.length !== 1 ||
                        key.itemNativePath === null ||
                        key.itemId !== guideObservedItemId(terrain.generationId, key.itemNativePath) ||
                        item?.nativePath !== key.itemNativePath
                    )
                        issue('requiredKey', '门钥匙必须精确引用本代已观察物品');
                    // The requirement's GateKeyItem metadata is not the captured pickup's type or current position.
                }
            }
            const power = value.powerRequirement;
            if (power.status === 'observed' && power.value?.terrainObjectId !== null && power.value?.terrainObjectId !== undefined) {
                const matches = (terrain.sourceInstances?.objects ?? terrain.objects).filter(object => object.id === power.value!.terrainObjectId);
                if (matches.length !== 1 || matches[0]!.kind !== 'generator') issue('powerRequirement', '门电源必须精确引用本代发电机实例');
            }
        });
        if (terrain.uplinkBindings)
            for (const key of ['gameRevision', 'gameBuild', 'generationId'] as const)
                if (terrain.uplinkBindings[key] !== terrain[key])
                    ctx.addIssue({code: 'custom', path: ['uplinkBindings', key], message: '上行配对与当前地形生成或游戏版本不一致'});
        if (terrain.keyEvidence) {
            const evidence = terrain.keyEvidence;
            for (const key of ['gameRevision', 'gameBuild', 'generationId'] as const)
                if (evidence[key] !== terrain[key])
                    ctx.addIssue({code: 'custom', path: ['keyEvidence', key], message: '门钥匙证据不属于当前地形生成或游戏版本'});
            const referenced = new Set(
                terrain.doors.flatMap(door => (door.snapshot?.requiredKey.value?.itemId ? [door.snapshot.requiredKey.value.itemId] : []))
            );
            const seen = new Set<string>();
            evidence.items.forEach((item, index) => {
                if (!referenced.has(item.id) || seen.has(item.id) || item.id !== guideObservedItemId(terrain.generationId, item.nativePath))
                    ctx.addIssue({code: 'custom', path: ['keyEvidence', 'items', index, 'id'], message: '公开物品必须唯一且仅被本代门钥匙引用'});
                seen.add(item.id);
                if (item.zoneId !== null && terrain.zones.filter(zone => zone.id === item.zoneId).length !== 1)
                    ctx.addIssue({code: 'custom', path: ['keyEvidence', 'items', index, 'zoneId'], message: '门钥匙物品区域必须唯一指向本代区域'});
            });
        }
    });
export type PublicGuideTerrain = z.infer<typeof publicGuideTerrain>;
export type ReadyGuideTerrain = Extract<PublicGuideTerrain, {status: 'ready'}>;

const guideBookmarkAnchor = z.strictObject({
    kind: z.enum(['zone', 'door', 'object']),
    id: id.describe('实机原件中同类对象的 id；导入要求该对象存在于通过审定的实机原件')
});
export const guideBookmark = z.strictObject({
    /** walk-<零基流程步>，或 <过法 id>-<零基路点>。与路线面板使用同一身份。 */
    stepKey: id.describe('walk-N 为通关流程第 N 步，过法 id-N 为该过法第 N 个路点；N 从 0 开始'),
    anchor: guideBookmarkAnchor,
    camera: z.strictObject({position: guideVector, target: guideVector}),
    props: z.array(
        z.strictObject({
            kind: z.enum(['mine', 'cfoam', 'sentry', 'team', 'enemy-arrow']),
            anchor: guideBookmarkAnchor,
            position: guideVector,
            rotation: guideRotation,
            target: guideVector.optional()
        })
    )
});
export type GuideBookmark = z.infer<typeof guideBookmark>;
