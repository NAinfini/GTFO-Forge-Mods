import type {MapProject, MapWaveSpawn} from './map-types.ts';
import type {NativeGameData} from './map-native-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {blankRoomDesignForRoom} from '../room/blank-room-recipe.ts';
import {blankRoomInstanceDesign} from './map-blank-room-ground.ts';

/** Native WorldEventObjectKey filter, passed unchanged to OnSpawnPoints. A name may select a group. The game holds it in a
 *  FixedString64: a two-byte length and 62 bytes of UTF-8. */
const namedWaveSpawnMaximumBytes = 62;
type NamedWaveSpawn = Extract<MapWaveSpawn, {kind: 'named'}>;

/** The locked author room defines these names. Runtime letters/order are never author addresses. */
export function authoredWaveAreas(project: Pick<MapProject, 'rooms' | 'roomLibrary'>, roomId: string): readonly {id: string; name: string}[] {
    const room = project.rooms.find(row => row.id === roomId);
    const reference = room?.reference;
    if (!reference) return [];
    return (
        project.roomLibrary?.rooms.find(record => record.reference.id === reference.id && record.reference.revision === reference.revision)?.document.layout
            .areas ?? []
    );
}

export function validNamedWaveSpawn(value: unknown): value is NamedWaveSpawn {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const row = value as Record<string, unknown>;
    return (
        Object.keys(row).length === 2 &&
        row.kind === 'named' &&
        typeof row.name === 'string' &&
        row.name.length > 0 &&
        new TextEncoder().encode(row.name).length <= namedWaveSpawnMaximumBytes
    );
}

/** Event-point names authored in this level's rooms (the room workshop's spawn-point preset is one of them), sorted.
 *  Several points sharing a name are one group: the wave spawns among them. */
export function authoredSpawnPointNames(project: Pick<MapProject, 'rooms' | 'roomLibrary'>): string[] {
    const archive = project.roomLibrary;
    const names = new Set<string>();
    for (const room of project.rooms) {
        const design = archive ? blankRoomDesignForRoom(room, archive) : blankRoomInstanceDesign(room);
        for (const marker of design?.markers ?? []) if (marker.category === 'event') names.add(marker.key);
    }
    return [...names].sort();
}

/** Choices from actual vanilla wave requests, never guessed GameObject names.
 * ForgeMap checks presence in the generated level; another exact native key may also be entered. */
export function vanillaWaveSpawnNames(data: NativeGameData): string[] {
    const names = new Set<string>();
    const visit = (value: unknown): void => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }
        for (const [key, child] of Object.entries(value)) {
            if (key === 'WorldEventObjectFilterSpawnPoint' && typeof child === 'string' && child.length) names.add(child);
            else if (child && typeof child === 'object') visit(child);
        }
    };
    for (const type of ['Dimension', 'WardenObjective', 'LevelLayout', 'Rundown']) visit(data[type]);
    return [...names].sort();
}

export function namedWaveSpawnLabel(spawn: unknown, language?: string): string | undefined {
    return validNamedWaveSpawn(spawn) ? t('mapShell.waveSpawn.named', {}, language) + ' · ' + spawn.name : undefined;
}
