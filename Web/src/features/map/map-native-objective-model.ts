import type {ObjectiveContext} from '../../forge/map/map-native-objective-context.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {fixedItemName} from '../../forge/map/map-fixed-placement.ts';
import {isNativeBlock, nativeNumber, nativeObjects, nativeString} from '../../forge/map/map-native-values.ts';
import type {NativeDataBlock, NativeGameData, NativeGameDocument} from '../../forge/map/map-native-types.ts';
import {
    editPowerCellObjective,
    editSurvivalObjective,
    editTerminalGatherObjective,
    editTimedTerminalObjective,
    editUplinkObjective
} from '../../forge/map/map-native-objective.ts';
import {nativeTextResource} from '../../forge/map/map-native-text.ts';
import {readTextResource, type TextResourceContract} from '../../forge/text-resource.ts';
import type {NativeBindings} from '../../forge/map/map-native-codec.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {isRecord} from '../../forge/json.ts';
import type {Choice} from './inspector/map-fields.tsx';
import type {NativeBlock} from '../../forge/map/map-types.ts';
import type {NativeMutate} from './inspector/map-native-editor-model.ts';

/** 目标编辑器的纯判定：字段表、引用 token、保存前收集的改动。
 *  旧模块 `map-native-*-objective-ui.ts` 里的这些判定原来贴着 DOM 控件写；搬出来以后组件与测试
 *  读的是同一份，控件换成 React 不会顺手改掉规则。 */

/** 外壳交给叶子编辑器的写入入口；返回 false 表示这次改动被拒绝。 */
export type Mutate = NativeMutate;

/** 原生下拉里的“无”选项与缺失预设：`mapDoorInspector.none` 是原版没有这个引用时的取值。 */
// ---------------------------------------------------------------- 任务终端（类型 5）

/** 参考数据里的摆放就是当前选的区域：只有一个候选且不在维度里时才作为初值。 */
function nativeObjectGroups(value: JsonValue | undefined): NativeBlock[][] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw Error(t('authoringMessages.englisherrors.objectiveData'));
    return value.map(group => {
        if (!Array.isArray(group) || !group.every(isNativeBlock)) throw Error(t('authoringMessages.englisherrors.objectiveData'));
        return [...group];
    });
}

export function nativeObjectList(value: JsonValue | undefined): NativeBlock[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isNativeBlock)) throw Error(t('authoringMessages.englisherrors.objectiveData'));
    return [...value];
}

export type NativeObjectivePlacement = NativeBlock & {LocalIndex: number; DimensionIndex?: number; Weights?: Record<string, number>};
export function objectivePlacementGroups(value: JsonValue | undefined): NativeObjectivePlacement[][] {
    return nativeObjectGroups(value).map(group =>
        group.map(candidate => {
            const localIndex = nativeNumber(candidate.LocalIndex),
                dimensionIndex = nativeNumber(candidate.DimensionIndex);
            if (localIndex === undefined || (candidate.DimensionIndex !== undefined && dimensionIndex === undefined))
                throw Error(t('authoringMessages.englisherrors.placementInvalid'));
            const weights = candidate.Weights;
            let parsedWeights: Record<string, number> | undefined;
            if (weights !== undefined) {
                if (!isRecord(weights)) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
                parsedWeights = {};
                for (const [key, weight] of Object.entries(weights)) {
                    if (typeof weight !== 'number' || !Number.isFinite(weight)) throw Error(t('authoringMessages.englisherrors.placementInvalid'));
                    parsedWeights[key] = weight;
                }
            }
            return {
                ...candidate,
                LocalIndex: localIndex,
                ...(dimensionIndex === undefined ? {} : {DimensionIndex: dimensionIndex}),
                ...(parsedWeights === undefined ? {} : {Weights: parsedWeights})
            };
        })
    );
}

export function taskTerminalZoneValue(reference: NativeBlock): string {
    const placement = nativeObjectGroups(reference.ZonePlacementDatas).flat();
    return placement.length === 1 && (nativeNumber(placement[0].DimensionIndex) ?? 0) === 0 ? String(nativeNumber(placement[0].LocalIndex) ?? '') : '';
}

/** 选中区域的终端状态：没有终端时这一保存会新建，创建与复用是两条不同的按钮文案。 */
export function taskTerminalSelection(zones: readonly NativeBlock[], zoneValue: string) {
    const selected = zones.find(zone => String(nativeNumber(zone.LocalIndex) ?? '') === zoneValue);
    const createTerminal = !nativeObjects(selected?.TerminalPlacements).length;
    return {
        selected,
        createTerminal,
        label: selected && createTerminal ? t('mapNativeObjectiveUi.createAndConfigureATaskTerminalIn') : t('mapNativeObjectiveUi.saveTaskTerminalSettings')
    };
}

export interface TerminalObjectiveDraft {
    zoneValue: string;
    command: string;
    description: TextResourceContract;
    outputs: TextResourceContract[];
    rule: string;
    scan: string;
}
/** 保存时收集的字段；`createTerminal` 由 `taskTerminalSelection` 决定，不属于输入值。 */
export function terminalObjectivePatch(draft: TerminalObjectiveDraft) {
    return {
        zoneIndex: draft.zoneValue === '' ? NaN : Number(draft.zoneValue),
        command: draft.command,
        description: draft.description,
        outputs: draft.outputs,
        commandRule: Number(draft.rule),
        scanId: draft.scan === '' ? NaN : Number(draft.scan)
    };
}

// ---------------------------------------------------------------- 设施目标（类型 0/1/2/10）

export interface FacilityObjectivePatch {
    [key: string]: JsonValue | undefined;
    ActivateHSU_ItemFromStart?: number;
    ActivateHSU_ItemAfterActivation?: number;
    ActivateHSU_BringItemInElevator?: boolean;
    ActivateHSU_MarkItemInElevatorAsWardenObjective?: boolean;
    ActivateHSU_StopEnemyWavesOnActivation?: boolean;
    ActivateHSU_ObjectiveCompleteAfterInsertion?: boolean;
    ActivateHSU_RequireItemAfterActivationInExitScan?: boolean;
}

/** 只写与原值不同的字段：一个都没改时返回空对象，调用方不提交。 */
export function facilityObjectivePatch(
    objective: NativeDataBlock,
    checks: Readonly<Record<string, boolean>>,
    items: Readonly<Record<string, number>> = {}
): FacilityObjectivePatch {
    const patch: FacilityObjectivePatch = {};
    for (const [key, value] of Object.entries(checks)) if (value !== !!objective[key]) patch[key] = value;
    for (const [key, value] of Object.entries(items)) if (value !== (nativeNumber(objective[key]) ?? 0)) patch[key] = value;
    return patch;
}

// ---------------------------------------------------------------- 中央发电机组（类型 9）

export interface GeneratorObjectiveDraft {
    generators: number;
    cells: number;
    fogSteps: readonly NativeBlock[];
    fogChanged: boolean;
}
export interface GeneratorObjectivePatch {
    generatorCount?: number;
    cellCount?: number;
    fogSteps?: NativeBlock[];
}
/** 雾步骤是整份写回：只有编辑过步骤（改字段、增删）才带上。中段扫描是目标“当……时”里的一项，不在这里。 */
export function generatorObjectivePatch(objective: NativeDataBlock, draft: GeneratorObjectiveDraft): GeneratorObjectivePatch {
    const edit: GeneratorObjectivePatch = {};
    if (draft.generators !== (nativeNumber(objective.CentralPowerGenClustser_NumberOfGenerators) ?? 0)) edit.generatorCount = draft.generators;
    if (draft.cells !== (nativeNumber(objective.CentralPowerGenClustser_NumberOfPowerCells) ?? 0)) edit.cellCount = draft.cells;
    if (draft.fogChanged) edit.fogSteps = [...draft.fogSteps];
    return edit;
}

// ---------------------------------------------------------------- 收集/取回物品（类型 3/6）

type ObjectiveBlockReference = NativeBlock & {$ref: 'block'; id: string};
type ObjectiveItemReference = number | ObjectiveBlockReference;
type AuthoredBlockBinding = NativeBindings['blocks'][string];
export interface ItemObjectiveModel {
    catalog: Map<number, NativeDataBlock>;
    eligible: Set<number>;
    sourceIds: Set<number>;
    authoredItems: readonly (readonly [string, AuthoredBlockBinding])[];
    /** 工程里的作者 Item 编号，原版数字物品为 null。 */
    authorOf(token: string): string | null;
    authoredBlock(authorId: string): NativeDataBlock | undefined;
    /** 编辑视图里的引用（数字或 `$ref`）归一到同一个 token：作者块用工程 id，原版物品用它的数字。 */
    tokenOf(entry: unknown): string;
    referenceOf(token: string): ObjectiveItemReference;
    labelOf(token: string): string;
    choices(): Choice[];
}

/**
 * 物品目标的物品字段是原生引用：没被作者接管的物品是原版数字，作者块在工程层是 `{$ref:'block'}`、
 * 在编译视图里是绑定后的编号（`forge/map/map-native-codec.ts` 只保留这一种表示）。编辑器把两种层里的
 * 值都归一到同一个 token——作者块用工程 id，原版物品用它的数字——保存时写回引用本身，作者改过或
 * 复制出来的 Item 因此不会被文本行降级成裸数字。
 */
export function itemObjectiveModel(game: NativeGameDocument, data: NativeGameData, type: number): ItemObjectiveModel {
    const items = data.Item?.Blocks ?? [];
    const catalog = new Map<number, NativeDataBlock>(items.map(item => [item.persistentID, item]));
    const slot = type === 3 ? 7 : 8;
    const eligible = new Set<number>(items.filter(item => nativeNumber(item.inventorySlot) === slot).map(item => item.persistentID));
    const sourceIds = new Set<number>(
        (data.WardenObjective?.Blocks ?? [])
            .filter(block => nativeNumber(block.Type) === type)
            .flatMap(block => {
                if (type !== 3)
                    return Array.isArray(block.Retrieve_Items) ? block.Retrieve_Items.filter((entry): entry is number => typeof entry === 'number') : [];
                const gatherId = nativeNumber(block.Gather_ItemId);
                return gatherId === undefined ? [] : [gatherId];
            })
    );
    const bindings = game.bindings?.blocks ?? {};
    const authoredItems = Object.entries(bindings).filter((entry): entry is [string, AuthoredBlockBinding] => entry[1].type === 'Item');
    const authorIdOfCompiled = new Map<number, string>(authoredItems.map(([authorId, row]) => [row.id, authorId]));
    const authorOf = (token: string) => (bindings[token]?.type === 'Item' ? token : null);
    const authoredBlock = (authorId: string) => {
        const binding = bindings[authorId];
        return binding?.type === 'Item' ? game.blocks.Item?.find(block => block.persistentID === binding.id) : undefined;
    };
    const tokenOf = (entry: unknown): string => {
        if (typeof entry === 'number') return authorIdOfCompiled.get(entry) ?? String(entry);
        return isRecord(entry) && entry.$ref === 'block' && typeof entry.id === 'string' ? entry.id : String(entry);
    };
    const referenceOf = (token: string): ObjectiveItemReference => {
        const authorId = authorOf(token);
        return authorId ? {$ref: 'block', id: authorId} : Number(token);
    };
    const labelOf = (token: string) => {
        const authorId = authorOf(token);
        if (authorId) return `${nativeString(authoredBlock(authorId)?.name) || authorId} · ${authorId} · ${t('mapNativeItemObjectiveUi.authoredItem')}`;
        const id = Number(token),
            item = catalog.get(id);
        return item
            ? `${fixedItemName({itemId: id, publicName: nativeString(item.publicName), name: nativeString(item.name)})} · ${!eligible.has(id) ? t('mapNativeItemObjectiveUi.slotMismatchVerify') : sourceIds.has(id) ? t('mapNativeItemObjectiveUi.usedByThisObjectiveTypeInNative') : t('mapNativeItemObjectiveUi.sameSlotRequiresGameValidation')}`
            : t('mapNativeItemObjectiveUi.unknownItemID') + id;
    };
    const choices = (): Choice[] => [
        ...authoredItems.map(([authorId]): Choice => [authorId, labelOf(authorId)]),
        ...[...eligible].map((id): Choice => [String(id), labelOf(String(id))])
    ];
    return {catalog, eligible, sourceIds, authoredItems, authorOf, authoredBlock, tokenOf, referenceOf, labelOf, choices};
}

/** 收集目标自己的三个数量字段：`key` 是 `editGatherObjective` 的参数名，`native` 是原生字段，`labelKey` 是文案。 */
export const gatherNumberFields: readonly (readonly [string, string, string])[] = [
    ['requiredCount', 'Gather_RequiredCount', 'mapNativeItemObjectiveUi.requiredCount'],
    ['spawnCount', 'Gather_SpawnCount', 'mapInspector.countMode'],
    ['maxPerZone', 'Gather_MaxPerZone', 'mapNativeItemObjectiveUi.maximumPerZone']
];

export interface ItemObjectiveDraft {
    numbers?: Readonly<Record<string, number>>;
    itemToken?: string;
    itemsText?: string;
    override: boolean;
}
export interface ItemObjectivePatch {
    requiredCount?: number;
    spawnCount?: number;
    maxPerZone?: number;
    itemId?: ObjectiveItemReference;
    items?: ObjectiveItemReference[];
    overrideNoRequiredItemsForExit?: boolean;
}
/**
 * 保存前收集的改动与两处判定：数字只写变化过的；物品引用写回 `$ref` 或原版数字。
 * 物品表里不存在的物品必须报错而不是静默丢掉；槽位不同只是提示，不拦。
 */
export function itemObjectivePatch(model: ItemObjectiveModel, type: number, objective: NativeDataBlock, draft: ItemObjectiveDraft): ItemObjectivePatch {
    const patch: ItemObjectivePatch = {};
    for (const [key, native] of gatherNumberFields) {
        const value = draft.numbers?.[key];
        if (value === undefined || value === nativeNumber(objective[native])) continue;
        if (key === 'requiredCount') patch.requiredCount = value;
        else if (key === 'spawnCount') patch.spawnCount = value;
        else if (key === 'maxPerZone') patch.maxPerZone = value;
    }
    if (type === 3 && draft.itemToken !== undefined && draft.itemToken !== model.tokenOf(objective.Gather_ItemId))
        patch.itemId = model.referenceOf(draft.itemToken);
    const originalItems = Array.isArray(objective.Retrieve_Items) ? objective.Retrieve_Items : [];
    const originalText = originalItems.map(model.tokenOf).join('\n');
    if (type === 6 && draft.itemsText !== undefined && draft.itemsText !== originalText)
        patch.items = draft.itemsText.trim()
            ? draft.itemsText
                  .split(/\r?\n/)
                  .filter(line => line.trim())
                  .map(line => model.referenceOf(line.trim()))
            : [];
    // 只拦引用了物品表里不存在的物品；槽位和原版不同的物品照写，标签上标出「槽位不同，需进游戏验证」。
    const missing = (entry: ObjectiveItemReference) => (typeof entry === 'number' ? !model.catalog.has(entry) : !model.authorOf(entry.id));
    if (patch.itemId !== undefined && missing(patch.itemId)) throw Error(t('mapNativeItemObjectiveUi.itemNotInTable'));
    if (patch.items) {
        const preserved = new Set<string>(originalItems.map(model.tokenOf));
        for (const entry of patch.items) if (missing(entry) && !preserved.has(model.tokenOf(entry))) throw Error(t('mapNativeItemObjectiveUi.itemNotInTable'));
    }
    if (draft.override !== !!objective.OverrideNoRequiredItemsForExit) patch.overrideNoRequiredItemsForExit = draft.override;
    return patch;
}

// ---------------------------------------------------------------- 计时/序列目标（类型 7/8/11/12/13/14/15）

export interface ParameterObjectiveField {
    key: string;
    native: string;
    labelKey: string;
    kind?: 'integer' | 'text' | 'seconds' | 'resource';
    options?: readonly (readonly [number, string])[];
    min?: number;
}
export const parameterWavePositions: readonly (readonly [number, string])[] = [
    [0, 'mapNativeTimedObjectiveUi.relativeToClosestLivingPlayer'],
    [1, 'mapNativeTimedObjectiveUi.suppliedNodeZone'],
    [2, 'mapNativeTimedObjectiveUi.suppliedNode'],
    [3, 'mapNativeTimedObjectiveUi.positionOnSuppliedNode'],
    [4, 'mapNativeTimedObjectiveUi.closestToSuppliedNodeNotBetweenPlayers'],
    [5, 'mapNativeTimedObjectiveUi.spawnPoints'],
    [6, 'mapNativeTimedObjectiveUi.elevatorDirection']
];
const uplinkFields: readonly ParameterObjectiveField[] = [
    {key: 'verificationRounds', native: 'Uplink_NumberOfVerificationRounds', labelKey: 'mapNativeTimedObjectiveUi.verificationRounds'},
    {key: 'terminalCount', native: 'Uplink_NumberOfTerminals', labelKey: 'mapNativeTimedObjectiveUi.terminalCount'},
    {key: 'waveSpawnType', native: 'Uplink_WaveSpawnType', labelKey: 'mapNativeTimedObjectiveUi.waveSpawnLocationRule', options: parameterWavePositions}
];
export type ParameterObjectivePatch = Readonly<Record<string, unknown>>;
type ParameterObjectiveEdit = (game: NativeGameDocument, data: NativeGameData, target: ObjectiveContext, patch: ParameterObjectivePatch) => void;
export interface ParameterObjectiveForm {
    /** 类型 14 没有参数字段，也就没有写入函数。 */ edit?: ParameterObjectiveEdit;
    fields: readonly ParameterObjectiveField[];
}
const parameterNumber = (patch: ParameterObjectivePatch, key: string): number | undefined => (typeof patch[key] === 'number' ? patch[key] : undefined);
const parameterString = (patch: ParameterObjectivePatch, key: string): string | undefined => (typeof patch[key] === 'string' ? patch[key] : undefined);
const parameterText = (patch: ParameterObjectivePatch, key: string): TextResourceContract | undefined =>
    patch[key] === undefined ? undefined : readTextResource(patch[key]);
const editPowerCellParameters: ParameterObjectiveEdit = (game, data, target, patch) =>
    editPowerCellObjective(game, data, target, {cellCount: parameterNumber(patch, 'cellCount')});
const editTerminalGatherParameters: ParameterObjectiveEdit = (game, data, target, patch) =>
    editTerminalGatherObjective(game, data, target, {
        spawnCount: parameterNumber(patch, 'spawnCount'),
        requiredCount: parameterNumber(patch, 'requiredCount'),
        command: parameterString(patch, 'command'),
        commandHelp: parameterText(patch, 'commandHelp'),
        downloadingText: parameterText(patch, 'downloadingText'),
        downloadCompleteText: parameterText(patch, 'downloadCompleteText'),
        downloadTime: parameterNumber(patch, 'downloadTime')
    });
const editSurvivalParameters: ParameterObjectiveEdit = (game, data, target, patch) =>
    editSurvivalObjective(game, data, target, {
        timeToActivate: parameterNumber(patch, 'timeToActivate'),
        timeToSurvive: parameterNumber(patch, 'timeToSurvive'),
        timerTitle: parameterText(patch, 'timerTitle'),
        timerToActivateTitle: parameterText(patch, 'timerToActivateTitle')
    });
const editUplinkParameters: ParameterObjectiveEdit = (game, data, target, patch) =>
    editUplinkObjective(game, data, target, {
        verificationRounds: parameterNumber(patch, 'verificationRounds'),
        terminalCount: parameterNumber(patch, 'terminalCount'),
        waveSpawnType: parameterNumber(patch, 'waveSpawnType')
    });
const editTimedTerminalParameters: ParameterObjectiveEdit = (game, data, target, patch) =>
    editTimedTerminalObjective(game, data, target, {
        rounds: parameterNumber(patch, 'rounds'),
        terminalCount: parameterNumber(patch, 'terminalCount'),
        timePerRound: parameterNumber(patch, 'timePerRound'),
        timeForConfirmation: parameterNumber(patch, 'timeForConfirmation')
    });
export const parameterObjectiveForms: Readonly<Record<number, ParameterObjectiveForm>> = {
    7: {
        edit: editPowerCellParameters,
        fields: [{key: 'cellCount', native: 'PowerCellsToDistribute', labelKey: 'mapNativeTimedObjectiveUi.powerCellsToDistribute'}]
    },
    12: {
        edit: editTerminalGatherParameters,
        fields: [
            {key: 'spawnCount', native: 'GatherTerminal_SpawnCount', labelKey: 'mapNativeTimedObjectiveUi.terminalsToSpawn'},
            {key: 'requiredCount', native: 'GatherTerminal_RequiredCount', labelKey: 'mapNativeTimedObjectiveUi.requiredTerminalCount'},
            {key: 'command', native: 'GatherTerminal_Command', labelKey: 'mapNativeTimedObjectiveUi.objectiveDownloadCommandMayBeEmpty', kind: 'text'},
            {key: 'commandHelp', native: 'GatherTerminal_CommandHelp', labelKey: 'mapNativeTimedObjectiveUi.commandHelp', kind: 'resource'},
            {key: 'downloadingText', native: 'GatherTerminal_DownloadingText', labelKey: 'mapNativeTimedObjectiveUi.downloadingText', kind: 'resource'},
            {
                key: 'downloadCompleteText',
                native: 'GatherTerminal_DownloadCompleteText',
                labelKey: 'mapNativeTimedObjectiveUi.downloadCompleteText',
                kind: 'resource'
            },
            {
                key: 'downloadTime',
                native: 'GatherTerminal_DownloadTime',
                labelKey: 'mapNativeTimedObjectiveUi.downloadTimeSeconds1NativeDefault',
                kind: 'seconds',
                min: -1
            }
        ]
    },
    14: {fields: []},
    11: {
        edit: editSurvivalParameters,
        fields: [
            {key: 'timeToActivate', native: 'Survival_TimeToActivate', labelKey: 'mapNativeTimedObjectiveUi.timeBeforeActivationSeconds', kind: 'seconds'},
            {key: 'timeToSurvive', native: 'Survival_TimeToSurvive', labelKey: 'mapNativeTimedObjectiveUi.survivalTimeSeconds', kind: 'seconds'},
            {key: 'timerTitle', native: 'Survival_TimerTitle', labelKey: 'mapNativeTimedObjectiveUi.survivalTimerTitle', kind: 'resource'},
            {key: 'timerToActivateTitle', native: 'Survival_TimerToActivateTitle', labelKey: 'mapNativeTimedObjectiveUi.activationTimerTitle', kind: 'resource'}
        ]
    },
    8: {edit: editUplinkParameters, fields: uplinkFields},
    13: {edit: editUplinkParameters, fields: uplinkFields},
    15: {
        edit: editTimedTerminalParameters,
        fields: [
            {key: 'rounds', native: 'TimedTerminalSequence_NumberOfRounds', labelKey: 'mapNativeTimedObjectiveUi.sequenceRounds'},
            {key: 'terminalCount', native: 'TimedTerminalSequence_NumberOfTerminals', labelKey: 'mapNativeTimedObjectiveUi.terminalCount'},
            {key: 'timePerRound', native: 'TimedTerminalSequence_TimePerRound', labelKey: 'mapNativeTimedObjectiveUi.timePerRoundSeconds', kind: 'seconds'},
            {
                key: 'timeForConfirmation',
                native: 'TimedTerminalSequence_TimeForConfirmation',
                labelKey: 'mapNativeTimedObjectiveUi.confirmationTimeSeconds',
                kind: 'seconds'
            }
        ]
    }
};

/** 玩家文字保留全部语言；命令本身仍是普通字符串。 */
export function parameterFieldShownValue(game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, field: ParameterObjectiveField, value: unknown) {
    return field.kind === 'resource' ? nativeTextResource(game, data, value) : (value ?? '');
}

/** 只写与原值不同的字段：文本比展示值，其余比原生值（布尔没有原值时会写下 false，与旧实现一致）。 */
export function parameterObjectivePatch(
    game: Pick<NativeGameDocument, 'blocks'>,
    data: NativeGameData,
    fields: readonly ParameterObjectiveField[],
    objective: NativeDataBlock,
    values: Readonly<Record<string, unknown>>
): ParameterObjectivePatch {
    const patch: Record<string, unknown> = {};
    for (const field of fields) {
        const next = values[field.key];
        if (
            field.kind === 'resource'
                ? JSON.stringify(next === undefined ? undefined : readTextResource(next)) !==
                  JSON.stringify(parameterFieldShownValue(game, data, field, objective[field.native]))
                : next !== objective[field.native]
        )
            patch[field.key] = next;
    }
    return patch;
}
