import type {JsonValue} from '../contracts.ts';
import {isRecord, deepCopyForgeJson} from '../json.ts';
import {assignNativeAuthorIds, copyNativeAuthoredValue} from './map-native-codec.ts';
import {createTerminalPlacement} from './map-native-terminal.ts';
import {nativeDefaultFor, nativeFieldsOf, type NativeSchemaField} from './native-schema.ts';
import {blockFor} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {nativeObjects} from './map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapZone, NativeBlock} from './map-types.ts';
import {finiteSingle} from './map-room-point.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** These are native zone requests, not fixed objects or world-space placements. */
export const nativeZoneListTypes = {
    SpecificPickupSpawningDatas: 'SpecificPickupSpawnData',
    SpecificTerminalSpawnDatas: 'SpecificTerminalSpawnData',
    StaticSpawnDataContainers: 'StaticSpawnDataContainer'
} as const;
export type NativeZoneListName = keyof typeof nativeZoneListTypes;
export const isNativeZoneList = (field: NativeSchemaField): field is NativeSchemaField & {name: NativeZoneListName} =>
    Object.hasOwn(nativeZoneListTypes, field.name) &&
    field.kind === 'list' &&
    field.item?.kind === 'object' &&
    field.item.type === nativeZoneListTypes[field.name as NativeZoneListName];
export function nativeZoneListEntries(value: JsonValue | undefined): NativeBlock[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isRecord)) throw Error(t('map.changedProject'));
    return value as NativeBlock[];
}
/** Empty lists are constructible from the imported native schema. Terminal startup uses the existing real template. */
export function createNativeZoneListEntry(field: NativeZoneListName, data: NativeGameData): NativeBlock {
    const type = nativeZoneListTypes[field],
        entry: NativeBlock = {};
    for (const member of nativeFieldsOf(type)) {
        const value = nativeDefaultFor(type, [member.name]);
        if (value !== null) entry[member.name] = value as JsonValue;
        else if (type === 'SpecificTerminalSpawnData' && member.name === 'StartingStateData')
            entry[member.name] = createTerminalPlacement(data).StartingStateData;
        else throw Error(t('map.changedProject'));
    }
    assignNativeAuthorIds({entries: [entry]});
    return entry;
}
export type NativeZoneListEdit =
    | {kind: 'add'; entry: NativeBlock}
    | {kind: 'remove' | 'duplicate'; index: number; id?: string}
    | {kind: 'move'; index: number; id?: string; to: number}
    | {kind: 'value'; index: number; id?: string; field: string; value: JsonValue};
function nativeZoneListValueValid(field: NativeSchemaField, value: JsonValue): boolean {
    if (field.kind === 'scalar' && field.type === 'String') return typeof value === 'string';
    if (field.kind === 'scalar' && field.type === 'Boolean') return typeof value === 'boolean';
    if (field.kind === 'scalar' && field.type === 'Single') return finiteSingle(value);
    if (field.kind === 'ref') return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4294967295;
    if ((field.kind === 'scalar' && field.type === 'Int32') || field.kind === 'enum')
        return typeof value === 'number' && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
    return false;
}
/** Change only the selected row. All children and identities remain intact; copies use the canonical ID copier. */
export function editNativeZoneList(field: NativeZoneListName, value: JsonValue | undefined, edit: NativeZoneListEdit): NativeBlock[] {
    const rows = deepCopyForgeJson(nativeZoneListEntries(value));
    if (edit.kind === 'add') rows.push(copyNativeAuthoredValue(edit.entry));
    else {
        if (!Number.isInteger(edit.index) || !rows[edit.index] || (edit.id !== undefined && rows[edit.index].authorId !== edit.id))
            throw Error(t('map.changedProject'));
        if (edit.kind === 'remove') rows.splice(edit.index, 1);
        else if (edit.kind === 'duplicate') rows.splice(edit.index + 1, 0, copyNativeAuthoredValue(rows[edit.index]));
        else if (edit.kind === 'move') {
            if (!Number.isInteger(edit.to) || !rows[edit.to]) throw Error(t('map.changedProject'));
            rows.splice(edit.to, 0, rows.splice(edit.index, 1)[0]);
        } else if (edit.kind === 'value') {
            const member = nativeFieldsOf(nativeZoneListTypes[field]).find(member => member.name === edit.field);
            if (!member || !nativeZoneListValueValid(member, edit.value)) throw Error(t('mapInspector.numberRequired'));
            rows[edit.index][edit.field] = edit.value;
        }
    }
    assignNativeAuthorIds({entries: rows});
    return rows;
}

/** Specific terminals have their own source list; ordinary terminal indices are never a fallback. */
export function specificTerminalRow(view: NativeEditingDocument, data: NativeGameData, layoutId: number, zoneId: string, id: string): NativeBlock {
    const zone = nativeObjects(blockFor(view, data, 'LevelLayout', layoutId)?.Zones).find(row => row.authorId === zoneId);
    const terminal = nativeObjects(zone?.SpecificTerminalSpawnDatas).find(row => row.authorId === id);
    if (!terminal) throw Error(t('map.changedProject'));
    return terminal;
}
export function editSpecificTerminal(
    view: NativeEditingDocument,
    data: NativeGameData,
    layoutId: number,
    zoneId: string,
    id: string,
    edit: (row: NativeBlock) => void
): void {
    editNativeBlock(view, data, 'LevelLayout', layoutId, () => edit(specificTerminalRow(view, data, layoutId, zoneId, id)));
}

export type NativeZoneListDestination = 'events' | 'scans' | 'excluded' | 'enemies' | 'systems' | 'door';
export function nativeZoneListDestination(path: readonly string[]): NativeZoneListDestination | null {
    if (path.length === 2 && path[0] === 'ProgressionPuzzleToEnter' && path[1] === 'ZonePlacementData') return 'door';
    if (path.length !== 1) return null;
    const name = path[0];
    if (['EventsOnEnter', 'EventsOnPortalWarp', 'EventsOnOpenDoor', 'EventsOnBossDeath', 'EventsOnTrigger'].includes(name)) return 'events';
    return name === 'WorldEventChainedPuzzleDatas'
        ? 'scans'
        : name === 'EnemyRespawnExcludeList'
          ? 'excluded'
          : name === 'EnemySpawningInZone'
            ? 'enemies'
            : name === 'DumbwaiterPlacements'
              ? 'systems'
              : null;
}

/** An explicit empty native override still owns the effective list; absence belongs to authored system objects. */
export const nativeShuttleboxSource = (zone: Pick<MapZone, 'nativeFields'>): 'native' | 'systems' =>
    Object.hasOwn(zone.nativeFields, 'DumbwaiterPlacements') ? 'native' : 'systems';
