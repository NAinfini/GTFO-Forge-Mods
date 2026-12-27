import {useCallback, useEffect, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {XYZField} from '../../../shared/ui/number-field.tsx';
import {finiteSingle} from '../../../forge/map/map-room-point.ts';
import {nativeSingleMax} from '../../../forge/native-single.ts';
import {nativeRoomCenters} from '../../../forge/map/map-room-locators.ts';
import {roomRoot, turnPoint} from '../../../forge/map/map-room-layout.ts';
import type {MapProject, MapRoom} from '../../../forge/map/map-types.ts';
import {RoomLocalPointPicker} from '../export/map-room-point-picker.tsx';
import {useMapEffectHost} from './map-effect-host.tsx';
import {loadRoomSources, type RoomSourceContext} from '../../../forge/room/room-library-sources.ts';
import {openMapRoomLibrary, materializeResolvedRoom} from '../../../forge/map/map-room-library.ts';
import {loadMapPreviewModels} from '../../../shared/render/low-model-catalog.ts';
import type {MapViewModel} from '../../../shared/render/map-view.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {errorMessage} from '../../../forge/json.ts';

/** The point picker and snapping give game coordinates in the room (prefab-root Unity local); the native
 * event stores the resulting level-frame vector itself, never a second position table. */
function eventMapPosition(room: MapRoom, local: readonly number[]): [number, number, number] {
    if (!room.tile) throw Error(t('mapNativeCommandUi.eventPositionRoomRequired'));
    const point = turnPoint([local[0]!, local[1]!, local[2]!], room.tile.rotation);
    const [x, y, z] = roomRoot(room.tile);
    return [x + point[0], y + point[1], z + point[2]];
}

export function EventPositionField({
    project,
    rooms = project.rooms,
    value,
    onChange
}: {
    project: MapProject;
    rooms?: MapRoom[];
    value: [number, number, number];
    onChange: (value: [number, number, number]) => void;
}) {
    const host = useMapEffectHost(),
        [roomId, setRoomId] = useState(''),
        [point, setPoint] = useState<import('../../../forge/map/map-room-point.ts').MapRoomPoint | null>(null);
    const selected = rooms.find(row => row.id === roomId),
        store = host?.store;
    const [sources, setSources] = useState<RoomSourceContext | null>(null);
    const [preview, setPreview] = useState<{room: MapRoom; models: readonly MapViewModel[]; center: [number, number, number]} | null>(null),
        [error, setError] = useState('');
    useEffect(() => {
        if (store) return;
        const controller = new AbortController();
        void loadRoomSources({signal: controller.signal}).then(
            value => {
                if (!controller.signal.aborted) setSources(value);
            },
            error => {
                if (!controller.signal.aborted) setError(errorMessage(error));
            }
        );
        return () => controller.abort();
    }, [store]);
    useEffect(() => {
        setPreview(null);
        if (!selected || (!store && !sources)) return;
        setError('');
        const controller = new AbortController();
        void (async () => {
            let room = selected,
                models: readonly MapViewModel[],
                centers: Map<string, [number, number, number]>;
            if (store) {
                await store.doc.loadItemCatalog();
                room = await store.doc.expandedRoom(room);
                models = store.doc.catalog;
                centers = nativeRoomCenters(store.doc.nativeTemplates);
            } else {
                // Objective dialogs use the same locked room reader as the standalone preview.
                // Read a separate preview copy; neither geometry nor library state is written to the author project.
                models = await loadMapPreviewModels(controller.signal);
                const copy = structuredClone(project);
                copy.rooms = [structuredClone(selected)];
                const opened = await openMapRoomLibrary(copy, sources!);
                room = await materializeResolvedRoom(opened.value.rooms[0]!, opened.resolver);
                centers = nativeRoomCenters(sources!.templates.map(({id, name, kind, sourcePrefab, coverage}) => ({id, name, kind, sourcePrefab, coverage})));
            }
            const center = room.sourcePrefab ? centers.get(room.sourcePrefab) : undefined;
            if (!center) throw Error(t('mapNativeCommandUi.eventPositionRoomRequired'));
            const templates = store?.doc.nativeTemplates ?? sources!.templates.map(({room, ...template}) => template);
            if (!controller.signal.aborted) setPreview({room: {...room, name: roomTitle(project, selected, templates)}, models, center});
        })().catch(error => {
            if (!controller.signal.aborted) setError(errorMessage(error));
        });
        return () => controller.abort();
    }, [selected, store, sources]);
    const templates = store?.doc.nativeTemplates ?? sources?.templates.map(({room, ...template}) => template) ?? [];
    const room = preview?.room,
        center = preview?.center;
    const loadRoom = useCallback(async () => {
        if (!preview) throw Error(t('mapNativeCommandUi.eventPositionRoomRequired'));
        return preview;
    }, [preview]);
    const choose = (position: readonly number[]) => {
        if (!room || !center) return;
        onChange(eventMapPosition(room, position));
    };
    const objects = room
        ? [
              ...(room.fixedItems ?? []).map(row => ({id: row.id, position: row.position})),
              ...room.enemySpawns.map(row => ({id: row.id, position: row.position}))
          ]
        : [];
    return (
        <section className="grid min-w-0 gap-2" data-event-position="">
            <>
                <PropertyRow label={t('mapNativeCommandUi.eventPositionRoom')}>
                    <SelectField
                        inline
                        label={t('mapNativeCommandUi.eventPositionRoom')}
                        value={selected?.id ?? ''}
                        disabled={!store && !sources}
                        onValueChange={id => {
                            setRoomId(id);
                            setPoint(null);
                        }}
                        items={[
                            {value: '', label: t('mapExport.roomChoose')},
                            ...rooms.filter(row => row.tile).map(row => ({value: row.id, label: roomTitle(project, row, templates)}))
                        ]}
                    />
                </PropertyRow>
                {room && center && (
                    <>
                        {!!objects.length && (
                            <PropertyRow label={t('mapNativeCommandUi.eventPositionSnap')}>
                                <SelectField
                                    inline
                                    label={t('mapNativeCommandUi.eventPositionSnap')}
                                    value=""
                                    onValueChange={id => {
                                        const object = objects.find(row => row.id === id);
                                        if (object) {
                                            setPoint({roomId: room.id, position: [object.position[0]!, object.position[1]!, object.position[2]!], yaw: 0});
                                            choose(object.position);
                                        }
                                    }}
                                    items={[
                                        {value: '', label: t('mapNativeCommandUi.eventPositionChooseObject')},
                                        ...objects.map((row, index) => ({value: row.id, label: t('mapNativeCommandUi.eventPositionObject', {n: index + 1})}))
                                    ]}
                                />
                            </PropertyRow>
                        )}
                        <RoomLocalPointPicker
                            project={project}
                            room={room}
                            point={point}
                            loadRoom={loadRoom}
                            placement
                            onChange={point => {
                                setPoint(point);
                                choose(point.position);
                            }}
                        />
                    </>
                )}
                <p className="map-help m-0">{t('mapNativeCommandUi.eventPositionHelp')}</p>
                {selected && !preview && !error && <p role="status">{t('mapInspector.loadingEvents')}</p>}
                {error && <p role="alert">{error}</p>}
            </>
            <PropertyRow label={t('mapNativeCommandUi.eventPosition')} width="wide">
                <XYZField
                    inline
                    value={value}
                    min={-nativeSingleMax}
                    max={nativeSingleMax}
                    step={0.1}
                    onValueChange={next => {
                        if (next.every(finiteSingle)) onChange([next[0]!, next[1]!, next[2]!]);
                    }}
                />
            </PropertyRow>
        </section>
    );
}
