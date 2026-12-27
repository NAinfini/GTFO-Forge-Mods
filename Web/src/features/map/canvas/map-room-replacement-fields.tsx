import {t} from '../../../shared/i18n/i18n.ts';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {MapSelectField} from '../inspector/map-select-field.tsx';
import {doorwayOpenings, plugOpening, type RoomDoorway} from '../../../forge/room/room-door-match.ts';
import {openingLabel} from './map-room-picker-model.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('map.replacement.' + key, params as never);

export function RoomRotationField({turns, value, onChange}: {turns: number[]; value: number | null; onChange: (turn: number) => void}) {
    const label = tr('rotation');
    return (
        <PropertyRow label={label} width="wide">
            {turns.length === 1 && value !== null ? (
                <span className="text-right text-ui-sm tabular-nums text-fg-2">{tr('degrees', {degrees: value})}</span>
            ) : (
                <ToggleGroup
                    variant="segmented"
                    size="sm"
                    className="flex-wrap"
                    aria-label={label}
                    value={value === null ? [] : [String(value)]}
                    onValueChange={values => {
                        if (values[0]) onChange(Number(values[0]));
                    }}
                >
                    {turns.map(degrees => (
                        <ToggleGroupItem key={degrees} value={String(degrees)} data-room-rotation={degrees}>
                            {tr('degrees', {degrees})}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
            )}
        </PropertyRow>
    );
}

interface Connection {
    doorwayId: string;
    fromDoorwayId?: string;
    plugPrefab?: string;
}
const key = (option: Connection) => JSON.stringify([option.fromDoorwayId, option.doorwayId, option.plugPrefab]);

function connectionLabel(option: Connection, doors: readonly RoomDoorway[], source?: readonly RoomDoorway[]) {
    const to = doors.findIndex(row => row.id === option.doorwayId);
    const from = source?.findIndex(row => row.id === option.fromDoorwayId);
    const fixed = plugOpening(option.plugPrefab);
    const size = openingLabel(fixed ?? doorwayOpenings(doors[to]));
    const start = source && from !== undefined ? openingLabel(fixed ?? doorwayOpenings(source[from])) : size;
    const label = tr('connectionOption', {
        door: from === undefined ? to + 1 : from + 1 + ' → ' + (to + 1),
        size: start === size ? size : start + ' → ' + size
    });
    return 'move' in option && option.move ? label + ' · ' + tr('connectionMoves') : label;
}

export function RoomConnectionField<T extends Connection>({
    index,
    label,
    doors,
    source,
    options,
    selected,
    portal,
    onChange
}: {
    index: number;
    label: string;
    doors: readonly RoomDoorway[];
    source?: readonly RoomDoorway[];
    options: readonly T[];
    selected?: Connection;
    portal: HTMLDivElement | null;
    onChange: (option: T) => void;
}) {
    return (
        <PropertyRow label={label} width="wide" data-replacement-edge={String(index)}>
            {options.length === 1 ? (
                <span className="ml-auto text-right text-ui-sm tabular-nums text-fg-2">{connectionLabel(options[0]!, doors, source)}</span>
            ) : (
                <MapSelectField
                    inline
                    searchable={!!source}
                    label={label}
                    value={selected ? key(selected) : ''}
                    items={options.map(option => ({value: key(option), label: connectionLabel(option, doors, source)}))}
                    portalContainer={portal ?? undefined}
                    onValueChange={value => {
                        const option = options.find(row => key(row) === value);
                        if (option) onChange(option);
                    }}
                />
            )}
        </PropertyRow>
    );
}
