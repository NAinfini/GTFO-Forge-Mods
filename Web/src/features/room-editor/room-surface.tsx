import * as React from 'react';
import {Replace} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {AddPicker, type PickerCategory, type PickerItem} from '../../shared/ui/add-picker.tsx';
import {blankRoomPieceKind, type BlankRoomPieceKind} from '../../forge/room/blank-room-parts.ts';
import {roomComponentById, type RoomComponentEntry} from '../../forge/room/room-component-catalog.ts';
import {roomComponentExplodes} from '../../forge/room/room-component-pieces.ts';
import {roomComponentAddedSize} from '../../forge/room/room-component-add.ts';
import type {BlankRoomDesign} from '../../forge/room/blank-room-design.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {blankRoomKindLabel} from './blank-room-scene.ts';
import {pickerRows, roomComponentPickerItem, roomPreviewIndex} from './room-component-picker.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {RoomModelLibraryNotice, useRoomModelLibrary} from './room-model-library.tsx';

// 「换成…」：给选中的零件换一个原版组件。位置、朝向和缩放不变，只换零件引用的组件；候选按零件的种类（地面、墙、灯……）列出，
// 进不了游戏的灰着，原因在提示里。

/** What a component counts as when it stands the way it stands in its vanilla room. */
export const componentKind = (entry: RoomComponentEntry): BlankRoomPieceKind =>
    blankRoomPieceKind({id: '', component: entry.id, position: [0, 0, 0], rotation: entry.binding?.natural.rotation ?? [0, 0, 0], scale: [1, 1, 1]}, entry);

export interface ComponentReplacePickerProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    design: BlankRoomDesign;
    /** The pieces being replaced: same-kind candidates closest to their size come first. */
    pieces: readonly string[];
    /** Kinds of the selected pieces: candidates of these kinds come first, under their own heading. */
    kinds: readonly BlankRoomPieceKind[];
    /** The component every selected piece already uses, if they share one. */
    value: string | null;
    onChoose: (entry: RoomComponentEntry) => void;
}

/** Size of a component standing as it is added, metres. */
const componentSize = (entry: RoomComponentEntry | undefined): number[] | null => (entry ? roomComponentAddedSize(entry) : null);
/** How far apart two sizes are, axis by axis on a log scale: 0 is the same size; a part with no measured size sorts last. */
const sizeDistance = (left: readonly number[] | null, right: readonly number[] | null) =>
    !left || !right ? Number.POSITIVE_INFINITY : left.reduce((sum, value, index) => sum + Math.abs(Math.log((value + 0.05) / (right[index]! + 0.05))), 0);

export function ComponentReplacePicker({open, onOpenChange, design, pieces, kinds, value, onChoose}: ComponentReplacePickerProps) {
    const naming = useModelPartNames(open),
        model = useRoomModelLibrary(open),
        library = model.library;
    const [showUnavailable, setShowUnavailable] = React.useState(false);
    React.useEffect(() => {
        if (open) setShowUnavailable(false);
    }, [open]);
    const index = React.useMemo(() => roomPreviewIndex(library), [library]);
    const wanted = React.useMemo(() => new Set(kinds), [kinds]);
    const categories = React.useMemo<PickerCategory[]>(
        () => [
            {id: 'same', label: kinds.length === 1 ? blankRoomKindLabel(kinds[0]!) : t('roomEditorPage.replace.sameKind'), icon: Replace, tone: 'room'},
            {id: 'other', label: t('roomEditorPage.replace.otherKinds'), icon: Replace, tone: 'neutral'}
        ],
        [kinds]
    );
    const byId = React.useMemo(() => new Map(pickerRows.map(row => [row.entry.id, row.entry])), []);
    const reference = React.useMemo(() => {
        const first = design.parts.find(piece => pieces.includes(piece.id));
        return componentSize(first?.component ? roomComponentById.get(first.component) : undefined);
    }, [design, pieces]);
    const items = React.useMemo<PickerItem[]>(() => {
        const rows = pickerRows
            .filter(row => !roomComponentExplodes(row.entry))
            .map(row => ({row, same: wanted.has(componentKind(row.entry)), distance: sizeDistance(componentSize(row.entry), reference)}));
        // Same-kind candidates nearest the replaced piece's size first; the rest keep the catalog order.
        rows.sort((left, right) => Number(right.same) - Number(left.same) || (left.same && right.same ? left.distance - right.distance : 0));
        return rows
            .map(({row, same}) => roomComponentPickerItem(row, design, index, naming.name, same ? 'same' : 'other'))
            .filter(item => showUnavailable || !item.disabledReason);
    }, [design, index, naming.name, wanted, showUnavailable, reference]);
    return (
        <AddPicker
            mode="choose"
            open={open}
            onOpenChange={onOpenChange}
            title={t('roomEditorPage.replace.title')}
            categories={categories}
            items={items}
            memoryKey="room-replace"
            initialCategory="same"
            loading={naming.status === 'loading' || model.status === 'loading'}
            value={value ? 'c:' + value : null}
            searchPlaceholder={t('roomEditorPage.componentPicker.search')}
            header={model.status === 'loading' || model.status === 'error' ? <RoomModelLibraryNotice model={model} /> : undefined}
            filters={
                <label className="flex items-center gap-2 text-ui-sm text-fg-2">
                    <Switch
                        size="sm"
                        aria-label={t('roomEditorPage.componentPicker.showUnavailable')}
                        checked={showUnavailable}
                        onCheckedChange={setShowUnavailable}
                    />
                    {t('roomEditorPage.componentPicker.showUnavailable')}
                </label>
            }
            onChoose={item => {
                const entry = item && byId.get(item.id.slice(2));
                if (entry && !item.disabledReason) onChoose(entry);
            }}
        />
    );
}
