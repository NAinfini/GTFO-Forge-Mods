import type {MapProject} from './map-types.ts';
import type {RundownLoadout} from './rundown-loadout.ts';
import type {RundownPlayerValues} from './rundown-player.ts';
import type {RundownEquipmentReference} from '../rundown-equipment-reference.ts';
import type {RoomLibraryArchive} from '../room/room-library-model.ts';
import type {StoredPackIdentity} from '../content-identity.ts';
import type {TextLanguage, TextResourceContract} from '../text-resource.ts';
import {errorMessage} from '../json.ts';

/** 整份 Rundown 的安装包信息，只在 Rundown 上存一份（概况页编辑，导出与社区发布只读）。读取一律走
 *  `rundown-package.ts` 的 `rundownPackageInfo`：显示名称就是 Rundown 名字，介绍就是 Rundown 简介。 */
export interface MapPackageSettings {
    /** 仅在槽位模式使用，切换后保留所选。 */
    menuSlot?: number;
    /** slot 与 single 使用 Forge 菜单，mtfo 由游戏读取 GameSetup。 */
    menuMode?: 'slot' | 'single' | 'mtfo';
    /** 团队名、安装包名与版本（在导出表单里填）；团队名填好之前不存。 */
    identity?: StoredPackIdentity;
    /** 作者另加的 Thunderstore 依赖（`作者-包名-1.0.0`）；不填为空。 */
    extraDependencies?: string[];
    /** 主页链接；不填为空。 */
    websiteUrl?: string;
    /** 作者改写的说明文档（Markdown）；不存时导出按简介和关卡列表自动写。 */
    readme?: string;
    /** 安装包封面：256×256 PNG 的 data URL；不存时导出画默认封面。 */
    icon?: string;
}

/** 作品发过的一个地图自有块号（合同 §4.5 Q2）：哪张原生表、当前占用它的来源（关卡、表、编译期编号）与站点发的数字。 */
export interface MapContentId {
    type: string;
    source: string;
    number: number;
}

/** 从社区库导入的 Rundown 的来源。Where a rundown came from when it was imported from the community library. */
export interface MapCommunityOrigin {
    publicationId?: string;
    shared?: boolean;
}
/** 持久化 Rundown 里的一关。One expedition inside a persisted rundown document. */
export interface MapExpedition {
    id: string;
    project: MapProject;
    publicationId?: string;
    exportEnabled?: boolean;
    /** Derived at export selection; preserves omitted slots. */ exportSlot?: number;
    /** 这关怎么解锁（`rundown-unlock.ts`）；没有就是一开始就能玩。 */
    unlock?: import('./rundown-unlock.ts').LevelUnlock;
}
/** 地图页读写的 Rundown 文档。The persisted rundown document as the map page reads and writes it. */
export interface RundownTierUnlock {
    MainSectors: number;
    SecondarySectors: number;
    ThirdSectors: number;
    AllClearedSectors: number;
}
export interface MapRundown {
    format: 'infini-gtfo-rundown';
    /** The Rundown name in the author's primary language: always `nameText.texts[nameText.primaryLanguage]` when `nameText` exists. */
    name: string;
    /** The Rundown name per language; the game shows its own language's column. Absent: `name` is the only language. */
    nameText?: TextResourceContract;
    description?: string;
    /** Rundown 文本的默认语言；未设置时跟随玩家的游戏语言。 */
    defaultTextLanguage?: TextLanguage;
    expeditions: MapExpedition[];
    tiers?: string[];
    weapons?: RundownEquipmentReference[];
    /** Only on a published Rundown: its equipment, copied into the importer's workshop on import. */ carriedEquipment?: import('../rundown-equipment-reference.ts').CarriedEquipment[];
    loadout: RundownLoadout;
    /** 玩家基础数值（PlayerDataBlock），只存改过的值；整包一份（`rundown-player.ts`）。 */
    player?: RundownPlayerValues;
    /** 层级解锁：到达 B–E 层要先通关的区块数（ReqToReachTier*）；有任何一层写了数就启用，没有就是原版的不设限。 */
    tierUnlock?: Partial<Record<'B' | 'C' | 'D' | 'E', RundownTierUnlock>>;
    /** 故事板文字（StorytellingData）：地表简介、文字记录、外景关标题，原样写进导出。 */
    story?: {surfaceDescription?: string; textLog?: string; externalTitle?: string};
    roomLibrary?: RoomLibraryArchive;
    community?: MapCommunityOrigin;
    packageSettings?: MapPackageSettings;
    /** 自定义任务品（原版搬运物底座 + 模型外观），整份 Rundown 共用（`map-carry-items.ts`）。 */
    carryItems?: import('../device/carry-item.ts').CarryItem[];
    /** 第一次导出或发布时站点发给地图自有块的稳定 ID 与号，按稳定 ID 存；之后的编辑沿用。来源变了的块接手同表里空出来的号，
     *  所以改作品不再向站点要新号；行从不删除（`rundown-pack.ts` 的 `assignContentSlots`）。 */
    contentIds?: Record<string, MapContentId>;
}
/** Rundown 文档库的一行：本地草稿与恢复出的条目。One row of the rundown document store. */
export interface StoredProjectRecord {
    key: string;
    id: string;
    name: string;
    updatedAt: number;
    source?: string;
    error?: Error | string;
    /** 存储元数据里的关卡数。Level count from the stored document metadata. */
    levels?: number;
    community?: MapCommunityOrigin | null;
    /** 存储里这份作品选的主菜单位置（「只显示这一份」时没有）。 */
    menuSlot?: number;
}
/** 读不出来的本地 Rundown 带着它的错误；列表与设置都按它只给删除入口。A corrupt row carries its read error. */
export function corruptLocalRundown(record: StoredProjectRecord | undefined): string | null {
    if (!record || !record.error) return null;
    return errorMessage(record.error);
}
