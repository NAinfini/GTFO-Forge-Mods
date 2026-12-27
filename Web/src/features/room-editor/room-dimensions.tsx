import {t} from '../../shared/i18n/i18n.ts';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {formatNumber} from '../../shared/i18n/format.ts';

export function roomDimensions(size: readonly number[]) {
    return (['x', 'y', 'z'] as const).map((axis, index) => ({
        axis,
        label: t('roomEditorPage.dimension.' + axis),
        value: t('roomEditorPage.blankMetres', {number: formatNumber(size[index]!, {maximumFractionDigits: 2})})
    }));
}

export function RoomDimensionRows({size}: {size: readonly number[]}) {
    return roomDimensions(size).map(row => (
        <PropertyRow key={row.axis} label={row.label} data-room-dimension={row.axis}>
            <PropertyText mono>{row.value}</PropertyText>
        </PropertyRow>
    ));
}
