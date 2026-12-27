import type {NativeBlock} from './map-types.ts';
import type {NativeBindings} from './map-native-codec.ts';
import type {JsonValue} from '../contracts.ts';

export type NativeDataBlock = NativeBlock & {persistentID: number; name?: string; internalEnabled?: boolean};

export type NativeDataFile = NativeBlock & {Blocks: NativeDataBlock[]; LastPersistentID?: number};

export type NativeGameData = Record<string, NativeDataFile | undefined> & {Rundown: NativeDataFile};

interface NativeCatalogFile {
    file: string;
    blocks: number;
    sha256: string;
}

export interface NativeExpeditionPreset {
    id: string;
    name: string;
    rundownId: number;
    tier: string;
    index: number;
}

export interface NativeGameCatalog {
    format: 'infini-gtfo-game-catalog';
    version: string;
    source: NativeBlock;
    files: Record<string, NativeCatalogFile>;
    presets: NativeExpeditionPreset[];
    enemies: {id: string; dataId?: number}[];
}

interface NativeGenerationRules {
    generationIssues?: import('./map-generation-checks.ts').MapGenerationIssue[];
    generation?: import('./map-generation-compile.ts').CompiledMapGeneration;
    version: string;
    signature: string;
    warnings: string[];
    diagnostics?: import('./map-rule-diagnostics.ts').NativeRuleDiagnostic[];
    compositeDoorLocks?: string[];
    /** 作者挂在关卡对象上的行为图里，被「开门」或「解锁门」卡点名的门地址（`door/<维>/<层>/<区>/security`）。 */
    behaviorDoorOpeners?: string[];
    /** 自建房里放了发电机组摆放位的房间资源键（区域的 `CustomGeomorph`）：游戏照摆放位生成发电机组，宿主检查认它们。 */
    generatorClusterRooms?: string[];
    /** 作者摆了发电机组的区域（`<布局编号>:<区域序号>`）：机组出在摆的位置上，宿主检查跳过它们。 */
    generatorClusterZones?: string[];
}

export interface NativeGameDocument {
    version: string;
    presetId: string;
    tier: string;
    level: NativeBlock;
    blocks: Record<string, NativeDataBlock[]>;
    rules?: NativeGenerationRules;
    bindings?: NativeBindings;
    source?: NativeBlock;
    privateEnemyGroups?: number[];
    /** Generation-time enemies referenced by the fixed-placement document, outside the native population table. */
    fixedEnemyTypes?: number[];
}

export interface NativeDependency {
    type: string;
    id: number;
    block: NativeDataBlock;
}

/** The authored rows in the legacy native export, before the package writer assigns stable IDs. */
export interface NativeOwnedBlock {
    type: string;
    id: number;
    sourceId: number;
    expeditionId?: string;
}

export interface NativeEditingDocument extends NativeGameDocument {
    bindings: NativeBindings;
    editingModuleLayouts?: number[];
}

export type NativeReferenceVisitor = (type: string, id: number, parent: NativeBlock | JsonValue[], key: string | number, path: (string | number)[]) => void;
