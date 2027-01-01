import {z} from 'zod';
import type {MapRundown} from '../map-document.ts';
import {levelObjectSelection, type MapSelection} from '../map-selection.ts';
import type {LevelObjectSpec} from '../map-level-objects.ts';
import {objectiveKey} from '../map-objective-zones.ts';
import type {MapProject, MapRoom, NativeMapProject} from '../map-types.ts';
import type {NativeRoomCatalogTemplate} from '../map-catalog.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import {createNativeEditingView, submitNativeEdit, validateNativeAuthoring} from '../map-native-authoring.ts';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';
import type {RoomDoorProfile} from '../../room/room-door-match.ts';
import type {RoomSourceContext} from '../../room/room-library-sources.ts';
import type {ImpactLine} from '../map-object-delete.ts';
import type {ModelAttachmentSource} from '../../model-assembly.ts';
import type {SentryToolLock} from '../map-sentry-equipment.ts';
import type {WorkshopEquipmentItem} from '../../rundown-equipment-reference.ts';
import {interactionPointAtModelPose} from '../map-interaction-point.ts';
import {CommandFailure, type AnyPageCommand} from '../../lib/page-commands.ts';
import type {AuthoredEnemyVariant} from '../../enemy/enemy-native-blocks.ts';
import type {MechanismCatalog} from '../../mechanism-library.ts';
import type {LogicHostRequest} from '../../graph-host-lock.ts';
import type {GraphDocument} from '../../graph-document.ts';
import type {CustomSound} from '../../custom-sound.ts';

export type MapCommandTarget = MapSelection | ((project: MapProject) => MapSelection | undefined);

/** 地图命令的草稿：整份 Rundown 的副本，加上「当前关」（命令不写 `level` 时改的那一关；`level.add` 之后是新的那关）。 */
export interface MapCommandDraft {
    rundown: MapRundown;
    level: string | null;
    /** 本批最后一个可定位对象，提交成功后才交给画布。 */
    focus?(level: string | undefined, target: MapCommandTarget): void;
}

export function focusObject(draft: MapCommandDraft, level: string | undefined, spec: Pick<LevelObjectSpec, 'category' | 'target' | 'locator'>) {
    if (!draft.focus || spec.category === 'level' || spec.category === 'player') return;
    // 提交后草稿已失效，只留下对象地址，房间和终端序号从最终工程读取。
    const address = {category: spec.category, target: spec.target, locator: spec.locator && {...spec.locator}};
    draft.focus(level, project => levelObjectSelection(project, address));
}

export function focusObjective(draft: MapCommandDraft, level: string | undefined, layer: 0 | 1 | 2, chainId?: string) {
    draft.focus?.(level, {type: 'objective', id: objectiveKey({layer, chainId})});
}

/** 放置模型时能选的来源：原版模型库里能放的，加作者本机保存的模型（含导入和从社区取回存下的）；与放置面板的选择器同一份。 */
export interface MapModelChoice {
    id: string;
    name: string;
    kind: 'vanilla' | 'mine';
    canPlace: boolean;
    why?: string;
}
/** 关卡哨戒炮能用的炮：原版装备编号，或作者自己的哨戒炮工具作品（锁定当前版本）。 */
export interface MapSentryGear {
    vanilla: readonly {id: number; name: string}[];
    mine: readonly {key: string; name: string; lock: SentryToolLock}[];
}
/** One equipment work of the player, by the key a Rundown stores (`equipmentReferenceKey`). */
export interface MapEquipmentWork {
    key: string;
    kind: 'consumable' | 'sentry' | 'gear';
    item: WorkshopEquipmentItem;
}
/** 作者自建或社区的起始房间：只含它自己的工程（一间房加它的房间档案闭包）。 */
export interface CustomEntryTemplate {
    id: string;
    project: MapProject;
}
/** 命令读的外部输入：原版房间目录与门口档案、房间来源、原版数据。浏览器里由地图页提供，Node 里由构建器提供。 */
export interface MapCommandEnv {
    templates: readonly NativeRoomCatalogTemplate[];
    /** `level.add` 不指定起始房间时用的原版电梯。 */
    defaultEntry: string | null;
    profileOf(room: MapRoom): RoomDoorProfile;
    roomSources(): Promise<RoomSourceContext>;
    /** 作者自建、本机房间库或社区的起始房间（`level.add` 的 `entry` 不是原版模板时按这个 id 找）。 */
    customEntry(id: string): Promise<CustomEntryTemplate | null>;
    /** One of the author's enemy works, ready to go into a level (the map's enemy picker loads the same). */
    enemyWork(id: string): Promise<AuthoredEnemyVariant>;
    gameData(): Promise<NativeGameData>;
    /** 放置库里的敌人家族（`familyId`）。 */
    enemyFamilies: readonly string[];
    sentryGear(): Promise<MapSentryGear>;
    /** The player's equipment works (the same list the Rundown equipment page and the item source picker read). */
    equipmentWorks(): Promise<readonly MapEquipmentWork[]>;
    /** 一份锁定在这个宿主触发上的空行为（行为编辑器「新建行为」做的同一份）。 */
    hostedBehavior(request: LogicHostRequest, name: string): Promise<GraphDocument>;
    /** 放置模型时能选的来源（含此刻为何不能放）。 */
    modelChoices(): Promise<readonly MapModelChoice[]>;
    /** 一个模型编号的来源快照；找不到或不能放时抛带原因的错，快照就绪后命令才提交。 */
    modelSource(id: string): Promise<ModelAttachmentSource>;
    /** 读好一间房的地面（场景扫描只能放在地面上）；读不出时抛错。 */
    roomGround(roomId: string): Promise<void>;
    /** 作者自己音频库里的一段；没有或读不出为 undefined。 */
    audioClip(id: string): Promise<CustomSound | undefined>;
    /** 官方机关定义和它们的部件模板（页面加载阶段已校验）。 */
    mechanisms(): MechanismCatalog;
}
export type MapCommand = AnyPageCommand<MapCommandDraft, MapCommandEnv>;

export const levelParam = z.string().describe('Level (expedition) id; omitted = the current level').optional();
/** 区域随机规则与伴随敌人的角色参数：原版人口表里没有角色的敌人按它生成；原版有角色的敌人照原版，这个值不起作用。 */
export const ruleRoleParam = z
    .number()
    .int()
    .min(0)
    .describe(
        'Spawn role (eEnemyRole: 0 Melee, 1 Ranged, 2 Tank, 3 Lurker, 4 PureSneak, 5 Scout, 6 Patroller, 7 Hunter, 8 BirtherChild, 9 MiniBoss, 10 Boss), used only for an enemy vanilla never places in a zone (big-flyer, immortal-tank, nightmare-giant, nightmare-baby…); omitted = Melee. Ignored for enemies vanilla zones already use'
    );
export const notFound = (what: string, path: string) => new CommandFailure('NOT_FOUND', what + ' not found', path);

export function levelEntry(draft: MapCommandDraft, id?: unknown): MapRundown['expeditions'][number] {
    const key = typeof id === 'string' ? id : draft.level;
    if (!key) throw new CommandFailure('NO_DOCUMENT', 'No level is open; pass level or add one with level.add', 'level');
    const entry = draft.rundown.expeditions.find(row => row.id === key);
    if (!entry) throw notFound('Level ' + key, 'level');
    return entry;
}
export const levelOf = (draft: MapCommandDraft, id?: unknown): MapProject => levelEntry(draft, id).project;
export function roomOf(project: MapProject, id: string, path = 'room'): MapRoom {
    const room = project.rooms.find(row => row.id === id);
    if (!room) throw notFound('Room ' + id, path);
    return room;
}
export function zoneOf(project: MapProject, id: string, path = 'zone') {
    const zone = project.zones.find(row => row.id === id);
    if (!zone) throw notFound('Zone ' + id, path);
    return zone;
}
/** A wave of the level's wave list, or null for none. */
export function waveOrNone(project: MapProject, wave: string | null, path: string): void {
    if (wave !== null && !project.waves?.some(row => row.id === wave)) throw notFound('Wave ' + wave + ' (map_read "level/waves")', path);
}
/** 删除类命令的确认：有影响时调用方必须带回同一份影响清单，否则返回 CONFIRM_REQUIRED 和清单。 */
export function requireConfirmation(impact: readonly ImpactLine[], confirm: unknown): void {
    if (!impact.length) return;
    if (Array.isArray(confirm) && confirm.length === impact.length && confirm.every((row, index) => row === impact[index]!.code)) return;
    throw new CommandFailure('CONFIRM_REQUIRED', 'This change has side effects; pass confirm with the impact list to proceed', 'confirm', impact);
}
export const confirmParam = z
    .array(z.string().describe('The code of one impact line'))
    .describe('The impact codes returned by CONFIRM_REQUIRED, in the same order')
    .optional();
export const replaceWithParam = z
    .string()
    .describe(
        'Object id of the same kind that takes over every reference to the deleted object (cards, inputs, attached behaviors); omitted = references stay and turn red'
    )
    .optional();

/** 每次这一关的编辑提交前的收尾：回环行跟着房间走、交互点贴到它的外观模型上。界面编辑与命令批量共用。 */
export function settleLevelEdit(project: MapProject): void {
    if (project.roomLinks) {
        const rooms = new Set(project.rooms.map(room => room.id));
        project.roomLinks = project.roomLinks.filter(link => rooms.has(link.a.roomId) && rooms.has(link.b.roomId));
        if (!project.roomLinks.length) delete project.roomLinks;
    }
    if (project.interactionPoints)
        project.interactionPoints = project.interactionPoints.map(point => interactionPointAtModelPose(point, project.placedModels ?? []));
}

/** 命令共用：取原版数据（prepare 用）、把抛出的错误变成命令失败、在原生视图副本上做一次原生编辑再按面板的同一条路交回工程。 */
export const gameData = async (_args: unknown, env: {gameData(): Promise<NativeGameData>}) => env.gameData();
const failure = (path: string) => (error: unknown) => {
    if (error instanceof CommandFailure) throw error;
    throw new CommandFailure('FAILED', errorMessage(error), path);
};
/** The level as a native project (the authoring layer the objective and dimension functions take); throws when it has none. */
export const nativeProject = (project: MapProject): NativeMapProject => {
    validateNativeAuthoring(project);
    return project;
};
export function attempt<T>(path: string, work: () => T): T {
    try {
        return work();
    } catch (error) {
        return failure(path)(error);
    }
}
/** 一次原生编辑：在原生视图的副本上改，再按面板的同一条路交回工程。 */
export function nativeEdit<T>(project: MapProject, data: NativeGameData, path: string, edit: (game: NativeEditingDocument) => T): T {
    return attempt(path, () => {
        const before = createNativeEditingView(project, data),
            game = deepCopyForgeJson(before);
        const result = edit(game);
        Object.assign(project, submitNativeEdit(project, before, game, data));
        return result;
    });
}
