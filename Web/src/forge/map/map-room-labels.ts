import {isExtractionRoom, isStartTemplate} from './map-placement.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {nativeNameLabel} from './map-native-names.ts';
import {nativeRoomTemplateName} from './map-room-name.ts';
import type {MapProject, NativeRoomTemplate} from './map-types.ts';
import type {RoomFactRow, RoomGeometry} from './map-catalog.ts';
import {doorwayOpenings, roomDoorProfile, roomExits, type RoomDoorProfile} from '../room/room-door-match.ts';
import {roomEnvironmentKey} from '../room/room-environment.ts';

/** Read-only room labels share the room-function and catalog facts. */
export const environmentName = (key: string): string => {
    // 本机「我的房间」里的房间：不管发没发布都能直接放进自己的地图。
    const copy = key.toLowerCase() === 'saved' ? 'mapNativeLibrary.envSaved' : roomEnvironmentKey(key);
    return copy ? t(copy) : key;
};
/** 这一间在关卡里的用途：电梯或普通房间（撤离在撤离卡里选：起始电梯、原版出口房自带的撤离或任意房间里的撤离点）。 */
export const templateRole = (template: NativeRoomTemplate): 'entry' | 'room' => (isStartTemplate(template) ? 'entry' : 'room');
/** 原版名称保留预制体自己的用途、关卡与变体编号；作者的房间（工程模板、本机房间库，没有原版预制体）用作者起的名字。 */
export function templateTitle(template: NativeRoomTemplate): string {
    const prefab = template.project ? undefined : (template.sourcePrefab ?? template.sourceArea?.prefab);
    if (!prefab) return template.name;
    return nativeRoomLabel(nativeRoomTemplateName(prefab, template.sourceArea?.path));
}
/** 房间资源名的显示名：两个词的名称（dig site、dead end……）先整体认，样式记号 HA 是原版的默认款，不写。 */
export function nativeRoomLabel(name: string): string {
    const prefix = 'mapNativeLibrary.roomName.',
        words = name.split(/\s*·\s*/).map(part => part.replace(/\b(dig site|data center|elevator shaft|dead end)\b/gi, found => found.replace(' ', '_')));
    return words.map(part => nativeNameLabel(part, {prefix, split: /[\s.]+/, drop: /^ha$/i})).join(' · ');
}
export type RoomShape = 'entry' | 'deadEnd' | 'corridor' | 'junction' | 'hub';
/** 一间房的形状按它能接下一块地形的出口数说（电梯井单算）：副标题与给 AI 读的房间事实都读它。 */
export function roomShape(room: NativeRoomTemplate | RoomFactSource, profile: RoomDoorProfile = roomDoorProfile(room)): {shape: RoomShape; exits: number} {
    const exits = roomExits(profile).doors.length;
    const shape: RoomShape = room.kind === 'entry' ? 'entry' : exits <= 1 ? 'deadEnd' : exits === 2 ? 'corridor' : exits === 3 ? 'junction' : 'hub';
    return {shape, exits};
}
/** 形状只是副标题，不承担房间身份。 */
export function templateShapeLabel(template: NativeRoomTemplate): string {
    if (template.project) return '';
    const {shape: kind, exits} = roomShape(template);
    return t(('mapNativeLibrary.shape' + kind[0]!.toUpperCase() + kind.slice(1)) as never, kind === 'hub' ? {count: exits} : {});
}
export function templateSubtitle(template: NativeRoomTemplate): string {
    const shape = templateShapeLabel(template);
    return shape && template.environment ? t('mapNativeLibrary.templateTitle', {environment: environmentName(template.environment), shape}) : shape;
}
/** What `roomFacts` reads: a published template, or a saved room's picker template (its project holds the room). */
export type RoomFactSource = Pick<NativeRoomTemplate, 'id' | 'name' | 'kind'> & Partial<NativeRoomTemplate>;
/** Facts a reader without eyes needs to pick a room: shape and exits, door sizes, environment, region, size, areas, what the game can put in it,
 *  built-in parts, role, and what the room build measured on its floor (`geometry`, from `room-facts.json`; absent for a room it did not measure)
 *  plus a hand-written note.
 *  Nothing here is guessed: navigation and spawn suitability have no data and are not given. */
export interface RoomFacts {
    shape: RoomShape;
    exits: number;
    doors: string[];
    environment: string | null;
    region: string[];
    category: string | null;
    size: {width: number; depth: number; height: number};
    areas: {id: string; name: string}[];
    placements: string[];
    counts: {ladders: number; lights: number; gates: number; worldEvents: number} | null;
    role: 'elevator' | 'extraction' | null;
    geometry?: RoomGeometry;
    note?: string;
}
const sizeClass = (size: RoomFacts['size']) => {
    const area = size.width * size.depth;
    return area <= 32 * 32 ? 'small' : area <= 48 * 48 ? 'medium' : 'large';
};
/** `placements`: the marker categories the game can put in the room (`loadRoomMarkerPrototypes`), which the caller has loaded. A room of a level
 *  passes its own door profile (`MapState.doc.roomProfile`). `measured`: the room's row of `room-facts.json` (`roomFactSheet`), when it has one. */
export function roomFacts(
    room: RoomFactSource,
    placements: readonly string[] = [],
    profile: RoomDoorProfile = roomDoorProfile(room),
    measured?: RoomFactRow
): RoomFacts {
    const {shape, exits} = roomShape(room, profile);
    const holder = room.project?.rooms.find(row => row.id === room.project!.entryRoomId) ?? room.project?.rooms[0];
    const size = room.room?.size ?? holder?.size ?? [0, 0, 0];
    const counts = (room as {descriptor?: {parts?: {counts?: Record<string, number>}}}).descriptor?.parts?.counts;
    const complex = profile.facts?.complex?.toLowerCase();
    return {
        shape,
        exits,
        doors: [...new Set(roomExits(profile).doors.flatMap(door => doorwayOpenings(door)))].sort(),
        environment: room.environment ?? null,
        region: complex ? (profile.facts?.subComplexes ?? []).map(sub => 'region:' + complex + ':' + sub) : [],
        category: room.libraryCategory ?? null,
        size: {width: Math.round(Number(size[0]) || 0), depth: Math.round(Number(size[2]) || 0), height: Math.round((Number(size[1]) || 0) * 10) / 10},
        areas: (room.areas ?? []).map(area => ({id: String(area.path ?? area.name), name: String(area.name ?? area.path)})),
        placements: [...placements],
        counts: counts ? {ladders: counts.ladders ?? 0, lights: counts.lights ?? 0, gates: counts.gates ?? 0, worldEvents: counts.worldEvents ?? 0} : null,
        role: room.kind === 'entry' ? 'elevator' : room.sourcePrefab && isExtractionRoom(room) ? 'extraction' : null,
        ...(measured?.geometry ? {geometry: measured.geometry} : {}),
        ...(measured?.note ? {note: measured.note} : {})
    };
}
/** The facts as filter tags, beside the room-part tags (`region:` is the parts' own group): env:, shape:, exits:N, door:, place:, role:, has:ladder, size:. */
export function roomFactTags(facts: RoomFacts): string[] {
    return [
        ...(facts.environment ? ['env:' + facts.environment] : []),
        'shape:' + facts.shape,
        'exits:' + facts.exits,
        ...facts.doors.map(size => 'door:' + size),
        ...facts.region,
        ...facts.placements.map(category => 'place:' + category),
        ...(facts.role ? ['role:' + facts.role] : []),
        ...(facts.counts?.ladders ? ['has:ladder'] : []),
        ...(facts.size.width ? ['size:' + sizeClass(facts.size)] : [])
    ];
}
/** 单行选项同时显示具体名称和形状；作者名称只出现一次。 */
export const templateLabel = (template: NativeRoomTemplate): string => [templateTitle(template), templateSubtitle(template)].filter(Boolean).join(' · ');
/** Extraction happens at the selected start or a recipe/native extraction host. */
export function isExtractionHost(project: MapProject, room: Pick<MapProject['rooms'][number], 'id' | 'sourcePrefab' | 'reference'>): boolean {
    return room.id === project.entryRoomId || isExtractionRoom(room);
}
