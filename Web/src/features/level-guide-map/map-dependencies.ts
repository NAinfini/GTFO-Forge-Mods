import {isLayoutDoorCell, layoutItemKey, layoutNeedOf, type LayoutZone, type PublicLevelLayout} from '../../forge/level-guide/guide-layout.ts';

function intendedCellCandidates(layout: PublicLevelLayout, zone: LayoutZone) {
    if (zone.door?.lock.kind !== 'generator') return [];
    const items = new Map(layout.items.filter(item => isLayoutDoorCell(item, zone)).map(item => [layoutItemKey(item), item]));
    return zone.door.lock.cellCandidates.flatMap(candidate => {
        const item = items.get(candidate.item);
        const zones = candidate.zones.filter(address => item?.zones.includes(address));
        return zones.length ? [{item: candidate.item, zones}] : [];
    });
}

/** 建议把哪块电池搬到哪台门锁发电机，不是原生消费关系，也不能据此生成用途线：
 *  number 是本关的电池编号（按开门顺序从 1 起），zones 是这块电池的生成区（多于一个时是随机生成的候选区），
 *  door 是要开的门，generatorZone 是发电机所在区。 */
export type CellAssignment = {number: number; item: number; unit: number; zones: string[]; door: string; generatorZone: string; basis: 'transport-suggestion'};
/** 开这扇门之前能拿到的、同一任务层的电池不够时记下缺几块；不编造电池。 */
type GateCellShortage = {door: string; needed: number; assigned: number};

/** 按真实推进顺序给每扇发电机门分配电池（纯函数，同一份布局永远得到同一结果）：
 *  1. 发电机门要插够电池才开；钥匙卡门要它的钥匙卡能拿到才开；其他门（扫描、隔离门、锁门）在父区可达后就算能开。
 *  2. 每次在「发电机所在区已可达」的门里取离起点最近的一扇（同距按地址），用开门之前就能拿到的电池：
 *     电池的全部候选区都已可达，且与门在同一维度、同一任务层；门后的电池永远拿不到。
 *  3. 选离发电机最近的（随机候选区按最远的那个算）；同距优先路上要打的警报扫描段数少的，再优先本门原生投放的那组，最后按物品顺序。
 *  4. 开门后后面的区域可达，继续下一扇。一块电池只分配一次，所以前门用掉的电池不会再派给后门。 */
export function assignGateCells(layout: PublicLevelLayout): {assignments: CellAssignment[]; shortages: GateCellShortage[]} {
    const byAddress = new Map(layout.zones.map(zone => [zone.address, zone]));
    const chain = (address: string) => {
        const list: string[] = [];
        let current: string | null | undefined = address;
        while (current && !list.includes(current)) {
            list.push(current);
            current = byAddress.get(current)?.parent;
        }
        return list;
    };
    const distance = (a: string, b: string) => {
        const up = chain(a),
            down = chain(b),
            meet = up.find(address => down.includes(address));
        return meet === undefined ? Infinity : up.indexOf(meet) + down.indexOf(meet);
    };
    // 从发电机走到电池要打的仗：经过的警报门按扫描段数计，血门按一场五段警报计（门前门后都有敌群）。
    const alarmScans = (cell: string, generator: string) => {
        const up = chain(cell),
            down = chain(generator),
            meet = up.find(address => down.includes(address));
        return up.slice(0, meet === undefined ? up.length : up.indexOf(meet)).reduce((total, zone) => {
            const door = byAddress.get(zone)?.door;
            return total + (door?.scan?.alarm ? door.scan.scanCount : 0) + (door?.bloodDoor ? 5 : 0);
        }, 0);
    };
    const gates = layout.zones.filter(zone => zone.door?.lock.kind === 'generator');
    const opened = new Set<string>();
    // 钥匙卡门：开它的钥匙卡的全部候选区都能到时才算能开（钥匙在门后或在还没供电的门后时打不开）。
    const keyZones = new Map(layout.items.filter(item => item.kind === 'keycard').map(item => [item.target, item.zones]));
    const reachable = (address: string, seen: ReadonlySet<string> = new Set()): boolean =>
        chain(address).every(zone => {
            const lock = byAddress.get(zone)?.door?.lock;
            if (lock?.kind === 'generator') return opened.has(zone);
            if (lock?.kind === 'keycard') {
                const door = byAddress.get(zone)!.door!.address,
                    zones = keyZones.get(door);
                return !zones || (!seen.has(door) && zones.every(key => reachable(key, new Set([...seen, door]))));
            }
            return true;
        });
    const units = layout.items.flatMap((item, itemIndex) =>
        item.kind === 'power-cell' && item.target === 'power-cell-pool'
            ? Array.from({length: item.count}, (_, unit) => ({item: itemIndex, unit, zones: item.zones, key: layoutItemKey(item)}))
            : []
    );
    const used = new Set<string>(),
        assignments: CellAssignment[] = [],
        shortages: GateCellShortage[] = [];
    const order = (a: LayoutZone, b: LayoutZone) =>
        distance(layout.start, a.address) - distance(layout.start, b.address) || a.address.localeCompare(b.address, 'en', {numeric: true});
    for (;;) {
        const gate = gates
            .filter(zone => !opened.has(zone.address) && zone.parent !== null && reachable(zone.parent) && reachable((zone.door!.lock as {zone: string}).zone))
            .sort(order)[0];
        if (!gate) break;
        const lock = gate.door!.lock as Extract<NonNullable<LayoutZone['door']>['lock'], {kind: 'generator'}>;
        const native = new Set(intendedCellCandidates(layout, gate).map(entry => entry.item));
        const candidates = units
            .filter(
                unit =>
                    !used.has(unit.item + '/' + unit.unit) &&
                    unit.zones.every(zone => {
                        const at = byAddress.get(zone);
                        return !!at && at.layer === gate.layer && at.dimension === gate.dimension && reachable(zone);
                    })
            )
            .map(unit => ({
                unit,
                far: Math.max(...unit.zones.map(zone => distance(zone, lock.zone))),
                alarm: Math.max(...unit.zones.map(zone => alarmScans(zone, lock.zone)))
            }))
            .filter(entry => Number.isFinite(entry.far))
            .sort(
                (a, b) =>
                    a.far - b.far ||
                    a.alarm - b.alarm ||
                    Number(native.has(b.unit.key)) - Number(native.has(a.unit.key)) ||
                    a.unit.item - b.unit.item ||
                    a.unit.unit - b.unit.unit
            );
        const taken = candidates.slice(0, lock.cells);
        for (const {unit} of taken) {
            used.add(unit.item + '/' + unit.unit);
            assignments.push({
                number: assignments.length + 1,
                item: unit.item,
                unit: unit.unit,
                zones: unit.zones,
                door: gate.door!.address,
                generatorZone: lock.zone,
                basis: 'transport-suggestion'
            });
        }
        if (taken.length < lock.cells) shortages.push({door: gate.door!.address, needed: lock.cells, assigned: taken.length});
        opened.add(gate.address);
    }
    // 永远到不了发电机的门（所在维度没有可达入口）也算缺电池，不静默跳过。
    for (const gate of gates)
        if (!opened.has(gate.address)) {
            const lock = gate.door!.lock as {cells: number};
            shortages.push({door: gate.door!.address, needed: lock.cells, assigned: 0});
        }
    return {assignments, shortages};
}

/** 只有原生任务需求与唯一接收槽均已确定才连线。
 *  相同 target 仅表示同一任务，不能把多台发电机、多簇或需求未知的电池连到第一台。 */
type ObjectiveCellLink = {item: number; zone: string; consumer: {item: number; zone: string}};
export function objectiveCellLinks(layout: PublicLevelLayout): ObjectiveCellLink[] {
    const links: ObjectiveCellLink[] = [];
    layout.items.forEach((item, itemIndex) => {
        if (item.kind !== 'power-cell' || item.target === 'power-cell-pool') return;
        const need = layoutNeedOf(layout, item);
        const cells = layout.items.filter(candidate => candidate.kind === 'power-cell' && candidate.target === item.target);
        const receivers = layout.items.flatMap((receiver, index) =>
            receiver.target === item.target && (receiver.objectiveKind === 'generator' || receiver.objectiveKind === 'generator-cluster')
                ? [{receiver, index}]
                : []
        );
        if (need?.requiredCount !== 1 || cells.length !== 1 || item.count !== 1 || receivers.length !== 1) return;
        const {receiver, index} = receivers[0]!;
        if (receiver.count !== 1 || (receiver.generatorsPerCluster ?? 1) !== 1) return;
        for (const zone of item.zones) for (const at of receiver.zones) links.push({item: itemIndex, zone, consumer: {item: index, zone: at}});
    });
    return links;
}

/** 配对编号的显示：①…⑳，更多时用括号数字。钥匙与门、电池与发电机各自编号；配色与编号一一对应，地图与步骤文字共用。 */
export const pairLabel = (number: number) => (number >= 1 && number <= 20 ? String.fromCodePoint(0x245f + number) : `(${number})`);
export const cellNumberColor = (number: number) => `hsl(${(196 + (number - 1) * 137.508) % 360} 78% 64%)`;

export type MapKeyIdentity = {number: number; id: string; color: string};
/** 「钥匙 → 它开的东西」一对的配色：按本关的配对序号取色相，相邻序号的颜色相差最大。钥匙卡与门、隔离钥匙与控制器共用这一套。 */
const pairColor = (index: number) => `hsl(${(42 + index * 137.508) % 360} 72% 62%)`;
/** 仅是本图中的钥匙组编号与配色，不冒充生成时随机分配的游戏内钥匙颜色/编号。
 *  按完整目标地址排序；候选位置、数据数组顺序、维度/层筛选都不改变该组身份。 */
export function mapKeyIdentities(layout: PublicLevelLayout): Map<string, MapKeyIdentity> {
    const targets = [
        ...new Set(
            layout.items.filter(item => item.kind === 'keycard' && layout.zones.some(zone => zone.door?.address === item.target)).map(item => item.target)
        )
    ].sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
    return new Map(targets.map((target, index) => [target, {number: index + 1, id: pairLabel(index + 1), color: pairColor(index)}]));
}
/** 隔离钥匙与它要插的隔离门控制器：按控制器序号编号，颜色接在钥匙卡配对之后取，和任何一对钥匙卡都不同色。
 *  只有布局写明了「这把钥匙插哪台控制器」的控制器才成对；没写的钥匙是通用的，不配色。 */
export function mapBulkheadIdentities(layout: PublicLevelLayout): Map<number, MapKeyIdentity> {
    const offset = mapKeyIdentities(layout).size;
    const controllers = [...new Set(layout.bulkheads.keys.flatMap(key => (key.controller === null ? [] : [key.controller])))].sort((a, b) => a - b);
    return new Map(controllers.map((controller, index) => [controller, {number: index + 1, id: pairLabel(index + 1), color: pairColor(offset + index)}]));
}
