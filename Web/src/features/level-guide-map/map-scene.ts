import type {Act, Blocked, Carry, DoorChange, Insertion, JourneyState, Missing, PartyGroup, Pulse, RouteGap, Spot, Track} from './map-journey.ts';
import {pairId, type ItemPair, type StepPair} from './map-pairs.ts';
import type {Bounds, MapModel, MapPath, Point} from './map-types.ts';

export const sceneActKinds = [
    'walk',
    'arrive',
    'stay',
    'pick-up',
    'carry',
    'set-down',
    'entry',
    'search',
    'collect',
    'supply',
    'insert',
    'scan',
    'blood',
    'terminal',
    'objective',
    'hold',
    'warp',
    'warp-wait',
    'gap',
    'extract',
    'threat',
    'alarm',
    'sneak',
    'clear',
    'ambush'
] as const;
export type ActKind = (typeof sceneActKinds)[number];

/** 播放器唯一的场景输入。坐标均为画布坐标；真实占地可保留为多边形。
 * tracks 是角色的行走，carries 是拾取、携带与交付，acts 按顺序安排在轨迹距离 at 上。
 * doorChanges 是这一步里门的开、解锁与上锁（起始状态在 before.doors），时刻由 buildTimeline 编出。
 * 攻略推演与手写教程在进入关键帧编排前都收敛到这份数据，不含绘图或时钟。 */
export type GuideScene = {
    key: string;
    space: GuideSceneSpace;
    /** 同一路线的前一步；编排继承实际结束站位，不恢复默认方阵。 */
    previous?: GuideScene;
    tracks: Track[];
    groups: (PartyGroup & {anchor: Point})[];
    lines: MapPath[];
    carries: Carry[];
    pulses: Pulse[];
    doorChanges: DoorChange[];
    acts: Act[];
    origins: {player: number; spot: Spot; point: Point}[];
    unreached?: {target: string; reason: string}[];
    gaps: RouteGap[];
    length: number;
    pairs: StepPair[];
    zones: string[];
    blocked: Blocked[];
    missing: Missing[];
    before: JourneyState;
    insertions: Insertion[];
    revisits: number;
};
export type GuideSceneSpace = {
    zones: {id: string; bounds: Bounds; footprints?: readonly (readonly Point[])[]; label?: {zh: string; en: string}}[];
    doors: {id: string; zone: string; parent: string | null; point: Point; path: readonly Point[] | null; open?: boolean}[];
    items: {
        id: string;
        instances?: string[];
        zone: string;
        point: Point;
        glyph: 'keycard' | 'power-cell' | 'flask' | 'terminal' | 'reactor' | 'uplink' | 'extract' | 'objective-item' | 'ammo' | 'tool';
        label?: {zh: string; en: string};
    }[];
};

/** 路线与教程使用同一个引用/动作闸门；缺地形、待确认目的地不等于坏引用。 */
function validateGuideScene(scene: GuideScene): string[] {
    const errors: string[] = [],
        zones = new Set(scene.space.zones.map(zone => zone.id)),
        doors = new Set(scene.space.doors.map(door => door.id)),
        items = new Set(scene.space.items.flatMap(item => [item.id, ...(item.instances ?? [])]));
    const players = new Set(scene.tracks.map(track => track.player));
    const check = (ok: boolean, message: string) => {
        if (!ok) errors.push(scene.key + ': ' + message);
    };
    const point = (value: Point) => Number.isFinite(value.x) && Number.isFinite(value.y);
    const zone = (id: string) => check(zones.has(id), 'missing zone ' + id);
    const door = (id: string) => check(doors.has(id), 'missing door ' + id);
    check(zones.size === scene.space.zones.length, 'duplicate zone');
    check(doors.size === scene.space.doors.length, 'duplicate door');
    for (const entry of scene.space.zones) {
        check(
            point(entry.bounds) &&
                Number.isFinite(entry.bounds.width) &&
                entry.bounds.width > 0 &&
                Number.isFinite(entry.bounds.height) &&
                entry.bounds.height > 0,
            'invalid zone bounds ' + entry.id
        );
        for (const footprint of entry.footprints ?? []) check(footprint.length >= 3 && footprint.every(point), 'invalid footprint ' + entry.id);
    }
    check(players.size === scene.tracks.length, 'duplicate player');
    for (const track of scene.tracks) {
        check(Number.isInteger(track.player) && track.player >= 1 && track.player <= 4, 'invalid player ' + track.player);
        check(track.points.length > 0 && track.points.every(point), 'invalid track');
        check(
            track.points.length === track.lengths.length &&
                track.lengths[0] === 0 &&
                track.lengths.every((value, index) => Number.isFinite(value) && value >= 0 && (!index || value >= track.lengths[index - 1]!)),
            'invalid track distances'
        );
    }
    for (const entry of scene.space.doors) {
        zone(entry.zone);
        if (entry.parent) zone(entry.parent);
        check(point(entry.point), 'invalid door position ' + entry.id);
    }
    for (const entry of scene.space.items) {
        zone(entry.zone);
        check(point(entry.point), 'invalid item position ' + entry.id);
    }
    for (const origin of scene.origins) {
        zone(origin.spot.zone);
        if (origin.spot.door) door(origin.spot.door);
    }
    for (const id of scene.zones) zone(id);
    for (const group of scene.groups) {
        zone(group.to);
        for (const player of group.players) check(players.has(player), 'missing player ' + player);
    }
    for (const act of scene.acts) {
        zone(act.zone);
        if (act.door) door(act.door);
        check((sceneActKinds as readonly string[]).includes(act.kind), 'unsupported action ' + act.kind);
        check(
            point(act.center) &&
                Number.isFinite(act.seconds) &&
                act.seconds >= 0 &&
                Number.isFinite(act.at) &&
                act.at >= 0 &&
                Number.isFinite(act.jump) &&
                act.jump >= 0,
            'invalid action ' + act.kind
        );
        for (const player of act.players) check(players.has(player), 'missing player ' + player);
        for (const id of act.found) check(items.has(id), 'missing item ' + id);
        for (const id of act.carried ?? []) check(items.has(id), 'missing carried item ' + id);
        if (act.kind === 'arrive' || act.kind === 'stay') check(!!act.destination && zones.has(act.destination), 'missing declared destination');
        if (act.download)
            check(
                act.objective === 'GatherTerminal' && act.download.completed > 0 && act.download.completed <= act.download.total,
                'invalid download progress'
            );
        if (act.scan?.path) check(act.scan.shapes.includes('moving') && act.scan.path.length >= 2 && act.scan.path.every(point), 'invalid moving scan path');
    }
    for (const carry of scene.carries) {
        check(items.has(carry.id), 'missing item ' + carry.id);
        check(players.has(carry.carrier), 'missing carrier ' + carry.carrier);
        if (carry.origin) {
            zone(carry.origin.zone);
            check(items.has(carry.origin.address), 'missing item ' + carry.origin.address);
        }
        for (const id of carry.hide) check(items.has(id), 'missing item ' + id);
        if (carry.receiver) check(items.has(carry.receiver) || doors.has(carry.receiver), 'missing receiver ' + carry.receiver);
        if (carry.start !== null && carry.end !== null) check(carry.end >= carry.start, 'delivery before pickup ' + carry.id);
        if (carry.endState === 'inserted') check(!!carry.to, 'insertion needs position ' + carry.id);
    }
    for (const entry of scene.blocked) door(entry.door);
    for (const entry of scene.gaps) door(entry.door);
    for (const entry of scene.insertions) door(entry.door);
    for (const pulse of scene.pulses) if (pulse.address.startsWith('door/')) door(pulse.address);
    for (const change of scene.doorChanges) {
        door(change.door);
        check(players.has(change.player) && Number.isFinite(change.at) && change.at >= 0, 'invalid door change ' + change.door);
    }
    for (const id of [...scene.before.doors.open, ...scene.before.doors.unlocked]) door(id);
    return errors;
}

export function assertGuideScene(scene: GuideScene): void {
    const errors = validateGuideScene(scene);
    if (errors.length) throw new Error(errors.join('\n'));
}

export function journeySceneSpace(model: MapModel, pairs: readonly ItemPair[] = []): GuideSceneSpace {
    const glyphs = new Map<string, GuideSceneSpace['items'][number]['glyph']>(
        model.chips.map(chip => [
            chip.address,
            chip.kind === 'generator' ? 'power-cell' : chip.objectiveKind === 'hsu' ? 'flask' : chip.objectiveKind === 'reactor' ? 'reactor' : chip.kind
        ])
    );
    return {
        zones: model.zones.map(zone => ({id: zone.zone.address, bounds: zone.contentBounds})),
        doors: [...model.doors.values()].map(door => ({id: door.address, zone: door.zone, parent: door.parent, point: door.point, path: door.link})),
        items: [
            ...new Map([
                ...model.points,
                ...model.chips.map(chip => [chip.address, chip.point] as const),
                ...model.bulkheadMarkers.map(marker => [marker.address, marker.point] as const)
            ])
        ]
            .filter(([id]) => !model.byAddress.has(id) && !model.doors.has(id))
            .flatMap(([id, point]) => {
                const chip = model.chips.find(chip => chip.address === id),
                    marker = model.bulkheadMarkers.find(item => item.address === id);
                const zone =
                    chip?.zone ??
                    model.mechanisms.find(item => item.address === id)?.zone ??
                    marker?.zone ??
                    model.zones.find(zone => point.x >= zone.x && point.y >= zone.y && point.x <= zone.x + zone.width && point.y <= zone.y + zone.height)?.zone
                        .address;
                if (!zone) return [];
                const index = chip?.itemIndex,
                    instances =
                        index === undefined
                            ? []
                            : Array.from(
                                  {length: model.layout.items[index]!.count},
                                  (_, unit) => `${chip?.kind === 'power-cell' ? 'cell' : 'item'}/${index}/${unit}`
                              );
                if (index !== undefined) {
                    instances.push(...pairs.filter(pair => pair.items.includes(index)).map(pairId));
                    const target = model.layout.items[index]!.target;
                    // 激活装置后转换出的任务物品也是原生声明的物品，不是地图上的初始投放。
                    if (target && model.layout.objectiveNeeds?.some(need => need.target === target && need.hsu?.itemAfterActivation))
                        instances.push('hsu-after/' + target);
                }
                if (marker?.kind === 'key') instances.push('bulkhead/' + marker.index);
                return [{id, point, zone, instances, glyph: glyphs.get(id) ?? 'terminal'}];
            })
    };
}
