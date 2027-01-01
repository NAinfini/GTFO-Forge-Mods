import * as React from 'react';
import {
    BedDouble,
    BedSingle,
    Boxes,
    Cable,
    Coins,
    Droplets,
    Monitor,
    Package,
    PackageOpen,
    Plus,
    PlugZap,
    Skull,
    Tag,
    ToggleRight,
    Vault,
    Weight,
    type LucideIcon
} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {NumberField, XYZField} from '../../shared/ui/number-field.tsx';
import {roomPoseFormat} from './room-live-transform.ts';
import {PanelBody, PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {toneInk, toneSoft, type Tone} from '../../shared/visual/tone.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {
    roomPlacementMarkerSchema,
    spawnPointDefaultName,
    type RoomPlacementCategory,
    type RoomPlacementMarker
} from '../../forge/room/room-placement-markers.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {type RoomPlacementPick} from '../../forge/room/room-placement.ts';
import {useBlankRoomEditing} from './blank-room-panel.tsx';

// 摆放位（FORGE-FRAMEWORK §4.5 W3「房间 14 类摆放位」）：空白房里作者标出的点，说「终端、发电机、储物箱这类东西可以放在这里」。
// 放什么、放几个由地图决定。左侧栏「摆放位」模式按 5 组列出；「＋」挑一类后在地面上点放，区域取所在的可走地面，
// 朝向背对最近的墙，都不让作者选。

interface PlacementKind {
    id: RoomPlacementCategory;
    icon: LucideIcon;
}
interface PlacementGroup {
    id: string;
    tone: Tone;
    kinds: readonly PlacementKind[];
}
export const placementGroups: readonly PlacementGroup[] = [
    {
        id: 'device',
        tone: 'mechanism',
        kinds: [
            {id: 'terminal', icon: Monitor},
            {id: 'generator', icon: PlugZap},
            {id: 'generator-cluster', icon: Cable},
            {id: 'bulkhead-controller', icon: ToggleRight},
            {id: 'disinfection', icon: Droplets},
            {id: 'shuttlebox', icon: PackageOpen}
        ]
    },
    {
        id: 'container',
        tone: 'guide',
        kinds: [
            {id: 'container', icon: Package},
            {id: 'container-secure', icon: Vault},
            {id: 'container-cluster', icon: Boxes}
        ]
    },
    {
        id: 'item',
        tone: 'weapon',
        kinds: [
            {id: 'small-item', icon: Coins},
            {id: 'big-item', icon: Weight}
        ]
    },
    {
        id: 'hsu',
        tone: 'info',
        kinds: [
            {id: 'hsu', icon: BedSingle},
            {id: 'hsu-cluster', icon: BedDouble}
        ]
    },
    {id: 'event', tone: 'behavior', kinds: [{id: 'event', icon: Tag}]}
];
const kindIndex = new Map(placementGroups.flatMap(group => group.kinds.map(kind => [kind.id, {...kind, tone: group.tone, group: group.id}] as const)));
export const placementKind = (category: RoomPlacementCategory) => kindIndex.get(category)!;
export type PlacementPick = RoomPlacementPick;
export const placementName = (category: PlacementPick) => t('roomEditorPage.placement.kind.' + category);

/** 「终端 2」：同一类里的第几个；作者给事件位置起了名字时带上名字，自动起的默认名不念。 */
export function markerLabel(markers: readonly RoomPlacementMarker[], marker: RoomPlacementMarker): string {
    const same = markers.filter(row => row.category === marker.category);
    const base = same.length > 1 ? placementName(marker.category) + ' ' + (same.indexOf(marker) + 1) : placementName(marker.category);
    if (marker.category !== 'event' || !marker.key) return base;
    if (marker.key === spawnPointDefaultName || marker.key.startsWith(spawnPointDefaultName + '-')) return placementName('spawn');
    const fallback = t('roomEditorPage.placement.eventDefault');
    return marker.key === fallback || marker.key.startsWith(fallback + '-') ? base : placementName('event') + ' · ' + marker.key;
}

// ---- 左侧栏「摆放位」 ----

export function PlacementPanel({context, onAdd, onFly}: {context: EditorContext<RoomDocument>; onAdd: () => void; onFly: (id: string) => void}) {
    const markers = context.document.build?.markers ?? [],
        selected = new Set(context.selection);
    const areas = new Map(context.document.layout.areas.map(area => [area.id, area.name]));
    return (
        <div data-room-placement-panel="" className="grid content-start gap-3 p-2">
            <div className="flex items-center justify-end gap-2 px-1">
                <Button size="sm" variant="outline" data-room-add-placement="" onClick={onAdd}>
                    <Plus />
                    {t('roomEditorPage.placement.add')}
                </Button>
            </div>
            {!markers.length && (
                <p className="m-0 px-1 py-2 text-ui-sm text-fg-3" data-room-placement-empty="">
                    {t('roomEditorPage.placement.empty')}
                </p>
            )}
            {placementGroups.map(group => {
                const rows = markers.filter(marker => placementKind(marker.category).group === group.id);
                if (!rows.length) return null;
                return (
                    <section key={group.id} className="grid gap-0.5" data-room-placement-group={group.id}>
                        <h3 className="m-0 flex items-center gap-1.5 px-1 text-label font-semibold text-fg-3">
                            {t('roomEditorPage.placement.group.' + group.id)}
                            <span className="font-mono text-eyebrow tabular-nums">{rows.length}</span>
                        </h3>
                        {rows.map(marker => {
                            const kind = placementKind(marker.category),
                                Icon = kind.icon,
                                active = selected.has(marker.id);
                            return (
                                <button
                                    key={marker.id}
                                    type="button"
                                    data-room-placement-row={marker.id}
                                    aria-pressed={active}
                                    onClick={() => context.select(marker.id)}
                                    onDoubleClick={() => onFly(marker.id)}
                                    className={cn(
                                        'relative flex min-h-row w-full min-w-0 items-center gap-2 rounded-control px-1.5 text-left text-ui text-fg-1 outline-none hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-accent',
                                        active && 'bg-accent-soft text-accent-soft-ink shadow-[inset_2px_0_0_var(--ui-accent)]'
                                    )}
                                >
                                    <span
                                        className={cn(
                                            'grid size-6 shrink-0 place-items-center rounded-key [&_svg]:size-3.5',
                                            toneSoft[kind.tone],
                                            toneInk[kind.tone]
                                        )}
                                    >
                                        <Icon aria-hidden="true" />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{markerLabel(markers, marker)}</span>
                                    {areas.size > 1 && (
                                        <span className="shrink-0 font-mono text-eyebrow text-fg-3">
                                            {t('roomEditorPage.areaName', {letter: areas.get(marker.area) ?? '?'})}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </section>
                );
            })}
        </div>
    );
}

/** 「＋」打开的选择框：14 类按 5 组排，点一类就进入点放。 */
export function PlacementPicker({
    open,
    onOpenChange,
    onPick,
    disabledReason
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onPick: (pick: PlacementPick) => void;
    disabledReason?: string;
}) {
    return (
        <DialogShell open={open} onOpenChange={onOpenChange} size="md" title={t('roomEditorPage.placement.pickTitle')}>
            <div className="grid gap-4" data-room-placement-picker="">
                {disabledReason && (
                    <p className="m-0 text-ui-sm text-warn" role="status">
                        {disabledReason}
                    </p>
                )}
                {placementGroups.map(group => (
                    <section key={group.id} className="grid gap-1.5">
                        <h3 className="m-0 text-label font-semibold text-fg-3">{t('roomEditorPage.placement.group.' + group.id)}</h3>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                            {group.kinds.map(kind => (
                                <button
                                    key={kind.id}
                                    type="button"
                                    disabled={!!disabledReason}
                                    data-room-placement-kind={kind.id}
                                    onClick={() => {
                                        onOpenChange(false);
                                        onPick(kind.id);
                                    }}
                                    className="flex min-h-11 min-w-0 items-center gap-2 rounded-control border border-line bg-raised px-2 text-left text-ui text-fg-1 outline-none transition-colors duration-(--ui-dur-fast) hover:border-accent hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-45"
                                >
                                    <IconTile icon={kind.icon} tone={group.tone} size="sm" />
                                    <span className="min-w-0 truncate">{placementName(kind.id)}</span>
                                </button>
                            ))}
                            {group.id === 'event' && (
                                <button
                                    type="button"
                                    disabled={!!disabledReason}
                                    data-room-placement-kind="spawn"
                                    onClick={() => {
                                        onOpenChange(false);
                                        onPick('spawn');
                                    }}
                                    className="flex min-h-11 min-w-0 items-center gap-2 rounded-control border border-line bg-raised px-2 text-left text-ui text-fg-1 outline-none transition-colors duration-(--ui-dur-fast) hover:border-accent hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-45"
                                >
                                    <IconTile icon={Skull} tone={group.tone} size="sm" />
                                    <span className="min-w-0 truncate">{placementName('spawn')}</span>
                                </button>
                            )}
                        </div>
                    </section>
                ))}
            </div>
        </DialogShell>
    );
}

// ---- 检查器：选中一个摆放位 ----

// 和出口同一套方位：北是 −Z（朝向 180°），南是 +Z（0°），东 +X（90°），西 −X（270°）。
const headings = [
    {yaw: 180, side: 'north'},
    {yaw: 90, side: 'east'},
    {yaw: 0, side: 'south'},
    {yaw: 270, side: 'west'}
] as const;
const nearestHeading = (yaw: number) =>
    headings.reduce((best, row) => (Math.abs(((yaw - row.yaw + 540) % 360) - 180) < Math.abs(((yaw - best.yaw + 540) % 360) - 180) ? row : best), headings[0]);

function EventName({marker, onChange}: {marker: Extract<RoomPlacementMarker, {category: 'event'}>; onChange: (name: string) => void}) {
    const [value, setValue] = React.useState(marker.key),
        [invalid, setInvalid] = React.useState(false);
    React.useEffect(() => {
        setValue(marker.key);
        setInvalid(false);
    }, [marker.key]);
    return (
        <>
            <PropertyRow label={t('roomEditorPage.placement.eventName')} width="wide">
                <Input
                    inline
                    value={value}
                    aria-invalid={invalid || undefined}
                    maxLength={256}
                    onChange={event => {
                        const key = event.target.value;
                        setValue(key);
                        const result = roomPlacementMarkerSchema.safeParse({...marker, key});
                        setInvalid(!result.success);
                        if (result.success) onChange(key);
                    }}
                />
            </PropertyRow>
            {invalid && <PanelWarning>{t('roomEditorPage.placement.eventNameInvalid')}</PanelWarning>}
        </>
    );
}

export function MarkerSettings({context, id}: {context: EditorContext<RoomDocument>; id: string}) {
    const {design, command} = useBlankRoomEditing(context);
    const marker = design.markers?.find(row => row.id === id);
    if (!marker) return null;
    const save = (args: Record<string, unknown>, merge?: string) => command('room.setMarker', {marker: id, ...args}, merge);
    const items = placementGroups.flatMap(group =>
        group.kinds.map(kind => {
            const Icon = kind.icon;
            return {
                value: kind.id,
                label: placementName(kind.id),
                group: t('roomEditorPage.placement.group.' + group.id),
                icon: <Icon className={toneInk[group.tone]} />
            };
        })
    );
    const heading = nearestHeading(marker.yaw);
    return (
        <PanelBody data-room-marker={id}>
            <PanelSection>
                <PropertyRow label={t('roomEditorPage.placement.what')}>
                    <SelectField
                        inline
                        label={t('roomEditorPage.placement.what')}
                        value={marker.category}
                        items={items}
                        onValueChange={value =>
                            save({
                                category: value,
                                ...(value === 'event' && marker.category !== 'event' ? {name: t('roomEditorPage.placement.eventDefault')} : {})
                            })
                        }
                    />
                </PropertyRow>
                {marker.category === 'event' && <EventName key={marker.id} marker={marker} onChange={name => save({name}, 'point:' + marker.id + ':name')} />}
            </PanelSection>
            <PanelSection title={t('roomEditorPage.placement.pose')}>
                <PropertyRow label={t('roomEditorPage.positionMetres')} width="wide" data-room-transform="position">
                    <XYZField
                        inline
                        value={[marker.position[0], marker.position[1], marker.position[2]]}
                        step={0.5}
                        format={roomPoseFormat}
                        deferred
                        onCommit={context.seal}
                        onValueChange={position => save({position, exactHeight: true}, 'point:' + marker.id + ':position')}
                    />
                </PropertyRow>
                <PropertyRow label={t('roomEditorPage.placement.facingDegrees')} data-room-transform="yaw">
                    <NumberField
                        inline
                        value={marker.yaw}
                        step={15}
                        format={roomPoseFormat}
                        deferred
                        onCommit={context.seal}
                        aria-label={t('roomEditorPage.placement.facingDegrees')}
                        onValueChange={yaw => {
                            if (yaw !== null) save({yaw}, 'point:' + marker.id + ':yaw');
                        }}
                    />
                </PropertyRow>
                <PropertyRow label={t('roomEditorPage.placement.facing')}>
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-label={t('roomEditorPage.placement.facing')}
                        value={[heading.side]}
                        onValueChange={next => {
                            const row = headings.find(item => item.side === next[0]);
                            if (row) save({yaw: row.yaw});
                        }}
                    >
                        {headings.map(row => (
                            <ToggleGroupItem key={row.side} value={row.side} data-room-marker-facing={row.side}>
                                {t('roomEditorPage.blankSideShort.' + row.side)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </PropertyRow>
            </PanelSection>
        </PanelBody>
    );
}
