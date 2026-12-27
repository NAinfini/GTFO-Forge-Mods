import {t, getLanguage} from '../../shared/i18n/i18n.ts';
import type {PublicLevelLayout} from '../../forge/level-guide/guide-layout.ts';
import {assignGateCells, cellNumberColor, mapBulkheadIdentities, mapKeyIdentities, pairLabel, type CellAssignment} from './map-dependencies.ts';
import {zoneTitle} from './map-model.ts';

// 「哪件东西用在哪」的一句话：钥匙 ① → 进 ZONE 19 的门，电池 ① → ZONE 509 的发电机。
// 地图（编号与配色）、地图右侧步骤与攻略页的通关流程共用这一份编号。

/** zones 是拿取的位置（多于一个时是随机生成的候选区），door 是用它打开的门（隔离钥匙是它要插的控制器 bulkhead-dc/<序号>）；
 *  items 是布局里这件东西的物品下标，keys 是隔离钥匙在 layout.bulkheads.keys 里的下标。 */
export type PairKind = 'keycard' | 'power-cell' | 'bulkhead-key';
export type ItemPair = {
    kind: PairKind;
    number: number;
    label: string;
    color: string;
    door: string;
    gate: string;
    zones: string[];
    items: number[];
    keys: number[];
    text: string;
    from: string;
};

const list = (items: string[]) => items.join(t('glance.listSeparator'));

/** 钥匙是确定目标配对；电池编号仅为搬运建议，不证明本局消费身份。 */
export function itemPairs(layout: PublicLevelLayout, assignments: CellAssignment[] = assignGateCells(layout).assignments): ItemPair[] {
    const byAddress = new Map(layout.zones.map(zone => [zone.address, zone]));
    const zoneName = (address: string) => {
        const zone = byAddress.get(address);
        return zone ? zoneTitle(zone) : address;
    };
    const gateZone = (door: string) => layout.zones.find(zone => zone.door?.address === door);
    const pairs: ItemPair[] = [];
    for (const [door, identity] of mapKeyIdentities(layout)) {
        const items = layout.items.flatMap((item, index) => (item.kind === 'keycard' && item.target === door ? [index] : []));
        const zones = [...new Set(items.flatMap(index => layout.items[index]!.zones))];
        pairs.push({
            kind: 'keycard',
            number: identity.number,
            label: identity.id,
            color: identity.color,
            door,
            gate: gateZone(door)?.address ?? '',
            zones,
            items,
            keys: [],
            text: t('levelGuide.pair.key', {number: identity.id, zone: gateZone(door)?.zone ?? ''}),
            from: t(zones.length > 1 ? 'levelGuide.pair.fromRandom' : 'levelGuide.pair.from', {
                number: identity.id,
                item: t('levelGuide.pair.keyName'),
                zones: list(zones.map(zoneName))
            })
        });
    }
    for (const assignment of assignments) {
        const label = pairLabel(assignment.number);
        pairs.push({
            kind: 'power-cell',
            number: assignment.number,
            label,
            color: cellNumberColor(assignment.number),
            door: assignment.door,
            gate: gateZone(assignment.door)?.address ?? '',
            zones: assignment.zones,
            items: [assignment.item],
            keys: [],
            text:
                t('levelGuide.pair.transportSuggestion') +
                t('levelGuide.pair.cell', {number: label, zone: gateZone(assignment.door)?.zone ?? '', generator: zoneName(assignment.generatorZone)}),
            from: t(assignment.zones.length > 1 ? 'levelGuide.pair.fromRandom' : 'levelGuide.pair.from', {
                number: label,
                item: t('levelGuide.pair.cellName'),
                zones: list(assignment.zones.map(zoneName))
            })
        });
    }
    for (const [controller, identity] of mapBulkheadIdentities(layout)) {
        const keys = layout.bulkheads.keys.flatMap((key, index) => (key.controller === controller ? [index] : []));
        const zones = [...new Set(keys.flatMap(index => layout.bulkheads.keys[index]!.zones))],
            at = layout.bulkheads.controllers[controller]?.zone ?? '';
        pairs.push({
            kind: 'bulkhead-key',
            number: identity.number,
            label: identity.id,
            color: identity.color,
            door: 'bulkhead-dc/' + controller,
            gate: at,
            zones,
            items: [],
            keys,
            text: t('levelGuide.pair.bulkhead', {number: identity.id, zone: zoneName(at)}),
            from: t(zones.length > 1 ? 'levelGuide.pair.fromRandom' : 'levelGuide.pair.from', {
                number: identity.id,
                item: t('levelGuide.pair.bulkheadName'),
                zones: list(zones.map(zoneName))
            })
        });
    }
    return pairs;
}

/** 某一步用到的配对（由队员行走推演得出）：pickup 是这一步有人走到它的生成区把它拿起，
 *  use 是这一步用它开了门（钥匙）或插进了发电机（电池）。 */
export type StepPair = {pair: ItemPair; use: boolean; pickup: boolean};
/** 配对在强调集合里的标识：同一编号的钥匙与门、电池与发电机共用。 */
export const pairId = (pair: {kind: string; number: number}) => pair.kind + '-' + pair.number;
