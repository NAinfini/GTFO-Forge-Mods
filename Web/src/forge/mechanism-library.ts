import type {JsonValue} from './contracts.ts';
import {assertForgeJson, isRecord, errorMessage} from './json.ts';
import {behaviorHostMisfit, type GraphDocument} from './graph-document.ts';
import {hostLockWritesDocument, lockToHost} from './graph-host-lock.ts';
import {formatMapObjectReference, type MapObjectCategory} from './map-object-address.ts';
import {levelObjectMountHost, mapHostLockable} from './map/map-mounts.ts';
import {mapLevelObjectCategories} from './map/map-level-objects.ts';
import type {NativeGameData} from './map/map-native-types.ts';
import {requireRuntime, runtimeFields, runtimeText} from './runtime-fields.ts';
import {secondsFromTicks, ticksFromSeconds} from './tick-time.ts';
import {requiredText, type LanguageText, type LanguageTexts} from './template-text.ts';
import {acceptsTagNames, templateCopy, type ForgeTemplate} from './template-library.ts';
import type {CatalogEntry, CatalogText} from './lib/catalog-entry.ts';
import {forgeVariableCapabilityIds, forgeVariableDeclarationIds} from './variable-lowering.ts';
import {formatVersion} from './forge-version.ts';
import {isTextResource, singleTextResource, textLanguageOf, type TextResourceContract} from './text-resource.ts';
import {getLanguage, t} from '../shared/i18n/i18n.ts';

/** 机关定义：`catalog/mechanisms/m-*.json`，一件由几个物品协作的内容（合同 §3.3「机关」）。部件是普通模板或一条普通原版效果，定义只说
 *  「哪个格子填进哪个部件的哪个空」「哪几张卡收发同一条本机关消息」「哪几张声明卡共用一条关卡变量」。放下时展开成普通行为、
 *  挂载与关卡变量（`map/map-features.ts`），导出和运行时不认识机关。文字只在 `Web/locales/<语言>/mechanisms.json`：
 *  `<id>.label`、`<id>.description`、`<id>.slot.<格子>`、`<id>.value.<数值>`、`<id>.message.<消息>`。
 *  官方与玩家定义共用这一个读取器和校验器，读取器不问来源。 */

const mechanismFormat = 'gtfo-forge-mechanism';
const MECHANISM_ID = /^m-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ROW_ID = /^[a-z][a-z0-9_]*$/;
/** 发收消息的三张卡：`message` 是结构参数。 */
export const mechanismMessageCapabilities: readonly string[] = [
    forgeVariableCapabilityIds.emit,
    forgeVariableCapabilityIds.messageReceived,
    'forge.control.flow.wait_event'
];
/** 部件文档里本机关消息的占位名：本身合规，模板校验能过；放下时 `local` 换成实例号。 */
const localMessagePrefix = 'mech.local.';
export const mechanismInstanceMessage = (token: string, id: string): string => `mech.${token}.${id}`;
export const mechanismInstancePrefix = (token: string): string => `mech.${token}.`;
/** 实例号：消息名的一段，所以字母开头。 */
export const mechanismTokenPattern = /^[a-z][a-z0-9]{5}$/;

/** 原版事件部件写在哪种挂点上：终端上新加的一条指令（宿主格子选终端）、区域入口门打开时或门的扫描完成时（宿主格子选门）、
 *  目标开始或完成时（`objective` 空选哪一层的目标）。 */
export const mechanismEventHosts = ['terminal-command', 'door-open', 'door-scan', 'objective-start', 'objective-complete'] as const;
export type MechanismEventHost = (typeof mechanismEventHosts)[number];
/** 由宿主格子选对象的挂点，和格子要收的对象类别。 */
export const mechanismEventHostCategory: Partial<Record<MechanismEventHost, 'terminal' | 'door'>> = {
    'terminal-command': 'terminal',
    'door-open': 'door',
    'door-scan': 'door'
};
/** 原版事件部件能填的空：原版效果的普通字段（与效果表单的 `ControlEventOptions` 同名、同单位），加上挂点自己的空
 *  （终端指令名 `command`、目标层 `objective`：main / secondary / third）。`dimension` 是维度序号，由「维度」资源值填。 */
export const mechanismEventInputs = {
    command: 'text',
    objective: 'text',
    delay: 'number',
    seconds: 'number',
    count: 'number',
    dimension: 'number',
    clearDimension: 'flag',
    message: 'text',
    returnMessage: 'text'
} as const;
export type MechanismEventInput = keyof typeof mechanismEventInputs;
/** 机关能写的原版效果：字段都在上面那张表里的那几种（其余效果要选波次、扫描、声音等，留给效果表单）。 */
export const mechanismEventActions = [
    'message',
    'lights-off',
    'lights-on',
    'stop-wave',
    'timer-add',
    'reset-timer',
    'complete-objective',
    'step-objective',
    'win',
    'dimension-flash',
    'dimension-warp',
    'clear-dimension'
] as const;
/** 一个原版事件部件：效果种类、挂点和各空的默认值（null 是没有默认、必须由一个值来填）。 */
export interface MechanismEventPart {
    action: (typeof mechanismEventActions)[number];
    on: MechanismEventHost;
    inputs: Readonly<Partial<Record<MechanismEventInput, JsonValue>>>;
}
export interface MechanismPart {
    id: string;
    /** 行为部件：一份普通模板。和 `event` 二选一。 */
    template?: string;
    /** 原版事件部件：放下时往挂点写一条普通原版效果（`map/map-event-hosts.ts`），导出走原版事件的路。 */
    event?: MechanismEventPart;
    /** 这个部件挂整关；否则由一个 `as:'host'` 的格子决定挂在谁身上。 */
    host?: 'level';
    /** 跟着另一个部件装：那个部件不装时这个也不装（一个选项的收起与刷波跟着选项本身）。 */
    with?: string;
    /** 由一个选项值决定装不装：那个值选的是 `is` 里的一项才装（「击杀怎么算」选「任何敌人」才装不分种类的击杀部件）。 */
    when?: {value: string; is: readonly string[]};
}
export type MechanismSlotBind = {part: string; as: 'host'} | {part: string; input: string};
export interface MechanismSlot {
    id: string;
    label: LanguageText;
    /** 能填进来的具名对象类别（`MapLevelObject.category`）。 */
    accepts: readonly string[];
    /** 一组物品：每个物品一条挂载，文档只有一份；只能绑一个部件。 */
    many?: true;
    /** 可以空着：空着时它绑到的部件整个不装（`mechanismAbsentParts`）。 */
    optional?: true;
    /** 可选格子空着时不拿掉部件，只让它填的空改填这个格子（必填、单选、同类）的对象：部件照装，这一个空像没有分开选一样
     *  （定时终端序列的接收终端 3、4 空着时就是终端 1、2）。读回时和那个格子同一个对象就算空着。 */
    fallback?: string;
    /** 有先后的一组（只用于 `many` 且绑宿主的格子）：每条挂载的 `position` 空写它是第几个（从 1 起），`count` 空写一共几个。 */
    order?: {position: string; count: string};
    bind: readonly MechanismSlotBind[];
}
export interface MechanismChoice {
    id: string;
    label: LanguageText;
}
export interface MechanismValue {
    id: string;
    label: LanguageText;
    /** 要从本关或原版表里选的一份资源（`mechanismValueResources`）。资源引用类（`mechanismReferenceResource`：本关的刷怪波次、
     *  本关的一层目标、本关的场景扫描）没有默认值，写进绑定空的是资源引用；`enemy`（一组敌人，本关自建的或原版的，可以选多个）
     *  交的就是一列资源引用，原样写进空；`enemy-kind`（一类敌人，`family:<种类>`）交一个资源引用，写进空的是只有这一项的列表。
     *  两者写进的都是「敌人是不是其中一种」的 `types`（`mechanismValueStored`），模板里那个空的默认是一个列表。
     *  资源值都要选，除非标了 `optional`；它绑的部件这次不装时不用选。 */
    resource?: MechanismValueResource;
    /** 资源可以不选：不选时它绑到的部件整个不装。 */
    optional?: true;
    /** 从几个选项里选一个：存的是选项 id（文字），文字键 `<id>.choice.<数值>.<选项>`。 */
    choices?: readonly MechanismChoice[];
    /** 放下时的初值，盖过模板默认（三个档位按钮各自的档位）；表单没填就用它。数值按作者读写的单位写（见 `unit`）。 */
    default?: JsonValue;
    /** `bind` 可以是空的：只用来决定哪些部件装（部件的 `when`）的选项值，不写进任何空，此刻的值从装着哪个部件读出来（`mechanismGateValue`）。 */
    /** 绑定的空存的是 tick：表单、对话命令和 `map-features.ts` 的读写一律按秒，进文档时换算成 tick（`tick-time.ts`）。没有 `unit` 的数值原样读写。
     *  模板里那个空的默认是文字资源时，作者填的是一句给玩家看的话（`mechanismValueText`）。 */
    unit?: 'tick';
    bind: readonly MechanismValueBind[];
}
/** `read: 'layer'`：写进这个空的不是目标引用本身，而是所选目标所在的层（main / secondary / third），给卡上的「层」参数。
 *  只用于目标资源值，且不是第一条绑定（读回从第一条读）。 */
export interface MechanismValueBind {
    part: string;
    input: string;
    read?: 'layer';
}
/** `dimension`：本关的一个维度，作者选的和写进空的都是维度序号（数字），只用来填原版事件部件的 `dimension`。 */
export const mechanismValueResources = ['wave', 'objective', 'chained-puzzle', 'enemy', 'enemy-kind', 'dimension'] as const;
export type MechanismValueResource = (typeof mechanismValueResources)[number];
/** 写进空的是敌人列表的两种资源值。 */
const enemyListResource = (resource: MechanismValueResource | undefined): boolean => resource === 'enemy' || resource === 'enemy-kind';
/** 作者选的是一组资源（可以多个）的资源值：表单是多选资源栏，作者读写的和存的都是列表。 */
export const mechanismResourceMany = (resource: MechanismValueResource | undefined): boolean => resource === 'enemy';
/** 绑定的空没有默认、必须由作者选的资源种类（波次、目标、扫描写进去的是资源引用 `{id, revision}`，维度是序号）。 */
export const mechanismReferenceResource = (resource: MechanismValueResource | undefined): boolean => !!resource && !enemyListResource(resource);
/** 部件的空的默认值：模板部件读模板参数，原版事件部件读定义里的 `inputs`（null 即没有默认）。 */
export function mechanismPartInput(
    templates: Pick<MechanismCatalog, 'templates'>['templates'],
    part: MechanismPart,
    input: string
): {found: boolean; value: JsonValue | undefined} {
    if (part.event) {
        const found = Object.hasOwn(part.event.inputs, input);
        return {found, value: found ? (part.event.inputs[input as MechanismEventInput] ?? undefined) : undefined};
    }
    const parameter = templates.find(row => row.id === part.template)?.parameters.find(row => row.id === input);
    return {found: !!parameter, value: parameter?.value as JsonValue | undefined};
}
export interface MechanismCard {
    part: string;
    node: string;
}
export interface MechanismMessage {
    id: string;
    label: LanguageText;
    /** `local` 固定本机关内；`choice` 由作者选本机关内或全关。范围从消息名推出，不存字段。 */
    scope: 'local' | 'choice';
    cards: readonly MechanismCard[];
}
export interface MechanismVariable {
    id: string;
    /** `local` 每个实例新建一条关卡变量；`level` 按同名接已有的（全关共用）。 */
    policy: 'local' | 'level';
    cards: readonly MechanismCard[];
}
/** 一行里作者填的一个数或一句话：写进这一行那条挂载的 `input`。没填就用模板里的默认。 */
export interface MechanismRowValue {
    id: string;
    label: LanguageText;
    input: string;
}
/** 一行的种类：作者选一种，再选一个对象；这一种的部件挂在那个对象上。 */
export interface MechanismRowKind {
    id: string;
    label: LanguageText;
    part: string;
    accepts: readonly string[];
    values: readonly MechanismRowValue[];
    /** 这一种行再在整关上挂这个部件一份：行的对象地址填进它的 `address` 空，这一种的值按同名的空填进去。
     *  挂在对象上的部件只能用带这个对象的触发，开局就要做的事（在终端登记指令）放在这个挂整关的部件里。 */
    companion?: {part: string; address: string};
}
/** 一行可以再带的东西（挂整关的部件）：填了才挂。`accepts` 有值是选一个对象（地址写进 `input`），否则是一句话。 */
export interface MechanismRowExtra {
    id: string;
    label: LanguageText;
    part: string;
    input: string;
    accepts?: readonly string[];
}
/** 可增删的行（任务步骤的每一步、反应堆事件波的每个条件）。行不另存：每行就是它那几条挂载。
 *  有 `index` 时行有先后：这一行每条挂载的 `index` 空写着它是第几行（从 1 起），拖动排序就是改这个数；
 *  没有 `index` 的行不分先后，也不能带 `extras`。 */
export interface MechanismRows {
    label: LanguageText;
    index?: string;
    kinds: readonly MechanismRowKind[];
    extras: readonly MechanismRowExtra[];
}
export interface ForgeMechanism {
    format: typeof mechanismFormat;
    schemaVersion: typeof formatVersion;
    id: string;
    label: LanguageText;
    description: LanguageText;
    parts: readonly MechanismPart[];
    slots: readonly MechanismSlot[];
    values: readonly MechanismValue[];
    messages: readonly MechanismMessage[];
    variables: readonly MechanismVariable[];
    rows?: MechanismRows;
    /** 这几个可能不装的部件至少要装一个（计数开门的四种计数来源）：一个都不装时拒绝放下和改值，报 `<id>.requireAny` 那句话。 */
    requireAny?: {parts: readonly string[]; message: LanguageText};
}
/** 按行挂的部件：放下时不挂，有行用到才建文档。 */
export const mechanismRowParts = (mechanism: Pick<ForgeMechanism, 'rows'>): Set<string> =>
    new Set([
        ...[...(mechanism.rows?.kinds ?? []), ...(mechanism.rows?.extras ?? [])].map(row => row.part),
        ...(mechanism.rows?.kinds ?? []).flatMap(row => (row.companion ? [row.companion.part] : []))
    ]);
/** 放下和复制要读的全部定义：网站由 `features/map/mechanism-catalog.ts` 给出，Node 由调用方读文件。 */
export interface MechanismCatalog {
    mechanisms: readonly ForgeMechanism[];
    templates: readonly ForgeTemplate[];
    /** 原版数据：只有写原版事件部件时要（命令先加载好再交进来）。 */
    gameData?: NativeGameData;
}

/** 可能不装的部件：可选格子或可选资源值绑到的，跟着别的部件装的（`with`），以及由选项值决定的（`when`）。
 *  这些部件只在它们的可选绑定都填了、跟的部件也装了、选项也选中时才装。 */
export function mechanismOptionalParts(
    mechanism: Pick<ForgeMechanism, 'parts' | 'slots' | 'values'>
): Map<string, {slots: string[]; values: string[]; parts: string[]; when?: MechanismPart['when']}> {
    const parts = new Map<string, {slots: string[]; values: string[]; parts: string[]; when?: MechanismPart['when']}>();
    const row = (part: string) => parts.get(part) ?? parts.set(part, {slots: [], values: [], parts: []}).get(part)!;
    for (const slot of mechanism.slots) if (slot.optional && !slot.fallback) for (const bind of slot.bind) row(bind.part).slots.push(slot.id);
    for (const value of mechanism.values) if (value.optional) for (const bind of value.bind) row(bind.part).values.push(value.id);
    for (const part of mechanism.parts) {
        if (part.with) row(part.id).parts.push(part.with);
        if (part.when) row(part.id).when = part.when;
    }
    return parts;
}
/** 一个数值算不算填了：没有值、null、空列表（一组敌人一个没选），或可选文字留空，都是没填。 */
export const mechanismValueFilled = (value: Pick<MechanismValue, 'optional'>, current: JsonValue | undefined): boolean =>
    current !== undefined && current !== null && !(value.optional && current === '') && !(Array.isArray(current) && !current.length);
/** 按填了什么推出这次不装的部件：可选格子空着、可选资源没选、选项没选中，或跟的部件不装（顺着 `with` 传下去）。
 *  `valueOf` 给作者此刻的值（没给就是定义的默认）。 */
export function mechanismAbsentParts(
    mechanism: Pick<ForgeMechanism, 'parts' | 'slots' | 'values'>,
    slotFilled: (slot: string) => boolean,
    valueOf: (value: string) => JsonValue | undefined
): Set<string> {
    const absent = new Set<string>(),
        optional = mechanismOptionalParts(mechanism);
    const valueFilled = (id: string) => mechanismValueFilled(mechanism.values.find(row => row.id === id)!, valueOf(id));
    for (const [part, row] of optional)
        if (
            row.slots.some(slot => !slotFilled(slot)) ||
            row.values.some(value => !valueFilled(value)) ||
            (row.when && !row.when.is.includes(String(valueOf(row.when.value))))
        )
            absent.add(part);
    for (let grew = true; grew; ) {
        grew = false;
        for (const [part, row] of optional)
            if (!absent.has(part) && row.parts.some(leader => absent.has(leader))) {
                absent.add(part);
                grew = true;
            }
    }
    return absent;
}

/** 不写进任何空的选项值此刻是什么：装着的、由它决定的那个部件选的是哪一项；一个也没装就是没有部件跟着的那一项
 *  （每一项都有部件跟着时是定义的默认项）。 */
export function mechanismGateValue(
    mechanism: Pick<ForgeMechanism, 'parts' | 'values'>,
    value: MechanismValue,
    installed: (part: string) => boolean
): JsonValue {
    const gated = mechanism.parts.filter(part => part.when?.value === value.id);
    const on = gated.find(part => installed(part.id));
    return on ? on.when!.is[0]! : (value.choices!.find(choice => !gated.some(part => part.when!.is.includes(choice.id)))?.id ?? value.default!);
}
/** 这个部件在其余选项此刻的选法下装不装得上：它的选项条件（`ignore` 那个值不算）和它跟着的部件都要成立。 */
function partReachable(mechanism: Pick<ForgeMechanism, 'parts'>, id: string, valueOf: (value: string) => JsonValue | undefined, ignore?: string): boolean {
    const part = mechanism.parts.find(row => row.id === id);
    if (!part) return false;
    if (part.when && part.when.value !== ignore && !part.when.is.includes(String(valueOf(part.when.value)))) return false;
    return !part.with || partReachable(mechanism, part.with, valueOf, ignore);
}
/** 这个值此刻要不要问作者：它绑的部件都被选项关掉时不问（「击杀怎么算」不是「指定一种敌人」时不问敌人）；只决定部件装不装的选项，
 *  它管的部件在其余选项下都装不上时也不问（触发方式没有倒计时可接时不问倒计时）。 */
export function mechanismValueAsked(
    mechanism: Pick<ForgeMechanism, 'parts'>,
    value: Pick<MechanismValue, 'bind'> & Partial<Pick<MechanismValue, 'id'>>,
    valueOf: (value: string) => JsonValue | undefined
): boolean {
    if (value.bind.length) return value.bind.some(bind => partReachable(mechanism, bind.part, valueOf));
    const gated = mechanism.parts.filter(part => part.when?.value === value.id);
    return !gated.length || gated.some(part => partReachable(mechanism, part.id, valueOf, value.id));
}
/** 只决定装哪些部件、不写进任何空的选项（「触发方式」）：表单和面板把它排在格子前面，先选怎么触发，再选挂在谁身上。 */
export const mechanismGate = (value: Pick<MechanismValue, 'bind'>): boolean => !value.bind.length;
/** 这个格子此刻要不要问作者：它绑的部件都被选项关掉时不问（触发方式选了门，就不问终端）。不问的格子空着也行。 */
export const mechanismSlotAsked = (
    mechanism: Pick<ForgeMechanism, 'parts'>,
    slot: Pick<MechanismSlot, 'bind'>,
    valueOf: (value: string) => JsonValue | undefined
): boolean => slot.bind.some(bind => partReachable(mechanism, bind.part, valueOf));
/** 作者读写的数 ↔ 文档里存的数：声明了 `unit` 的数值换算（秒 ↔ tick），一类敌人写成只有它一项的列表（读回取那一项），
 *  一组敌人（`mechanismResourceMany`）本来就是列表，其余原样。自建敌人和一类敌人到导出时才换成游戏编号（`map-native-resource-references.ts`）。 */
export const mechanismValueStored = (value: Pick<MechanismValue, 'unit' | 'resource'>, authored: JsonValue): JsonValue => {
    if (value.unit === 'tick' && typeof authored === 'number') return ticksFromSeconds(authored);
    if (mechanismResourceMany(value.resource) && !Array.isArray(authored)) throw Error(t('mapFeatures.valueList'));
    return value.resource === 'enemy-kind' ? [authored] : authored;
};
export const mechanismValueAuthored = (value: Pick<MechanismValue, 'unit'> & Partial<Pick<MechanismValue, 'resource'>>, stored: JsonValue): JsonValue =>
    value.unit === 'tick' && typeof stored === 'number'
        ? secondsFromTicks(stored)
        : value.resource === 'enemy-kind' && Array.isArray(stored)
          ? (stored[0] ?? null)
          : stored;
/** 一个值写进一条绑定的空的样子：`read: 'layer'` 的绑定写所选目标所在的层（目标资源 id 是 `layer:<层>`），其余同 `mechanismValueStored`。 */
export function mechanismBindStored(value: Pick<MechanismValue, 'unit' | 'resource'>, bind: MechanismValueBind, authored: JsonValue): JsonValue {
    if (bind.read !== 'layer') return mechanismValueStored(value, authored);
    const id = isRecord(authored) && typeof authored.id === 'string' ? authored.id : '';
    const layer = /^layer:(main|secondary|third)$/.exec(id)?.[1];
    if (!layer) throw Error(t('mapFeatures.objectiveLayerUnknown'));
    return layer;
}

/** 数值放下时的初值（作者读的单位）：机关定义写的 `default` 优先，否则取第一条绑定的那个空在模板里的默认（界面语言那一份）。资源值没有初值。 */
export function mechanismValueDefault(catalog: Pick<MechanismCatalog, 'templates'>, mechanism: ForgeMechanism, value: MechanismValue): JsonValue | undefined {
    if (value.default !== undefined) return value.default;
    if (value.resource) return undefined;
    const bind = value.bind[0]!,
        part = mechanism.parts.find(row => row.id === bind.part)!,
        parameter = catalog.templates.find(row => row.id === part.template)?.parameters.find(row => row.id === bind.input);
    const stored = part.event
        ? mechanismPartInput(catalog.templates, part, bind.input).value
        : ((parameter?.values?.[getLanguage()] ?? parameter?.value) as JsonValue | undefined);
    return stored === undefined ? undefined : mechanismValueAuthored(value, stored);
}
/** 玩家看得到的一句话（模板里那个空的默认是文字资源）：作者用界面语言写一句，存成只有这一列的文字资源。其余值原样。 */
export function mechanismValueText(
    catalog: Pick<MechanismCatalog, 'templates'>,
    mechanism: ForgeMechanism,
    value: MechanismValue,
    authored: JsonValue
): JsonValue {
    return typeof authored === 'string' && isTextResource(mechanismValueDefault(catalog, mechanism, value)) ? authoredTextResource(authored) : authored;
}
/** 作者用界面语言写的一句话，存成只有这一列的文字资源。 */
export const authoredTextResource = (words: string): JsonValue => singleTextResource(words, textLanguageOf(getLanguage())) as unknown as JsonValue;
/** 文字资源在界面语言那一列的字，没有这一列就读主语言那列。 */
export const textResourceWords = (value: TextResourceContract): string => value.texts[textLanguageOf(getLanguage())] ?? value.texts[value.primaryLanguage]!;

const rowId = (value: unknown, path: string): string => {
    runtimeText(value, path);
    requireRuntime(ROW_ID.test(value as string), 'Invalid mechanism id: ' + path);
    return value as string;
};
function rows(value: unknown, path: string): Record<string, unknown>[] {
    if (value === undefined) return [];
    requireRuntime(Array.isArray(value) && value.every(isRecord), 'Invalid mechanism list: ' + path);
    return value as Record<string, unknown>[];
}
function cards(value: unknown, path: string): MechanismCard[] {
    const list = rows(value, path);
    requireRuntime(list.length > 0, 'A mechanism row needs at least one card: ' + path);
    return list.map((row, index) => {
        runtimeFields(row, ['part', 'node'], path + '[' + index + ']');
        runtimeText(row.part, path + '.part');
        runtimeText(row.node, path + '.node');
        return {part: row.part as string, node: row.node as string};
    });
}
/** 定义文件只有结构；文字按 `mechanisms` 命名空间读回，中文和英文必须有。 */
export function readForgeMechanism(input: unknown, texts: LanguageTexts): ForgeMechanism {
    assertForgeJson(input, 'mechanism');
    runtimeFields(input, ['format', 'schemaVersion', 'id', 'parts', 'slots'], 'mechanism', ['values', 'messages', 'variables', 'rows', 'requireAny']);
    requireRuntime(input.format === mechanismFormat && input.schemaVersion === formatVersion, 'Unsupported mechanism format');
    runtimeText(input.id, 'mechanism.id');
    requireRuntime(MECHANISM_ID.test(input.id as string), 'Invalid mechanism id: ' + String(input.id));
    const id = input.id as string,
        text = (key: string) => requiredText(texts, `mechanisms.${id}.${key}`);
    const parts = rows(input.parts, 'mechanism.parts').map((row, index) => {
        const at = `mechanism.parts[${index}]`;
        runtimeFields(row, ['id'], at, ['template', 'event', 'host', 'with', 'when']);
        requireRuntime((row.template === undefined) !== (row.event === undefined), 'A mechanism part is either a template or a game event: ' + at);
        if (row.template !== undefined) runtimeText(row.template, at + '.template');
        const event = row.event === undefined ? undefined : readEventPart(row.event, at + '.event');
        requireRuntime(row.host === undefined || (row.host === 'level' && !event), 'Invalid mechanism part host: ' + at);
        if (row.with !== undefined) runtimeText(row.with, at + '.with');
        if (row.when !== undefined) {
            runtimeFields(row.when, ['value', 'is'], at + '.when');
            runtimeText(row.when.value, at + '.when.value');
            requireRuntime(
                Array.isArray(row.when.is) && row.when.is.length > 0 && row.when.is.every(value => typeof value === 'string'),
                'Invalid mechanism part condition: ' + at
            );
        }
        const when = row.when as {value: string; is: string[]} | undefined;
        return {
            id: rowId(row.id, at + '.id'),
            ...(event ? {event} : {template: row.template as string}),
            ...(row.host ? {host: 'level' as const} : {}),
            ...(row.with !== undefined ? {with: row.with as string} : {}),
            ...(when ? {when: {value: when.value, is: [...when.is]}} : {})
        };
    });
    requireRuntime(parts.length > 0, 'A mechanism needs at least one part: ' + id);
    for (const part of parts)
        requireRuntime(
            part.with === undefined || (part.with !== part.id && parts.some(row => row.id === part.with)),
            'A mechanism part follows a missing part: ' + part.id
        );
    const slots = rows(input.slots, 'mechanism.slots').map((row, index) => {
        const at = `mechanism.slots[${index}]`;
        runtimeFields(row, ['id', 'accepts', 'bind'], at, ['many', 'optional', 'order', 'fallback']);
        requireRuntime(row.many === undefined || row.many === true, 'Invalid mechanism slot flag: ' + at);
        requireRuntime(row.optional === undefined || row.optional === true, 'Invalid mechanism slot flag: ' + at);
        if (row.fallback !== undefined) {
            runtimeText(row.fallback, at + '.fallback');
            requireRuntime(row.optional === true && row.many === undefined, 'Only an optional single slot falls back to another: ' + at);
        }
        if (row.order !== undefined) {
            runtimeFields(row.order, ['position', 'count'], at + '.order');
            runtimeText(row.order.position, at + '.order.position');
            runtimeText(row.order.count, at + '.order.count');
            requireRuntime(row.many === true, 'An ordered mechanism slot takes many objects: ' + at);
        }
        requireRuntime(
            Array.isArray(row.accepts) && row.accepts.length > 0 && row.accepts.every(value => typeof value === 'string'),
            'A mechanism slot accepts nothing: ' + at
        );
        const slot = rowId(row.id, at + '.id'),
            bind = rows(row.bind, at + '.bind').map((entry, place): MechanismSlotBind => {
                const where = `${at}.bind[${place}]`;
                runtimeFields(entry, ['part'], where, ['as', 'input']);
                runtimeText(entry.part, where + '.part');
                requireRuntime((entry.as === 'host') !== (typeof entry.input === 'string'), 'A mechanism bind is either the host or one input: ' + where);
                return entry.as === 'host' ? {part: entry.part as string, as: 'host'} : {part: entry.part as string, input: entry.input as string};
            });
        requireRuntime(bind.length > 0, 'A mechanism slot binds nothing: ' + at);
        const order = row.order as {position: string; count: string} | undefined;
        return {
            id: slot,
            label: text('slot.' + slot),
            accepts: [...(row.accepts as string[])],
            ...(row.many ? {many: true as const} : {}),
            ...(row.optional ? {optional: true as const} : {}),
            ...(row.fallback === undefined ? {} : {fallback: row.fallback as string}),
            ...(order ? {order: {position: order.position, count: order.count}} : {}),
            bind
        };
    });
    const values = rows(input.values, 'mechanism.values').map((row, index) => {
        const at = `mechanism.values[${index}]`;
        runtimeFields(row, ['id', 'bind'], at, ['resource', 'default', 'unit', 'optional', 'choices']);
        requireRuntime(row.unit === undefined || (row.unit === 'tick' && row.resource === undefined), 'Invalid mechanism value unit: ' + at);
        if (row.default !== undefined) assertForgeJson(row.default, at + '.default');
        requireRuntime(row.default === undefined || row.resource === undefined, 'A resource value has no default: ' + at);
        requireRuntime(
            row.resource === undefined || (mechanismValueResources as readonly unknown[]).includes(row.resource),
            'Invalid mechanism value resource: ' + at
        );
        requireRuntime(
            row.optional === undefined || (row.optional === true && (row.resource !== undefined || row.default === '')),
            'Only a resource value or a text value defaulting to "" can be left empty: ' + at
        );
        const value = rowId(row.id, at + '.id');
        requireRuntime(row.choices === undefined || Array.isArray(row.choices), 'Invalid mechanism value choices: ' + at);
        const choices = (row.choices as unknown[] | undefined)?.map((id, place) => ({
            id: rowId(id, `${at}.choices[${place}]`),
            label: text(`choice.${value}.${id as string}`)
        }));
        if (choices) {
            requireRuntime(choices.length >= 2 && row.resource === undefined && row.unit === undefined, 'Invalid mechanism value choices: ' + at);
            requireRuntime(
                typeof row.default === 'string' && choices.some(choice => choice.id === row.default),
                'A choice value defaults to one of its choices: ' + at
            );
        }
        const bind = rows(row.bind, at + '.bind').map((entry, place): MechanismValueBind => {
            const where = `${at}.bind[${place}]`;
            runtimeFields(entry, ['part', 'input'], where, ['read']);
            runtimeText(entry.part, where + '.part');
            runtimeText(entry.input, where + '.input');
            requireRuntime(
                entry.read === undefined || (entry.read === 'layer' && row.resource === 'objective' && place > 0),
                'Only a later binding of an objective value reads its layer: ' + where
            );
            return {part: entry.part as string, input: entry.input as string, ...(entry.read ? {read: 'layer' as const} : {})};
        });
        // 不写进任何空的值只能是决定部件装不装的选项。
        requireRuntime(bind.length > 0 || (choices && parts.some(part => part.when?.value === value)), 'A mechanism value binds nothing: ' + at);
        return {
            id: value,
            label: text('value.' + value),
            ...(row.resource ? {resource: row.resource as MechanismValueResource} : {}),
            ...(row.optional ? {optional: true as const} : {}),
            ...(choices ? {choices} : {}),
            ...(row.default === undefined ? {} : {default: row.default as JsonValue}),
            ...(row.unit ? {unit: 'tick' as const} : {}),
            bind
        };
    });
    const messages = rows(input.messages, 'mechanism.messages').map((row, index) => {
        const at = `mechanism.messages[${index}]`;
        runtimeFields(row, ['id', 'scope', 'cards'], at);
        requireRuntime(row.scope === 'local' || row.scope === 'choice', 'Invalid mechanism message scope: ' + at);
        const message = rowId(row.id, at + '.id');
        return {id: message, label: text('message.' + message), scope: row.scope as 'local' | 'choice', cards: cards(row.cards, at + '.cards')};
    });
    const variables = rows(input.variables, 'mechanism.variables').map((row, index) => {
        const at = `mechanism.variables[${index}]`;
        runtimeFields(row, ['id', 'policy', 'cards'], at);
        requireRuntime(row.policy === 'local' || row.policy === 'level', 'Invalid mechanism variable policy: ' + at);
        return {id: rowId(row.id, at + '.id'), policy: row.policy as 'local' | 'level', cards: cards(row.cards, at + '.cards')};
    });
    return {
        format: mechanismFormat,
        schemaVersion: formatVersion,
        id,
        label: text('label'),
        description: text('description'),
        parts,
        slots,
        values,
        messages,
        variables,
        ...(input.rows === undefined ? {} : {rows: readRows(input.rows, text)}),
        ...(input.requireAny === undefined ? {} : {requireAny: {parts: categories(input.requireAny, 'mechanism.requireAny'), message: text('requireAny')}})
    };
}
/** 原版事件部件：效果种类在机关能写的那几种里，挂点认得，空都在字段表里、值的类型对（null 是没有默认）。
 *  由宿主格子选对象的挂点不另带空；终端指令要有指令名，目标要有目标层。 */
function readEventPart(value: unknown, at: string): MechanismEventPart {
    runtimeFields(value, ['action', 'on', 'inputs'], at);
    requireRuntime((mechanismEventActions as readonly unknown[]).includes(value.action), 'A mechanism cannot write this game event: ' + at);
    requireRuntime((mechanismEventHosts as readonly unknown[]).includes(value.on), 'Unknown mechanism event host: ' + at);
    requireRuntime(isRecord(value.inputs), 'Invalid mechanism event inputs: ' + at);
    const inputs = value.inputs as Record<string, unknown>;
    for (const [id, written] of Object.entries(inputs)) {
        const kind = mechanismEventInputs[id as MechanismEventInput];
        requireRuntime(kind, `Unknown mechanism event input ${id}: ${at}`);
        requireRuntime(
            written === null || typeof written === {flag: 'boolean', text: 'string', number: 'number'}[kind],
            `Mechanism event input ${id} takes a ${kind}: ${at}`
        );
    }
    const on = value.on as MechanismEventHost;
    requireRuntime((on === 'terminal-command') === Object.hasOwn(inputs, 'command'), 'Only a terminal command event names its command: ' + at);
    requireRuntime(on.startsWith('objective-') === Object.hasOwn(inputs, 'objective'), 'Only an objective event names its objective layer: ' + at);
    return {action: value.action as MechanismEventPart['action'], on, inputs: inputs as MechanismEventPart['inputs']};
}
const categories = (value: unknown, at: string): string[] => {
    requireRuntime(Array.isArray(value) && value.length > 0 && value.every(row => typeof row === 'string'), 'A mechanism row accepts nothing: ' + at);
    return [...(value as string[])];
};
function readRows(input: unknown, text: (key: string) => LanguageText): MechanismRows {
    requireRuntime(isRecord(input), 'Invalid mechanism rows');
    runtimeFields(input, ['kinds'], 'mechanism.rows', ['index', 'extras']);
    if (input.index !== undefined) runtimeText(input.index, 'mechanism.rows.index');
    const kinds = rows(input.kinds, 'mechanism.rows.kinds').map((row, index) => {
        const at = `mechanism.rows.kinds[${index}]`;
        runtimeFields(row, ['id', 'part', 'accepts'], at, ['values', 'companion']);
        runtimeText(row.part, at + '.part');
        if (row.companion !== undefined) {
            runtimeFields(row.companion, ['part', 'address'], at + '.companion');
            runtimeText(row.companion.part, at + '.companion.part');
            runtimeText(row.companion.address, at + '.companion.address');
        }
        const companion = row.companion as {part: string; address: string} | undefined;
        return {
            id: rowId(row.id, at + '.id'),
            label: text('kind.' + row.id),
            part: row.part as string,
            accepts: categories(row.accepts, at),
            ...(companion ? {companion: {part: companion.part, address: companion.address}} : {}),
            values: rows(row.values, at + '.values').map((entry, place) => {
                const where = `${at}.values[${place}]`;
                runtimeFields(entry, ['id', 'input'], where);
                runtimeText(entry.input, where + '.input');
                return {id: rowId(entry.id, where + '.id'), label: text('value.' + entry.id), input: entry.input as string};
            })
        };
    });
    requireRuntime(kinds.length > 0, 'Mechanism rows need at least one kind');
    const extras = rows(input.extras, 'mechanism.rows.extras').map((row, index) => {
        const at = `mechanism.rows.extras[${index}]`;
        runtimeFields(row, ['id', 'part', 'input'], at, ['accepts']);
        runtimeText(row.part, at + '.part');
        runtimeText(row.input, at + '.input');
        return {
            id: rowId(row.id, at + '.id'),
            label: text('extra.' + row.id),
            part: row.part as string,
            input: row.input as string,
            ...(row.accepts === undefined ? {} : {accepts: categories(row.accepts, at)})
        };
    });
    return {label: text('rows'), ...(input.index === undefined ? {} : {index: input.index as string}), kinds, extras};
}

const unique = (ids: readonly string[], what: string, id: string) => requireRuntime(new Set(ids).size === ids.length, `Duplicate mechanism ${what}: ${id}`);
/** 校验器不宽容：放下时才会炸的问题都在这里拒绝。部件模板在、每个空有归属、卡的种类对、挂得上。 */
export function validateForgeMechanism(mechanism: ForgeMechanism, templates: ReadonlyMap<string, ForgeTemplate>): void {
    const {id} = mechanism,
        where = (row: string) => `${id}: ${row}`;
    unique(
        mechanism.parts.map(row => row.id),
        'part',
        id
    );
    unique(
        mechanism.slots.map(row => row.id),
        'slot',
        id
    );
    unique(
        mechanism.values.map(row => row.id),
        'value',
        id
    );
    unique(
        mechanism.messages.map(row => row.id),
        'message',
        id
    );
    unique(
        mechanism.variables.map(row => row.id),
        'variable',
        id
    );
    const documents = new Map<string, {template: ForgeTemplate; document: GraphDocument}>(),
        events = new Map(mechanism.parts.flatMap(part => (part.event ? [[part.id, part.event] as const] : [])));
    for (const part of mechanism.parts) {
        if (part.event) continue;
        const template = templates.get(part.template!);
        requireRuntime(template, where(`part ${part.id} names a missing template ${part.template}`));
        documents.set(part.id, {template: template!, document: template!.document});
    }
    // 卡、宿主行为和按行挂只有行为部件有；原版事件部件只有空。
    const partOf = (name: string) => {
        const row = documents.get(name);
        requireRuntime(row, where(events.has(name) ? `part ${name} is a game event, which has no cards or behavior host` : 'names a missing part ' + name));
        return row!;
    };
    const parameterOf = (part: string, input: string): {value?: unknown} => {
        if (events.has(part)) {
            const row = mechanismPartInput([], mechanism.parts.find(value => value.id === part)!, input);
            requireRuntime(row.found, where(`part ${part} has no input ${input}`));
            return {value: row.value};
        }
        const parameter = partOf(part).template.parameters.find(row => row.id === input);
        requireRuntime(parameter, where(`part ${part} has no input ${input}`));
        return parameter!;
    };
    const filled = new Map(mechanism.parts.map(part => [part.id, new Set<string>()]));
    const hostSlots = new Map<string, string[]>();
    const optionalParts = mechanismOptionalParts(mechanism);
    // 作者把可选的格子或值空着时会不装的部件（顺着 `with` 往上找）；只由选项决定装不装的部件不算。
    const leftOutByAuthor = (part: string): boolean => {
        const row = optionalParts.get(part);
        if (!row) return false;
        return row.slots.length > 0 || row.values.length > 0 || row.parts.some(leftOutByAuthor);
    };
    for (const part of mechanism.parts) {
        if (!part.when) continue;
        const value = mechanism.values.find(row => row.id === part.when!.value);
        requireRuntime(value?.choices, where(`part ${part.id} follows ${part.when.value}, which is no choice value`));
        for (const choice of part.when.is)
            requireRuntime(
                value!.choices!.some(row => row.id === choice),
                where(`part ${part.id} follows the unknown choice ${choice}`)
            );
    }
    // 不写进空的选项值从装着的部件读回：每个部件只跟一项，至多一项没有部件跟（什么都不装的那一项；每一项都有部件跟时读不到就是默认项）。
    for (const value of mechanism.values.filter(row => !row.bind.length)) {
        const gated = mechanism.parts.filter(part => part.when?.value === value.id);
        requireRuntime(
            gated.every(part => part.when!.is.length === 1) &&
                value.choices!.filter(choice => !gated.some(part => part.when!.is.includes(choice.id))).length <= 1,
            where(`value ${value.id} cannot be read back from the parts it decides`)
        );
    }
    for (const slot of mechanism.slots) {
        for (const category of slot.accepts)
            requireRuntime((mapLevelObjectCategories as readonly string[]).includes(category), where(`slot ${slot.id} accepts unknown category ${category}`));
        // 回落的格子和它回落到的格子都只填空：空着时把那个格子的地址照填进去，部件照装。
        if (slot.fallback) {
            const target = mechanism.slots.find(row => row.id === slot.fallback);
            requireRuntime(
                target &&
                    target !== slot &&
                    !target.optional &&
                    !target.many &&
                    target.accepts.join() === slot.accepts.join() &&
                    [...slot.bind, ...target.bind].every(bind => 'input' in bind),
                where(`slot ${slot.id} falls back to ${slot.fallback}, which is no required single slot of the same kind that fills inputs`)
            );
        }
        if (slot.many) requireRuntime(slot.bind.length === 1, where(`many slot ${slot.id} must bind one part`));
        // 必填格子不能当一个作者空着别处就会不装的部件的宿主：那样填进来的对象可能什么都不挂。由选项决定装不装的部件可以：
        // 选项没选它时这个格子不问（`mechanismSlotAsked`）。
        for (const bind of slot.bind)
            if ('as' in bind && !slot.optional)
                requireRuntime(!leftOutByAuthor(bind.part), where(`slot ${slot.id} hosts part ${bind.part}, which may be left out`));
        // 原版事件部件的宿主格子：只选一个、正好是那种挂点的对象（终端或门）。
        for (const bind of slot.bind) {
            const event = events.get(bind.part);
            if (!event) continue;
            const category = mechanismEventHostCategory[event.on];
            requireRuntime(
                'as' in bind && category && !slot.many && slot.accepts.length === 1 && slot.accepts[0] === category,
                where(`slot ${slot.id} must host game event part ${bind.part} on one ${category ?? 'object'}`)
            );
            hostSlots.set(bind.part, [...(hostSlots.get(bind.part) ?? []), slot.id]);
        }
        if (slot.order) {
            const bind = slot.bind[0]!;
            requireRuntime('as' in bind, where(`ordered slot ${slot.id} must host its part`));
            for (const input of [slot.order.position, slot.order.count]) {
                requireRuntime(typeof parameterOf(bind.part, input).value === 'number', where(`ordered slot ${slot.id} fills ${input}, which is no number`));
                filled.get(bind.part)!.add(input);
            }
        }
        for (const bind of slot.bind) {
            if (events.has(bind.part)) continue;
            const {document} = partOf(bind.part);
            if ('as' in bind) {
                hostSlots.set(bind.part, [...(hostSlots.get(bind.part) ?? []), slot.id]);
                for (const category of slot.accepts) {
                    const host = levelObjectMountHost(category);
                    requireRuntime(host, where(`slot ${slot.id} accepts ${category}, which cannot run a behavior`));
                    requireRuntime(!behaviorHostMisfit(document, host!), where(`part ${bind.part} cannot run on ${category} (slot ${slot.id})`));
                    // 一组对象共用一份文档，而这类宿主要把对象写进文档（物品的拾取触发要写那件物品）：一份文档写不下几件，
                    // 这样的格子要把对象填进部件的一个空、部件挂整关（「计数开门」的物品）。
                    requireRuntime(
                        !slot.many || !hostLockWritesDocument(category, document),
                        where(`many slot ${slot.id} hosts part ${bind.part} on ${category}, which needs its own document per object: fill an input instead`)
                    );
                    // 单选格子的部件要锁到那个对象上：放下时才发现锁不上，作者只能看到一句「挂不上」。
                    if (!slot.many && mapHostLockable(category) && host!.kind === 'map')
                        lockToHost(
                            {
                                kind: 'map',
                                ref: formatMapObjectReference({levelId: 'level', category: category as MapObjectCategory, objectId: 'object', name: 'object'})
                            },
                            document
                        );
                }
            } else {
                parameterOf(bind.part, bind.input);
                filled.get(bind.part)!.add(bind.input);
            }
        }
    }
    const rowParts = mechanismRowParts(mechanism),
        kindParts = new Set((mechanism.rows?.kinds ?? []).map(row => row.part)),
        companions = new Set((mechanism.rows?.kinds ?? []).flatMap(row => (row.companion ? [row.companion.part] : [])));
    if (mechanism.rows) {
        const {index, kinds, extras} = mechanism.rows;
        unique([...kinds.map(row => row.id), ...extras.map(row => row.id)], 'row kind', id);
        unique([...[...kinds, ...extras].map(row => row.part), ...companions], 'row part', id);
        unique([...mechanism.values.map(row => row.id), ...kinds.flatMap(kind => kind.values.map(row => row.id))], 'value', id);
        requireRuntime(index !== undefined || !extras.length, where('rows without an index cannot carry extras'));
        for (const part of rowParts) {
            requireRuntime(!hostSlots.has(part), where(`row part ${part} is hosted by its row, not by a slot`));
            if (index !== undefined && !companions.has(part)) {
                requireRuntime(typeof parameterOf(part, index).value === 'number', where(`row part ${part} needs a number input ${index}`));
                filled.get(part)!.add(index);
            }
        }
        for (const kind of kinds) {
            const {document} = partOf(kind.part);
            requireRuntime(mechanism.parts.find(row => row.id === kind.part)!.host === undefined, where(`row kind ${kind.id} is hosted by its object`));
            for (const category of kind.accepts) {
                const host = levelObjectMountHost(category);
                requireRuntime(host && !behaviorHostMisfit(document, host), where(`row kind ${kind.id} cannot run on ${category}`));
            }
            for (const value of kind.values)
                requireRuntime(parameterOf(kind.part, value.input).value !== undefined, where(`row value ${value.id} fills an input with no default`));
            if (kind.companion) {
                const {part, address} = kind.companion;
                requireRuntime(
                    mechanism.parts.find(row => row.id === part)?.host === 'level',
                    where(`row kind ${kind.id} companion ${part} must run on the level`)
                );
                requireRuntime(
                    parameterOf(part, address).value === undefined,
                    where(`row kind ${kind.id} writes its object into ${part}.${address}, which has a default`)
                );
                filled.get(part)!.add(address);
                for (const value of kind.values) parameterOf(part, value.input);
            }
        }
        for (const extra of extras) {
            requireRuntime(mechanism.parts.find(row => row.id === extra.part)!.host === 'level', where(`row extra ${extra.id} must run on the level`));
            parameterOf(extra.part, extra.input);
            for (const category of extra.accepts ?? [])
                requireRuntime((mapLevelObjectCategories as readonly string[]).includes(category), where(`row extra ${extra.id} accepts unknown ${category}`));
            filled.get(extra.part)!.add(extra.input);
        }
        // 关卡变量由常驻部件先声明，按行挂的部件建文档时接上去；数值读的是第一条绑定，所以它也得在常驻部件上。
        for (const variable of mechanism.variables)
            requireRuntime(!rowParts.has(variable.cards[0]!.part), where(`variable ${variable.id} must start on a part that is always placed`));
        for (const value of mechanism.values)
            requireRuntime(!rowParts.has(value.bind[0]!.part), where(`value ${value.id} must first bind a part that is always placed`));
        for (const message of mechanism.messages)
            requireRuntime(message.scope === 'local' || !rowParts.has(message.cards[0]!.part), where(`message ${message.id} must start on a placed part`));
    }
    for (const part of mechanism.parts) {
        if (kindParts.has(part.id)) continue;
        const hosts = hostSlots.get(part.id) ?? [];
        // 目标挂点的原版事件部件没有宿主格子：目标层由 `objective` 空选。
        requireRuntime(
            part.host === 'level' || (part.event && !mechanismEventHostCategory[part.event.on]) ? hosts.length === 0 : hosts.length === 1,
            where(`part ${part.id} needs exactly one host: "host":"level" or one slot`)
        );
        requireRuntime(!rowParts.has(part.id) || !part.event, where(`row part ${part.id} cannot be a game event`));
        if (part.host === 'level')
            requireRuntime(!behaviorHostMisfit(documents.get(part.id)!.document, {kind: 'level'}), where(`part ${part.id} cannot run on the level`));
    }
    if (mechanism.requireAny) {
        requireRuntime(mechanism.requireAny.parts.length >= 2, where('requireAny names fewer than two parts'));
        for (const part of mechanism.requireAny.parts)
            requireRuntime(optionalParts.has(part) && !rowParts.has(part), where(`requireAny names ${part}, which is no part that may be left out`));
    }
    for (const value of mechanism.values) {
        // 写层的绑定：卡上的「层」参数，模板里有一个层的默认（文字）；不和目标引用比默认。
        for (const bind of value.bind.filter(row => row.read === 'layer')) {
            requireRuntime(
                typeof parameterOf(bind.part, bind.input).value === 'string',
                where(`value ${value.id} writes a layer into ${bind.input}, which takes no text`)
            );
            filled.get(bind.part)!.add(bind.input);
        }
        const defaults = value.bind
            .filter(bind => bind.read !== 'layer')
            .map(bind => {
                const parameter = parameterOf(bind.part, bind.input);
                // 维度只填原版事件部件的维度空；原版事件的空按秒、按原样存，不换算单位。
                requireRuntime(
                    (value.resource === 'dimension') === (events.has(bind.part) && bind.input === 'dimension'),
                    where(`value ${value.id} and input ${bind.input} must both be a dimension`)
                );
                requireRuntime(
                    !events.has(bind.part) || value.unit === undefined,
                    where(`value ${value.id} fills game event input ${bind.input}, which has no unit`)
                );
                requireRuntime(
                    (parameter.value === undefined) === mechanismReferenceResource(value.resource),
                    where(
                        mechanismReferenceResource(value.resource)
                            ? `resource value ${value.id} fills input ${bind.input}, which has a default`
                            : `value ${value.id} fills input ${bind.input}, which has no default`
                    )
                );
                requireRuntime(
                    enemyListResource(value.resource) ? Array.isArray(parameter.value) : !value.choices || typeof parameter.value === 'string',
                    where(`value ${value.id} fills input ${bind.input}, which takes no ${enemyListResource(value.resource) ? 'list' : 'text'}`)
                );
                requireRuntime(
                    value.unit === undefined || typeof parameter.value === 'number',
                    where(`value ${value.id} has a unit but input ${bind.input} is no number`)
                );
                filled.get(bind.part)!.add(bind.input);
                return JSON.stringify(parameter.value);
            });
        requireRuntime(value.default !== undefined || new Set(defaults).size === 1, where(`value ${value.id} binds inputs with different defaults`));
    }
    // 没人填的必选空放下后就是一份导出不了的行为。
    for (const part of mechanism.parts)
        for (const [input, value] of (part.event
            ? Object.entries(part.event.inputs)
            : documents.get(part.id)!.template.parameters.map(row => [row.id, row.value])) as [string, unknown][])
            requireRuntime((value !== undefined && value !== null) || filled.get(part.id)!.has(input), where(`part ${part.id} input ${input} has no slot`));
    const seen = new Set<string>();
    const cardOf = (card: MechanismCard, owner: string) => {
        const node = partOf(card.part).document.graph.nodes.find(row => row.id === card.node);
        requireRuntime(node, where(`${owner} names a missing card ${card.part}.${card.node}`));
        const key = card.part + '\0' + card.node;
        requireRuntime(!seen.has(key), where(`card ${card.part}.${card.node} is listed twice`));
        seen.add(key);
        return node!;
    };
    for (const message of mechanism.messages)
        for (const card of message.cards) {
            const node = cardOf(card, 'message ' + message.id);
            requireRuntime(
                mechanismMessageCapabilities.includes(node.capabilityId),
                where(`message ${message.id} names card ${card.node}, which is no message card`)
            );
            // 占位名只要是本机关内的写法：放下时整体换成实例名，所以一份通用部件可以编进不同的消息行。
            if (message.scope === 'local')
                requireRuntime(
                    String(node.parameters?.message ?? '').startsWith(localMessagePrefix),
                    where(`card ${card.part}.${card.node} must carry a ${localMessagePrefix} message`)
                );
        }
    for (const variable of mechanism.variables) {
        const types = new Set(
            variable.cards.map(card => {
                const node = cardOf(card, 'variable ' + variable.id);
                requireRuntime(
                    forgeVariableDeclarationIds.includes(node.capabilityId) && node.parameters?.scope === 'level',
                    where(`variable ${variable.id} names card ${card.node}, which is no level variable card`)
                );
                return String(node.parameters.value_type);
            })
        );
        requireRuntime(types.size === 1, where(`variable ${variable.id} joins cards of different types`));
    }
    // 定义没列出的占位消息和关卡变量卡：实例之间就会串，或者各用各的一条。
    for (const [part, {document}] of documents)
        for (const node of document.graph.nodes) {
            const key = part + '\0' + node.id;
            if (mechanismMessageCapabilities.includes(node.capabilityId) && String(node.parameters?.message ?? '').startsWith(localMessagePrefix))
                requireRuntime(seen.has(key), where(`card ${part}.${node.id} carries a local message no row lists`));
            if (forgeVariableDeclarationIds.includes(node.capabilityId) && node.parameters?.scope === 'level')
                requireRuntime(seen.has(key), where(`level variable card ${part}.${node.id} is in no row`));
        }
}
/** 目录级校验：逐文件收集全部失败后一起报。 */
export function validateForgeMechanisms(
    rows_: readonly unknown[],
    texts: LanguageTexts,
    templates: ReadonlyMap<string, ForgeTemplate>
): {mechanisms: ForgeMechanism[]; failures: {id: string; message: string}[]} {
    const mechanisms: ForgeMechanism[] = [],
        failures: {id: string; message: string}[] = [],
        ids = new Set<string>();
    for (const row of rows_) {
        const id = typeof (row as {id?: unknown})?.id === 'string' ? (row as {id: string}).id : '(unnamed)';
        if (ids.has(id)) {
            failures.push({id, message: 'Duplicate mechanism id: ' + id});
            continue;
        }
        ids.add(id);
        try {
            const mechanism = readForgeMechanism(row, texts);
            validateForgeMechanism(mechanism, templates);
            mechanisms.push(mechanism);
        } catch (error) {
            failures.push({id, message: errorMessage(error)});
        }
    }
    return {mechanisms, failures};
}

/** 发布的目录（`data/authoring/mechanisms.json`）：定义文件加各语言文字。 */
export const mechanismCatalogFormat = 'forge.mechanism-catalog';
export const mechanismTextNamespaces = ['mechanisms'] as const;
export function readMechanismCatalog(value: unknown): {texts: LanguageTexts; mechanisms: readonly unknown[]} {
    runtimeFields(value, ['format', 'texts', 'mechanisms'], 'mechanism catalog');
    requireRuntime(value.format === mechanismCatalogFormat && isRecord(value.texts) && Array.isArray(value.mechanisms), 'Invalid mechanism catalog');
    return {texts: value.texts as LanguageTexts, mechanisms: value.mechanisms};
}

/** 内容库的机关（`mechanism_place`）：名字、说明、要填的格子（收哪些地图对象）和要设的值。格子收的对象种类写成 `accepts:` 标签。
 *  放下时要的全部字段在地图工坊 `map_read catalog/mechanisms/<id>`。 */
export function mechanismCatalogEntries(mechanisms: readonly ForgeMechanism[]): {entries: CatalogEntry[]; tagNames: Map<string, CatalogText>} {
    const both = (text: LanguageText): CatalogText => ({zh: templateCopy(text, 'zh'), en: templateCopy(text, 'en')});
    const accepts = (row: ForgeMechanism) => [
        ...new Set([...row.slots.flatMap(slot => slot.accepts), ...(row.rows?.kinds ?? []).flatMap(kind => kind.accepts)])
    ];
    const entries = mechanisms.map(row => ({
        kind: 'mechanisms',
        id: row.id,
        name: both(row.label),
        summary: both(row.description),
        tags: accepts(row).map(category => 'accepts:' + category),
        facts: {
            slots: row.slots.map(slot => ({
                id: slot.id,
                name: both(slot.label),
                accepts: slot.accepts,
                ...(slot.many ? {many: true} : {}),
                ...(slot.optional ? {optional: true} : {})
            })),
            values: row.values.map(value => ({
                id: value.id,
                name: both(value.label),
                ...(value.resource ? {resource: value.resource} : {}),
                ...(value.optional ? {optional: true} : {})
            })),
            ...(row.rows ? {rows: {name: both(row.rows.label), accepts: [...new Set(row.rows.kinds.flatMap(kind => kind.accepts))]}} : {})
        },
        use: 'mechanism_place mechanism (map_read catalog/mechanisms/<id> lists every field)'
    }));
    return {entries, tagNames: acceptsTagNames(new Set(mechanisms.flatMap(accepts)))};
}
