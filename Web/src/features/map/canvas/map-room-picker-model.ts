import {dedicatedObjectiveRoom} from '../../../forge/map/map-objective-checks.ts';
import {environmentName, templateRole, templateTitle} from '../../../forge/map/map-room-labels.ts';
export {templateRole, templateTitle, templateShapeLabel} from '../../../forge/map/map-room-labels.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {isStartRoom, expansionRule, roomTemplateFacts, type NewZoneOptions, type RoomPlacement} from '../../../forge/map/map-placement.ts';
import type {MapProject, MapRoomConnection, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {ExitDoorOption} from '../../../forge/map/map-room-layout.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {RoomLibraryArchive} from '../../../forge/room/room-library-model.ts';
import {layoutReasonKey} from '../../../forge/map/map-room-layout.ts';
import {loadNativeRoom} from '../../../shared/api/native-room-detail.ts';
import {roomDoorProfile, roomExits} from '../../../forge/room/room-door-match.ts';
import type {RoomDoorProfile} from '../../../forge/room/room-door-match.ts';

// 房间选择器的纯逻辑：模板事实、筛选排序、分页、区域规则与底栏可用性。卡片、浏览器与对话框在
// map-room-picker.tsx，两边读的是这里的同一份判定，所以列表口径与可用性可以脱离 DOM 直接断言。

export type RoomPickerTemplate = NativeRoomTemplate & {unavailable?: string; pending?: boolean};
/** 用与落位相同的门洞匹配结果，未读取的门洞总数为 null。 */
export interface AttachVerdict {
    reason: string | null;
    doorways: number;
    total: number | null;
    exitSizes: string[];
    sizes: string[];
    /** 每个可选入口对应的实际连接尺寸。 */
    fitDoorways: ReadonlyMap<string, string | null>;
    /** 从这个入口接上以后，还有几个门洞能往外接。 */
    exitsLeft: (doorwayId: string) => number;
    /** 这间房的对外门洞、房间盒与作者标的入口（点选图用）。 */
    profile: RoomDoorProfile;
}

export {defaultEntrance} from '../../../forge/map/map-room-layout.ts';
/** 房间模板每页 24 个：一屏能并排比对的数量，且不必为 200 个以上的模板一次建满 DOM。 */
export const PAGE_SIZE = 24;

export interface ZoneOption {
    id: string;
    name: string;
    depth: number;
}
/** 扩建对话框提交的唯一结果：预览用的候选文档原样成为提交文档。 */
export interface NativeRoomChoice {
    name?: string;
    /** 从某个出口加房间时作者选的门型；门型决定新房间留在同一区域还是开一个新子区域。 */
    doorKind?: MapRoomConnection['kind'] | null;
    placement?: RoomPlacement | null;
    prepared?: NativeRoomPreparation | null;
    /** 加完接着从这间新房的空出口再接一间。 */
    continueFrom?: boolean;
}
/** 浏览是只读的：宿主在对话框能显示落点之前把候选准备成严格引用，只有明确的动作提交那份已显示的落点。 */
export interface NativeRoomPreparation {
    source: MapProject;
    closure?: RoomLibraryArchive;
}

/** 取一张候选卡要预览的完整内容。工程模板已有完整工程；本机或档案里还没准备的自建房间先经 `prepare`
 *  准备成工程；原生目录模板在取几何前必须带经过目录校验的详情身份。 */
export async function loadRoomChoice(
    template: RoomPickerTemplate,
    prepare?: (template: RoomPickerTemplate) => Promise<NativeRoomPreparation | null | undefined>,
    load = loadNativeRoom
): Promise<RoomPickerTemplate> {
    if (template.unavailable || template.project || template.room?.items) return template;
    if (template.pending) {
        const prepared = prepare ? await prepare(template) : null;
        if (!prepared?.source) throw Error('This saved room could not be prepared, so it cannot be previewed: ' + template.id);
        return {...template, pending: false, project: prepared.source};
    }
    if (typeof template.geometryHash !== 'string' || typeof template.detail !== 'string') throw Error('Invalid native room detail identity');
    const loaded = await load({id: template.id, geometryHash: template.geometryHash, detail: template.detail, room: template.room});
    return {...template, room: loaded.room};
}
/** 扩建的来源：从哪间房接出去；doorwayId 是作者在平面图上点的那个出口，门口判定只看这一扇。 */
export interface RoomPickerExpansion {
    project: MapProject;
    roomId: string;
    doorwayId?: string | null;
    /** 游戏数据：新建区域时带上原版中位值的终端与补给（预览和提交是同一份候选）。 */
    defaults?: NativeGameData;
    roomProfile?: (room: MapProject['rooms'][number]) => RoomDoorProfile;
    /** 点的是某个出口时，这个出口五种门型各自能不能选（模型层给出，界面不读门口事实）。 */
    doorOptions?: readonly ExitDoorOption[];
    /** 弹窗顶上那一行“从哪里接”：房间的玩家名、出口朝向、全部候选门洞与地形组（宿主从同一份门口档案读出）。 */
    exit?: {room: string; side: string | null; doorSizes: string[]; terrain: number | null} | null;
}
/** 选择器的用途筛选：全部、接上后还能继续往外接的、反应堆或 HSU 激活这类目标专用房。 */
export type RoomRole = '' | 'continue' | 'reactor' | 'hsu-activation';
/** 这两种门是区域边界：新房间进一个新的子区域；无门和普通门两端留在同一区域。 */
export const zoneBoundaryDoor = (kind: MapRoomConnection['kind'] | null): boolean => kind === 'security' || kind === 'apex';
/** 区内连接的默认门型：弱门，弱门接不上才退到无门。区域门（安全门、Apex 门）与隔离门没有默认，作者必须显式选。 */
export const defaultDoorKind = (options: readonly ExitDoorOption[] | undefined): MapRoomConnection['kind'] | null =>
    (['weak', 'none'] as const).find(kind => options?.some(option => option.available && option.kind === kind)) ?? null;
export interface RoomPickerCreation {
    label: string;
    placeholder: string;
    confirmLabel: string;
    initialName?: string;
}
export interface RoomFilterState {
    role: RoomRole;
    query: string;
    environment: string;
    footprint: string;
    generation: string;
}

const capabilityLabel = (facts: {generation: string}): string =>
    facts.generation === 'constructed'
        ? t('roomEditorPage.blankGenerated')
        : facts.generation === 'native'
          ? t('mapNativeLibrary.nativePrefab')
          : facts.generation === 'partial'
            ? t('mapNativeLibrary.previewOnly')
            : t('mapNativeLibrary.unknownCapability');

function roomTemplateSize(template: RoomPickerTemplate): number[] | null {
    const size = template.project?.rooms[0]?.size ?? template.room?.size;
    return Array.isArray(size) && size.length >= 3 && size.every(value => Number.isFinite(value)) ? size : null;
}
/** 房间边长按整米显示，选择器、详情和换房对话框写法一致。 */
export const roomMetres = (value: number): string => value.toFixed(0);
export function sizeLabel(template: RoomPickerTemplate): string {
    const size = roomTemplateSize(template);
    return size ? roomMetres(size[0]) + ' × ' + roomMetres(size[2]) + ' m' : t('mapNativeLibrary.unknownSize');
}
/** 门洞计数的唯一口径：`total` 是全部门洞（含内部门，未知为 null），`available` 是能向外接新房的出口。
 *  选择器卡片、底栏、详情与房间设置都读这一份；扩建时以宿主算出的判定为准（复制模板只有那里有完整门口档案）。 */
export function doorwayCounts(template: RoomPickerTemplate, verdict: AttachVerdict | null = null): {total: number | null; available: number} {
    if (verdict) return {total: verdict.total, available: verdict.doorways};
    const profile = roomDoorProfile(template);
    return {total: profile.doors.length, available: roomExits(profile).doors.length};
}
export const doorwayCountText = ({total, available}: {total: number | null; available: number}): string =>
    (total === null ? t('mapNativeLibrary.doorwayTotalUnconfirmed') : t('mapNativeLibrary.connectorCount', {count: total})) +
    ' · ' +
    t('mapNativeLibrary.availableExitCount', {count: available});
function candidateFacts(template: RoomPickerTemplate, verdict: AttachVerdict | null = null): string {
    return sizeLabel(template) + ' · ' + doorwayCountText(doorwayCounts(template, verdict));
}
/** 门洞写法：一个门口可以有多个候选门洞（随两端落差选），全部列出，一个都没有才是未测量。 */
export const openingLabel = (size: string | readonly string[] | null | undefined): string => {
    const sizes = (typeof size === 'string' ? [size] : (size ?? [])).filter(Boolean);
    return sizes.length ? sizes.map(value => value.replace('x', '×')).join(' / ') : t('mapNativeLibrary.openingUnknown');
};
/** 地形组是原版 ComplexResourceSet 的大类（矿区 / 服务区 / 科技区）：一关只用一组，不同组的房间之间游戏没有连接件。 */
const terrainCopy: Record<number, string> = {0: 'terrainMining', 1: 'terrainService', 2: 'terrainTech'};
export const terrainName = (complexClass: number | null | undefined): string =>
    complexClass != null && terrainCopy[complexClass] ? t('mapNativeLibrary.' + terrainCopy[complexClass]) : t('mapNativeLibrary.terrainUnknown');
export const evidenceDetail = (template: RoomPickerTemplate, verdict: AttachVerdict | null = null): string =>
    candidateFacts(template, verdict) + ' · ' + capabilityLabel(roomTemplateFacts(template));

const distinct = <T>(values: readonly T[]): number => new Set(values).size;
/** 环境下拉只列目录里真实出现过的键，按 key 排序。 */
export function environmentOptions(templates: readonly RoomPickerTemplate[]): {value: string; label: string}[] {
    const values = templates.map(template => template.environment).filter((value): value is string => typeof value === 'string' && value.length > 0);
    return [...new Set(values)].sort().map(value => ({value, label: environmentName(value)}));
}
/** 只有一个取值时那个筛选没有意义。显隐跟着当前列表算，新增模板也会刷新。 */
export function filterFields(all: readonly RoomPickerTemplate[]): {environment: boolean; footprint: boolean; generation: boolean} {
    return {
        environment: distinct(all.map(template => template.environment)) >= 2,
        footprint:
            distinct(
                all.map(template => {
                    const size = roomTemplateSize(template);
                    return size ? Math.max(size[0], size[2]) : null;
                })
            ) >= 2,
        generation: distinct(all.map(template => roomTemplateFacts(template).generation)) >= 2
    };
}
/** 一个原版架构族在选择器里只留一个代表；重开它所在的族时保留当前选中的来源。 */
export function representativeTemplates(templates: readonly RoomPickerTemplate[], selectedId?: string | null): RoomPickerTemplate[] {
    const representatives = new Map<string, RoomPickerTemplate>();
    for (const template of templates) {
        const key = template.familyId ?? template.id;
        if (!representatives.has(key) || template.id === selectedId) representatives.set(key, template);
    }
    return [...representatives.values()];
}
/** 门口能对上的排在最前：推荐列表里的房间都经过游戏连接数据核对，其余房间仍可选但排在后面。
 *  选起始房间时没有要对的门口：还能接房间的（电梯井、自己的房间，或接上开局电梯井后还剩一个门洞的原版房，见 `entryShaftUnfit`）排在死路房前面，
 *  默认选中的也就是一间能接下去的。 */
function doorRank(template: RoomPickerTemplate, getVerdict: (template: RoomPickerTemplate) => AttachVerdict | null): number {
    const verdict = getVerdict(template);
    if (!verdict) return templateRole(template) === 'entry' || doorwayCounts(template).available > 1 ? 1 : 0;
    return verdict.fitDoorways.size ? (verdict.doorways > 1 ? 2 : 1) : 0;
}
/** 原版预制体文件名（去路径和 `.prefab` 后缀），用于展示英文代号与按英文搜索。 */
export function templatePrefabName(template: RoomPickerTemplate): string {
    const prefab = template.project ? undefined : (template.sourcePrefab ?? template.sourceArea?.prefab);
    if (!prefab) return '';
    return (
        prefab
            .split(/[\\/]/)
            .pop()
            ?.replace(/\.prefab$/i, '') ?? ''
    );
}
/** `terrain`：出口所在那间房的地形；门口条件一样时，同一套地形的排在前面。 */
export function candidateRows(
    all: readonly RoomPickerTemplate[],
    filters: RoomFilterState,
    getVerdict: (template: RoomPickerTemplate) => AttachVerdict | null,
    levelPrefabs?: ReadonlySet<string> | null,
    terrain?: string
): RoomPickerTemplate[] {
    const tokens = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const role = (template: RoomPickerTemplate) =>
        filters.role === '' ||
        (filters.role === 'continue'
            ? doorwayCounts(template, getVerdict(template)).available > 1
            : dedicatedObjectiveRoom(template.sourcePrefab ?? '') === filters.role);
    return all
        .filter(template => {
            const size = roomTemplateSize(template);
            const prefabName = templatePrefabName(template).toLowerCase();
            const haystack = tokens.length
                ? [
                      template.name.toLowerCase(),
                      templateTitle(template).toLowerCase(),
                      prefabName,
                      prefabName.replace(/[_-]+/g, ' '),
                      (template.environment ?? '').toLowerCase(),
                      (template.complex ?? '').toLowerCase()
                  ].join('\n')
                : '';
            return (
                role(template) &&
                (!levelPrefabs || levelPrefabs.has(prefabName)) &&
                (!filters.environment || template.environment === filters.environment) &&
                (!tokens.length || tokens.every(token => haystack.includes(token) || haystack.includes(token.replace(/[_-]+/g, ' ')))) &&
                (!filters.footprint || (!!size && Math.max(size[0], size[2]) <= Number(filters.footprint))) &&
                (!filters.generation || roomTemplateFacts(template).generation === filters.generation)
            );
        })
        .map(template => ({template, rank: doorRank(template, getVerdict), near: +(!!terrain && template.environment === terrain)}))
        .sort((a, b) => b.rank - a.rank || b.near - a.near || a.template.name.localeCompare(b.template.name))
        .map(row => row.template);
}
export function templatePage(count: number, page: number): {page: number; pages: number; offset: number} {
    const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
    const current = Math.min(Math.max(0, page), pages - 1);
    return {page: current, pages, offset: current * PAGE_SIZE};
}
export function entryRoomPickerStatus(project: MapProject | null, entryTemplates: readonly RoomPickerTemplate[]): 'no-expedition' | 'no-entry-room' | '' {
    if (!project) return 'no-expedition';
    return entryTemplates.length ? '' : 'no-entry-room';
}
function verdictText(verdict: AttachVerdict): string {
    // 门洞不同是最常见的拒绝：写出两边各是什么，作者据此知道该换哪类房间或换哪个出口。
    if (verdict.reason === 'door-opening' && verdict.exitSizes.length && verdict.sizes.length)
        return t('mapNativeLibrary.doorwayOpeningDiffers', {here: openingLabel(verdict.exitSizes), there: openingLabel(verdict.sizes)});
    return t('mapNativeLibrary.doorwayBlocked', {reason: t(layoutReasonKey(verdict.reason ?? 'no-fitting-room'))});
}
export interface PlacementVetoContext {
    expansion: RoomPickerExpansion | null;
    zones: readonly ZoneOption[];
    targetZoneId: string;
    templates: readonly RoomPickerTemplate[];
    verdict: AttachVerdict | null;
}
export function placementVeto(template: RoomPickerTemplate | null, {expansion, zones, targetZoneId, templates, verdict}: PlacementVetoContext): string {
    if (!template) return '';
    if (template.unavailable) return template.unavailable;
    if (!expansion) return '';
    // 本机头记录尚未读取房间闭包，连接判定等选中并准备完成后再做。
    if (template.pending) return '';
    const raw = template.room;
    const source = template.project ?? {
        rooms: raw ? [{id: raw.id, sourcePrefab: template.sourcePrefab ?? raw.sourcePrefab, sourceArea: template.sourceArea ?? raw.sourceArea}] : []
    };
    // 区域规则只挡做不成引用的模板。
    if (expansionRule(expansion.project, ruleZoneId(zones, targetZoneId), source) === 'missing') return t('mapNativeLibrary.chooseExportableRoom');
    // 电梯井只能当起始房间；起始房间不是电梯井时，和它同一种房间照样能再加。
    const containsEntrySource = source.rooms.some(room => !!room.sourceArea || isStartRoom(room, templates));
    if (containsEntrySource) return t('mapNativeLibrary.chooseExportableRoom');
    // 接不上的房间提交一定失败，所以在这里就挡住，而不是让作者点了确认再报错。
    return verdict && !verdict.fitDoorways.size ? verdictText(verdict) : '';
}
/** 区域规则看的区域：列表里有这个区域就用它，否则退到第一个区域。 */
const ruleZoneId = (zones: readonly ZoneOption[], targetZoneId: string): string => zones.find(zone => zone.id === targetZoneId)?.id ?? zones[0]?.id ?? '';
export function resolveTargetZone(zones: readonly ZoneOption[], zoneId: string, entryRoom: {zoneId: string} | null): string {
    if (entryRoom && !zones.some(zone => zone.id === zoneId) && zones.some(zone => zone.id === entryRoom.zoneId)) {
        return entryRoom.zoneId;
    }
    return zones.some(zone => zone.id === zoneId) ? zoneId : (zones[0]?.id ?? '');
}
export function zoneItems(zones: readonly ZoneOption[]): {value: string; label: string}[] {
    return zones.map(zone => ({value: zone.id, label: '　'.repeat(Math.max(0, zone.depth)) + zone.name}));
}
export function targetZoneItems(zones: readonly ZoneOption[], allowNewZone: boolean): {value: string; label: string}[] {
    return allowNewZone && zones.length ? [...zoneItems(zones), {value: '', label: t('mapNativeLibrary.newSubZone')}] : zoneItems(zones);
}
export function newZoneRequest({
    expansion,
    target,
    parent,
    doorName
}: {
    expansion: boolean;
    target: string;
    parent: string;
    doorName: string;
}): NewZoneOptions | null {
    // 只有作者选了“新区域”才开新区。
    if (!expansion || target !== '' || !parent) return null;
    return {
        parentZoneId: parent,
        doorName: doorName.trim() || undefined
    };
}
export interface SelectionInput {
    expansion: boolean;
    busy: boolean;
    selected: RoomPickerTemplate | null;
    placement: RoomPlacement | null;
    placementReady: boolean;
    target: string;
    parent: string;
    doorName: string;
    veto: string;
}
export interface SelectionPlan {
    addDisabled: boolean;
    /** 只差后台那份落点：其余条件已经满足，确认按钮等的就是准备完成。双击卡片靠它把这次提交排到准备之后。 */
    preparing: boolean;
    parentHidden: boolean;
    doorNameHidden: boolean;
    hintKey: string;
}
export function selectionPlan(input: SelectionInput): SelectionPlan {
    if (!input.expansion) {
        return {
            addDisabled: input.busy || !input.selected,
            preparing: false,
            parentHidden: true,
            doorNameHidden: true,
            hintKey: ''
        };
    }
    const chosen = input.target === '';
    const zone = newZoneRequest({
        expansion: true,
        target: input.target,
        parent: input.parent,
        doorName: input.doorName
    });
    // 一份候选选中后才开始算落点，算完之前它和「这间房本来就不能放」长得一样：分开说，
    // 调用方才知道一次确认是该等一下还是该改选。
    const blocked = !!(input.busy || !input.selected || input.veto || (chosen && !zone));
    const pending = !input.placement || !input.placementReady;
    return {
        addDisabled: blocked || pending,
        preparing: !blocked && pending,
        parentHidden: !chosen,
        doorNameHidden: !chosen,
        // 选了“新区域”，房间就是新区域的第一间：说同区扩建的规则只会让作者以为它进不了新区域。
        hintKey: chosen ? 'mapNativeLibrary.newZoneFirstRoom' : 'mapNativeLibrary.extendOrCreateZone'
    };
}
export function pickerCandidates(templates: readonly RoomPickerTemplate[], saved: readonly RoomPickerTemplate[]): RoomPickerTemplate[] {
    return [
        ...templates.map(template => ({...template})),
        ...saved.map(template => ({
            ...template,
            libraryCategory: (template.project?.rooms.length ?? 0) > 1 ? 'module' : 'standalone',
            environment: 'saved'
        }))
    ];
}
