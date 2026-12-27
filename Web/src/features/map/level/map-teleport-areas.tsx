import {useState} from 'react';
import {openAdd} from '../place/map-add-context.ts';
import {Box, Circle, Cylinder, Pill, Plus, Trash2} from 'lucide-react';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {createTeleportArea, type MapTeleportArea} from '../../../forge/map/map-teleport-areas.ts';
import {mapTriggerZoneLimits, mapTriggerZoneShapes, type MapTriggerZoneShape} from '../../../forge/map/map-trigger-zone.ts';
import {placementRoomFacts} from '../../../forge/map/map-validation-placement.ts';
import {placementRoomLocatable} from '../../../forge/map/map-room-locators.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {IconButton} from '../../../shared/ui/button.tsx';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {MapPanelSection as Section} from '../map-info.tsx';
import {MapZoneToolEmpty, MapZoneToolRow} from '../map-zone-tool.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {ChoiceField, NumberInput, TextField, VectorField} from '../inspector/map-fields.tsx';
import type {MapState} from '../state/map-state.ts';
import {deleteTeleportArea, editTeleportArea} from '../state/map-teleport-areas.ts';
import {TeleportAreaScene} from './map-teleport-area-scene.tsx';
import {PointPositionDraft, readPointPositionDraft} from '../inspector/map-special-point-draft.tsx';
import {pickPointIn3d} from '../place/map-point-placement.tsx';
import {notify} from '../../../shared/ui/toast.tsx';

/** 整关 › 传送区域：本关具名的传送范围。行为里的「传送玩家」从这里选范围；导出时每个区域写成一份带名字的资源，
 *  身份是关卡 + 区域 id，版本随名字、体积和房间位姿变。区域只是数据，游戏里不显示。 */

const tx = (key: string, params?: Record<string, unknown>) => t('mapShell.teleportAreas.' + key, params as never);
const shapeIcons: Record<MapTriggerZoneShape, React.ReactNode> = {box: <Box />, sphere: <Circle />, capsule: <Pill />, cylinder: <Cylinder />};
const axes = ['x', 'y', 'z'] as const;

interface TeleportAreaProblem {
    code: string;
    params?: Record<string, string | number>;
    blocking: boolean;
}
/** 编辑器在写入前给出的结论：拦下的只有游戏读不进去的（重名、尺寸不是正数或超出模组可读范围、位置超范围、房间不存在）；
 *  房间在游戏里定位不到只提示，导出时由导出检查拦下。 */
function teleportAreaProblems(
    project: Pick<MapProject, 'rooms' | 'teleportAreas' | 'zones' | 'entryRoomId' | 'native'>,
    area: MapTeleportArea
): TeleportAreaProblem[] {
    const problems: TeleportAreaProblem[] = [],
        name = area.name.trim();
    if (!name) problems.push({code: 'nameMissing', blocking: true});
    else if ((project.teleportAreas ?? []).some(row => row.id !== area.id && row.name.trim() === name))
        problems.push({code: 'nameDuplicate', params: {name}, blocking: true});
    const room = project.rooms.find(row => row.id === area.roomId);
    if (!room) problems.push({code: 'roomMissing', blocking: true});
    else if (!placementRoomLocatable(placementRoomFacts(project as MapProject).find(row => row.id === room.id)))
        problems.push({code: 'roomUnlocatable', blocking: false});
    const {maxSize, maxPosition} = mapTriggerZoneLimits;
    for (const [index, axis] of axes.entries()) {
        const size = area.size[index];
        const used = area.shape === 'box' || index === 0 || (area.shape !== 'sphere' && index === 1);
        // AreaFieldDefinition reads finite positive lengths the game's Single can store.
        // Hidden axes remain authored data; changing shape never overwrites them.
        if (!Number.isFinite(size) || (used && size <= 0)) problems.push({code: 'sizeInvalid', params: {axis: axis.toUpperCase()}, blocking: true});
        else if (Math.abs(size) > maxSize) problems.push({code: 'sizeRange', params: {axis: axis.toUpperCase()}, blocking: true});
        const position = area.position[index];
        if (!Number.isFinite(position) || Math.abs(position) > maxPosition)
            problems.push({code: 'positionRange', params: {axis: axis.toUpperCase(), max: maxPosition}, blocking: true});
        if (!Number.isFinite(area.rotation[index])) problems.push({code: 'rotationInvalid', params: {axis: axis.toUpperCase()}, blocking: true});
    }
    return problems;
}

function sizeText(area: MapTeleportArea): string {
    const metres = (value: number) => String(Number(value.toFixed(2)));
    return area.shape === 'box'
        ? area.size.map(metres).join(' × ') + ' m'
        : area.shape === 'sphere'
          ? tx('sizeSphere', {diameter: metres(area.size[0])})
          : tx('sizeCapsule', {diameter: metres(area.size[0]), height: metres(area.size[1])});
}

export function TeleportAreasSection({store}: {store: MapState}) {
    const project = store.doc.project!,
        areas = project.teleportAreas ?? [];
    const [editing, setEditing] = useState<string | null>(null);
    const locatable = new Set(
        placementRoomFacts(project)
            .filter(placementRoomLocatable)
            .map(room => room.id)
    );
    const remove = (area: MapTeleportArea) => {
        if (editing === area.id) setEditing(null);
        store.undoableDelete(t('map.deletedNamed', {name: area.name}), () =>
            store.change(next => {
                deleteTeleportArea(next, area.id);
            })
        );
    };
    const open = areas.find(row => row.id === editing);
    return (
        <Section
            title={tx('title')}
            help={tx('help')}
            count={areas.length}
            data-level-section="teleport-areas"
            actions={
                <IconButton
                    size="icon-xs"
                    label={locatable.size ? tx('add') : tx('noRoom')}
                    icon={<Plus />}
                    disabled={!locatable.size}
                    data-teleport-area-add=""
                    onClick={() => openAdd(store, {specialPoint: {kind: 'teleport-area'}})}
                />
            }
        >
            <div className="grid min-w-0" data-teleport-area-list="">
                {areas.map(area => (
                    <MapZoneToolRow
                        key={area.id}
                        icon={shapeIcons[area.shape]}
                        title={area.name}
                        attrs={{'data-teleport-area': area.id}}
                        secondary={[
                            project.rooms.some(room => room.id === area.roomId)
                                ? roomTitle(project, project.rooms.find(room => room.id === area.roomId)!, store.doc.nativeTemplates)
                                : tx('roomGone'),
                            sizeText(area)
                        ].join(' · ')}
                        onClick={() => setEditing(area.id)}
                        actions={
                            <IconButton
                                variant="destructive-ghost"
                                size="icon-sm"
                                label={t('map.delete') + ' ' + area.name}
                                icon={<Trash2 />}
                                data-teleport-area-delete={area.id}
                                onClick={() => remove(area)}
                            />
                        }
                    />
                ))}
                {!areas.length && !locatable.size && <MapZoneToolEmpty>{tx('noRoom')}</MapZoneToolEmpty>}
            </div>
            <DialogShell
                open={!!open}
                onOpenChange={next => {
                    if (!next) setEditing(null);
                }}
                size="xl"
                title={open?.name ?? tx('title')}
                help={tx('dialogHelp')}
            >
                {open && <TeleportAreaEditor key={open.id} store={store} area={open} />}
            </DialogShell>
        </Section>
    );
}

export function TeleportAreaCreateSession({store, close}: {store: MapState; close: () => void}) {
    const [id, setId] = useState<string | null>(null),
        area = store.doc.project?.teleportAreas?.find(row => row.id === id);
    if (!id) return <TeleportAreaCreate store={store} close={close} created={setId} />;
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            size="xl"
            title={area?.name ?? tx('title')}
            help={tx('dialogHelp')}
        >
            {area ? <TeleportAreaEditor store={store} area={area} /> : null}
        </DialogShell>
    );
}

function TeleportAreaCreate({store, close, created}: {store: MapState; close: () => void; created: (id: string) => void}) {
    const project = store.doc.project!,
        areas = project.teleportAreas ?? [],
        locatable = new Set(
            placementRoomFacts(project)
                .filter(placementRoomLocatable)
                .map(room => room.id)
        );
    const [roomId, setRoomId] = useState(() => {
        const room = store.currentRoom();
        return room && locatable.has(room.id) ? room.id : '';
    });
    const [name, setName] = useState(() => {
        let index = areas.length + 1;
        while (areas.some(area => area.name.trim() === tx('defaultName', {n: index}))) index++;
        return tx('defaultName', {n: index});
    });
    // 坐标空着就到 3D 里点地面（区域中心放在点到的地面上方半个默认高度）；填了坐标就照填的位置建。
    const [position, setPosition] = useState(['', '', '']),
        point = readPointPositionDraft(position),
        typed = position.some(axis => axis.trim());
    const named = !!name.trim() && !areas.some(area => area.name.trim() === name.trim());
    const ready = named && (typed ? !!point && locatable.has(roomId) : locatable.size > 0);
    const write = (target: string, at: [number, number, number]) => {
        let id = '';
        return store.change(next => {
            id = createTeleportArea(next, {name: name.trim(), roomId: target, position: at}).id;
        })
            ? id
            : null;
    };
    return (
        <DialogShell
            size="md"
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            title={tx('add')}
            help={t('mapFlow.teleport.createHelp')}
            primary={{
                label: typed ? tx('add') : t('mapPlacement.pickIn3d'),
                disabled: !ready,
                onClick: () => {
                    if (!ready) return;
                    if (point) {
                        const id = write(roomId, point);
                        if (id) created(id);
                        return;
                    }
                    close();
                    pickPointIn3d(
                        store,
                        tx('add'),
                        (target, at) => {
                            if (!locatable.has(target)) {
                                notify(t('mapShell.place.roomUnavailable'), {id: 'map-drop-floor'});
                                return false;
                            }
                            return !!write(target, [at[0], at[1] + 1.5, at[2]]);
                        },
                        roomId || undefined
                    );
                }
            }}
        >
            <PropertyRow label={tx('name')}>
                <Input inline value={name} onChange={event => setName(event.currentTarget.value)} />
            </PropertyRow>
            <ChoiceField
                label={tx('room')}
                value={roomId}
                choices={project.rooms.filter(room => locatable.has(room.id)).map(room => [room.id, roomTitle(project, room, store.doc.nativeTemplates)])}
                onCommit={setRoomId}
            />
            <PointPositionDraft value={position} onChange={setPosition} />
        </DialogShell>
    );
}

function TeleportAreaEditor({store, area}: {store: MapState; area: MapTeleportArea}) {
    const project = store.doc.project!;
    // 被拦下的那次改动的结论留在面板上，直到下一次改动；平时显示工程里这一份的状态（例如房间定位不到的提示）。
    const [refused, setRefused] = useState<readonly TeleportAreaProblem[] | null>(null);
    const problems = refused ?? teleportAreaProblems(project, area);
    const locatable = new Set(
        placementRoomFacts(project)
            .filter(placementRoomLocatable)
            .map(room => room.id)
    );
    /** 一次改动：先在这里判定，拦下的不写工程；写入仍过工程校验，被拒时面板保持工程里那一份。 */
    const commit = (next: MapTeleportArea): boolean => {
        const verdict = teleportAreaProblems(store.doc.project!, next);
        if (verdict.some(row => row.blocking)) {
            setRefused(verdict);
            return false;
        }
        setRefused(null);
        return store.change(draft => {
            editTeleportArea(draft, next.id, next);
        });
    };
    const sizeAxes = area.shape === 'sphere' ? [0] : area.shape === 'box' ? [0, 1, 2] : [0, 1];
    const sizeLabel = (index: number) =>
        area.shape === 'box' ? tx('size.' + axes[index]) : index === 0 ? tx('diameter') : tx(area.shape === 'capsule' ? 'height' : 'cylinderHeight');
    return (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]" data-teleport-area-editor={area.id}>
            <TeleportAreaScene store={store} area={area} onChange={commit} />
            <div className="grid min-w-0 content-start gap-0.5">
                <TextField label={tx('name')} value={area.name} maxLength={null} required onCommit={name => commit({...area, name: name.trim()})} />
                <ChoiceField
                    searchable
                    label={tx('room')}
                    help={tx('roomHelp')}
                    value={area.roomId}
                    choices={project.rooms.map(room => ({
                        value: room.id,
                        label: roomTitle(project, room, store.doc.nativeTemplates),
                        disabled: !locatable.has(room.id) && room.id !== area.roomId
                    }))}
                    onCommit={roomId => commit({...area, roomId})}
                />
                <PropertyRow label={tx('shape')} width="wide">
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        className="w-full"
                        aria-label={tx('shape')}
                        value={[area.shape]}
                        onValueChange={next => {
                            const shape = next[0] as MapTriggerZoneShape | undefined;
                            if (shape && shape !== area.shape) commit({...area, shape});
                        }}
                    >
                        {mapTriggerZoneShapes.map(shape => (
                            <ToggleGroupItem key={shape} value={shape} data-teleport-area-shape={shape}>
                                {tx('shapes.' + shape)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </PropertyRow>
                {sizeAxes.map(index => (
                    <NumberInput
                        key={area.shape + index}
                        label={sizeLabel(index)}
                        value={area.size[index]}
                        step={0.1}
                        onCommit={value => {
                            const size = [...area.size] as MapTeleportArea['size'];
                            size[index] = value;
                            return commit({...area, size});
                        }}
                    />
                ))}
                <VectorField
                    label={tx('position')}
                    help={tx('positionHelp')}
                    value={area.position}
                    onCommit={value => commit({...area, position: [value[0], value[1], value[2]]})}
                />
                <VectorField
                    label={tx('rotation')}
                    degrees
                    value={area.rotation}
                    onCommit={value => commit({...area, rotation: [value[0], value[1], value[2]]})}
                />
                <PropertyRow label={tx('landing')} help={tx('landingHelp')} width="wide">
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        className="w-full"
                        aria-label={tx('landing')}
                        value={[area.landing ? 'set' : 'none']}
                        onValueChange={next => {
                            if (next[0] === 'none' && area.landing) {
                                const {landing: _removed, ...rest} = area;
                                commit(rest);
                            } else if (next[0] === 'set' && !area.landing)
                                commit({...area, landing: {position: [area.position[0], area.position[1], area.position[2]], yaw: 0}});
                        }}
                    >
                        <ToggleGroupItem value="none" data-teleport-area-landing="none">
                            {tx('landingNone')}
                        </ToggleGroupItem>
                        <ToggleGroupItem value="set" data-teleport-area-landing="set">
                            {tx('landingSet')}
                        </ToggleGroupItem>
                    </ToggleGroup>
                </PropertyRow>
                {area.landing ? (
                    <>
                        <VectorField
                            label={tx('landingPosition')}
                            value={area.landing.position}
                            onCommit={value => commit({...area, landing: {...area.landing!, position: [value[0], value[1], value[2]]}})}
                        />
                        <NumberInput
                            label={tx('landingFacing')}
                            value={Math.round(area.landing.yaw * 100) / 100}
                            step={5}
                            unit="°"
                            onCommit={value => commit({...area, landing: {...area.landing!, yaw: value}})}
                        />
                    </>
                ) : null}
                {problems.length ? (
                    <div className="grid gap-1 pt-1" data-teleport-area-problems="">
                        {problems.map((problem, index) => (
                            <PanelWarning key={problem.code + index} tone={problem.blocking ? 'danger' : undefined} data-teleport-area-problem={problem.code}>
                                {tx('problem.' + problem.code, problem.params)}
                            </PanelWarning>
                        ))}
                    </div>
                ) : null}
                <p className="m-0 pt-2 text-ui-sm text-fg-3">{tx('usage')}</p>
            </div>
        </div>
    );
}
