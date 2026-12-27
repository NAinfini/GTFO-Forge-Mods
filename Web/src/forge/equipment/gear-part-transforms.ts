import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {isRelative, toPosix} from '../lib/posix-path.ts';
import {nativeSingleMax} from '../native-single.ts';
import {formatVersion} from '../forge-version.ts';
import {isFiniteNumber, isRecord} from '../json.ts';
// 装备部件姿态的唯一数据合同：模组 `Mods/ForgeEngine/Weapon/Native/Content/GearPartTransformData.cs` 与网站共用同一组
// 原生类型范围与同一份字段拼写。工坊工程状态、导出文件、预览与面板都从这里取规则，任何一处都不得再写第二份。
// 数据只描述表现：位置/欧拉角/缩放是部件本地的绝对值，另可隐藏部件与它的子物体；不发事实、不进网络。
//
// 导出形态（一份 Forge 武器文档，`BepInEx/plugins/<包目录>/forge/weapons/<块 id>.json`）：
//   { "schemaVersion": 1, "weapons": [ { "offlineId": 3000201,
//     "blocks": { "forge.gearPartCustomization.Block": {
//       "Parts": [ { "PartType": 23, "Enabled": true, "LocalPosition": [x,y,z], "Rotation": [x,y,z],
//         "Scale": [x,y,z], "Children": [ { "ChildName": "Magazine/Spring", …同字段… } ] } ],
//       "AddedParts": [ { "Name": "part1", "PartType": 44, "PartID": 12, "Variant": "Glue", "ParentType": 21,
//         "LocalPosition": [x,y,z], "Rotation": [x,y,z], "Scale": [x,y,z] } ] },
//       "forge.vanilla.flashlight": { "m_settingsID": 3000201 } } } ] }
// 手电块只在这把武器改过手电设置时出现，和姿态共用这一条目：模组一个对象只认一个条目。
// 块 id 与每个 path 就是 `catalog/authoring/object-fields.json` 的 `block` / `path`；`PartType` 是那一条部件项
// 自己的槽位（原生 `eGearComponent` 成员号），`ChildName` 是子物体名。模组按块与 path 读取，多一个键、
// 少一个键都拒收。`AddedParts` 是作者新加的部件：任何类别的任何部件按 `PartType` + `PartID`（工具部件
// 再加 `Variant`）认出模型，挂在整件装备（不写 `ParentType`）或某个已装部件（`ParentType` = 那个槽位号）
// 下面，不进游戏的部件槽、不改握把/枪口/对齐点。
// 模组按文件粒度拒绝坏文件、按块粒度拒绝重复对象，所以这里也必须在生成前就挡住同样的输入。

/** 原生 Unity Vector3 每轴为有限 Single；位置、旋转、缩放没有额外的人为区间。 */
export const gearPartMaximumMagnitude = nativeSingleMax;
/** 一个文件里的部件项上限：模组 `GearPartTransformData.MaximumParts`（= `WeaponFieldDocument.MaximumListItems`，装备字段文档每个列表 64 项），超过整份文件被拒。 */
export const gearPartMaximumParts = 64;
/** 子物体完整路径（含自部件起的每一段）的段数上限：模组 `GearPartTransformData.MaximumPathSegments`，超过整份文件被拒；嵌套不能一段一段把总深度顶上去。 */
export const gearPartMaximumPathSegments = 8;
/** 一件装备新加部件的上限：模组 `GearPartTransformData.MaximumAddedParts`，超过整份文件被拒。 */
export const gearPartMaximumExtras = 16;
/** 新加部件的 id：同一件装备里唯一，模组用它给实例命名，重复生成时按名替换。 */
export const gearPartExtraIdPattern = /^[A-Za-z0-9_-]{1,32}$/;

export type GearPartVector = [number, number, number];
export interface GearPartTransformRead {
    /** 隐藏该部件（假）或恢复显示（真）；缺省表示不改可见性。 */
    enabled?: boolean;
    localPosition?: GearPartVector;
    localEulerAngles?: GearPartVector;
    localScale?: GearPartVector;
    /** 子物体按相对路径排列，路径由自部件起的各段用 `/` 连接。 */
    children?: GearPartChildRead[];
}
export interface GearPartChildRead extends GearPartTransformRead {
    path: string;
}
interface GearPartIssue {
    path: string;
    code: string;
}

const blockIdPattern = /^(0|[1-9]\d*)$/;
const finite = (value: unknown): value is number => isFiniteNumber(value) && Math.abs(value) <= gearPartMaximumMagnitude;
/** 规范十进制块 id 文本：与 `gear-block` 挂载、模组文件名与目录引用逐字同一个数。 */
export function isGearPartBlockId(value: unknown): boolean {
    const text = typeof value === 'number' ? String(value) : value;
    if (typeof text !== 'string' || !blockIdPattern.test(text)) return false;
    const id = Number(text);
    return Number.isSafeInteger(id) && id > 0 && id <= 4294967295;
}
/** 欧拉角规范到 [0,360)：同一个姿态只有一个写法，导出与预览用同一个数。 */
export function normalizedEulerDegrees(degrees: number): number {
    // 先按游戏的 Single 表示取值；余数不会像 degrees - 360 * floor(...) 一样在极值溢出。
    const wrapped = Math.fround(degrees) % 360;
    const positive = Math.fround(wrapped < 0 ? wrapped + 360 : wrapped);
    return positive === 360 || Object.is(positive, -0) ? 0 : positive;
}

function readVector(value: unknown, path: string, issues: GearPartIssue[]): GearPartVector | undefined {
    if (value === undefined || value === null) return undefined;
    if (!Array.isArray(value) || value.length !== 3) {
        issues.push({path, code: 'vector'});
        return undefined;
    }
    const x = value[0],
        y = value[1],
        z = value[2];
    if (!finite(x) || !finite(y) || !finite(z)) {
        issues.push({path, code: 'number'});
        return undefined;
    }
    return [x, y, z];
}

function readEnabled(value: unknown, path: string, issues: GearPartIssue[]): boolean | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'boolean') {
        issues.push({path, code: 'enabled'});
        return undefined;
    }
    return value;
}

/** 子物体路径：一段或多段非空名字、不以分隔符开头或结尾、没有重复分隔符、不是 `.` 或 `..`，
 *  并且**完整路径**（含父段）不超过 8 段——嵌套不能一段一段把总深度顶上去。 */
export function normalizeGearPartChildPath(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const text = toPosix(value.trim());
    return isRelative(text) && text.split('/').length <= gearPartMaximumPathSegments ? text : null;
}

function readTransform(value: unknown, at: string, parentPath: string, issues: GearPartIssue[]): GearPartTransformRead | undefined {
    if (!isRecord(value)) {
        issues.push({path: at, code: 'object'});
        return undefined;
    }
    const source = value,
        result: GearPartTransformRead = {};
    const enabled = readEnabled(source.enabled, at + '.enabled', issues);
    if (enabled !== undefined) result.enabled = enabled;
    const position = readVector(source.localPosition, at + '.localPosition', issues);
    if (position) result.localPosition = position;
    const scale = readVector(source.localScale, at + '.localScale', issues);
    if (scale) result.localScale = scale;
    const euler = readVector(source.localEulerAngles, at + '.localEulerAngles', issues);
    if (euler) result.localEulerAngles = [normalizedEulerDegrees(euler[0]), normalizedEulerDegrees(euler[1]), normalizedEulerDegrees(euler[2])];
    if (source.children !== undefined && source.children !== null) {
        if (!Array.isArray(source.children)) issues.push({path: at + '.children', code: 'children'});
        else {
            const children: GearPartChildRead[] = [];
            const seen = new Set<string>();
            for (const [index, child] of source.children.entries()) {
                const childAt = `${at}.children[${index}]`;
                const path = normalizeGearPartChildPath(isRecord(child) ? child.path : undefined);
                const full = path ? (parentPath ? parentPath + '/' + path : path) : '';
                // 完整路径按父段累计计段：父段已经用掉的名额不能靠再嵌一层绕开。
                if (!path || full.split('/').length > gearPartMaximumPathSegments) {
                    issues.push({path: childAt + '.path', code: 'path'});
                    continue;
                }
                if (seen.has(full)) {
                    issues.push({path: childAt + '.path', code: 'path-duplicate'});
                    continue;
                }
                seen.add(full);
                const node = readTransform(child, childAt, full, issues);
                if (node) children.push({path, ...node});
            }
            if (children.length) result.children = children;
        }
    }
    return result;
}

/** 状态里的一份槽位姿态读成规范形态；无法解释的字段记一条 issue，不静默丢弃也不猜值。 */
export function readGearPartTransform(value: unknown, at: string): {transform: GearPartTransformRead; issues: GearPartIssue[]} {
    const issues: GearPartIssue[] = [];
    const transform = readTransform(value, at, '', issues) ?? {};
    return {transform, issues};
}

/** 从工程状态里取一个部件槽位的姿态（键 = 部件槽位的原生组件号文本）。 */
interface GearPartTransformState {
    partTransforms?: Record<string, unknown>;
}
export function gearPartTransformFor(state: GearPartTransformState | undefined, component: number): GearPartTransformRead | undefined {
    const key = String(component);
    const table = state?.partTransforms;
    if (!table || !(key in table)) return undefined;
    return readGearPartTransform(table[key], key).transform;
}
/** 写回一个部件槽位的姿态；空姿态（无任何字段）从状态里删除，不留下空对象。 */
export function withGearPartTransform<T extends GearPartTransformState>(
    state: T,
    component: number,
    transform: GearPartTransformRead | null
): Omit<T, 'partTransforms'> & GearPartTransformState {
    const table = {...(state?.partTransforms ?? {})},
        key = String(component);
    if (!transform || !Object.keys(transform).length) delete table[key];
    else table[key] = transform;
    const {partTransforms: _partTransforms, ...next} = state;
    return Object.keys(table).length ? {...next, partTransforms: table} : next;
}
/** 一个子物体的姿态，按页面命令的写法：从部件根起的完整路径，加上与部件姿态同名的 `position`、`rotation`、`scale`、`visible`。 */
export interface GearPartChildArgs {
    path: string;
    position?: GearPartVector;
    rotation?: GearPartVector;
    scale?: GearPartVector;
    visible?: boolean;
}
/** 一个部件的全部子物体读成一张按完整路径排的平表：文件里的嵌套只是路径的一种写法，模组读入时把每个子物体都解析成完整路径。 */
export function gearPartChildrenFlat(children: readonly GearPartChildRead[] | undefined): GearPartChildArgs[] {
    const rows: GearPartChildArgs[] = [];
    const walk = (list: readonly GearPartChildRead[], parent: string) => {
        for (const child of list) {
            const path = parent ? parent + '/' + child.path : child.path;
            rows.push({
                path,
                ...(child.localPosition ? {position: [...child.localPosition]} : {}),
                ...(child.localEulerAngles ? {rotation: [...child.localEulerAngles]} : {}),
                ...(child.localScale ? {scale: [...child.localScale]} : {}),
                ...(child.enabled !== undefined ? {visible: child.enabled} : {})
            } as GearPartChildArgs);
            walk(child.children ?? [], path);
        }
    };
    walk(children ?? [], '');
    return rows;
}
const childIssueText: Record<string, string> = {
    path: 'a child path is one or more names joined by /, at most 8 names, without empty names, . or ..',
    'path-duplicate': 'the same child path is given twice',
    number: 'a number is not finite or beyond the game float range',
    vector: 'a position, rotation or scale needs three numbers',
    enabled: 'visible is true or false'
};
/** 平表读成子物体姿态（欧拉角规范到 [0,360)）；任何一项读不了就抛出带原因的错误，不丢弃也不猜值。 */
export function gearPartChildrenFromFlat(rows: readonly GearPartChildArgs[]): GearPartChildRead[] {
    const raw = rows.map(row => ({
        path: row.path,
        localPosition: row.position,
        localEulerAngles: row.rotation,
        localScale: row.scale,
        enabled: row.visible
    }));
    const {transform, issues} = readGearPartTransform({children: raw}, '');
    if (issues.length) throw Error(`children${issues[0]!.path.slice('.children'.length)}: ${childIssueText[issues[0]!.code] ?? issues[0]!.code}`);
    return transform.children ?? [];
}

/** 导出的一行：一个部件槽位（`PartType`，原生 `eGearComponent` 成员号）加上它的绝对本地姿态。
 *  键名就是字段表里的 path，模组按同一张表读取；缺省项表示"文档没说"，不是零。 */
interface GearPartExportRow {
    PartType: number;
    Enabled?: boolean;
    LocalPosition?: GearPartVector;
    Rotation?: GearPartVector;
    Scale?: GearPartVector;
    Children?: GearPartExportChild[];
}
interface GearPartExportChild extends Omit<GearPartExportRow, 'PartType'> {
    ChildName: string;
}
/** 新加部件已经按目录认出来的样子：原生组件、部件块 id、工具部件的变体名，以及它挂在哪个部件槽下（空 = 装备根）。 */
export interface GearPartExtraSource {
    id: string;
    component: number;
    partId: number;
    variant?: string;
    parent: number | null;
    localPosition?: GearPartVector;
    localEulerAngles?: GearPartVector;
    localScale?: GearPartVector;
}
/** 新加部件的导出行：模型用 `PartType` + `PartID`（工具部件再加 `Variant`）写，`ParentType` 是它跟着
 *  哪个已装部件，缺省表示挂在整件装备上；姿态三项总是写满，模组按绝对值写。 */
interface GearPartAddedExportRow {
    Name: string;
    PartType: number;
    PartID: number;
    Variant?: string;
    ParentType?: number;
    LocalPosition: GearPartVector;
    Rotation: GearPartVector;
    Scale: GearPartVector;
}
/** 一个装备块的导出块：字段表的 `forge.gearPartCustomization.Block`，`Parts` 是槽位姿态、`AddedParts` 是作者新加的部件。 */
interface GearPartExportBlock {
    Parts: GearPartExportRow[];
    AddedParts?: GearPartAddedExportRow[];
}
/** 一份 Forge 武器文档：`{schemaVersion, weapons:[{<对象键>, blocks:{<块 id>: …}}]}`，与模组
 *  `Mods/ForgeEngine/Weapon/Native/Content/WeaponFieldDocument.cs` 读取的形状逐字段一致。 */
export interface WeaponFieldDocument {
    schemaVersion: typeof formatVersion;
    weapons: (({offlineId: number; itemId?: never} | {itemId: number; offlineId?: never}) & {blocks: Record<string, unknown>})[];
}

function exportNode(transform: GearPartTransformRead): Omit<GearPartExportRow, 'PartType'> {
    const row: Omit<GearPartExportRow, 'PartType'> = {};
    if (transform.enabled !== undefined) row.Enabled = transform.enabled;
    if (transform.localPosition) row.LocalPosition = [...transform.localPosition];
    if (transform.localEulerAngles) row.Rotation = [...transform.localEulerAngles];
    if (transform.localScale) row.Scale = [...transform.localScale];
    if (transform.children?.length) row.Children = transform.children.map(child => ({ChildName: child.path, ...exportNode(child)}));
    return row;
}

/** 一个槽位键 -> 导出行的唯一入口。姿态为空、也没有任何字段要写时返回 null，不写空行。 */
function gearPartExportRow(transform: GearPartTransformRead, component: number): GearPartExportRow | null {
    const row = exportNode(transform);
    if (!Object.keys(row).length) return null;
    return {PartType: component, ...row};
}

/** 状态表里一个槽位值 -> 导出行：读的时候就把欧拉角折进 [0,360)、把 -0 归一，
 *  所以数据文件里的数就是模组会写进 transform 的那个数，预览显示的是同一个数。 */
export function gearPartExportRowFromValue(value: unknown, component: number): {row: GearPartExportRow | null; issues: GearPartIssue[]} {
    const {transform, issues} = readGearPartTransform(value, String(component));
    return {row: gearPartExportRow(transform, component), issues};
}

type GearPartExtraPose = Required<Pick<GearPartTransformRead, 'localPosition' | 'localEulerAngles' | 'localScale'>>;
/** 新加部件的姿态读成规范形态（与槽位姿态同一组上限、同一种欧拉角写法），缺的项是单位姿态。 */
export function readGearPartExtraPose(
    extra: Pick<GearPartExtraSource, 'localPosition' | 'localEulerAngles' | 'localScale'>,
    at: string
): {pose: GearPartExtraPose; issues: GearPartIssue[]} {
    const {transform, issues} = readGearPartTransform(
        {localPosition: extra.localPosition, localEulerAngles: extra.localEulerAngles, localScale: extra.localScale},
        at
    );
    return {
        pose: {
            localPosition: transform.localPosition ?? [0, 0, 0],
            localEulerAngles: transform.localEulerAngles ?? [0, 0, 0],
            localScale: transform.localScale ?? [1, 1, 1]
        },
        issues
    };
}

/** 一个新加部件的导出行：模型与父槽都取自目录认出来的那份，姿态读成规范形态（缺的项是单位姿态）。
 *  `ParentType` 只在挂在某个已装部件下时写，空槽就是挂在整件装备上。 */
function gearPartAddedExportRow(extra: GearPartExtraSource): GearPartAddedExportRow {
    const {pose} = readGearPartExtraPose(extra, extra.id);
    return {
        Name: extra.id,
        PartType: extra.component,
        PartID: extra.partId,
        ...(extra.variant === undefined ? {} : {Variant: extra.variant}),
        ...(extra.parent === null ? {} : {ParentType: extra.parent}),
        LocalPosition: pose.localPosition,
        Rotation: pose.localEulerAngles,
        Scale: pose.localScale
    };
}

/** 一个装备块的完整导出块：槽位姿态按原生组件号升序，新加部件按作者添加的顺序，逐次导出逐字相同。
 *  只有新加部件、没有槽位姿态时也写这个块（`Parts` 为空）。 */
export function gearPartExportBlock(state: GearPartTransformState, extras: readonly GearPartExtraSource[] = []): GearPartExportBlock | null {
    const table = state?.partTransforms;
    const rows: GearPartExportRow[] = [];
    if (isRecord(table))
        for (const key of Object.keys(table).sort((left, right) => Number(left) - Number(right))) {
            const component = Number(key);
            if (!Number.isInteger(component) || component <= 0) continue;
            const {row} = gearPartExportRowFromValue(table[key], component);
            if (row) rows.push(row);
        }
    if (!rows.length && !extras.length) return null;
    return {Parts: rows, ...(extras.length ? {AddedParts: extras.map(gearPartAddedExportRow)} : {})};
}

/** 装备块在 Forge 武器文档里的 `forge.gearPartCustomization.Block` 值；文档本身（同一条目里还可能有
 *  手电设置行）由装备包按作品的装备或物品身份拼成（`features/workshop/weapon-package-files.ts`）。 */
export function gearPartBlockFields(block: GearPartExportBlock): Record<string, unknown> {
    return {Parts: block.Parts, ...(block.AddedParts ? {AddedParts: block.AddedParts} : {})};
}

// 原生 `eGearComponent` 成员名与数值（模组 `GearPartSlot` 逐字同一张表）。数值来自游戏程序集，
// 是 `GearPartHolder` 暴露的 21 个部件槽位；导出文件写数值，名字用于界面与工程校验。
const gearPartComponents: {component: number; name: string}[] = [
    {component: 12, name: 'FrontPart'},
    {component: 13, name: 'FrontPartAttachmentA'},
    {component: 14, name: 'FrontPartAttachmentB'},
    {component: 16, name: 'ReceiverPart'},
    {component: 17, name: 'ReceiverPartAttachment'},
    {component: 19, name: 'StockPart'},
    {component: 21, name: 'SightPart'},
    {component: 23, name: 'MagPart'},
    {component: 25, name: 'FlashlightPart'},
    {component: 27, name: 'ToolMainPart'},
    {component: 29, name: 'ToolMainPartAttachment'},
    {component: 30, name: 'ToolGripPart'},
    {component: 33, name: 'ToolDeliveryPart'},
    {component: 35, name: 'ToolDeliveryPartAttachment'},
    {component: 37, name: 'ToolPayloadPart'},
    {component: 40, name: 'ToolTargetingPart'},
    {component: 42, name: 'ToolScreenPart'},
    {component: 44, name: 'MeleeHeadPart'},
    {component: 46, name: 'MeleeNeckPart'},
    {component: 48, name: 'MeleeHandlePart'},
    {component: 50, name: 'MeleePommelPart'}
];
/** 原生部件槽位名（`GearPartSlot`），按表中顺序。 */
export const gearPartComponentNames: readonly string[] = gearPartComponents.map(row => row.name);
export function gearPartComponentName(component: number): string {
    const row = gearPartComponents.find(entry => entry.component === component);
    if (!row) throw Error(authoringText('authoringMessages.gearPartTransforms.part_slot_is_not_a_0888d7', {value1: component}));
    return row.name;
}
