/** 连接样式：两间房之间的连接用哪一个原版连接装配。没写 `plugPrefab` 时导出按 `resolveSeam` 定死一件；
 *  作者可以钉死其中一个，钉死的必须仍在候选里。 */
import type {MapProject, MapRoom} from './map-types.ts';
import {connectionPlugPrefabs, roomAltitudeProfile} from './map-room-layout.ts';
import {connectionSeam} from './map-room-altitude.ts';
import type {PlugDropFamily, RoomDoorProfile} from '../room/room-door-match.ts';
import {plugVanillaUses, type SeamHint} from '../room/room-seam.ts';
import {connectionStyleThumbnails} from './connection-style-thumbnails.generated.ts';
import {blankRoomPieceEntry, blankRoomPieceRenderBox} from '../room/blank-room-parts.ts';
import {roomComponentTags} from '../room/room-component-catalog.ts';
import type {BlankRoomDesign} from '../room/blank-room-design.ts';
import {t} from '../../shared/i18n/i18n.ts';

type ProfileOf = (room: MapRoom) => RoomDoorProfile;

/** 这间房进来的那条连接能钉的全部装配（小写资源路径）：所有建筑群里同门型、不会让生成失败的原版连接件，原版这对门会抽的那一格在前；
 *  `native` 只要那一格（自动在这里定）。连接或门口读不到时为 null。 */
export function connectionPlugPool(project: Pick<MapProject, 'rooms'>, room: MapRoom, profileOf: ProfileOf, native = false): string[] | null {
    const ends = connectionEnds(project, room, profileOf);
    return ends ? connectionPlugPrefabs(room.connection!.kind, ends.a, ends.b, ends.source, ends.target, native) : null;
}
/** 这条连接两侧的房间画像和门口；连接或门口读不到时为 null。 */
function connectionEnds(project: Pick<MapProject, 'rooms'>, room: MapRoom, profileOf: ProfileOf) {
    const edge = room.connection,
        from = edge && project.rooms.find(row => row.id === edge.fromRoomId);
    if (!edge || !from) return null;
    const a = from.tile ? roomAltitudeProfile(profileOf(from), from.tile) : profileOf(from),
        b = room.tile ? roomAltitudeProfile(profileOf(room), room.tile) : profileOf(room);
    const source = a.doors.find(door => door.id === edge.fromDoorwayId),
        target = b.doors.find(door => door.id === edge.doorwayId);
    return source && target ? {a, b, source, target} : null;
}

export interface ConnectionStyleOption {
    prefab: string;
    complex: string;
    gated: boolean;
    family: PlugDropFamily;
    opening: string | null;
    /** The game's own slot for this pair would draw it. */
    native: boolean;
    uses: number;
    /** Why it cannot be chosen (generation fails with it), or null. */
    blocked: string | null;
    /** Facts the author may want before choosing it; none refuses it. */
    hints: string[];
    /** Another choice with the same measured parts (the same picture). */
    twin: string | null;
}
export interface ConnectionStyleGroup {
    complex: string;
    name: string;
    /** 和这条连接两侧房间同地形（建筑群）：排最前，界面默认展开。 */
    terrain: boolean;
    options: ConnectionStyleOption[];
}
const hintText = (hint: SeamHint): string =>
    hint.kind === 'drop'
        ? t('mapInspector.connectionStyle.hintDrop', {rise: Number(hint.rise.toFixed(2)), delta: Number(hint.delta.toFixed(2))})
        : hint.kind === 'opening'
          ? t('mapInspector.connectionStyle.hintOpening', {
                size: hint.size ?? t('mapInspector.connectionStyle.unmeasured'),
                openings: hint.openings.join(' / ') || t('mapInspector.connectionStyle.unmeasured')
            })
          : t('mapInspector.connectionStyle.hintFarFloor');
const complexNames: Record<string, string> = {
    mining: 'mapInspector.connectionStyle.complexMining',
    tech: 'mapInspector.connectionStyle.complexTech',
    service: 'mapInspector.connectionStyle.complexService',
    generic: 'mapInspector.connectionStyle.complexGeneric'
};
/** 检查器与 `map_read connections/<room id>` 的选项：这条连接门型下所有建筑群的原版连接件，按建筑群分组：和两侧房间同地形的组在前，
 *  其余建筑群在后（各按原版用过的总次数）；组内按原版用过的次数从多到少。不过滤、不置灰。
 *  `settled` 是自动会定的那一件（按没钉死算），`pinned` 是钉死的那一件。连接或门口读不到时为 null。 */
export function connectionStyles(
    project: MapProject,
    roomId: string,
    profileOf: ProfileOf
): {groups: ConnectionStyleGroup[]; pinned: string | null; settled: string | null; openings: string[]} | null {
    const room = project.rooms.find(row => row.id === roomId),
        edge = room?.connection;
    if (!room || !edge) return null;
    const {plugPrefab: pinned, ...unpinned} = edge,
        seam = connectionSeam(project, {...room, connection: unpinned}, profileOf);
    if (!seam) return null;
    const ends = connectionEnds(project, room, profileOf),
        terrains = new Set([ends?.a.facts?.complex, ends?.b.facts?.complex].flatMap(name => (name ? [name.toLowerCase()] : [])));
    const groups = new Map<string, ConnectionStyleOption[]>();
    for (const choice of seam.choices) {
        const picture = connectionStyleThumbnails[choice.prefab],
            twin = picture ? seam.choices.find(other => other.prefab !== choice.prefab && connectionStyleThumbnails[other.prefab] === picture) : undefined;
        const rows = groups.get(choice.complex) ?? [];
        rows.push({
            prefab: choice.prefab,
            complex: choice.complex,
            gated: choice.gated,
            family: choice.family,
            opening: choice.opening,
            native: choice.native,
            uses: plugVanillaUses(choice.prefab),
            blocked:
                choice.blocked === 'recipe-seam'
                    ? t('mapInspector.connectionStyle.blockedRecipeSeam')
                    : choice.blocked === 'recipe-gate'
                      ? t('mapInspector.connectionStyle.blockedRecipeGate', {size: choice.opening})
                      : null,
            hints: choice.hints.map(hintText),
            twin: twin?.prefab ?? null
        });
        groups.set(choice.complex, rows);
    }
    const ordered = [...groups].map(([complex, options]) => ({
        complex,
        name: t((complexNames[complex] ?? 'mapInspector.connectionStyle.complexOther') as never),
        terrain: terrains.has(complex),
        options: options.sort((a, b) => b.uses - a.uses || a.prefab.localeCompare(b.prefab))
    }));
    const weight = (group: ConnectionStyleGroup) => group.options.reduce((sum, row) => sum + row.uses, 0);
    ordered.sort((a, b) => Number(b.terrain) - Number(a.terrain) || weight(b) - weight(a));
    return {groups: ordered, pinned: pinned?.toLowerCase() ?? null, settled: seam.plug, openings: seam.openings};
}

/** `map_read connections/<room id>`: every connector room.setConnectionStyle may take for the door this room is entered through, with its
 *  complex, door kind, height family, opening, whether it can be chosen (and why not), the facts told beside it, Automatic's pick and the pin. */
export function connectionStyleRead(project: MapProject, roomId: string, profileOf: ProfileOf) {
    const styles = connectionStyles(project, roomId, profileOf);
    if (!styles) return null;
    return {
        room: roomId,
        door: project.rooms.find(row => row.id === roomId)!.connection!.kind,
        openings: styles.openings,
        pinned: styles.pinned,
        auto: styles.settled,
        options: styles.groups.flatMap(group =>
            group.options.map(row => ({
                prefab: row.prefab,
                complex: group.name,
                door: row.gated ? 'with door' : 'no door',
                drop: (['level', 'single drop', 'double drop'] as const)[row.family],
                opening: row.opening,
                usable: !row.blocked,
                ...(row.blocked ? {why: row.blocked} : {}),
                hints: row.hints,
                gameOwnSlot: row.native,
                originalUses: row.uses,
                ...(row.twin ? {looksLike: row.twin} : {}),
                auto: styles.settled === row.prefab,
                selected: styles.pinned === row.prefab
            }))
        )
    };
}

/** 原版零件没有玩家认识的名字，所以按用途分组，写块数和离地高度，作者在房间工坊里按这个就能找到。 */
function partGroups(design: BlankRoomDesign | undefined, ids: readonly string[]): string[] {
    const groups = new Map<string, {count: number; low: number; high: number}>(),
        use = new Map(roomComponentTags.filter(tag => tag.id.startsWith('use:')).map(tag => [tag.id, tag.nameKey]));
    for (const id of ids) {
        const piece = design?.parts.find(row => row.id === id),
            entry = piece && blankRoomPieceEntry(piece),
            box = piece && blankRoomPieceRenderBox(piece);
        const tags = entry?.tagIds.filter(tag => use.has(tag)) ?? [],
            key = use.get(tags.find(tag => tag !== 'use:decoration') ?? tags[0] ?? '') ?? 'mapInspector.connectionStyle.partOther';
        const row = groups.get(key) ?? {count: 0, low: Infinity, high: -Infinity};
        row.count++;
        row.low = Math.min(row.low, box?.min[1] ?? Infinity);
        row.high = Math.max(row.high, box?.max[1] ?? -Infinity);
        groups.set(key, row);
    }
    return [...groups].map(([key, row]) =>
        t('mapInspector.connectionStyle.partGroup', {part: t(key), count: row.count, low: Number(row.low.toFixed(1)), high: Number(row.high.toFixed(1))})
    );
}
/** 这条连接从两头的房间里去掉了什么、什么挡着却去不掉。`other` 是这扇门连着的另一间房。 */
export function connectionClearance(
    project: MapProject,
    roomId: string,
    profileOf: ProfileOf
): {roomId: string; roomName: string; other: string; removed: string[]; stuck: string[]}[] {
    const room = project.rooms.find(row => row.id === roomId);
    return ((room && connectionSeam(project, room, profileOf)?.clearance) || []).map(row => {
        const owner = project.rooms.find(item => item.id === row.roomId),
            design = (owner as (MapRoom & {build?: BlankRoomDesign}) | undefined)?.build;
        const other = row.roomId === room!.id ? project.rooms.find(item => item.id === room!.connection?.fromRoomId) : room;
        return {
            roomId: row.roomId,
            roomName: owner?.name ?? row.roomId,
            other: other?.name ?? '',
            removed: partGroups(design, row.removed),
            stuck: partGroups(design, row.stuck)
        };
    });
}

/** 钉死一个候选，或传 null 改回自动。候选里没有的装配直接拒绝，不悄悄换成别的。 */
export function setConnectionStyle(project: MapProject, roomId: string, prefab: string | null, profileOf: ProfileOf): void {
    const room = project.rooms.find(row => row.id === roomId),
        edge = room?.connection,
        pool = room ? connectionPlugPool(project, room, profileOf) : null;
    if (!edge || !pool) throw Error(t('mapInspector.connectionStyle.none'));
    if (prefab === null) {
        delete edge.plugPrefab;
        return;
    }
    const chosen = prefab.toLowerCase();
    if (!pool.includes(chosen)) throw Error(t('mapInspector.connectionStyle.none'));
    edge.plugPrefab = chosen;
}
