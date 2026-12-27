import {loadRoomMarkerPrototypes} from '../../forge/room/room-marker-prototypes.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {roomComponentAddedSize, roomComponentAddReason} from '../../forge/room/room-component-add.ts';
import {
    loadRoomComponentCatalog,
    roomComponentByLocator,
    roomComponentCatalog,
    roomComponentSearchTerms,
    type RoomComponentEntry
} from '../../forge/room/room-component-catalog.ts';
import type {BlankRoomDesign} from '../../forge/room/blank-room-design.ts';
import {loadConnectorGeometry} from '../../forge/room/connector-geometry.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import type {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import type {PickerItem} from '../../shared/ui/add-picker.tsx';
import {roomDimensions} from './room-dimensions.tsx';
import {tidyPartName} from '../../shared/editor/add-taxonomy.ts';
import {roomComponentThumbnail} from '../../shared/render/room-component-thumbnail.ts';
import {formatNumber} from '../../shared/i18n/format.ts';

// 添加对话框背后的组件目录：名字、尺寸、能不能加以及原因。同一个原版生成入口（同一个 prefab 根）在目录里可能有好几条（预制件的每个网格），
// 加进房间时整件一起生成，所以这里按生成入口合成一行，行的代表由目录生成器选定（roomComponentByLocator）。对话框本身在 room-add-dialog.tsx。
await Promise.all([loadRoomComponentCatalog(), loadConnectorGeometry(), loadRoomMarkerPrototypes()]);
const classOrder = {functional: 0, appearance: 1, unknown: 2} as const;

/** One row of the picker: the entry a new piece references, and every catalog entry the same vanilla spawner builds with it. */
export interface RoomComponentRow {
    entry: RoomComponentEntry;
    members: readonly RoomComponentEntry[];
}
const rowKey = (entry: RoomComponentEntry) => (entry.binding ? entry.binding.prefab.toLowerCase() + '\n' + entry.binding.spawner : 'entry\n' + entry.id);
function componentRows(entries: readonly RoomComponentEntry[]): RoomComponentRow[] {
    const rows = new Map<string, RoomComponentEntry[]>();
    for (const entry of entries) {
        const key = rowKey(entry),
            list = rows.get(key) ?? [];
        list.push(entry);
        rows.set(key, list);
    }
    return [...rows.values()].map(members => {
        const first = members[0]!,
            binding = first.binding;
        return {entry: binding ? (roomComponentByLocator(binding.prefab, binding.spawner) ?? first) : first, members};
    });
}
const addable = (entry: RoomComponentEntry) => entry.addability.blank || entry.addability.native;
export const pickerRows: readonly RoomComponentRow[] = componentRows(roomComponentCatalog).sort(
    (left, right) =>
        Number(addable(right.entry)) - Number(addable(left.entry)) ||
        classOrder[left.entry.class] - classOrder[right.entry.class] ||
        left.entry.id.localeCompare(right.entry.id)
);
export const pickerCatalog: readonly RoomComponentEntry[] = pickerRows.map(row => row.entry);

export const roomComponentName = (entry: RoomComponentEntry, part: ModelLibraryEntry | undefined, name: ReturnType<typeof useModelPartNames>['name']) => {
    if (entry.nameKey) return t(entry.nameKey);
    if (entry.source.kind === 'native') return name({id: entry.source.assetId, name: part?.name ?? entry.nativeName ?? entry.source.assetId});
    return entry.nativeName ?? entry.id;
};
export const roomComponentDimensions = (entry: RoomComponentEntry) => {
    const size = roomComponentAddedSize(entry)?.map(value => formatNumber(value, {maximumFractionDigits: 1}));
    if (!size) return null;
    return t('roomEditorPage.componentPicker.dimensions', {x: size[0], y: size[1], z: size[2]});
};

/** Model library entries by id, for pictures of components. */
export interface RoomPreviewIndex {
    byId: ReadonlyMap<string, ModelLibraryEntry>;
}
export const roomPreviewIndex = (library: readonly ModelLibraryEntry[]): RoomPreviewIndex => ({byId: new Map(library.map(part => [part.id, part]))});
/** The model library entry that names a component and gives its picture: its own asset, else the first mesh its vanilla prefab draws. */
export function roomComponentPreviewPart(entry: RoomComponentEntry, index: RoomPreviewIndex): ModelLibraryEntry | undefined {
    const source = entry.source;
    if (source.kind === 'native') return index.byId.get(source.assetId);
    if (source.kind === 'recipe') return source.sourcePaths.includes('native:weak-door:4x4') ? index.byId.get('weak-door-4x4') : undefined;
    return entry.drawPreview ? index.byId.get(entry.drawPreview) : undefined;
}
/** A vanilla component's card draws it as it stands in its vanilla room (every mesh its prefab draws, turned by its spawner): the model
 *  library's picture is one bare mesh in its own frame, where a floor plate stands upright. That picture stays the fallback. */
const drawnInPlace = (entry: RoomComponentEntry) => entry.source.kind === 'native' || (entry.source.kind === 'prefab' && !!entry.drawCount);
/** The badge that says how many look-alike vanilla spawners one card stands for (「3 件同款」); none for a single one. */
export const roomComponentAlikeBadge = (count: number) => (count > 1 ? [{label: t('roomEditorPage.componentPicker.together', {count})}] : []);
/** One picker card for a row: picture, name, size, and why it is greyed.
 *  A name without a translation is the tidied vanilla name; the vanilla names, tags and aliases in both languages stay searchable. */
export function roomComponentPickerItem(
    row: RoomComponentRow,
    design: BlankRoomDesign,
    index: RoomPreviewIndex,
    name: ReturnType<typeof useModelPartNames>['name'],
    category: string
): PickerItem {
    const entry = row.entry,
        part = roomComponentPreviewPart(entry, index),
        reason = roomComponentPickerReason(design, entry);
    const shown = roomComponentName(entry, part, name);
    const bounds = entry.binding?.bounds.render ?? entry.bounds;
    // A greyed card says why on the card itself, not only in its hover card.
    return {
        id: 'c:' + entry.id,
        category,
        name: entry.nameKey ? shown : tidyPartName(shown),
        detail: reason ?? roomComponentDimensions(entry) ?? undefined,
        ...(drawnInPlace(entry)
            ? {
                  thumbnail: null,
                  drawThumbnail: async () => (await roomComponentThumbnail(entry).catch(() => null)) ?? (part ? '/' + part.preview.thumbnail : null)
              }
            : {thumbnail: part ? '/' + part.preview.thumbnail : null}),
        facts: bounds ? roomDimensions(bounds.maximum.map((value, index) => Math.abs(value - bounds.minimum[index]!))) : undefined,
        keywords: [shown, ...row.members.flatMap(roomComponentSearchTerms)].join(' '),
        disabledReason: reason ?? undefined
    };
}

/** Why this component cannot go into this blank room now, or null. The catalog's own reason comes first. */
export function roomComponentPickerReason(design: BlankRoomDesign, entry: RoomComponentEntry): string | null {
    const reason = roomComponentAddReason(design, entry);
    if (!reason) return null;
    // The catalog gives every component that cannot go into a blank room its own reason.
    if (reason === 'unavailable') return t(entry.addability.reasonKey!);
    return t('roomEditorPage.componentPicker.reason.' + reason);
}
