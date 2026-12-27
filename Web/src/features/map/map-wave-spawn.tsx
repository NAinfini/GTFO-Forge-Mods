/** 出怪位置选择器：刷波的那一行和波次清单里的那一条共用。宿主统一用 `level/map-wave-list.tsx` 的 `HostWaveList` 挑波次。 */
import {useMemo, useState, type ReactNode} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {zoneTitle} from '../../forge/map/map-zone-alias.ts';
import {placementRoomFacts} from '../../forge/map/map-validation-placement.ts';
import {placementRoomLocatable} from '../../forge/map/map-room-locators.ts';
import type {MapProject, MapWaveSpawn, NativeRoomTemplate} from '../../forge/map/map-types.ts';
import type {NativeGameData} from '../../forge/map/map-native-types.ts';
import {authoredSpawnPointNames, authoredWaveAreas, vanillaWaveSpawnNames, validNamedWaveSpawn} from '../../forge/map/map-wave-spawn.ts';
import {ChoiceField, TextField, type Choice} from './inspector/map-fields.tsx';
import {RoomLocalPointPicker, type LoadPointRoom} from './export/map-room-point-picker.tsx';
import type {MapRoomPoint} from '../../forge/map/map-room-point.ts';

import {roomChoiceOptions} from '../../forge/map/map-room-title.ts';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.waveSpawn.' + key, params as never);

/** 出怪位置本身：原版默认 / 指定区域 / 区域里的区块 / 命名生成点 / 指定点。`children` 是只在原版默认时
 *  才有意义的那几项（反应堆的原版刷点、门警报的出怪类型），放在区域选择下面。 */
export function WaveSpawnPicker({
    project,
    templates,
    data,
    spawn: currentSpawn,
    onChange,
    loadRoom,
    children
}: {
    project: MapProject;
    templates: readonly NativeRoomTemplate[];
    data: NativeGameData;
    spawn: MapWaveSpawn;
    onChange: (spawn: MapWaveSpawn) => boolean | void;
    loadRoom: LoadPointRoom;
    children?: ReactNode;
}) {
    const [choosingNamed, setChoosingNamed] = useState(false);
    const [pointRequest, setPointRequest] = useState<{roomId: string} | null>(null);
    const spawn: MapWaveSpawn = choosingNamed && currentSpawn.kind !== 'named' ? {kind: 'named', name: ''} : currentSpawn;
    const commit = (next: MapWaveSpawn) => {
        onChange(next);
        setChoosingNamed(false);
    };
    const zones: Choice[] = project.zones.map(zone => [zone.id, zoneTitle(project, zone.id)]);
    const locatable = new Set(
        placementRoomFacts(project)
            .filter(placementRoomLocatable)
            .map(room => room.id)
    );
    const rooms = roomChoiceOptions(project, templates, zoneId => zoneTitle(project, zoneId));
    const pointRooms = rooms.filter(row => locatable.has(row.value));
    const areaRooms = rooms.filter(room => authoredWaveAreas(project, room.value).length > 0);
    const names = useMemo(() => vanillaWaveSpawnNames(data), [data]);
    const authored = useMemo(() => authoredSpawnPointNames(project), [project.rooms, project.roomLibrary]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <>
            <div className="map-field-pair">
                <ChoiceField
                    label={ts('where')}
                    value={spawn.kind}
                    choices={[
                        ['default', ts('default')],
                        ['zone', ts('zone')],
                        {value: 'area', label: ts('area'), disabled: !areaRooms.length, hint: !areaRooms.length ? ts('areaNeedsRoom') : undefined},
                        ['named', ts('named')],
                        {value: 'point', label: ts('point'), disabled: !pointRooms.length, hint: !pointRooms.length ? ts('pointNeedsRoom') : undefined}
                    ]}
                    onCommit={value => {
                        if (value === 'point') {
                            if (pointRooms.length) {
                                setChoosingNamed(false);
                                setPointRequest({roomId: ''});
                            }
                            return;
                        }
                        if (value === 'area') {
                            const room = areaRooms[0];
                            if (room) commit({kind: 'area', roomId: room.value, areaId: authoredWaveAreas(project, room.value)[0].id});
                            return;
                        }
                        value === 'named'
                            ? setChoosingNamed(true)
                            : commit(value === 'default' ? {kind: 'default'} : {kind: 'zone', zoneId: project.zones[0].id});
                    }}
                />
                {spawn.kind === 'zone' ? (
                    <ChoiceField
                        searchable
                        label={ts('zoneField')}
                        value={spawn.zoneId}
                        choices={zones}
                        popupClassName="map-spawn-select"
                        onCommit={zoneId => commit({kind: 'zone', zoneId})}
                    />
                ) : null}
            </div>
            {children}
            {spawn.kind === 'named' ? (
                <>
                    {authored.length ? (
                        <ChoiceField
                            searchable
                            label={ts('authoredChoices')}
                            value={spawn.name}
                            choices={authored.map(name => [name, name])}
                            onCommit={name => commit({kind: 'named', name})}
                        />
                    ) : null}
                    {names.length ? (
                        <ChoiceField
                            searchable
                            label={ts('namedChoices')}
                            value={spawn.name}
                            choices={names.map(name => [name, name])}
                            onCommit={name => commit({kind: 'named', name})}
                        />
                    ) : null}
                    <TextField
                        label={ts('namedName')}
                        value={spawn.name}
                        maxLength={null}
                        required
                        validate={name => (validNamedWaveSpawn({kind: 'named', name}) ? null : ts('namedRequired'))}
                        onCommit={name => commit({kind: 'named', name})}
                    />
                    <p className="map-help">{ts('namedHelp')}</p>
                </>
            ) : null}
            {spawn.kind === 'area' ? (
                <div className="map-field-pair">
                    <ChoiceField
                        searchable
                        label={ts('room')}
                        value={spawn.roomId}
                        choices={areaRooms}
                        popupClassName="map-spawn-select"
                        onCommit={roomId => {
                            const area = authoredWaveAreas(project, roomId)[0];
                            if (area) commit({kind: 'area', roomId, areaId: area.id});
                        }}
                    />
                    <ChoiceField
                        searchable
                        label={ts('section')}
                        value={spawn.areaId}
                        choices={authoredWaveAreas(project, spawn.roomId).map((area, index) => [area.id, area.name || ts('sectionNumber', {n: index + 1})])}
                        onCommit={areaId => commit({kind: 'area', roomId: spawn.roomId, areaId})}
                    />
                </div>
            ) : null}
            {spawn.kind === 'point' ? (
                <>
                    <ChoiceField
                        searchable
                        label={ts('room')}
                        value={spawn.roomId}
                        choices={pointRooms}
                        popupClassName="map-spawn-select"
                        onCommit={roomId => setPointRequest({roomId})}
                    />
                    <p className="map-help">{ts('pointHelp')}</p>
                </>
            ) : null}
            {spawn.kind !== 'default' && spawn.kind !== 'named' ? <p className="map-help">{ts('unverified')}</p> : null}
            {pointRequest ? (
                <WaveSpawnPointDialog
                    key={pointRequest.roomId}
                    project={project}
                    rooms={pointRooms}
                    initialRoomId={pointRequest.roomId}
                    loadRoom={loadRoom}
                    close={() => setPointRequest(null)}
                    save={next => {
                        if (onChange(next) !== false) {
                            setChoosingNamed(false);
                            setPointRequest(null);
                        }
                    }}
                />
            ) : null}
        </>
    );
}

function WaveSpawnPointDialog({
    project,
    rooms,
    initialRoomId,
    loadRoom,
    close,
    save
}: {
    project: MapProject;
    rooms: {value: string; label: string}[];
    initialRoomId: string;
    loadRoom: LoadPointRoom;
    close: () => void;
    save: (spawn: Extract<MapWaveSpawn, {kind: 'point'}>) => void;
}) {
    const [roomId, setRoomId] = useState(initialRoomId),
        [point, setPoint] = useState<MapRoomPoint | null>(null);
    const room = rooms.some(row => row.value === roomId) ? project.rooms.find(row => row.id === roomId) : undefined;
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            size="lg"
            title={ts('point')}
            help={ts('pointHelp')}
            primary={{
                label: t('mapWaves.list.saveSpawnPoint'),
                disabled: !room || !point,
                onClick: () => {
                    if (room && point) save({kind: 'point', roomId: room.id, position: [point.position[0], point.position[1], point.position[2]]});
                },
                data: {'data-wave-point-confirm': ''}
            }}
        >
            <ChoiceField
                searchable
                label={ts('room')}
                value={roomId}
                choices={rooms}
                popupClassName="map-spawn-select"
                onCommit={id => {
                    setRoomId(id);
                    setPoint(null);
                }}
            />
            {room ? <RoomLocalPointPicker project={project} room={room} point={point} onChange={setPoint} loadRoom={loadRoom} placement /> : null}
        </DialogShell>
    );
}
