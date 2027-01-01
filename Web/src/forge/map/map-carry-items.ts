import {
    carryItemBases,
    carryItemBlock,
    carryItemBlockId,
    carryItemDocument,
    carryItemPackageRow,
    readCarryItem,
    type CarryItem,
    type CarryItemBase
} from '../device/carry-item.ts';
import type {WorkshopCatalog} from '../equipment/workshop-data.ts';
import {identityModelTransform} from '../composed-model.ts';
import {deepCopyForgeJson} from '../json.ts';
import type {ModelAttachmentSource} from '../model-assembly.ts';
import type {NativeDataBlock, NativeGameData} from './map-native-types.ts';
import type {MapProject} from './map-types.ts';
import type {MapRundown} from './map-document.ts';
import {mapConsumableItemIds} from './map-item-references.ts';
import {placedModelBindingResolver} from './map-placed-model.ts';
import {hashResourceContent} from '../resource-schema.ts';

// 地图里的自定义任务品（合同 M16）：定义存在整份 Rundown 上（`MapRundown.carryItems`），各关共用。地图里用它与用原版大件
// 完全一样：区域随机分布、定点放置与随机规则都写它的物品编号。编号由作者 id 推出（`carryItemBlockId`），打包时与包里
// 其他自制原生块一起改成包内编号；导出时每个用到它的关写一行 `carry-items.forge`。

/** 编号的命名空间：作者态编号只在网站里用，打包时改号。 */
const carryItemScope = 'map';
export const mapCarryItemId = (item: Pick<CarryItem, 'id'>): number => carryItemBlockId(carryItemScope, item);

/** 整份 Rundown 上任务品的物品编号集合，目标检查靠它认出不在原版物品表里的编号。 */
export const mapCarryItemIds = (items: readonly CarryItem[] | undefined): ReadonlySet<number> => new Set((items ?? []).map(mapCarryItemId));

export function makeCarryItemId(): string {
    return (
        'item-' +
        (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, '')
            .slice(0, 40)
    );
}

const terminalFallback: Record<CarryItemBase, string> = {'power-cell': 'CELL', cargo: 'CRATE', hsu: 'HSU'};
/** 终端里列出的短名：名字里的英文字母与数字，没有就按底座取一个；`taken` 里已有的就加 `_2`、`_3`，终端的 LIST / QUERY / PING 靠短名认物品。 */
export function carryItemTerminalName(name: string, base: CarryItemBase, taken: ReadonlySet<string> = new Set()): string {
    const stem =
        name
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '') || terminalFallback[base];
    for (let count = 1; ; count++) {
        const suffix = count === 1 ? '' : '_' + count,
            candidate = stem + suffix;
        if (!taken.has(candidate)) return candidate;
    }
}

const shortNames = (rows: readonly NativeDataBlock[] | undefined): string[] =>
    (rows ?? []).flatMap(row => (typeof row.terminalItemShortName === 'string' && row.terminalItemShortName ? [row.terminalItemShortName.toUpperCase()] : []));
/** 终端里已被占用的短名：物品表里不属于任务品的行，加上 `items` 里其他任务品（`except` 那件不算）。传加了任务品行的物品表也一样。 */
export function takenTerminalNames(data: NativeGameData | null | undefined, items: readonly CarryItem[], except?: string): Set<string> {
    const own = new Set(items.map(mapCarryItemId));
    return new Set([
        ...shortNames(data?.Item?.Blocks.filter(row => !own.has(row.persistentID))),
        ...items.filter(item => item.id !== except).map(item => item.terminalName)
    ]);
}

export function createCarryItem(name: string, base: CarryItemBase, source: ModelAttachmentSource, taken?: ReadonlySet<string>): CarryItem {
    return readCarryItem({
        format: 'forge-carry-item',
        id: makeCarryItemId(),
        name,
        terminalName: carryItemTerminalName(name, base, taken),
        base,
        source: deepCopyForgeJson(source),
        transform: deepCopyForgeJson(identityModelTransform),
        autoFit: true
    });
}

/** 在整份 Rundown 上新建一件任务品（添加面板与 `carryItem.add` 共用）：终端短名避开物品表与已有任务品，清单整体仍须合法。 */
export function addCarryItem(
    rundown: Pick<MapRundown, 'carryItems'>,
    name: string,
    base: CarryItemBase,
    source: ModelAttachmentSource,
    data: NativeGameData | null | undefined
): CarryItem {
    const items = rundown.carryItems ?? [],
        item = createCarryItem(name.trim(), base, source, takenTerminalNames(data, items));
    readCarryItems([...items, item]);
    (rundown.carryItems ??= []).push(item);
    return item;
}

/** 读回 Rundown 上的任务品清单：每件按 P1 的定义校验，作者 id、物品编号与终端短名都不能重复。 */
export function readCarryItems(value: unknown): CarryItem[] {
    if (!Array.isArray(value)) throw Error('Mission items must be a list');
    const items = value.map(readCarryItem),
        ids = new Set<string>(),
        numbers = new Set<number>(),
        names = new Set<string>();
    for (const item of items) {
        const number = mapCarryItemId(item);
        if (ids.has(item.id) || numbers.has(number)) throw Error('Mission item is listed twice: ' + item.id);
        if (names.has(item.terminalName)) throw Error('Mission items share a terminal name: ' + item.terminalName);
        ids.add(item.id);
        numbers.add(number);
        names.add(item.terminalName);
    }
    return items;
}

export type CarryItemEdit = Partial<Pick<CarryItem, 'name' | 'terminalName' | 'base' | 'source' | 'transform' | 'autoFit'>> & {
    appearance?: CarryItem['appearance'] | null;
    grip?: CarryItem['grip'] | null;
    noInsert?: boolean | null;
    noInteract?: boolean | null;
};
/** 改一件任务品的字段：整件重新按定义校验，改完清单里终端短名与编号仍不重复才生效；`appearance`、`grip` 给 null 是去掉。 */
export function editCarryItem(items: CarryItem[] | undefined, id: string, edit: CarryItemEdit): void {
    const index = items?.findIndex(item => item.id === id) ?? -1;
    if (!items || index < 0) throw Error('Mission item does not exist: ' + id);
    const next: Record<string, unknown> = {...deepCopyForgeJson(items[index]!), ...edit};
    for (const key of ['appearance', 'grip', 'noInsert', 'noInteract']) if (next[key] == null) delete next[key];
    const updated = readCarryItem(next),
        list = [...items];
    list[index] = updated;
    readCarryItems(list);
    items[index] = updated;
}

/** 有没有关卡的区域分布、定点物品或目标在用这件任务品。 */
export const carryItemUsed = (rundown: Pick<MapRundown, 'carryItems' | 'expeditions'>, id: string): boolean =>
    rundown.expeditions.some(entry => carryItemsOfLevel(entry.project, rundown.carryItems).some(item => item.id === id));

/** 删一件任务品：还有关卡在用它就拒绝，不静默留下悬空编号。 */
export function removeCarryItem(rundown: Pick<MapRundown, 'carryItems' | 'expeditions'>, id: string): void {
    const items = rundown.carryItems,
        index = items?.findIndex(item => item.id === id) ?? -1;
    if (!items || index < 0) throw Error('Mission item does not exist: ' + id);
    if (carryItemUsed(rundown, id)) throw Error('Mission item is still used by a level: ' + id);
    items.splice(index, 1);
    if (!items.length) delete rundown.carryItems;
}

/** 编辑器与导出校验看到的物品行：底座整行加新编号与名字，和导出的克隆块同一身份。底座不在数据里的件不进来。 */
function carryItemDataRows(data: NativeGameData, items: readonly CarryItem[]): NativeDataBlock[] {
    const blocks = data.Item?.Blocks ?? [];
    return items.flatMap(item => {
        const base = blocks.find(row => row.persistentID === carryItemBases[item.base]);
        return base
            ? [
                  {
                      ...deepCopyForgeJson(base),
                      persistentID: mapCarryItemId(item),
                      name: `${item.name}_Item`,
                      publicName: item.name,
                      terminalItemShortName: item.terminalName,
                      terminalItemLongName: item.terminalName
                  }
              ]
            : [];
    });
}
export function mapDataWithCarryItems(data: NativeGameData, items: readonly CarryItem[] | undefined): NativeGameData {
    const rows = items?.length ? carryItemDataRows(data, items) : [];
    if (!rows.length) return data;
    const taken = new Set<number>((data.Item?.Blocks ?? []).map(row => row.persistentID));
    const clash = rows.find(row => taken.has(row.persistentID));
    if (clash) throw Error('Mission item number is already used: ' + String(clash.publicName));
    const names = new Set(shortNames(data.Item?.Blocks)),
        sameName = items!.find(item => names.has(item.terminalName));
    if (sameName) throw Error('Mission item terminal name is already used by an original item: ' + sameName.terminalName);
    return {...data, Item: {...data.Item!, Blocks: [...data.Item!.Blocks, ...rows]}};
}

/** 包里原生物品表要多出的行：每件被导出关卡用到的任务品一行克隆底座的物品块（编号与 `carry-items.forge` 同一个）。 */
export function carryItemTableRows(
    catalog: Pick<WorkshopCatalog, 'exportBlocks'>,
    levels: readonly MapProject[],
    items: readonly CarryItem[] | undefined
): (Record<string, unknown> & {persistentID: number})[] {
    const used = new Map(levels.flatMap(project => carryItemsOfLevel(project, items)).map(item => [item.id, item]));
    return [...used.values()].map(item => carryItemBlock(catalog, carryItemScope, item));
}

/** 行为里选物品用的条目：编号和物品表同一个，修订号只看作者 id，改名、换模型不会让已经接好的行为失效。 */
export const carryItemResourceEntries = (items: readonly CarryItem[] | undefined) =>
    Promise.all(
        (items ?? []).map(async item => ({
            id: String(mapCarryItemId(item)),
            revision: await hashResourceContent({carryItem: item.id}),
            name: item.name,
            nameZh: item.name,
            aliases: [item.terminalName],
            group: 'level' as const
        }))
    );

/** 这一关用到的任务品（区域分布、定点物品、目标里写着它的编号）。 */
export function carryItemsOfLevel(project: MapProject, items: readonly CarryItem[] | undefined): CarryItem[] {
    if (!items?.length) return [];
    const used = mapConsumableItemIds(project);
    return items.filter(item => used.has(mapCarryItemId(item)));
}

/** 整包一份 `carry-items.forge`：每个（任务品，用到它的关）一行，模型装配随行锁定。没有用到就不写文件。 */
export async function collectCarryItemDocuments(
    levels: readonly {reference: string; project: MapProject}[],
    items: readonly CarryItem[] | undefined
): Promise<Record<string, string>> {
    const used = levels.flatMap(level => carryItemsOfLevel(level.project, items).map(item => ({level, item})));
    if (!used.length) return {};
    const resolve = await placedModelBindingResolver();
    return carryItemDocument(await Promise.all(used.map(({level, item}) => carryItemPackageRow(carryItemScope, level.reference, item, resolve))));
}
