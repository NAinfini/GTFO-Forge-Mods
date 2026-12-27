import {useEffect, useState, useSyncExternalStore} from 'react';
import {placementGroundRevision, subscribePlacementGround} from '../../../forge/map/map-placement-ground.ts';
import {dimensionSiteFloorRevision, loadDimensionSiteFloors, subscribeDimensionSiteFloor} from '../../../forge/map/map-dimension-site-floor.ts';
import {errorMessage} from '../../../forge/json.ts';
import {settled} from '../../../forge/storage/transaction-settle.ts';
import {openAdd} from '../place/map-add-context.ts';
import {MapPin, Plus} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {MapFieldHeading} from '../map-info.tsx';
import {TextField, ChoiceField, VectorField, NumberInput} from './map-fields.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {PointNumberDraft, PointPositionDraft, readPointNumberDraft, readPointPositionDraft} from './map-special-point-draft.tsx';
import type {MapState} from '../state/map-state.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {pickPointIn3d} from '../place/map-point-placement.tsx';
import {roomPlacementGround} from '../place/map-ground-picker.tsx';
import type {MapRoom, MapDimensionLanding} from '../../../forge/map/map-types.ts';
import {
    addDimensionLanding,
    dimensionLandingRows,
    dimensionLandingSlots,
    landingDimensionId,
    mainLandingDimension,
    landingFloor,
    landingRoomAccepts,
    landingTitle,
    moveDimensionLanding
} from '../../../forge/map/map-dimension-landings.ts';

const tx = (key: string, params?: Record<string, unknown>) => t('mapFlow.landings.' + key, params as never);
/** 主维度的落点组是开局每人落点：说法不同的几句换成开局的说法，其余与维度落点共用。 */
const copy = (dimension: string, key: string, dimensionKey: string, params?: Record<string, unknown>) =>
    t(dimension === mainLandingDimension ? 'mapFlow.startLandings.' + key : dimensionKey, params as never);

/** The room owns its points; each player slot is unique across the whole dimension. The main dimension's group is
 *  the per-player start landing, listed whole in the landing position section, so a room shows no copy of it. */
export function DimensionLandingsPanel({store, room, dimensionId}: {store: MapState; room?: MapRoom; dimensionId?: string}) {
    const project = store.doc.project,
        dimension = dimensionId ?? (project && room ? landingDimensionId(project, room.id) : null);
    if (!project || dimension === null || (room && dimension === mainLandingDimension)) return null;
    const rows = dimensionLandingRows(project, dimension),
        free = Array.from({length: dimensionLandingSlots}, (_, slot) => slot).filter(slot => !rows.some(row => row.landing.slot === slot));
    const rooms = project.rooms.filter(candidate => landingDimensionId(project, candidate.id) === dimension),
        shown = room ? rows.filter(row => row.room.id === room.id) : rows,
        title = copy(dimension, 'title', 'mapInspector.landings.title');
    return (
        <section className="grid min-w-0 gap-1 pt-2" data-dimension-landings={room?.id ?? dimension} aria-label={title}>
            <div className="flex items-center justify-between gap-2">
                <MapFieldHeading title={title} help={dimension === mainLandingDimension ? copy(dimension, 'help', '') : undefined} />
                {!room ? (
                    <IconButton
                        size="icon-sm"
                        label={
                            !rooms.length
                                ? copy(dimension, 'noRoom', 'mapFlow.landings.noRoom')
                                : !free.length
                                  ? copy(dimension, 'full', 'mapInspector.landings.full', {max: dimensionLandingSlots})
                                  : t('mapInspector.landings.add')
                        }
                        icon={<Plus />}
                        disabled={!rooms.length || !free.length}
                        onClick={() => openAdd(store, {specialPoint: {kind: 'dimension-landing', dimensionId: dimension}})}
                    />
                ) : null}
            </div>
            {!room ? (
                <p className="m-0 text-ui-sm text-fg-3">
                    {copy(dimension, 'progress', 'mapFlow.landings.progress', {count: rows.length, max: dimensionLandingSlots})}
                </p>
            ) : null}
            {shown
                .slice()
                .sort((a, b) => a.landing.slot - b.landing.slot)
                .map(({room: owner, landing}) => (
                    <ListRow
                        key={landing.id}
                        title={landingTitle(landing)}
                        icon={<MapPin />}
                        secondary={t('mapInspector.landings.player', {n: landing.slot + 1}) + ' · ' + roomTitle(project, owner, store.doc.nativeTemplates)}
                        onClick={() => void store.setSelection({type: 'dimension-landing', id: landing.id, roomId: owner.id})}
                    />
                ))}
            {room ? (
                <Button size="sm" variant="link" onClick={() => void store.openLibrary('outline')}>
                    {tx('manage')}
                </Button>
            ) : null}
        </section>
    );
}

export function LandingCreateDialog({store, dimensionId, close}: {store: MapState; dimensionId: string; close: () => void}) {
    const rows = dimensionLandingRows(store.doc.project!, dimensionId),
        free = Array.from({length: dimensionLandingSlots}, (_, slot) => slot).filter(slot => !rows.some(row => row.landing.slot === slot));
    const project = store.doc.project!,
        rooms = project.rooms.filter(room => landingDimensionId(project, room.id) === dimensionId);
    const [roomId, setRoomId] = useState(''),
        [slot, setSlot] = useState(String(free[0] ?? 0)),
        [name, setName] = useState(''),
        [position, setPosition] = useState(['', '', '']),
        [yaw, setYaw] = useState('0');
    // 坐标空着就到 3D 里点地面；填了坐标就照填的位置建。
    const point = readPointPositionDraft(position),
        typed = position.some(axis => axis.trim()),
        facing = readPointNumberDraft(yaw),
        ready = typed ? !!point && facing !== null && !!roomId && landingRoomAccepts(project, roomId, Number(slot)) : facing !== null && free.length > 0;
    const write = (target: string, at: [number, number, number]) => {
        const select = {type: 'dimension-landing' as const, id: '', roomId: target};
        return store.change(
            next => {
                select.id = addDimensionLanding(next, target, Number(slot));
                const landing = next.rooms.find(room => room.id === target)!.dimensionLandings!.find(row => row.id === select.id)!;
                landing.position = at;
                landing.yaw = facing ?? 0;
                if (name.trim()) landing.name = name.trim();
            },
            {select}
        );
    };
    const create = () => {
        if (!ready) return;
        if (point) {
            if (write(roomId, point)) close();
            return;
        }
        close();
        pickPointIn3d(
            store,
            t('mapInspector.landings.add'),
            (target, at) => {
                const current = store.doc.project;
                if (!current || landingDimensionId(current, target) !== dimensionId || !landingRoomAccepts(current, target, Number(slot))) {
                    notify(copy(dimensionId, 'pickRoomRefused', 'mapFlow.landings.pickRoomRefused'), {id: 'map-drop-floor'});
                    return false;
                }
                return write(target, at);
            },
            roomId || rooms[0]?.id
        );
    };
    return (
        <DialogShell
            size="md"
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            title={t('mapInspector.landings.add')}
            help={tx('createHelp')}
            primary={{label: typed ? t('mapInspector.landings.add') : t('mapPlacement.pickIn3d'), onClick: create, disabled: !ready}}
        >
            <ChoiceField
                label={tx('room')}
                value={roomId}
                choices={rooms.map(room => [room.id, roomTitle(project, room, store.doc.nativeTemplates)])}
                onCommit={setRoomId}
            />
            <ChoiceField
                label={t('mapInspector.landings.slot')}
                value={slot}
                choices={free.map(value => [String(value), t('mapInspector.landings.player', {n: value + 1})])}
                onCommit={setSlot}
            />
            <TextField label={t('mapInspector.landings.name')} value={name} onCommit={setName} />
            <PointPositionDraft value={position} onChange={setPosition} />
            <PointNumberDraft label={t('mapInspector.landings.yaw')} value={yaw} onChange={setYaw} />
        </DialogShell>
    );
}
/** 落点能不能落脚（`landingFloor`）：不能时说明原因并给一键吸附。打开时按需读这间房的地面和场地可落脚范围，读不出时不判。
 *  检查器和维度向导「落在哪」一步共用。 */
export function LandingFloorNotice({store, room, landing, named}: {store: MapState; room: MapRoom; landing: MapDimensionLanding; named?: boolean}) {
    const roomId = room.id;
    useSyncExternalStore(subscribePlacementGround, placementGroundRevision);
    useSyncExternalStore(subscribeDimensionSiteFloor, dimensionSiteFloorRevision);
    useEffect(() => {
        const owner = store.doc.project?.rooms.find(row => row.id === roomId);
        if (!owner) return;
        loadDimensionSiteFloors([owner], store.doc.nativeTemplates).catch(error => notify(errorMessage(error), {id: 'map-site-floor'}));
        void settled(roomPlacementGround(store, owner)); // 房间地面读不出时这条提示不判，与问题面板同一口径；导出读不出会拒绝
    }, [store, roomId]);
    const floor = landingFloor(room, landing.position, store.doc.nativeTemplates);
    if (!floor || floor.valid) return null;
    const nearest = floor.nearest;
    return (
        <div className="grid gap-1" data-landing-ground={floor.site ? 'site' : 'floor'}>
            <p role="status" className="m-0 text-ui-sm text-warn">
                {named ? <strong className="font-semibold">{landingTitle(landing)} · </strong> : null}
                {tx(floor.site ? 'offSite' : 'offGround')}
            </p>
            {nearest ? (
                <Button
                    size="sm"
                    variant="secondary"
                    className="justify-self-start"
                    data-landing-snap=""
                    onClick={() =>
                        store.editRoom(room.id, next => {
                            const point = next.dimensionLandings?.find(row => row.id === landing.id);
                            if (point) point.position = [...nearest];
                        })
                    }
                >
                    {tx(floor.site ? 'snapSite' : 'snap')}
                </Button>
            ) : null}
        </div>
    );
}
export function DimensionLandingFields({store, room, landing}: {store: MapState; room: MapRoom; landing: MapDimensionLanding}) {
    const project = store.doc.project!;
    const edit = (update: (point: MapDimensionLanding) => void) =>
        store.editRoom(room.id, next => {
            const point = next.dimensionLandings?.find(row => row.id === landing.id);
            if (point) update(point);
        });
    const place = () => {
        void store.setSelection({type: 'dimension-landing', id: landing.id, roomId: room.id}).then(selected => {
            if (selected) store.beginPointPlacement();
        });
    };
    return (
        <div className="grid min-w-0 gap-1 border-b border-line pb-2" data-dimension-landing={landing.id}>
            <TextField
                label={t('mapInspector.landings.name')}
                value={landingTitle(landing)}
                required
                onCommit={name =>
                    edit(point => {
                        point.name = name;
                    })
                }
            />
            <ChoiceField
                label={t('mapInspector.landings.slot')}
                value={String(landing.slot)}
                choices={Array.from({length: dimensionLandingSlots}, (_, slot) => ({
                    value: String(slot),
                    label: t('mapInspector.landings.player', {n: slot + 1}),
                    disabled: !landingRoomAccepts(project, room.id, slot, landing.id)
                }))}
                onCommit={value =>
                    edit(point => {
                        point.slot = Number(value);
                    })
                }
            />
            <ChoiceField
                label={tx('room')}
                value={room.id}
                choices={project.rooms
                    .filter(candidate => landingDimensionId(project, candidate.id) === landingDimensionId(project, room.id))
                    .map(candidate => [candidate.id, roomTitle(project, candidate, store.doc.nativeTemplates)])}
                onCommit={roomId =>
                    store.change(next => moveDimensionLanding(next, landing.id, roomId, landing.position), {
                        select: {type: 'dimension-landing', id: landing.id, roomId}
                    })
                }
            />
            <VectorField
                label={t('map.position')}
                value={landing.position}
                onCommit={position =>
                    edit(point => {
                        point.position = position as [number, number, number];
                    })
                }
            />
            <NumberInput
                label={t('mapInspector.landings.yaw')}
                value={landing.yaw}
                onCommit={value =>
                    edit(point => {
                        point.yaw = value;
                    })
                }
            />
            <LandingFloorNotice store={store} room={room} landing={landing} />
            <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="secondary" onClick={place}>
                    {t('mapInspector.pickPosition3d')}
                </Button>
                <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                        void store.setSelection({type: 'dimension-landing', id: landing.id, roomId: room.id}).then(selected => {
                            if (selected) store.deleteSelection();
                        });
                    }}
                >
                    {t('map.delete')}
                </Button>
            </div>
        </div>
    );
}
