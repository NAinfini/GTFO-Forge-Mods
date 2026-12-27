import type {MapProject, MapRoom, NativeRoomTemplate} from './map-types.ts';
import {NATIVE_CELL, roomRoot, tileAt, type MapRoomTile, type RoomWorldPlacement} from './map-room-layout.ts';
import type {CompiledMapGeneration} from './map-generation-compile.ts';
import {GenerationRefusal, type GenerationRoom, type MapGenerationPlan} from './map-generation-plan.ts';
import {generationFootprint, generationRoomChoice} from './map-generation-resolve.ts';
import {roomDoorProfile, type RoomDoorProfile} from '../room/room-door-match.ts';
import {t} from '../../shared/i18n/i18n.ts';
type PreviewProject = Pick<MapProject, 'rooms'> & Partial<MapProject>;
export type GenerationPreview = CompiledMapGeneration | null | undefined;
const label = (key: string, language?: string, params: Record<string, unknown> = {}) => t('mapEditor.generation.' + key, params as never, language);
const resourceName = (plan: MapGenerationPlan, index: number | null, language?: string, templates: readonly NativeRoomTemplate[] = []) => {
    if (index === null) return label('display.runtime', language);
    const resource = plan.resources[index],
        template = templates.find(row => row.sourcePrefab?.toLowerCase() === resource.prefabPath.toLowerCase());
    return template?.name ?? label('display.resource.' + resource.category, language) + ' ' + (index + 1);
};
const roomName = (project: PreviewProject, plan: MapGenerationPlan, index: number) =>
    project.rooms.find(row => row.id === plan.rooms[index].id)?.name ?? String(index + 1);
const areaName = (plan: MapGenerationPlan, resource: number, index: number, templates: readonly NativeRoomTemplate[]) => {
    const selected = plan.resources[resource],
        template = templates.find(row => row.sourcePrefab?.toLowerCase() === selected.prefabPath.toLowerCase());
    const id = selected.descriptor.areas[index]?.id,
        area = template?.areas?.find(row => row.path === id || row.id === id);
    return typeof area?.name === 'string' ? String(index + 1) + ' · ' + area.name : String(index + 1);
};
const roomPlan = (bundle: GenerationPreview, room: MapRoom) => bundle?.plan.rooms.find(row => row.id === room.id);
/** Execution refusals remain in checks; one exhausted sequence must not erase other rooms. */
export function generationPreviewChoice(plan: MapGenerationPlan, room: GenerationRoom) {
    try {
        return generationRoomChoice(plan, room);
    } catch (error) {
        if (error instanceof GenerationRefusal) return null;
        throw error;
    }
}
/** Keep author selection addresses while moving their geometry to the chosen native room. */
export function generationPreviewExitId(bundle: GenerationPreview, roomId: string, selectedExitId: string): string {
    const plan = bundle?.plan,
        room = plan?.rooms.find(row => row.id === roomId);
    if (!plan || !room) return selectedExitId;
    const choice = generationPreviewChoice(plan, room),
        original = plan.resources[room.resource].descriptor;
    if (!choice) return selectedExitId;
    const source = original.exits.findIndex((_, index) => choice.resource.descriptor.exits[choice.exit(index)]?.id === selectedExitId);
    return source < 0 ? selectedExitId : original.exits[source].id;
}
export function generationPreviewProfile(
    room: MapRoom,
    bundle: GenerationPreview,
    templates: readonly NativeRoomTemplate[],
    fallback: (room: MapRoom) => RoomDoorProfile
): RoomDoorProfile {
    const compiled = roomPlan(bundle, room);
    if (!compiled || !bundle) return fallback(room);
    const choice = generationPreviewChoice(bundle.plan, compiled);
    if (!choice) return {...fallback(room), doors: []};
    const template = templates.find(row => row.sourcePrefab?.toLowerCase() === choice.resource.prefabPath.toLowerCase());
    const profile = template ? roomDoorProfile(template) : fallback(room);
    if (!choice.mapped) return {...profile, doors: []};
    return {...profile, doors: profile.doors.map(door => ({...door, id: generationPreviewExitId(bundle, room.id, door.id)}))};
}
/** The author position of a planned room: its anchor cell, the centre of its declared cells (the generator puts the root there) and the offset. */
function plannedTile(plan: MapGenerationPlan, room: GenerationRoom, tile: MapRoomTile): MapRoomTile {
    const placement = room.placement;
    if (placement?.space !== 'dimension-grid') return tile;
    const cells = generationFootprint(plan, room) ?? [{x: 0, z: 0}],
        xs = cells.map(cell => cell.x),
        zs = cells.map(cell => cell.z);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
        cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    return tileAt((placement.x + cx) * NATIVE_CELL + placement.offsetX, (placement.z + cz) * NATIVE_CELL + placement.offsetZ, tile.rotation, tile);
}
/** Project only settled plan fields. Random/native orientation remains an authored layout, never a generated floor. */
export function generationPreviewProject<T extends PreviewProject>(project: T, bundle?: GenerationPreview, templates: readonly NativeRoomTemplate[] = []): T {
    if (!bundle) return project;
    return {
        ...project,
        rooms: project.rooms.map(room => {
            const plan = roomPlan(bundle, room);
            if (!plan) return room;
            const choice = generationPreviewChoice(bundle.plan, plan);
            if (!choice) return room;
            const template = templates.find(row => row.sourcePrefab?.toLowerCase() === choice.resource.prefabPath.toLowerCase());
            const edge = plan.parentConnection === null ? undefined : bundle.plan.connections[plan.parentConnection],
                from = edge && bundle.plan.resources[bundle.plan.rooms[edge.fromRoom].resource];
            const fromChoice = edge && generationPreviewChoice(bundle.plan, bundle.plan.rooms[edge.fromRoom]);
            const connection =
                edge && from && fromChoice?.mapped && choice.mapped && choice.exit(edge.toExit) >= 0 && fromChoice.exit(edge.fromExit) >= 0
                    ? {
                          ...room.connection,
                          fromRoomId: bundle.plan.rooms[edge.fromRoom].id,
                          fromDoorwayId: from.descriptor.exits[edge.fromExit].id,
                          doorwayId: bundle.plan.resources[plan.resource].descriptor.exits[edge.toExit].id,
                          kind: edge.door === 'native' ? (room.connection?.kind ?? 'none') : edge.door,
                          ...(edge.resource !== null ? {plugPrefab: bundle.plan.resources[edge.resource].prefabPath} : {})
                      }
                    : edge
                      ? undefined
                      : room.connection;
            const tile = room.tile && {
                ...room.tile,
                ...(plan.rotation.mode === 'absolute' ? {rotation: plan.rotation.yaw} : {}),
                ...(plan.height !== null ? {altitude: plan.height} : {})
            };
            return {
                ...room,
                ...(template ? {sourcePrefab: template.sourcePrefab, size: template.room?.size ?? room.size, sourceArea: template.sourceArea} : {}),
                connection,
                ...(tile ? {tile: plannedTile(bundle.plan, plan, tile)} : {})
            };
        })
    };
}
export function generationPreviewPlacements(
    project: PreviewProject,
    placements: ReadonlyMap<string, RoomWorldPlacement>,
    bundle?: GenerationPreview
): ReadonlyMap<string, RoomWorldPlacement> {
    if (!bundle) return placements;
    const preview = generationPreviewProject(project, bundle),
        result = new Map(placements);
    for (const room of preview.rooms) {
        const before = project.rooms.find(row => row.id === room.id)?.tile,
            tile = room.tile,
            placement = result.get(room.id);
        if (!before || !tile || !placement) continue;
        const angle = ((tile.rotation - before.rotation) * Math.PI) / 180,
            [bx, , bz] = roomRoot(before),
            [tx, , tz] = roomRoot(tile);
        const x = -placement.position[0] - bx,
            z = placement.position[2] - bz,
            c = Math.cos(angle),
            s = Math.sin(angle);
        result.set(room.id, {
            position: [-(tx + x * c + z * s), placement.position[1] + (tile.altitude ?? 0) - (before.altitude ?? 0), tz - x * s + z * c],
            rotation: tile.rotation,
            center: placement.center
        });
    }
    return result;
}
function hasGenerationSpecification(project: PreviewProject, room: MapRoom, bundle?: GenerationPreview): boolean {
    return !!roomPlan(bundle, room) || !!project.generation;
}
export function generationSpecification(
    project: PreviewProject,
    room: MapRoom,
    language?: string,
    bundle?: GenerationPreview,
    templates: readonly NativeRoomTemplate[] = []
): {lines: string[]; summary: string[]; turns: number[]; origin: boolean; connection: boolean} {
    const r = roomPlan(bundle, room),
        lines: string[] = [],
        turns: number[] = [];
    if (!hasGenerationSpecification(project, room, bundle)) return {lines, summary: [], turns, origin: false, connection: false};
    if (!bundle || !r)
        return {lines: [label('display.unchecked', language)], summary: [label('display.compact.pending', language)], turns, origin: false, connection: false};
    const plan = bundle.plan;
    const position = r.placement && room.tile ? roomRoot(plannedTile(plan, r, room.tile)) : null,
        at = position ? {x: Math.round(position[0] * 10) / 10, z: Math.round(position[2] * 10) / 10} : null;
    const summary = [
        ...(at ? [label('display.compact.position', language, at)] : []),
        label(r.rotation.mode === 'absolute' ? 'display.compact.fixed' : 'display.compact.pending', language, {
            angle: r.rotation.mode === 'absolute' ? r.rotation.yaw : ''
        })
    ];
    if (at) lines.push(label('display.fixed', language, at));
    else lines.push(label('display.runtime', language));
    if (r.rotation.mode === 'absolute') {
        turns.push(r.rotation.yaw);
        lines.push(label('display.absolute', language, {angle: turns[0]}));
    } else if (r.rotation.mode === 'random') {
        turns.push(...r.rotation.candidates);
        lines.push(label('display.random', language, {angles: turns.map(value => value + '°').join(' / ')}) + ' · ' + label('display.runtime', language));
    } else lines.push(label('display.runtime', language));
    if (r.height !== null) lines.push(label('display.height', language, {value: r.height}));
    const choice = generationPreviewChoice(plan, r);
    if (!choice)
        return {
            lines: [label('refusal.gen-sequence-exhausted', language)],
            summary: [label('display.compact.pending', language)],
            turns: [],
            origin: false,
            connection: false
        };
    const resource = choice.resource,
        rules = plan.areaRules.filter(rule => rule.room === r.index);
    lines.push(label('display.roomChoice', language, {room: resourceName(plan, resource.index, language, templates)}));
    if (!choice.mapped) lines.push(label('display.mappingRejected', language));
    if (!rules.length) lines.push(label('display.areas', language, {order: label('display.runtime', language), count: resource.descriptor.areas.length}));
    for (const rule of rules) {
        if (rule.order.some(index => choice.area(index) < 0)) {
            lines.push(label('display.areas', language, {order: label('display.mappingRejected', language), count: resource.descriptor.areas.length}));
            continue;
        }
        lines.push(
            label('display.areas', language, {
                order: rule.order.map(index => areaName(plan, resource.index, choice.area(index), templates)).join(' → '),
                count: resource.descriptor.areas.length
            })
        );
        rule.seeds.forEach((seed, index) =>
            lines.push(
                label('display.areaSeed', language, {
                    area: areaName(plan, resource.index, choice.area(index), templates),
                    seed: seed.mode === 'fixed' ? seed.value : label('display.runtime', language)
                })
            )
        );
    }
    const connections = plan.connections.filter(edge => edge.fromRoom === r.index || edge.toRoom === r.index);
    for (const edge of connections) {
        const from = generationPreviewChoice(plan, plan.rooms[edge.fromRoom]),
            to = generationPreviewChoice(plan, plan.rooms[edge.toRoom]);
        if (!from || !to || from.exit(edge.fromExit) < 0 || to.exit(edge.toExit) < 0) {
            lines.push(label('display.mappingRejected', language));
            continue;
        }
        lines.push(
            label('display.connection', language, {
                from: roomName(project, plan, edge.fromRoom) + ' / ' + label('display.exit', language, {exit: from.exit(edge.fromExit) + 1}),
                to: roomName(project, plan, edge.toRoom) + ' / ' + label('display.exit', language, {exit: to.exit(edge.toExit) + 1}),
                selection: label('display.selection.' + edge.selection, language),
                resource: resourceName(plan, edge.resource, language, templates)
            })
        );
        lines.push(label('display.heightFamily.' + edge.heightFamily, language));
        for (const [direction, index] of Object.entries(edge.directions ?? {}))
            if (index !== null) lines.push(label('display.direction.' + direction, language) + ': ' + resourceName(plan, index, language, templates));
    }
    for (const exit of plan.unpairedExits.filter(exit => exit.room === r.index))
        lines.push(
            choice.exit(exit.exit) < 0
                ? label('display.mappingRejected', language)
                : label('display.unpaired', language, {
                      exit: choice.exit(exit.exit) + 1,
                      treatment: label('display.treatment.' + exit.treatment, language),
                      resource: exit.treatment === 'open' ? '' : resourceName(plan, exit.resource, language, templates)
                  })
        );
    const origin = plan.zones.some(zone => zone.source?.room === r.index);
    lines.unshift(label(r.placement && r.rotation.mode === 'absolute' ? 'display.checked' : 'display.runtime', language));
    return {lines, summary, turns, origin, connection: connections.length > 0};
}
