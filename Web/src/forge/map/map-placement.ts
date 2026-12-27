import {deepCopyForgeJson} from '../json.ts';
import {adoptMapFeatures} from './map-features.ts';
import {isBlankRoomResourceKey} from '../room/blank-room-design.ts';
import {isRecipeRoom} from '../room/blank-room-recipe.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {createMapProject, makeId} from './map-project.ts';
import {zoneOrder} from './map-zone-tree.ts';
import {copyTemplateSupplies} from './map-native-supplies.ts';
import {seedNewZone} from './map-zone-defaults.ts';
import type {NativeGameData} from './map-native-types.ts';
import {roomConnectionIssues} from './map-room-topology.ts';
import type {MapDoor, MapProject, MapRoom, MapZone, NativeRoomTemplate} from './map-types.ts';
import type {CapturedTemplate} from './map-rundown.ts';
import {isRecord} from '../json.ts';
import {identityChanges, mapObjectIdentityIds, renewedIdentity, renewIdentities, rewriteIdentities} from './map-object-identity.ts';

// Vanilla function evidence comes from resource membership, never the prefab name.
const extractionPrefabs = defineDataResource(
    'data/maps/game/ComplexResourceSet.json',
    value =>
        new Set(
            (value as {Blocks: {CustomGeomorphs_Exit_1x1: {Prefab: string}[]}[]}).Blocks.flatMap(row => row.CustomGeomorphs_Exit_1x1).map(row =>
                row.Prefab.toLowerCase()
            )
        )
);
export function isExtractionRoom(room: {sourcePrefab?: string | null}): boolean {
    return extractionPrefabs.get().has(room.sourcePrefab?.toLowerCase() ?? '');
}
/** A vanilla elevator shaft: it can only ever be a start room. Any other room may be picked as the start room, which is the map's choice. */
export function isStartRoom(room: {sourcePrefab?: string}, templates: readonly NativeRoomTemplate[]): boolean {
    return templates.some(row => row.kind === 'entry' && row.sourcePrefab === room.sourcePrefab);
}
export function isStartTemplate(template: NativeRoomTemplate): boolean {
    return template.kind === 'entry';
}
/** Whether the level's start room needs a vanilla elevator shaft attached to one of its doorways (`map-entry-shaft.ts`): only an unmodified
 *  vanilla room that is not a shaft itself. A room built from pieces takes the elevator's place (`recipeStartRoom`). */
export function entryNeedsShaft(entry: {sourcePrefab?: string; sourceArea?: unknown}, templates: readonly NativeRoomTemplate[]): boolean {
    return !isStartRoom(entry, templates) && !isRecipeRoom(entry);
}

export function roomTemplateSource(template: NativeRoomTemplate): MapProject {
    if (template.project) {
        const project = structuredClone(template.project);
        return project;
    }
    // 只用来判定能不能放的临时工程：固定 id，不消耗随机数。
    const source = createMapProject({id: 'level:template'}),
        raw = template.room;
    if (!raw) throw Error('Room template has no room');
    const room: MapRoom = {
        ...structuredClone(raw),
        zoneId: source.zones[0].id,
        tags: [],
        enemySpawns: structuredClone(raw.enemySpawns ?? []),
        items: structuredClone(raw.items ?? [])
    };
    if (template.sourcePrefab) room.sourcePrefab = template.sourcePrefab;
    if (template.sourceArea) room.sourceArea = structuredClone(template.sourceArea);
    source.rooms = [room];
    source.entryRoomId = room.id;
    source.extraction = null;
    return source;
}
/** 模板能加入区域的事实：是否完整原版 prefab、几个房间、是否带门口证据。 */
interface RoomTemplateFacts {
    generation: 'native' | 'constructed' | 'partial' | 'unknown';
    rooms: number;
    sourcePrefab: string | string[];
    evidencedConnectors: number;
}
export function roomTemplateFacts(template: NativeRoomTemplate): RoomTemplateFacts {
    const rooms = template.project?.rooms ?? (template.room ? [template.room] : []);
    const native = !template.project && Boolean(template.sourcePrefab) && !template.sourceArea && Boolean(template.coverage?.nativeRoot);
    const partial = Boolean(template.sourceArea) || rooms.some(room => Boolean(room.sourceArea));
    const prefabs = rooms.map(room => room.sourcePrefab).filter((value): value is string => typeof value === 'string' && value.length > 0);
    const evidencedConnectors = Object.values(template.portalSources ?? {}).filter(row => row.connector !== undefined).length;
    return {
        generation: partial
            ? 'partial'
            : rooms.length > 0 && rooms.every(room => isBlankRoomResourceKey(room.sourcePrefab))
              ? 'constructed'
              : native
                ? 'native'
                : 'unknown',
        rooms: rooms.length,
        sourcePrefab: prefabs.length === 1 ? prefabs[0] : prefabs,
        evidencedConnectors
    };
}

/** 区域内房间的生成顺序就是导出顺序：`project.rooms` 中该区域房间的相对次序。 */
export function zoneRooms(project: MapProject, zoneId: string): MapRoom[] {
    return project.rooms.filter(room => room.zoneId === zoneId);
}

/** 新建子区域：作者只给父区域与名字，区域和它的入口门由这条命令一起建出。 */
export interface NewZoneOptions {
    parentZoneId: string;
    doorName?: string;
}
export interface ZoneAddition {
    project: MapProject;
    roomIds: string[];
    entryRoomId: string;
    zoneId: string;
    rule: string;
    newZone: boolean;
}
export type RoomPlacement = {project: MapProject; roomId: string; zoneId: string; base: string; newZone: boolean; commit: () => ZoneAddition};

/** 加入区域前先写进候选文档，预览和提交因此不会分叉：提交执行的就是预览过的这一次加入。
 *  `roomId` 是模板入口/根锚点的实例 id，不是最后一间房：多 Zone 模板的落位、选中与相对连接都从它开始。 */
export function prepareRoomPlacement(
    project: MapProject,
    source: MapProject,
    zoneId: string | null,
    options: {newZone?: NewZoneOptions; defaults?: NativeGameData} = {}
): RoomPlacement {
    // 预览与提交读同一份输入：源模板与新建区域参数在这里冻结，调用方之后改它们不会让提交偏离预览。
    const prepared = structuredClone(source),
        newZone = options.newZone ? structuredClone(options.newZone) : undefined;
    const candidate = deepCopyForgeJson(project),
        added = addTemplateToZone(candidate, prepared, zoneId, {newZone, defaults: options.defaults});
    const preview = structuredClone(added);
    const base = JSON.stringify(project);
    return {
        project: candidate,
        roomId: added.entryRoomId,
        zoneId: added.zoneId,
        base,
        newZone: added.newZone,
        // 提交只接受预览时的那一份目标文档：中途改动说明作者看到的是过期预览，重放会覆盖它。
        commit: () => {
            if (JSON.stringify(project) !== base) throw Error(t('authoringMessages.mapPlacement.the_project_changed_since_this_4c797e'));
            const committed = structuredClone(preview);
            Object.assign(project, committed.project);
            return {...committed, project};
        }
    };
}

// 只返回放置选项，风险提示不成为房间选择器的拒绝理由。
export function expansionRule(project: MapProject, zoneId: string, source: {rooms: readonly Pick<MapRoom, 'id'>[]}): string {
    const zone = project.zones.find(value => value.id === zoneId),
        rooms = source.rooms || [];
    if (!zone || !rooms.length || rooms.some(room => !room)) return 'missing';
    // 起始电梯所在区域可以只有电梯（测试房流程就是这样），第一间房进同区还是新区由作者选，这里不替他定。
    return 'choose';
}

// 模板是定义，加入的是实例：模板自带的 id 必须换成目标工程里不冲突的实例 id。
// 房间定义引用与社区发布条目是外部身份，不是实例 id：同一间房放第二次时它们本来就相同，既不参与冲突也不换号。
const externalIdentities = new Set(['reference', 'origin']);
interface AdoptedTemplate {
    project: MapProject;
    ids: Map<string, string>;
}
// 每次落位都是新实例；删除过的模板实例也不能取回原身份。
// 连接口 id 是房间定义里的局部资源身份：连接只换房间引用，`fromDoorwayId`/`doorwayId` 原样保留。
function adoptIds(source: MapProject, used: Set<string>, levelId: string): AdoptedTemplate {
    const renewal = renewIdentities(mapObjectIdentityIds(source)),
        ids = new Map<string, string>();
    for (const id of mapObjectIdentityIds(source)) {
        const next = renewedIdentity(id, renewal);
        if (used.has(next)) throw Error('Duplicate newly allocated map object identity');
        used.add(next);
        ids.set(id, next);
    }
    // The template's level becomes the target level wherever it is spelled.
    if (source.id !== levelId) renewal.whole.set(source.id, levelId);
    return {project: rewriteIdentities(source, renewal), ids};
}
function nextId(prefix: string, used: Set<string>): string {
    const id = makeId(prefix);
    if (used.has(id)) throw Error('Duplicate newly allocated map object identity');
    used.add(id);
    return id;
}
function projectIds(project: MapProject): Set<string> {
    const used = new Set<string>();
    const collect = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const child of value) collect(child);
            return;
        }
        if (!isRecord(value)) return;
        if (typeof value.id === 'string') used.add(value.id);
        for (const [key, child] of Object.entries(value)) if (!externalIdentities.has(key)) collect(child);
    };
    collect([project.rooms, project.doors, project.pickups, project.zones, project.native?.layouts, project.native?.blocks, project.native?.dimensions]);
    return used;
}
/** 模板的区域树：唯一根 + 全部后代，且同属一个目标层。多根、循环、跨层或断开的模板都在这里拒绝，
 *  房间归属也必须在模板自己的区域里；入口锚点取模板的 `entryRoomId`，缺省时取根区域的第一间房。 */
interface TemplateTree {
    root: MapZone;
    zones: MapZone[];
    entry: MapRoom;
    rooms: MapRoom[];
}
function templateTree(source: MapProject): TemplateTree {
    const rooms = source.rooms ?? [],
        zones = source.zones ?? [];
    if (!rooms.length) throw Error(t('authoringMessages.mapPlacement.the_template_has_no_room_9978ab'));
    if (!zones.length) throw Error(t('authoringMessages.mapPlacement.the_template_has_no_zone_968fb0'));
    const byId = new Map<string, MapZone>(),
        layoutId = zones[0]!.layoutId;
    for (const zone of zones) {
        if (byId.has(zone.id)) throw Error(t('authoringMessages.mapPlacement.the_template_has_a_duplicate_8dbc9a'));
        byId.set(zone.id, zone);
    }
    if (zones.some(zone => zone.layoutId !== layoutId)) throw Error(t('authoringMessages.mapPlacement.a_template_cannot_cross_layouts_d35361'));
    const roots = zones.filter(zone => zone.parentZoneId === null);
    if (roots.length !== 1) throw Error(t('authoringMessages.mapPlacement.a_template_needs_exactly_one_d19854'));
    const root = roots[0]!,
        order: MapZone[] = [root],
        seen = new Set([root.id]);
    for (let index = 0; index < order.length; index++)
        for (const child of zones)
            if (child.parentZoneId === order[index]!.id && !seen.has(child.id)) {
                seen.add(child.id);
                order.push(child);
            }
    if (order.length !== zones.length) throw Error(t('authoringMessages.mapPlacement.the_template_zone_tree_is_229749'));
    const roomIds = new Set<string>();
    for (const room of rooms) {
        if (roomIds.has(room.id)) throw Error(t('authoringMessages.mapPlacement.the_template_has_a_duplicate_a4f111'));
        roomIds.add(room.id);
    }
    for (const room of rooms) if (!byId.has(room.zoneId)) throw Error(t('authoringMessages.mapPlacement.a_template_room_references_a_2eb091'));
    // 显式入口房间必须真的在模板里：写错了就是悬空身份，不能偷偷退回根区域的第一间房。
    const declared = source.entryRoomId;
    if (typeof declared === 'string') {
        const entry = rooms.find(room => room.id === declared);
        if (!entry) throw Error(t('authoringMessages.mapPlacement.the_template_entry_room_is_be67c0'));
        if (entry.zoneId !== root.id) throw Error(t('authoringMessages.mapPlacement.the_template_entry_room_must_224cfb'));
        return {root, zones: order, entry, rooms};
    }
    // 没有声明入口的草稿模板：根区域的第一间房就是锚点。
    const entry = rooms.find(room => room.zoneId === root.id);
    if (!entry) throw Error(t('authoringMessages.mapPlacement.the_template_root_zone_has_2df276'));
    return {root, zones: order, entry, rooms};
}
/** 模板内容引用到的原生块（`$ref:'block'` 的传递闭包）：只有这些块随加入进目标工程。 */
function templateBlockClosure(template: MapProject, values: readonly unknown[]): Set<string> {
    const blocks = template.native?.blocks ?? [],
        needed = new Set<string>();
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const child of value) visit(child);
            return;
        }
        if (!isRecord(value)) return;
        if (value.$ref === 'block') {
            if (typeof value.id !== 'string') throw Error(t('authoringMessages.mapPlacement.template_has_an_invalid_native_1371c8'));
            if (needed.has(value.id)) return;
            const block = blocks.find(row => row.id === value.id);
            if (!block) throw Error(t('authoringMessages.mapPlacement.template_references_a_missing_native_022a20'));
            needed.add(block.id);
            visit(block.fields);
            return;
        }
        for (const child of Object.values(value)) visit(child);
    };
    for (const value of values) visit(value);
    return needed;
}
/** 被复制内容里的块身份先与目标对齐：目标已有同号块时换一个新 id 并把引用一起改写，
 *  同一份模板放第二次不会重号（`validateNativeAuthoring` 拒绝重号块）。 */
function rebindTemplateBlocks(project: MapProject, template: MapProject): void {
    const blocks = template.native?.blocks;
    if (!blocks) return;
    const values = [...template.zones.map(zone => zone.nativeFields), ...template.zones.map(zone => zone.enemies)];
    const needed = templateBlockClosure(template, values);
    if (!needed.size) return;
    const existing = new Set((project.native?.blocks ?? []).map(block => block.id));
    // 新块 id 不能和工程里任何已有身份（房间/区域/门/物件/原生块）撞号：身份克隆按同一套判重。
    // `projectIds(template)` 是这次加入要落进目标的实例身份（adoptIds 已换过号），新块也不能和它们撞号。
    const used = new Set<string>([...existing, ...blocks.map(block => block.id), ...projectIds(project), ...projectIds(template)]);
    const renames = new Map<string, string>();
    for (const id of needed) if (existing.has(id)) renames.set(id, nextId('copy', used));
    if (!renames.size) return;
    const rewrite = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const child of value) rewrite(child);
            return;
        }
        if (!isRecord(value)) return;
        if (value.$ref === 'block' && typeof value.id === 'string') {
            value.id = renames.get(value.id) ?? value.id;
            return;
        }
        for (const child of Object.values(value)) rewrite(child);
    };
    for (const value of values) rewrite(value);
    // 闭包里的每一块都要改写自己的引用：没被改名的块如果引用了被改名的依赖，引用同样要跟着换，
    // 否则复制过去的就是一条悬空引用。
    for (const block of blocks)
        if (needed.has(block.id)) {
            rewrite(block.fields);
            const next = renames.get(block.id);
            if (next) block.id = next;
        }
}
/** 模板只复制一个布局：复制内容里的 `$ref:'layout'` 与块的 `layoutId` 都换到目标布局。
 *  模板自己的 layouts 不进目标工程，源布局身份因此不能留在复制出来的字段里。 */
function rebindTemplateLayout(template: MapProject, sourceLayoutId: string, targetLayoutId: string): void {
    const values = [...template.zones.map(zone => zone.nativeFields), ...template.zones.map(zone => zone.enemies)];
    const needed = templateBlockClosure(template, values);
    const rewrite = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const child of value) rewrite(child);
            return;
        }
        if (!isRecord(value)) return;
        if (value.$ref === 'layout') {
            if (value.id !== sourceLayoutId) throw Error(t('authoringMessages.mapPlacement.template_references_an_external_layout_2afa0d'));
            value.id = targetLayoutId;
            return;
        }
        for (const [key, child] of Object.entries(value)) {
            if (key === 'layoutId' && child !== undefined) {
                if (child !== sourceLayoutId) throw Error(t('authoringMessages.mapPlacement.template_block_belongs_to_an_5815c1'));
                value[key] = targetLayoutId;
                continue;
            }
            rewrite(child);
        }
    };
    rewrite([...values, ...(template.native?.blocks ?? []).filter(block => needed.has(block.id))]);
}
/** 模板内容需要的块依赖随这次加入一起进目标工程；已经在了的块复用，不写第二份。 */
function copyTemplateBlocks(project: MapProject, template: MapProject, values: readonly unknown[]): void {
    const needed = templateBlockClosure(template, values);
    if (!needed.size) return;
    if (!project.native) throw Error(t('authoringMessages.mapPlacement.target_project_is_missing_native_5ad15a'));
    const blocks = template.native?.blocks ?? [];
    for (const id of needed) {
        if (project.native.blocks.some(block => block.id === id)) continue;
        const block = blocks.find(row => row.id === id);
        if (!block) throw Error(t('authoringMessages.mapPlacement.template_references_a_missing_native_022a20'));
        project.native.blocks.push(structuredClone(block));
    }
}
/** 模板里的区域引用一次换到目标工程：工程字段与原生 `$ref:'zone'` 用同一张表；连接口的两个 id
 *  是房间局部身份，不是区域身份，绝不参与。 */
const zoneReferenceKeys = new Set(['zoneId', 'parentZoneId', 'rootZoneId', 'candidateZoneIds']);
export function rebindZoneIds(value: unknown, map: ReadonlyMap<string, string>): void {
    if (Array.isArray(value)) {
        for (const child of value) rebindZoneIds(child, map);
        return;
    }
    if (!isRecord(value)) return;
    if (value.$ref === 'zone' && typeof value.id === 'string') {
        value.id = map.get(value.id) ?? value.id;
        return;
    }
    for (const [key, child] of Object.entries(value)) {
        if (typeof child === 'string') {
            if (zoneReferenceKeys.has(key)) value[key] = map.get(child) ?? child;
            continue;
        }
        if (Array.isArray(child) && zoneReferenceKeys.has(key)) {
            value[key] = child.map(entry => (typeof entry === 'string' ? (map.get(entry) ?? entry) : entry));
            continue;
        }
        rebindZoneIds(child, map);
    }
}
/** 加入房间与区域一起落进同一个候选文档：一次撤销拥有这次改动和它带来的所有引用。
 * 多 Zone 模板保留自己的区域树：源根并进目标区域（或新建的子区域），后代各自成区，父树、入口门、
 * 敌人预算、原生字段与灯光随房间归属一起保留。执行前先在克隆里完成，错误不会部分修改传入的工程。
 * `freshZone` 用于调用方自己刚建出来的空区域（Bulkhead 的新目标层根 Zone）：它不是「既有区域」，
 * 所以模板自带的补给策略可以与新建区域一样继承下来。 */
export function addTemplateToZone(
    project: MapProject,
    source: MapProject,
    zoneId: string | null,
    {newZone, freshZone = false, defaults}: {newZone?: NewZoneOptions; freshZone?: boolean; defaults?: NativeGameData} = {}
): ZoneAddition {
    if (zoneId && newZone) throw Error(t('authoringMessages.mapPlacement.give_either_a_target_zone_11d995'));
    // 同关复制留着的选区外引用只在原来那一关成立；放进别的关就用抓取时记下的说明拒绝，不让引用悬空。
    const kept = (source as CapturedTemplate).outsideReferences;
    if (kept?.length && source.id !== project.id) throw Error(kept[0]);
    const tree = templateTree(source);
    const candidate = structuredClone(project);
    let target = zoneId ? candidate.zones.find(zone => zone.id === zoneId) : undefined,
        created = false;
    // 新区域和它的入口门在候选文档里一次建出：区域与门都属于这次加入，`base` 因此只是传入工程。
    if (!target) {
        if (!newZone) throw Error(t('authoringMessages.mapPlacement.choose_a_target_zone_4018ec'));
        if (!candidate.zones.some(zone => zone.id === newZone.parentZoneId)) throw Error(t('authoringMessages.mapPlacement.the_parent_zone_is_missing_67f139'));
        target = createChildZone(candidate, newZone.parentZoneId, {doorName: newZone.doorName}).zone;
        created = true;
    }
    const adopted = adoptIds(source, projectIds(candidate), candidate.id),
        template = adopted.project;
    // 入口锚点指向模板外的入边就是这次放置要接的那一条：清除后由网格落位重放相对连接；
    // 模板内的入边（含跨 Zone 的安全门）原样保留。
    const anchor = template.rooms[source.rooms.indexOf(tree.entry)]!;
    if (anchor.connection && !template.rooms.some(room => room.id === anchor.connection!.fromRoomId)) delete anchor.connection;
    if (template.entryRoomId !== anchor.id) template.entryRoomId = anchor.id;
    // 拓扑由 `map-room-topology.ts` 判定：多根、循环、跨层、悬空或占口的模板都不许进目标工程。
    const topology = roomConnectionIssues(template);
    if (topology.length)
        throw Error(t('authoringMessages.mapPlacement.invalid_template_room_connection_61f063') + topology.map(issue => issue.message).join('; '));
    const rootId = adopted.ids.get(tree.root.id) ?? tree.root.id;
    rebindZoneIds(template, new Map([[rootId, target.id]]));
    const rootZone = template.zones.find(zone => zone.id === rootId);
    if (!rootZone) throw Error(t('authoringMessages.mapPlacement.the_template_root_zone_is_ee9a55'));
    // 模板只带一个布局：复制内容里的布局身份换到目标布局，源布局不落进目标工程。
    rebindTemplateLayout(template, rootZone.layoutId, target.layoutId);
    rebindTemplateBlocks(candidate, template);
    // 复制件放回它出身的区域时，区域行（如终端摆放）只是换了新身份的同一份：认回目标里的原身份，不算改了设置，
    // 模板里指着这些行的引用也一起改回原身份。内容真不同才拒绝。
    const original = new Map([...adopted.ids].map(([from, to]) => [to, from])),
        restored = new Map<string, string>();
    const asOriginal = (value: unknown) =>
        JSON.stringify(value, (_key, child: unknown) => (typeof child === 'string' ? (original.get(child) ?? child) : child));
    const collectRestored = (value: unknown): void => {
        if (typeof value === 'string') {
            const from = original.get(value);
            if (from) restored.set(value, from);
        } else if (Array.isArray(value)) for (const child of value) collectRestored(child);
        else if (isRecord(value)) for (const child of Object.values(value)) collectRestored(child);
    };
    for (const [key, value] of Object.entries(rootZone.nativeFields)) {
        if (!(key in target.nativeFields)) continue;
        const current = JSON.stringify(target.nativeFields[key]);
        if (current === JSON.stringify(value)) continue;
        if (asOriginal(value) !== current) throw Error(t('authoringMessages.mapPlacement.template_would_overwrite_a_different_26241d') + ': ' + key);
        collectRestored(value);
    }
    if (restored.size) rewriteIdentities(template, identityChanges(restored), {inPlace: true});
    target.tags = [...new Set([...target.tags, ...rootZone.tags])];
    if (rootZone.light !== undefined) {
        if (target.light !== undefined && JSON.stringify(target.light) !== JSON.stringify(rootZone.light))
            throw Error(t('authoringMessages.mapPlacement.the_target_zone_already_has_457e90'));
        target.light = structuredClone(rootZone.light);
    }
    // 模板根区域并进目标区域：小门的锁同灯光一样不静默覆盖；根区域入口门的安装设置随它的门一起不进来。
    const weakLock = rootZone.doorBuild?.weakLock;
    if (weakLock !== undefined) {
        if (target.doorBuild?.weakLock !== undefined && target.doorBuild.weakLock !== weakLock)
            throw Error(t('authoringMessages.mapPlacement.the_target_zone_already_locks_4fd555'));
        target.doorBuild = {...target.doorBuild, weakLock};
    }
    // 规则描述的是这次加入需要什么，所以要在房间落进区域之前判定。
    const rule = expansionRule(candidate, target.id, template);
    // 源根合并进目标区域：预算行原样保留（同类型的多行是各自独立的作者分组，不按类型合并）。
    for (const budget of rootZone.enemies) target.enemies.push(budget);
    // 补给策略走既有路径：新建区继承；既有区不静默覆盖，其余原生字段随合并保留。
    copyTemplateSupplies(candidate, target, {...template, zones: [rootZone]}, created || freshZone);
    Object.assign(target.nativeFields, structuredClone(rootZone.nativeFields));
    for (const zone of template.zones)
        if (zone !== rootZone) {
            zone.layoutId = target.layoutId;
            candidate.zones.push(zone);
        }
    // 模板的格位是模板布局里的世界位置，落位由 `settleRooms` 重放；连接是房间自己的证据，保留。
    for (const room of template.rooms) delete room.tile;
    candidate.rooms.push(...template.rooms);
    adoptMapFeatures(candidate, template);
    for (const field of [
        'triggerZones',
        'interactionPoints',
        'teleportAreas',
        'systemObjects',
        'levelObjects',
        'mounts',
        'features',
        'waves',
        'waveHosts',
        'waveStarts',
        'scanCoverage',
        'zoneEvents'
    ] as const) {
        const rows = template[field];
        if (rows?.length) (candidate as unknown as Record<string, unknown[]>)[field] = [...((candidate[field] ?? []) as unknown[]), ...rows];
    }
    if (template.behaviors) {
        candidate.behaviors ??= {format: 'gtfo-forge-behavior-library', references: [], definitions: []};
        for (const reference of template.behaviors.references) {
            if (candidate.behaviors.references.some(row => row.id === reference.id)) throw Error('Duplicate copied behavior reference');
            candidate.behaviors.references.push(reference);
        }
        for (const definition of template.behaviors.definitions) {
            if (candidate.behaviors.definitions.some(row => row.document.id === definition.document.id)) throw Error('Duplicate copied behavior document');
            candidate.behaviors.definitions.push(definition);
        }
    }
    candidate.doors.push(...template.doors);
    candidate.pickups.push(...template.pickups);
    // 后代区域的字段与预算、根区域的非补给字段都可能引用模板自己的原生块：依赖随这次加入进工程。
    copyTemplateBlocks(candidate, template, [...template.zones.map(zone => zone.nativeFields), ...template.zones.map(zone => zone.enemies)]);
    // 编辑器新建的区域带一台终端和一组补给（原版区域的中位值）；模板自己带的字段留着，不覆盖。
    if (created && defaults) seedNewZone(candidate, target.id, defaults);
    Object.assign(project, candidate);
    // 返回的实例清单以入口锚点开头：调用方的落位、选中与相对连接都从它开始，最后一间房不是锚点。
    const roomIds = [anchor.id, ...template.rooms.filter(room => room.id !== anchor.id).map(room => room.id)];
    return {project, roomIds, entryRoomId: anchor.id, zoneId: target.id, rule, newZone: created};
}

/** 连接是房间之间已确认的物理边界：改区域归属或父关系不能让已有连接失真。判定用同一份语义校验
 *  （`map-room-topology.ts`），只拒绝这次改动新引入的问题；没有连接证据的草稿照旧可编辑。 */
function connectionRegression(project: MapProject, mutate: (candidate: MapProject) => void): string | null {
    const candidate = deepCopyForgeJson(project);
    mutate(candidate);
    return introducedIssues(roomConnectionIssues(project), roomConnectionIssues(candidate));
}
/** 改动之后才出现的问题（按问题代码与涉及的房间比对）；没有新问题时是 null。 */
export function introducedIssues(
    before: readonly {code: string; roomIds: string[]; message?: string}[],
    after: readonly {code: string; roomIds: string[]; message?: string}[]
): string | null {
    const key = (issue: {code: string; roomIds: string[]}) => issue.code + '\u0000' + [...issue.roomIds].sort().join(',');
    const known = new Set(before.map(key)),
        introduced = after.filter(issue => !known.has(key(issue)));
    return introduced.length ? introduced.map(issue => issue.message ?? issue.code).join('; ') : null;
}
function moveRoomToZone(project: MapProject, roomId: string, zoneId: string, index: number | null): MapRoom {
    const room = project.rooms.find(value => value.id === roomId)!;
    room.zoneId = zoneId;
    project.rooms = project.rooms.filter(value => value.id !== roomId);
    const peers = project.rooms.filter(value => value.zoneId === zoneId);
    const at = index === null ? peers.length : Math.max(0, Math.min(peers.length, index));
    const anchor = peers[at];
    project.rooms.splice(anchor ? project.rooms.indexOf(anchor) : project.rooms.length, 0, room);
    return room;
}

/** 房间换区域：修改归属并把数组位置放到目标区域指定的次序上。 */
export function setRoomZone(project: MapProject, roomId: string, zoneId: string, index: number | null = null) {
    const room = project.rooms.find(value => value.id === roomId),
        zone = project.zones.find(value => value.id === zoneId);
    if (!room || !zone) throw Error(t('authoringMessages.mapPlacement.the_room_or_zone_is_47ac5b'));
    const regression = connectionRegression(project, candidate => void moveRoomToZone(candidate, roomId, zoneId, index));
    if (regression) throw Error(t('authoringMessages.mapPlacement.moving_the_room_would_break_d552d0') + regression);
    return moveRoomToZone(project, roomId, zoneId, index);
}

/** 在区域内新建一个子区域，并把它自己的入口门一并建好。 */
export function createChildZone(project: MapProject, parentZoneId: string, {doorName = 'Door'}: {doorName?: string} = {}) {
    const parent = project.zones.find(value => value.id === parentZoneId);
    if (!parent) throw Error(t('authoringMessages.mapPlacement.the_parent_zone_is_missing_67f139'));
    const used = projectIds(project);
    const door: MapDoor = {id: nextId('door', used), name: doorName, sealed: false, keyRequired: false, keyId: null, power: null};
    project.doors.push(door);
    const zone: MapZone = {
        id: nextId('zone', used),
        tags: [],
        enemies: [],
        layoutId: parent.layoutId,
        parentZoneId: parent.id,
        entryDoorId: door.id,
        nativeFields: {}
    };
    project.zones.push(zone);
    return {zone, door};
}

export interface ZoneBoundary {
    id: string;
    door: MapProject['doors'][number] | null;
    parentZoneId: string | null;
    depth: number;
}
/** 区域关系图：导出时的 `LocalIndex`/`BuildFromLocalIndex` 与 `ProgressionPuzzleToEnter` 一一对应。 */
export function zoneBoundaries(project: MapProject): ZoneBoundary[] {
    const order = zoneOrder(project),
        depth = new Map<string, number>();
    for (const id of order) {
        const zone = project.zones.find(value => value.id === id);
        depth.set(id, zone?.parentZoneId ? (depth.get(zone.parentZoneId) ?? 0) + 1 : 0);
    }
    return order.map(id => {
        const zone = project.zones.find(value => value.id === id);
        if (!zone) throw Error('Zone order references a missing zone');
        return {
            id,
            door: zone.entryDoorId ? (project.doors.find(door => door.id === zone.entryDoorId) ?? null) : null,
            parentZoneId: zone.parentZoneId,
            depth: depth.get(id) ?? 0
        };
    });
}

/** 区域关系图上的门条件，供区域条带与关系图共用。 */
export function zoneBoundaryKind(project: MapProject, zoneId: string) {
    const boundary = zoneBoundaries(project).find(row => row.id === zoneId),
        door = boundary?.door;
    return {doorId: door?.id ?? null, kind: door?.sealed ? 'sealed' : door?.keyRequired ? 'key' : door?.power ? 'powered' : 'open'};
}
