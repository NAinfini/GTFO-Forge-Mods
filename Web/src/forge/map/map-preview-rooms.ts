import {materializeResolvedRoom} from './map-room-library.ts';
import type {MapRoom} from './map-types.ts';
import type {RoomResolver} from '../room/room-resolution.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {generationPreviewChoice, type GenerationPreview} from './map-generation-display.ts';
import {structuralRoomProjection, type RoomSourceContext} from '../room/room-library-sources.ts';
import {roomIdentity} from '../room/room-library-model.ts';
import {requireResource} from '../resource-schema.ts';
import {freezeForgeJson} from '../json.ts';

/** A render projection of the same locked definitions and author overrides. Opening a
 * viewport must not hydrate every instance in the author document: that broadcasts
 * geometry changes to inspectors, validation and autosave even though nothing was edited.
 * The resolver remains the only source; these copies are owned by the viewport. */
export async function mapPreviewRooms(rooms: readonly MapRoom[], resolver: RoomResolver | undefined, signal: AbortSignal): Promise<MapRoom[]> {
    const result: MapRoom[] = [];
    for (const room of rooms) {
        signal.throwIfAborted();
        if (Array.isArray(room.items)) {
            result.push(room);
            continue;
        }
        if (!resolver) throw Error(t('contentPack.roomSource.invalid'));
        const projected = await materializeResolvedRoom({...room}, resolver);
        signal.throwIfAborted();
        result.push(projected);
        // Hash verification and instance transforms are bounded by a room, rather
        // than chaining the whole level in one uninterrupted microtask.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    return result;
}

/** What the viewport expanded last time, by room id. The parts depend on the definition, bindings and overrides only, so a room
 *  whose name, tile or contents changed is not expanded again. */
export type ExpandedRooms = Map<string, {from: MapRoom; room: MapRoom}>;
const partFields = ['size', 'build', 'connectors', 'items', 'bindings', 'overrides', 'sourcePrefab', 'sourceArea'] as const;
async function expandOnce(room: MapRoom, resolver: RoomResolver | undefined, signal: AbortSignal, expanded: ExpandedRooms): Promise<MapRoom> {
    if (Array.isArray(room.items)) return room;
    const kept = expanded.get(room.id);
    if (kept && (['reference', 'bindings', 'overrides'] as const).every(field => kept.from[field] === room[field]))
        return {...room, ...Object.fromEntries(partFields.map(field => [field, Reflect.get(kept.room, field) as unknown]))};
    const [projected] = await mapPreviewRooms([room], resolver, signal);
    freezeForgeJson(projected.items);
    expanded.set(room.id, {from: room, room: projected});
    return projected;
}
/** Selected native geometry is a viewport copy: author identities and attachments remain intact. */
export async function mapGenerationPreviewRooms(
    rooms: readonly MapRoom[],
    bundle: GenerationPreview,
    resolver: RoomResolver | undefined,
    sources: () => Promise<RoomSourceContext>,
    signal: AbortSignal,
    expanded: ExpandedRooms
): Promise<MapRoom[]> {
    const result: MapRoom[] = [];
    for (const id of [...expanded.keys()]) if (!rooms.some(room => room.id === id)) expanded.delete(id);
    let source: RoomSourceContext | undefined;
    for (const room of rooms) {
        signal.throwIfAborted();
        const plan = bundle?.plan,
            compiled = plan?.rooms.find(row => row.id === room.id),
            choice = plan && compiled ? generationPreviewChoice(plan, compiled) : null;
        if (compiled && !choice) continue;
        if (!compiled || !choice || choice.resource.index === compiled.resource) {
            result.push(await expandOnce(room, resolver, signal, expanded));
            continue;
        }
        source ??= await sources();
        signal.throwIfAborted();
        const entry = source.templates.find(
            row => row.id === choice.resource.descriptor.id && row.sourcePrefab?.toLowerCase() === choice.resource.prefabPath.toLowerCase()
        );
        requireResource(entry, t('contentPack.roomSource.invalid'));
        const record = await source.loadNative(entry);
        signal.throwIfAborted();
        const resources = new Map(source.resourceRecords.map(row => [roomIdentity(row.resource.reference), row.resource]));
        const projected = structuralRoomProjection(record, reference => {
            const resource = resources.get(roomIdentity(reference));
            requireResource(resource, t('contentPack.roomSource.invalid'));
            return resource;
        });
        result.push({
            ...room,
            size: projected.size,
            sourcePrefab: entry.sourcePrefab,
            sourceArea: entry.sourceArea,
            items: projected.items.map((part, index) => ({...part, id: room.id + ':preview:' + index}))
        });
        await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    return result;
}
