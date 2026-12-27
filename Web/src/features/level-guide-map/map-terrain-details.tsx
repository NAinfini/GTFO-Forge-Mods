import {t} from '../../shared/i18n/i18n.ts';
import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import {dimensionName, isGuideFixedPoint, zoneTitle} from './map-model.ts';
import type {MapModel} from './map-types.ts';

type Door = ReadyGuideTerrain['doors'][number];
type Object = ReadyGuideTerrain['objects'][number];
type Point = ReadyGuideTerrain['points'][number];
type Zone = ReadyGuideTerrain['zones'][number];
type TerrainFocus = {kind: 'zone'; value: Zone} | {kind: 'door'; value: Door} | {kind: 'object'; value: Object} | {kind: 'point'; value: Point};
const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.levelGuideMap.' + key, values);
const objectKinds = new Set(['terminal', 'generator', 'generatorCluster', 'ladder', 'hsuActivator', 'hsu', 'reactor', 'extraction', 'container']);
const pointKinds = new Set(['extractionScan', 'objectiveCandidate']);
/** 实机导出对象的叫法：3D 标注、对象列表与详情共用。没有专门叫法的种类统称固定物件 / 位置标记。 */
export const terrainObjectName = (kind: string) => tr(`terrainObject.${objectKinds.has(kind) ? kind : 'other'}`);
export const terrainPointName = (kind: string) =>
    tr(kind === 'elevatorLanding' ? 'terrainLanding' : pointKinds.has(kind) ? 'terrainPointKind.' + kind : 'terrainPoint');
function doorDirectionName(model: MapModel, from: string | null | undefined, to: string | null | undefined): string {
    const name = (id: string | null | undefined) => {
        const zone = model.layout.zones.find(zone => zone.address === id);
        return zone ? zoneTitle(zone) : tr('unknownRoom');
    };
    return tr('doorDirection', {from: name(from), to: name(to)});
}
export const layoutDoorName = (model: MapModel, address: string) => {
    const native = model.plan?.terrain.doors.find(door => door.guideDoor?.address === address);
    if (native) return terrainDoorName(native, model);
    const zone = model.layout.zones.find(zone => zone.door?.address === address);
    return zone ? doorDirectionName(model, zone.parent, zone.address) : '';
};
/** 攻略 3D 门牌：玩家看得懂的一句短话，先说门的种类，再说开门条件；没有条件时说通往哪个区。
 *  「警报门 · 需钥匙卡 1」「隔离门 · 警报」「安全门 · 通往 ZONE 52」。不写房间、朝向与门序号这类内部描述。
 *  清单里同一扇门列在两侧区域下，`destination` 让有开门条件的门也写出通往哪个区。 */
export function guideDoorLabel(model: MapModel, address: string, destination = false): string {
    const zone = model.layout.zones.find(zone => zone.door?.address === address),
        door = zone?.door;
    if (!zone || !door) return tr('detail.gate.security');
    const label = (key: string, values?: Record<string, string | number>) => tr('doorLabel.' + key, values);
    const gate = model.bulkheadGates.has(address) ? 'bulkhead' : door.gate,
        alarm = !!door.scan?.alarm,
        blood = !!door.bloodDoor;
    const head = gate !== 'security' ? tr('detail.gate.' + gate) : alarm ? label('alarm') : blood ? label('blood') : tr('detail.gate.security');
    const parts = [head];
    if (gate !== 'security' && alarm) parts.push(label('alarmTag'));
    if (blood && (gate !== 'security' || alarm)) parts.push(label('blood'));
    const keyIdentity = model.keyIdentities.get(address);
    const terminal = door.lock.kind === 'locked' && model.relations.some(relation => relation.kind === 'terminal' && relation.target === address);
    if (door.lock.kind === 'keycard') parts.push(keyIdentity ? label('keycard', {id: keyIdentity.id}) : label('keycardAny'));
    else if (door.lock.kind === 'generator') parts.push(label('cells', {count: door.lock.cells}));
    else if (door.lock.kind === 'locked') parts.push(label(terminal ? 'terminal' : 'locked'));
    if (destination || parts.length === 1) parts.push(label('to', {zone: zoneTitle(zone)}));
    return parts.join(' · ');
}
export function terrainDoorName(door: Door, model: MapModel, terrain = model.plan?.terrain): string {
    // 采集身份包含两侧真实地形块与 Area；同一对房间之间仍可能有多扇门。
    // 区取门两侧实际所属的区（zoneIds）：一块地形可以分属多个区，id 里的区只是地形块的归属，会把跨区的门两侧都写成同一个区。
    const rooms = door.id
        .slice(5)
        .split('~')
        .map(side => /^(zone\/\d+\/[0-2]\/\d+(?:\/arena\/\d+)?\/zone)\/piece\/(\d+)\/[^/]+\/[^/]+\/area\/(\d+)/.exec(side));
    const side = (index: number) => {
        const room = rooms[index],
            zone = model.layout.zones.find(zone => zone.address === (door.zoneIds[index] ?? room?.[1]));
        return room
            ? tr('doorRoom', {zone: zone ? zoneTitle(zone) : tr('unknownRoom'), piece: Number(room[2]) + 1, room: Number(room[3]) + 1})
            : zone
              ? zoneTitle(zone) + ' · ' + tr('unknownRoom')
              : tr('unknownRoom');
    };
    const peers = (terrain?.doors ?? [door]).filter(row => row.zoneIds.join('|') === door.zoneIds.join('|')).sort((a, b) => a.id.localeCompare(b.id));
    const [x, , z] = door.facing,
        direction = Math.hypot(x, z) < 0.001 ? 'unknown' : Math.abs(x) > Math.abs(z) ? (x > 0 ? 'east' : 'west') : z > 0 ? 'north' : 'south';
    return tr('terrainDoorName', {
        from: side(0),
        to: side(1),
        direction: tr('doorFacing.' + direction),
        number: peers.findIndex(row => row.id === door.id) + 1
    });
}
export function terrainFocus(terrain: ReadyGuideTerrain | undefined, address: string): TerrainFocus | null {
    if (!terrain) return null;
    const door = terrain.doors.find(value => value.id === address);
    if (door) return {kind: 'door', value: door};
    const object = terrain.objects.find(value => value.id === address);
    if (object) return {kind: 'object', value: object};
    const point = terrain.points.find(value => value.id === address && isGuideFixedPoint(value));
    if (point) return {kind: 'point', value: point};
    const zone = terrain.zones.find(value => value.id === address);
    if (zone) return {kind: 'zone', value: zone};
    return null;
}
export function terrainFocusTitle(focus: TerrainFocus, model: MapModel): string {
    if (focus.kind === 'zone') return dimensionName(focus.value.dimension);
    if (focus.kind === 'door') return terrainDoorName(focus.value, model);
    if (focus.kind === 'point') return terrainPointName(focus.value.kind);
    return terrainObjectName(focus.value.kind);
}
export function TerrainDetails({
    focus,
    model,
    onSelect,
    compact = false
}: {
    focus: TerrainFocus;
    model: MapModel;
    onSelect?: (address: string) => void;
    compact?: boolean;
}) {
    const title = terrainFocusTitle(focus, model);
    const zoneIds =
        focus.kind === 'door'
            ? focus.value.zoneIds.filter((value): value is string => !!value)
            : focus.kind === 'zone'
              ? []
              : focus.value.zoneId
                ? [focus.value.zoneId]
                : [];
    return (
        <article className="gm-card" aria-label={title}>
            <header>
                <strong>{title}</strong>
            </header>
            {focus.kind === 'door' && <p className="gm-card-note">{tr('terrainDoorLocation')}</p>}
            {zoneIds.length > 0 && (
                <div className="gm-card-section">
                    <h3>{tr(focus.kind === 'door' ? 'terrainDoorSides' : 'terrainObjectZone')}</h3>
                    <div className="gm-card-row">
                        <div className="flex flex-wrap gap-2">
                            {zoneIds.map(id => {
                                const zone = model.byAddress.get(id)?.zone;
                                const label = zone ? zoneTitle(zone) : '';
                                return onSelect ? (
                                    <button key={id} type="button" className="gm-card-link" onClick={() => onSelect(id)}>
                                        {label}
                                    </button>
                                ) : (
                                    <span key={id}>{label}</span>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}
            {!compact && <p className="gm-card-note">{tr('terrainMeasuredObject')}</p>}
        </article>
    );
}
