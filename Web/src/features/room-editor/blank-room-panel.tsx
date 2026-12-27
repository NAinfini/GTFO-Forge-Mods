import * as React from 'react';
import {BrickWall, DoorClosed, DoorOpen, FlipHorizontal2, Footprints, Lamp, Plus, Replace, Square, Trash2, Unlink2} from 'lucide-react';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {mapControlChoices, mapGroupProps} from '../../forge/map/map-fields.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {NumberField, XYZField} from '../../shared/ui/number-field.tsx';
import {pieceWithTransform} from './blank-room-edit.ts';
import {roomPoseFormat, useRoomLiveTransforms} from './room-live-transform.ts';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {PanelBody, PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {
    blankRoomGridBounds,
    blankRoomDoorSizes,
    blankRoomInteriorDoorKinds,
    blankRoomSealOpen,
    blankRoomSides,
    type BlankRoomDesign,
    type BlankRoomExit,
    type BlankRoomDoorSize,
    type BlankRoomSide
} from '../../forge/room/blank-room-design.ts';
import {blankRoomDoorProblems, blankRoomDoorWarnings} from '../../forge/room/blank-room-door-fit.ts';
import {doorwayGround, doorwayGroundTolerance} from '../../forge/room/blank-room-door-height.ts';
import {doorwayUse, nativeRoomDoorFacts} from '../../forge/room/room-door-match.ts';
import {plugCapName} from '../../forge/room/room-boundaries.ts';
import {blankRoomPieceEntry, blankRoomPieceRenderBox} from '../../forge/room/blank-room-parts.ts';
import {formatNumber} from '../../shared/i18n/format.ts';
import {roomAirWallColors, roomAirWallComponentIds, roomAirWallMode, type RoomAirWallMode} from '../../forge/room/room-air-wall.ts';
import {blankRoomSpaces} from '../../forge/room/blank-room-spaces.ts';
import {
    blankRoomFloorTile,
    blankRoomWallCourse,
    blankRoomToolMissing,
    defaultBlankRoomLightSpacing,
    type BlankRoomTool
} from '../../forge/room/blank-room-tools.ts';
import {blankRoomDoorProblemMessage} from '../../forge/room/room-export-readiness.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {editBlankRoomDesign} from '../../forge/room/blank-room-document.ts';
import {roomCommandFailureText, runRoomCommand, runRoomCommandAsync} from './room-command-run.ts';
import {roomComponentName} from './room-component-picker.tsx';
import {roomErrorText} from './room-editor-library.ts';
import {RoomSurfaceSection} from './room-part-look.tsx';

// 空白房间的右栏：整间房的概要（占地、零件数、出口、区域和每个区域的格数），选中一件零件或一个门洞时的字段，以及添加对话框
// 「工具」页的四个一次性工具。所有改动都走房间工坊的命令，改完不是合法的设计就整笔拒绝并说清原因。

/** 一个空白房间设计的编辑器：改动走房间工坊的命令（`command`，和聊天助手同一条），`refusal` 只问「这样改行不行」。 */
export function useBlankRoomEditing(context: EditorContext<RoomDocument>) {
    const design = context.document.build!;
    const refusal = (edit: (next: BlankRoomDesign) => void): string | undefined => {
        try {
            editBlankRoomDesign(context.document, next => {
                edit(next);
            });
            return;
        } catch (error) {
            return roomErrorText(error, 'roomEditorPage.editFailed');
        }
    };
    /** One command of the room workshop (the same one the page commands calls); a refusal is told to the author. Null when the shell turned the edit away. */
    const command = (id: string, args: Record<string, unknown>, merge?: string) => {
        const run = runRoomCommand(context, id, args, merge ? {merge} : {});
        if (run && !run.ok) notify(roomCommandFailureText(run, 'roomEditorPage.editFailed'), {id: 'blank-room-invalid'});
        return run;
    };
    /** The same for a command that reads resources first (room.addModel). */
    const commandAsync = async (id: string, args: Record<string, unknown>) => {
        const run = await runRoomCommandAsync(context, id, args);
        if (run && !run.ok) notify(roomCommandFailureText(run, 'roomEditorPage.editFailed'), {id: 'blank-room-invalid'});
        return run;
    };
    return {design, refusal, command, commandAsync, seal: context.seal};
}

/** Why a tool cannot run: the vanilla pieces it lays that the component catalog cannot spawn. */
function blankRoomToolReason(tool: BlankRoomTool): string | undefined {
    const missing = blankRoomToolMissing(tool);
    return missing.length ? t('roomEditorPage.kitMissing', {parts: missing.map(part => t('roomEditorPage.kit.' + part)).join('、')}) : undefined;
}
/** A button that is greyed with its reason in the tooltip, not in a line of its own. */
function ReasonButton({
    label,
    icon,
    reason,
    onClick,
    variant = 'outline',
    ...data
}: {label: string; icon?: React.ReactNode; reason: string | undefined; onClick: () => void; variant?: 'outline' | 'default' | 'destructive-ghost'} & Record<
    `data-${string}`,
    string
>) {
    const button = (
        <Button variant={variant} size="sm" disabled={!!reason} onClick={onClick} {...data}>
            {icon}
            {label}
        </Button>
    );
    return reason ? (
        <SimpleTooltip label={reason}>
            <span className="inline-flex w-fit" tabIndex={0} aria-label={`${label}. ${reason}`}>
                {button}
            </span>
        </SimpleTooltip>
    ) : (
        button
    );
}
/** What closes a doorway nothing connects to: the vanilla cap of its terrain (default), left open, or one of the measured vanilla plug caps. */
const sealItems = () => {
    let caps: string[] = [];
    try {
        caps = [...new Set(nativeRoomDoorFacts.get().groups.flatMap(group => group.plugCaps.map(cap => cap.Prefab)))].sort();
    } catch {
        caps = [];
    }
    return [
        {value: 'auto', label: t('roomEditorPage.exitSeal.auto')},
        {value: blankRoomSealOpen, label: t('roomEditorPage.exitSeal.open')},
        ...caps.map(prefab => ({
            value: prefab,
            label:
                plugCapName(prefab) ??
                prefab
                    .split('/')
                    .pop()!
                    .replace(/\.prefab$/, '')
        }))
    ];
};
/** The exit socket's SubComplex: Automatic (Storage, the tutorial donor's) or one of the game's 13, named as the zone setting names them. */
const subComplexItems = () => [
    {value: 'auto', label: t('roomEditorPage.exitSubComplex.auto')},
    ...mapControlChoices('native.map.LevelLayout.Zones.SubComplex').map(row => ({value: row.value, label: row.label}))
];
const sideItems = () => blankRoomSides.map(side => ({value: side, label: t('roomEditorPage.blankSide.' + side)}));
const sizeItems = () => blankRoomDoorSizes.map(size => ({value: size, label: t('roomEditorPage.blankDoorSize.' + size)}));
const metres = (value: number) => t('roomEditorPage.blankMetres', {number: value});

// ---- 整间房 ----

/** 空白房的作品概览：来源一行，概况只读（尺寸全页只在这里出现）。 */
export function BlankRoomSettings({context}: {context: EditorContext<RoomDocument>}) {
    const design = context.document.build!,
        language = getLanguage();
    const spaces = React.useMemo(() => blankRoomSpaces(design), [design]);
    const count = (value: number) => value.toLocaleString(language);
    const laid = blankRoomLaidSpan(design);
    return (
        <PanelBody data-blank-settings="">
            <PanelSection title={t('roomEditorPage.summary.source')}>
                <PropertyRow label={t('roomEditorPage.summary.basedOn')}>
                    <PropertyText>{t('roomEditorPage.summary.blank')}</PropertyText>
                </PropertyRow>
            </PanelSection>
            <PanelSection title={t('roomEditorPage.summary.title')} {...editorField('summary')}>
                <PropertyRow label={t('roomEditorPage.summary.laid')} data-blank-footprint="">
                    <PropertyText mono>
                        {laid ? t('roomEditorPage.footprintShort', {x: laid[0], z: laid[1]}) : t('roomEditorPage.summary.nothingLaid')}
                    </PropertyText>
                </PropertyRow>
                <PropertyRow label={t('roomEditorPage.parts')} data-blank-piece-count="">
                    <PropertyText mono>{count(design.parts.length)}</PropertyText>
                </PropertyRow>
                <PropertyRow label={t('roomEditorPage.areas')}>
                    <PropertyText mono>{count(spaces.areas.length)}</PropertyText>
                </PropertyRow>
                <PropertyRow label={t('roomEditorPage.placement.title')}>
                    <PropertyText mono>{count(design.markers?.length ?? 0)}</PropertyText>
                </PropertyRow>
            </PanelSection>
        </PanelBody>
    );
}

/** 房间零件的外接宽、深（米，按 4 米格取整）；还没有零件时 null。 */
function blankRoomLaidSpan(design: BlankRoomDesign): [number, number] | null {
    const bounds = blankRoomGridBounds(design);
    return bounds && [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1]];
}

// ---- 左侧栏「搭建」 ----

const toolRows: readonly {tool: BlankRoomTool; icon: React.ReactNode}[] = [
    {tool: 'segment', icon: <Square />},
    {tool: 'wall', icon: <BrickWall />},
    {tool: 'stairs', icon: <Footprints />},
    {tool: 'lights', icon: <Lamp />}
];
const AREA_TONES = [
    'var(--ui-zone-1)',
    'var(--ui-zone-2)',
    'var(--ui-zone-3)',
    'var(--ui-zone-4)',
    'var(--ui-zone-5)',
    'var(--ui-zone-6)',
    'var(--ui-zone-7)',
    'var(--ui-zone-8)'
];

/** 搭建模式的左侧栏：四个一次性工具、门洞清单（点一下选中）与区域（和视口里同一种颜色）。 */
export function BuildPanel({context, onTool, onOpening}: {context: EditorContext<RoomDocument>; onTool: (tool: BlankRoomTool) => void; onOpening: () => void}) {
    const design = context.document.build!,
        language = getLanguage(),
        selected = new Set(context.selection);
    const spaces = React.useMemo(() => blankRoomSpaces(design), [design]);
    const openings = [
        ...design.exits.map((exit, index) => ({
            id: exit.id,
            icon: <DoorOpen />,
            label: t('roomEditorPage.blankExitEdge', {number: index + 1}),
            detail: exit.size.replace('x', '×')
        })),
        ...(design.interiorDoors ?? []).map((door, index) => ({
            id: door.id,
            icon: <DoorClosed />,
            label: t('roomEditorPage.blankInteriorNumber', {number: index + 1}),
            detail: door.size.replace('x', '×')
        }))
    ];
    const row =
        'relative flex min-h-row w-full min-w-0 items-center gap-2 rounded-control px-1.5 text-left text-ui text-fg-1 outline-none hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-accent [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-hue-room';
    const heading = (label: string, count?: number, action?: React.ReactNode) => (
        <h3 className="m-0 flex min-h-7 items-center gap-1.5 px-1 text-label font-semibold text-fg-3">
            {label}
            {count != null && <span className="font-mono text-eyebrow tabular-nums">{count}</span>}
            <span className="flex-1" />
            {action}
        </h3>
    );
    return (
        <div className="grid content-start gap-4 p-2" data-room-build-panel="">
            <section className="grid gap-0.5">
                {heading(t('roomEditorPage.addDialog.tools'))}
                {toolRows.map(entry => {
                    const reason = blankRoomToolReason(entry.tool);
                    return (
                        <button
                            key={entry.tool}
                            type="button"
                            className={cn(row, reason && 'opacity-50')}
                            data-room-build-tool={entry.tool}
                            title={reason}
                            onClick={() => onTool(entry.tool)}
                        >
                            {entry.icon}
                            <span className="min-w-0 flex-1 truncate">{t('roomEditorPage.tools.' + entry.tool)}</span>
                        </button>
                    );
                })}
            </section>
            <section className="grid gap-0.5">
                {heading(
                    t('roomEditorPage.addDialog.openings'),
                    openings.length,
                    <IconButton
                        size="icon-xs"
                        label={t('roomEditorPage.addDialog.addTo', {name: t('roomEditorPage.addDialog.openings')})}
                        icon={<Plus />}
                        data-room-add-kind="openings"
                        onClick={onOpening}
                    />
                )}
                {!openings.length && <p className="m-0 px-1 text-ui-sm text-fg-3">{t('roomEditorPage.summary.noExit')}</p>}
                {openings.map(opening => (
                    <button
                        key={opening.id}
                        type="button"
                        data-room-build-opening={opening.id}
                        aria-pressed={selected.has(opening.id)}
                        onClick={() => context.select(opening.id)}
                        className={cn(row, selected.has(opening.id) && 'bg-accent-soft text-accent-soft-ink shadow-[inset_2px_0_0_var(--ui-accent)]')}
                    >
                        {opening.icon}
                        <span className="min-w-0 flex-1 truncate">{opening.label}</span>
                        <span className="shrink-0 font-mono text-eyebrow text-fg-3">{opening.detail}</span>
                    </button>
                ))}
            </section>
            <section className="grid gap-0.5" data-blank-areas="">
                {heading(t('roomEditorPage.areas'), spaces.areas.length)}
                {!spaces.areas.length && (
                    <p className="m-0 px-1 text-ui-sm text-fg-3" data-blank-no-area="">
                        {t('roomEditorPage.summary.noArea')}
                    </p>
                )}
                {spaces.areas.map((area, index) => (
                    <div key={area.id} className="flex min-h-row items-center gap-2 px-1.5 text-ui" data-blank-area={area.id}>
                        <span aria-hidden="true" className="size-3 shrink-0 rounded-key" style={{background: AREA_TONES[index % AREA_TONES.length]}} />
                        <span className="min-w-0 flex-1 truncate">
                            {t('roomEditorPage.areaName', {letter: context.document.layout.areas[index]?.name ?? String(index + 1)})}
                        </span>
                        <span className="shrink-0 font-mono text-eyebrow tabular-nums text-fg-3">
                            {t('roomEditorPage.summary.cells', {count: area.cells.length, area: (area.cells.length * 16).toLocaleString(language)})}
                        </span>
                    </div>
                ))}
            </section>
        </div>
    );
}

// ---- 一件零件 ----

/** 零件所占范围到厘米：原版零件的轴心常在模型一端，数值让作者看出它把房间撑到了哪里。 */
const extentFormat: Intl.NumberFormatOptions = {maximumFractionDigits: 2, useGrouping: false};

export function PieceSettings({context, id, onReplace}: {context: EditorContext<RoomDocument>; id: string; onReplace: () => void}) {
    const {design, command, seal} = useBlankRoomEditing(context),
        naming = useModelPartNames(),
        dragged = useRoomLiveTransforms()?.get(id);
    const stored = design.parts.find(row => row.id === id);
    if (!stored) return null;
    // 手柄拖动中，数字跟着手柄走；松手后回到文档里的值。
    const piece = dragged ? pieceWithTransform(stored, dragged) : stored;
    const entry = blankRoomPieceEntry(piece),
        airWall = roomAirWallMode(piece),
        box = blankRoomPieceRenderBox(piece, entry);
    const host = piece.host ? design.parts.find(row => row.id === piece.host) : undefined,
        hostEntry = host && blankRoomPieceEntry(host);
    const set = (field: 'position' | 'rotation' | 'scale', values: readonly number[]) =>
        command('room.movePart', {part: id, [field]: [...values]}, 'piece:' + id + ':' + field);
    const vector = (value: readonly number[]): [number, number, number] => [value[0]!, value[1]!, value[2]!];
    return (
        <PanelBody data-blank-piece={id}>
            {!entry && <PanelWarning>{t('roomEditorPage.piece.missing', {component: piece.component})}</PanelWarning>}
            {entry && !entry.addability.blank && <PanelWarning>{t('roomEditorPage.piece.notInGame', {reason: t(entry.addability.reasonKey!)})}</PanelWarning>}
            <PanelSection>
                {airWall ? (
                    <PropertyRow label={t('roomEditorPage.airWall.blocks')} width="wide">
                        <ToggleGroup
                            size="sm"
                            variant="segmented"
                            value={[airWall]}
                            aria-label={t('roomEditorPage.airWall.blocks')}
                            data-air-wall-mode=""
                            onValueChange={next => {
                                const mode = next[0] as RoomAirWallMode | undefined;
                                if (mode && mode !== airWall) command('room.replacePart', {parts: [id], component: roomAirWallComponentIds[mode]});
                            }}
                        >
                            {(['all', 'players'] as const).map(mode => (
                                <ToggleGroupItem key={mode} value={mode} data-air-wall={mode}>
                                    <span
                                        aria-hidden="true"
                                        className="size-2.5 shrink-0 rounded-full"
                                        style={{background: '#' + roomAirWallColors[mode].toString(16).padStart(6, '0')}}
                                    />
                                    {t('roomEditorPage.airWall.' + mode)}
                                </ToggleGroupItem>
                            ))}
                        </ToggleGroup>
                    </PropertyRow>
                ) : (
                    <PropertyRow label={t('roomEditorPage.piece.component')} width="wide">
                        <span className="flex min-w-0 items-center gap-2">
                            <PropertyText>{entry ? roomComponentName(entry, undefined, naming.name) : piece.component}</PropertyText>
                            <Button variant="outline" size="xs" data-blank-piece-replace="" onClick={onReplace}>
                                <Replace />
                                {t('roomEditorPage.selection.replace')}
                            </Button>
                        </span>
                    </PropertyRow>
                )}
                {host && (
                    <PropertyRow label={t('roomEditorPage.attachedTo')} width="wide" data-blank-piece-host={host.id}>
                        <span className="flex min-w-0 items-center gap-2">
                            <Button variant="ghost" size="xs" className="min-w-0 truncate" onClick={() => context.select(host.id)}>
                                {hostEntry ? roomComponentName(hostEntry, undefined, naming.name) : (host.component ?? host.id)}
                            </Button>
                            <Button variant="outline" size="xs" data-blank-piece-detach="" onClick={() => command('room.attachPart', {parts: [id]})}>
                                <Unlink2 />
                                <span className="sr-only">{t('roomEditorPage.selection.detach')}</span>
                            </Button>
                        </span>
                    </PropertyRow>
                )}
            </PanelSection>
            <PanelSection
                title={mapGroupProps('roomEditorPage.localTransform').title}
                {...editorField('transform')}
                actions={
                    entry?.front && (
                        <Button variant="outline" size="xs" data-blank-piece-flip="" onClick={() => command('room.flipPiece', {piece: id})}>
                            <FlipHorizontal2 />
                            {t('roomEditorPage.piece.flip')}
                        </Button>
                    )
                }
            >
                <PropertyRow width="wide" label={t('roomEditorPage.positionMetres')} data-room-transform="position">
                    <XYZField
                        inline
                        value={vector(piece.position)}
                        step={0.5}
                        format={roomPoseFormat}
                        deferred
                        onCommit={seal}
                        onValueChange={next => set('position', next)}
                    />
                </PropertyRow>
                <PropertyRow width="wide" label={t('roomEditorPage.rotationDegrees')} data-room-transform="rotation">
                    <XYZField
                        inline
                        value={vector(piece.rotation)}
                        step={15}
                        format={roomPoseFormat}
                        deferred
                        onCommit={seal}
                        onValueChange={next => set('rotation', next)}
                    />
                </PropertyRow>
                <PropertyRow width="wide" label={t('roomEditorPage.scale')} data-room-transform="scale">
                    <XYZField
                        inline
                        value={vector(piece.scale)}
                        step={0.1}
                        format={roomPoseFormat}
                        deferred
                        onCommit={seal}
                        onValueChange={next => set('scale', next)}
                    />
                </PropertyRow>
                {box && (
                    <PropertyRow width="wide" label={t('roomEditorPage.piece.extent')} help={t('roomEditorPage.piece.extentInfo')} data-blank-piece-extent="">
                        <PropertyText mono>
                            {(['X', 'Y', 'Z'] as const).map((axis, index) => (
                                <span key={axis} className="block">
                                    {`${axis} ${formatNumber(box.min[index]!, extentFormat)} … ${formatNumber(box.max[index]!, extentFormat)}`}
                                </span>
                            ))}
                        </PropertyText>
                    </PropertyRow>
                )}
            </PanelSection>
            {!airWall && (
                <RoomSurfaceSection
                    look={piece.appearance}
                    support="not-in-game"
                    field={'piece:' + id}
                    onSeal={seal}
                    onChange={(appearance, merge) => command('room.setLook', {object: id, look: appearance}, merge)}
                />
            )}
        </PanelBody>
    );
}

// ---- 一个门洞（对外出口、区内门、声音边界） ----

/** 门洞离地的高度：一个输入框，下面写这里的地面在哪、门洞高出或低于地面多少；偏离地面时给一个「贴地」把门洞放回地面。 */
function ExitHeight({exit, ground, onMove}: {exit: BlankRoomExit; ground: number | null; onMove: (y: number) => unknown}) {
    const y = exit.position[1],
        gap = ground === null ? 0 : y - ground,
        off = ground !== null && Math.abs(gap) > doorwayGroundTolerance;
    const metres = (value: number) => Number(value.toFixed(2));
    return (
        <PropertyRow width="wide" label={t('roomEditorPage.exitHeight')} help={t('roomEditorPage.exitHeight.help')} data-exit-height="">
            <div className="grid min-w-0 gap-1">
                <NumberField
                    inline
                    aria-label={t('roomEditorPage.exitHeight')}
                    value={y}
                    step={0.1}
                    unit="m"
                    onValueChange={value => {
                        if (value !== null) onMove(value);
                    }}
                />
                {ground !== null && (
                    <span className="flex min-w-0 flex-wrap items-center gap-2 text-ui-sm text-fg-3" data-exit-ground="">
                        {t(off ? (gap > 0 ? 'roomEditorPage.exitHeight.above' : 'roomEditorPage.exitHeight.below') : 'roomEditorPage.exitHeight.onFloor', {
                            ground: metres(ground),
                            gap: metres(Math.abs(gap))
                        })}
                        {off && (
                            <Button size="sm" variant="secondary" data-exit-snap="" onClick={() => onMove(ground)}>
                                {t('roomEditorPage.exitHeight.snap')}
                            </Button>
                        )}
                    </span>
                )}
            </div>
        </PropertyRow>
    );
}

export function OpeningSettings({context, id}: {context: EditorContext<RoomDocument>; id: string}) {
    const {design, refusal, command} = useBlankRoomEditing(context);
    const problems = React.useMemo(() => blankRoomDoorProblems(design).filter(problem => problem.location.id === id), [design, id]);
    const exit = design.exits.find(row => row.id === id);
    // 入口／出口是这扇门洞的标记；它在地图里能怎么接，读与地图工坊同一条规则（doorwayUse）。
    const doorMark = design.entrance === id ? 'entrance' : design.exitMarks?.includes(id) ? 'exit' : 'none',
        use = doorwayUse(design, id);
    const doorUseKey =
        doorMark === 'entrance'
            ? 'entrance'
            : doorMark === 'exit'
              ? 'exit'
              : use.enter
                ? use.leadOn
                    ? 'any'
                    : 'enterOnly'
                : use.leadOn
                  ? 'exitOnly'
                  : 'loopOnly';
    const doorIndex = (design.interiorDoors ?? []).findIndex(row => row.id === id),
        door = design.interiorDoors?.[doorIndex];
    const remove = () => {
        if (command('room.removePart', {parts: [id]})?.ok) context.select(null);
    };
    const gap = React.useMemo(() => blankRoomDoorWarnings(design).find(row => row.id === id), [design, id]);
    // 门洞和房间门都是一个自由的摆放：位置和三个角度，和零件一样走 room.movePart。
    const pose: {position: [number, number, number]; rotation: [number, number, number]} | undefined = exit
        ? {position: exit.position, rotation: [exit.pitch ?? 0, exit.yaw, exit.roll ?? 0]}
        : door;
    const movePose = (field: 'position' | 'rotation', values: readonly number[]) =>
        command('room.movePart', {part: id, [field]: [...values]}, 'opening:' + id + ':' + field);
    const setSize = (size: BlankRoomDoorSize) => (next: BlankRoomDesign) => {
        const row = next.exits.find(item => item.id === id) ?? next.interiorDoors?.find(item => item.id === id);
        if (row) row.size = size;
    };
    // 只亮这个门洞放得下的尺寸：换成另一种尺寸后门洞会出问题（或整笔被拒）的那一档不可选。
    const sizeFits = (size: BlankRoomDoorSize) => {
        const current = exit?.size ?? door?.size;
        if (size === current) return true;
        if (refusal(setSize(size))) return false;
        const next = structuredClone(design);
        setSize(size)(next);
        return !blankRoomDoorProblems(next).some(problem => problem.location.id === id);
    };
    const size = exit?.size ?? door?.size;
    return (
        <PanelBody data-blank-opening={id} {...editorField('opening')}>
            {problems.map(problem => (
                <PanelWarning key={problem.reason}>{blankRoomDoorProblemMessage(problem)}</PanelWarning>
            ))}
            {gap && <PanelWarning>{t('roomEditorPage.blankOpenDoorLine', {number: gap.number, metres: gap.metres})}</PanelWarning>}
            {size && (
                <PanelSection title={t(door ? 'roomEditorPage.interiorDoor.size' : 'roomEditorPage.blankDoorSize')}>
                    <ToggleGroup
                        size="sm"
                        variant="segmented"
                        value={[size]}
                        aria-label={t('roomEditorPage.blankDoorSize')}
                        data-blank-door-size=""
                        onValueChange={next => {
                            const value = next[0] as BlankRoomDoorSize | undefined;
                            if (value && value !== size) command('room.setDoor', {door: id, size: value});
                        }}
                    >
                        {blankRoomDoorSizes.map(value => (
                            <ToggleGroupItem key={value} value={value} disabled={!sizeFits(value)} data-door-size={value}>
                                {t('roomEditorPage.blankDoorSize.' + value)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </PanelSection>
            )}
            {door && (
                <PanelSection>
                    <PropertyRow label={t('roomEditorPage.interiorDoorKind')} help={t('roomEditorPage.interiorDoorKind.help')} data-blank-door-kind="">
                        <SelectField
                            inline
                            label={t('roomEditorPage.interiorDoorKind')}
                            value={door.kind ?? 'random'}
                            items={(['random', ...blankRoomInteriorDoorKinds] as const).map(value => ({
                                value,
                                label: t('roomEditorPage.interiorDoorKind.' + value)
                            }))}
                            onValueChange={value => {
                                if (value !== (door.kind ?? 'random')) command('room.setDoor', {door: id, kind: value});
                            }}
                        />
                    </PropertyRow>
                </PanelSection>
            )}
            {pose && (
                <PanelSection title={mapGroupProps('roomEditorPage.localTransform').title} {...editorField('transform')}>
                    <PropertyRow
                        width="wide"
                        label={t('roomEditorPage.positionMetres')}
                        help={exit ? undefined : t('roomEditorPage.interiorDoor.poseHelp')}
                        data-room-transform="position"
                    >
                        <XYZField inline value={pose.position} step={0.5} onValueChange={next => movePose('position', next)} />
                    </PropertyRow>
                    <PropertyRow width="wide" label={t('roomEditorPage.rotationDegrees')} data-room-transform="rotation">
                        <XYZField inline value={pose.rotation} step={15} onValueChange={next => movePose('rotation', next)} />
                    </PropertyRow>
                </PanelSection>
            )}
            {exit && (
                <PanelSection>
                    <PropertyRow width="wide" label={t('roomEditorPage.exitEntrance')} help={t('roomEditorPage.exitEntrance.help')}>
                        <div className="grid gap-1">
                            <ToggleGroup
                                size="sm"
                                variant="segmented"
                                value={[doorMark]}
                                aria-label={t('roomEditorPage.exitEntrance')}
                                data-blank-door-entrance=""
                                onValueChange={next => {
                                    const value = next[0];
                                    if (!value || value === doorMark) return;
                                    if (value === 'entrance') command('room.setEntrance', {door: id});
                                    else if (value === 'exit') command('room.setExit', {door: id, exit: true});
                                    else if (doorMark === 'entrance') command('room.setEntrance', {});
                                    else command('room.setExit', {door: id, exit: false});
                                }}
                            >
                                <ToggleGroupItem value="none" data-door-entrance="none">
                                    {t('roomEditorPage.exitEntrance.none')}
                                </ToggleGroupItem>
                                <ToggleGroupItem value="entrance" data-door-entrance="entrance">
                                    {t('roomEditorPage.exitEntrance.entrance')}
                                </ToggleGroupItem>
                                <ToggleGroupItem value="exit" data-door-entrance="exit">
                                    {t('roomEditorPage.exitEntrance.exit')}
                                </ToggleGroupItem>
                            </ToggleGroup>
                            <p className="m-0 text-ui-sm text-fg-2" data-door-use="">
                                {t('roomEditorPage.exitEntrance.use.' + doorUseKey)}
                            </p>
                        </div>
                    </PropertyRow>
                    <ExitHeight exit={exit} ground={doorwayGround(design, exit)} onMove={y => movePose('position', [exit.position[0], y, exit.position[2]])} />
                    <PropertyRow label={t('roomEditorPage.exitSeal')}>
                        <SelectField
                            inline
                            label={t('roomEditorPage.exitSeal')}
                            value={exit.seal ?? 'auto'}
                            items={sealItems()}
                            onValueChange={value => command('room.setDoor', {door: id, seal: value})}
                        />
                    </PropertyRow>
                    <PropertyRow label={t('roomEditorPage.exitSubComplex')} help={t('roomEditorPage.exitSubComplex.help')} data-blank-exit-subcomplex="">
                        <SelectField
                            inline
                            label={t('roomEditorPage.exitSubComplex')}
                            value={exit.subComplex === undefined ? 'auto' : String(exit.subComplex)}
                            items={subComplexItems()}
                            onValueChange={value => command('room.setDoor', {door: id, subComplex: value === 'auto' ? 'auto' : Number(value)})}
                        />
                    </PropertyRow>
                </PanelSection>
            )}
            <PanelSection>
                <Button variant="destructive-ghost" size="sm" className="w-fit" data-blank-remove-opening="" onClick={remove}>
                    <Trash2 />
                    {t(door ? 'roomEditorPage.interiorDoor.remove' : 'roomEditorPage.opening.remove')}
                </Button>
            </PanelSection>
        </PanelBody>
    );
}

// ---- 工具（添加对话框的「工具」页） ----

function ToolCard({
    icon,
    title,
    help,
    reason,
    run,
    children,
    tool
}: {
    icon: React.ReactNode;
    title: string;
    help: string;
    reason: string | undefined;
    run: () => void;
    children: React.ReactNode;
    tool: string;
}) {
    return (
        <section className="grid content-start gap-1 rounded-control border border-line bg-raised p-3" data-blank-tool={tool}>
            <h3 className="m-0 flex items-center gap-2 text-ui font-semibold text-fg-1 [&>svg]:size-4 [&>svg]:text-hue-room">
                {icon}
                {title}
                <FieldHelp text={help} />
            </h3>
            <div className="grid gap-0.5 py-1">{children}</div>
            <ReasonButton label={t('roomEditorPage.tools.run')} variant="default" reason={reason} onClick={run} data-blank-tool-run={tool} />
        </section>
    );
}

/** 四个一次性工具：铺一段、按间距补灯、沿线补墙、加楼梯。每个都只往零件表里写普通零件，写完关掉对话框。 */
export function BlankRoomTools({context, onDone, tool}: {context: EditorContext<RoomDocument>; onDone: () => void; tool?: BlankRoomTool}) {
    const {command} = useBlankRoomEditing(context);
    const [segment, setSegment] = React.useState({width: 32, length: 32, height: 12, side: 'north' as BlankRoomSide, size: '8x4' as BlankRoomDoorSize});
    const [spacing, setSpacing] = React.useState(defaultBlankRoomLightSpacing);
    const [wall, setWall] = React.useState({axis: 'z' as 'x' | 'z', at: 0, from: -16, to: 16, height: 12});
    const [stairs, setStairs] = React.useState({height: 4, width: 8, x: 0, z: 0, direction: 'north' as BlankRoomSide});
    const run = (id: string, args: Record<string, unknown>) => {
        if (command(id, args)?.ok) onDone();
    };
    return (
        <div className="@container">
            <div className="grid gap-3 @[42rem]:grid-cols-2" data-blank-tools="">
                {(!tool || tool === 'segment') && (
                    <ToolCard
                        tool="segment"
                        icon={<Square />}
                        title={t('roomEditorPage.tools.segment')}
                        help={t('roomEditorPage.tools.segmentHelp')}
                        reason={blankRoomToolReason('segment')}
                        run={() => run('room.laySegment', {...segment, lightSpacing: spacing})}
                    >
                        <PropertyRow label={t('roomEditorPage.blankWidth')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankWidth')}
                                value={segment.width}
                                min={blankRoomFloorTile}
                                step={blankRoomFloorTile}
                                onValueChange={value => {
                                    if (value !== null) setSegment({...segment, width: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.blankLength')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankLength')}
                                value={segment.length}
                                min={blankRoomFloorTile}
                                step={blankRoomFloorTile}
                                onValueChange={value => {
                                    if (value !== null) setSegment({...segment, length: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.blankHeight')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankHeight')}
                                value={segment.height}
                                min={blankRoomWallCourse}
                                step={blankRoomWallCourse}
                                onValueChange={value => {
                                    if (value !== null) setSegment({...segment, height: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.tools.doorSide')}>
                            <SelectField
                                inline
                                label={t('roomEditorPage.tools.doorSide')}
                                value={segment.side}
                                items={sideItems()}
                                onValueChange={value => setSegment({...segment, side: value as BlankRoomSide})}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.blankDoorSize')}>
                            <SelectField
                                inline
                                label={t('roomEditorPage.blankDoorSize')}
                                value={segment.size}
                                items={sizeItems()}
                                onValueChange={value => setSegment({...segment, size: value as BlankRoomDoorSize})}
                            />
                        </PropertyRow>
                    </ToolCard>
                )}
                {(!tool || tool === 'lights') && (
                    <ToolCard
                        tool="lights"
                        icon={<Lamp />}
                        title={t('roomEditorPage.tools.lights')}
                        help={t('roomEditorPage.tools.lightsHelp')}
                        reason={blankRoomToolReason('lights')}
                        run={() => run('room.addLights', {spacing})}
                    >
                        <PropertyRow label={t('roomEditorPage.blankLightSpacing')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankLightSpacing')}
                                value={spacing}
                                min={1}
                                step={1}
                                onValueChange={value => {
                                    if (value !== null) setSpacing(value);
                                }}
                            />
                        </PropertyRow>
                    </ToolCard>
                )}
                {(!tool || tool === 'wall') && (
                    <ToolCard
                        tool="wall"
                        icon={<BrickWall />}
                        title={t('roomEditorPage.tools.wall')}
                        help={t('roomEditorPage.tools.wallHelp')}
                        reason={blankRoomToolReason('wall')}
                        run={() => run('room.addWall', wall)}
                    >
                        <PropertyRow label={t('roomEditorPage.blankInteriorDirection')}>
                            <SelectField
                                inline
                                label={t('roomEditorPage.blankInteriorDirection')}
                                value={wall.axis}
                                items={[
                                    {value: 'z', label: t('roomEditorPage.blankInteriorAcross')},
                                    {value: 'x', label: t('roomEditorPage.blankInteriorAlong')}
                                ]}
                                onValueChange={value => setWall({...wall, axis: value as 'x' | 'z'})}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.blankInteriorWallAt')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankInteriorWallAt')}
                                value={wall.at}
                                step={4}
                                onValueChange={value => {
                                    if (value !== null) setWall({...wall, at: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.tools.wallFrom')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.tools.wallFrom')}
                                value={wall.from}
                                step={4}
                                onValueChange={value => {
                                    if (value !== null) setWall({...wall, from: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.tools.wallTo')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.tools.wallTo')}
                                value={wall.to}
                                step={4}
                                onValueChange={value => {
                                    if (value !== null) setWall({...wall, to: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.blankHeight')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankHeight')}
                                value={wall.height}
                                min={blankRoomWallCourse}
                                step={blankRoomWallCourse}
                                onValueChange={value => {
                                    if (value !== null) setWall({...wall, height: value});
                                }}
                            />
                        </PropertyRow>
                    </ToolCard>
                )}
                {(!tool || tool === 'stairs') && (
                    <ToolCard
                        tool="stairs"
                        icon={<Footprints />}
                        title={t('roomEditorPage.tools.stairs')}
                        help={t('roomEditorPage.tools.stairsHelp')}
                        reason={blankRoomToolReason('stairs')}
                        run={() => run('room.addStairs', stairs)}
                    >
                        <PropertyRow label={t('roomEditorPage.blankStairRise')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankStairRise')}
                                value={stairs.height}
                                min={1}
                                step={0.25}
                                onValueChange={value => {
                                    if (value !== null) setStairs({...stairs, height: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.blankStairWidth')}>
                            <NumberField
                                inline
                                aria-label={t('roomEditorPage.blankStairWidth')}
                                value={stairs.width}
                                min={1}
                                step={1}
                                onValueChange={value => {
                                    if (value !== null) setStairs({...stairs, width: value});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('roomEditorPage.blankStairDirection')}>
                            <SelectField
                                inline
                                label={t('roomEditorPage.blankStairDirection')}
                                value={stairs.direction}
                                items={sideItems()}
                                onValueChange={value => setStairs({...stairs, direction: value as BlankRoomSide})}
                            />
                        </PropertyRow>
                        {(['x', 'z'] as const).map(axis => (
                            <PropertyRow key={axis} label={t('roomEditorPage.blankStairPosition.' + axis)}>
                                <NumberField
                                    inline
                                    aria-label={t('roomEditorPage.blankStairPosition.' + axis)}
                                    value={stairs[axis]}
                                    step={1}
                                    onValueChange={value => {
                                        if (value !== null) setStairs({...stairs, [axis]: value});
                                    }}
                                />
                            </PropertyRow>
                        ))}
                    </ToolCard>
                )}
            </div>
        </div>
    );
}
