import {useEffect, useRef, useState} from 'react';
import type {MapProject, MapRoom} from '../../../forge/map/map-types.ts';
import {finiteSingle, type MapRoomPoint} from '../../../forge/map/map-room-point.ts';
import {nativeSingleMax} from '../../../forge/native-single.ts';
import type {MapView, MapViewModel} from '../../../shared/render/map-view.ts';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {NumberField, XYZField} from '../../../shared/ui/number-field.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {blankRoomInstanceDesign} from '../../../forge/map/map-blank-room-ground.ts';
import {errorMessage} from '../../../forge/json.ts';
import {toViewFrame} from '../../../forge/map/map-view-frame.ts';
import type {RoomPoseVector} from '../../../forge/map/room-pose.ts';

export type LoadPointRoom = (room: MapRoom) => Promise<{room: MapRoom; models: readonly MapViewModel[]; center: RoomPoseVector}>;

/** 起点离房间盒多远（米，游戏坐标：x/z 量到房间中心，y 从地面 0 到房高）；房间尺寸读不出时不算。 */
const FAR_FROM_ROOM = 20;
function distanceOutsideRoom(room: MapRoom, center: RoomPoseVector, position: readonly number[]): number | null {
    const size = room.size;
    if (size.length !== 3 || !size.every(Number.isFinite)) return null;
    const dx = Math.max(0, Math.abs(position[0]! - center[0]) - size[0]! / 2),
        dy = Math.max(0, -position[1]!, position[1]! - size[1]!),
        dz = Math.max(0, Math.abs(position[2]! - center[2]) - size[2]! / 2);
    return Math.hypot(dx, dy, dz);
}

/** Uses the fixed-item viewport's floor picker; points are game coordinates (the scene draws them in the view's frame). */
export function RoomLocalPointPicker({
    project,
    room,
    point,
    onChange,
    loadRoom,
    placement = false
}: {
    project: MapProject;
    room: MapRoom;
    point: MapRoomPoint | null;
    onChange: (point: MapRoomPoint) => void;
    loadRoom: LoadPointRoom;
    placement?: boolean;
}) {
    const host = useRef<HTMLDivElement>(null),
        view = useRef<MapView | null>(null);
    const latest = useRef({point, onChange});
    latest.current = {point, onChange};
    const mark = useRef<((point: MapRoomPoint | null) => void) | null>(null);
    const [status, setStatus] = useState<'loading' | 'ready' | 'failed' | 'invalid'>('loading'),
        [attempt, setAttempt] = useState(0),
        [center, setCenter] = useState<RoomPoseVector | null>(null);
    useEffect(() => {
        let cancelled = false,
            current: MapView | undefined,
            releaseMarker: (() => void) | undefined;
        setStatus('loading');
        void (async () => {
            const [{createMapView}, three, {room: expanded, models, center: roomCenter}] = await Promise.all([
                import('../../../shared/render/map-view.ts'),
                import('three'),
                loadRoom(room)
            ]);
            if (cancelled || !host.current) return;
            setCenter(roomCenter);
            current = createMapView(host.current, {
                models,
                onPlace: (roomId, position) => {
                    if (roomId !== room.id) return;
                    latest.current.onChange({roomId, position: [position[0]!, position[1]!, position[2]!], yaw: latest.current.point?.yaw ?? 0});
                    setStatus('ready');
                },
                onStatus: next => {
                    if (cancelled) return;
                    if (['loadError', 'catalogError', 'contextLost'].includes(next.key)) setStatus('failed');
                    if (next.key === 'placementSurfaceMissing') setStatus('invalid');
                }
            });
            view.current = current;
            await current.sync(
                {...project, rooms: [expanded], triggerZones: [], interactionPoints: [], scanCoverage: [], waves: []},
                {placements: new Map([[room.id, {position: [0, 0, 0], rotation: 0, center: roomCenter}]])}
            );
            if (cancelled) return;
            if (current.stats.failed || (!expanded.items?.length && !blankRoomInstanceDesign(expanded))) {
                setStatus('failed');
                return;
            }
            const marker = new three.Group(),
                material = new three.MeshBasicMaterial({color: getComputedStyle(host.current).color, depthTest: false});
            const ring = new three.Mesh(new three.RingGeometry(0.22, 0.3, 32), material);
            ring.rotation.x = -Math.PI / 2;
            const arrow = new three.Mesh(new three.ConeGeometry(0.12, 0.4, 3), material);
            arrow.rotation.x = Math.PI / 2;
            arrow.position.z = 0.5;
            marker.add(ring, arrow);
            marker.renderOrder = 10;
            current.scene.add(marker);
            mark.current = value => {
                marker.visible = !!value;
                if (value) {
                    marker.position.fromArray(toViewFrame.point(value.position, roomCenter));
                    marker.position.y += 0.05;
                    marker.rotation.y = toViewFrame.yaw(value.yaw);
                }
                current?.requestRender();
            };
            mark.current(latest.current.point);
            releaseMarker = () => {
                ring.geometry.dispose();
                arrow.geometry.dispose();
                material.dispose();
                marker.removeFromParent();
            };
            const framed = current.framePlacement(expanded);
            current.setPlacement(true);
            if (framed) setStatus('ready');
        })().catch(error => {
            if (!cancelled) {
                setStatus('failed');
                notify(errorMessage(error), {id: 'map-room-point-picker'});
            }
        });
        return () => {
            cancelled = true;
            mark.current = null;
            view.current = null;
            releaseMarker?.();
            current?.dispose();
        };
        // Point edits do not rebuild the room scene or reset its camera.
    }, [room, loadRoom, attempt]);
    useEffect(() => {
        mark.current?.(point);
    }, [point]);
    const position = point?.position ?? [0, 0, 0];
    const change = (values: Partial<Pick<MapRoomPoint, 'position' | 'yaw'>>) =>
        onChange({roomId: room.id, position: [...position], yaw: point?.yaw ?? 0, ...values});
    const far = point && center ? distanceOutsideRoom(room, center, point.position) : null;
    return (
        <div
            className="grid min-w-0 gap-2"
            data-room-point-picker=""
            data-room-id={room.id}
            data-room-point-position={point?.position.join(',')}
            data-room-point-status={status}
        >
            <p role="status" className="m-0 text-ui-sm text-fg-3">
                {t(
                    placement && status === 'ready'
                        ? 'mapPlacement.singleRoomPointHelp'
                        : 'mapExport.' +
                              (status === 'loading'
                                  ? 'roomLoading'
                                  : status === 'failed'
                                    ? 'roomLoadFailed'
                                    : status === 'invalid'
                                      ? 'roomFloorRequired'
                                      : 'roomPointHelp')
                )}
            </p>
            <div ref={host} className="relative h-64 min-w-0 overflow-hidden rounded-control bg-stage-3d text-accent" data-room-point-scene="" />
            {status === 'failed' && (
                <Button type="button" size="sm" variant="secondary" className="w-fit" onClick={() => setAttempt(value => value + 1)}>
                    {t('forge.retry')}
                </Button>
            )}
            {/* 离房间远只提示；坐标只检查游戏数值类型，不自动移动或夹回。 */}
            <PropertyRow label={t(placement ? 'mapPlacement.singleRoomPosition' : 'mapExport.roomPointPosition')} width="wide">
                <XYZField
                    inline
                    value={position}
                    min={-nativeSingleMax}
                    max={nativeSingleMax}
                    step={0.1}
                    onValueChange={value => {
                        if (value.every(finiteSingle)) change({position: [value[0], value[1], value[2]]});
                    }}
                />
            </PropertyRow>
            <Button
                size="sm"
                variant="secondary"
                className="w-fit"
                disabled={!point || status === 'loading' || status === 'failed'}
                onClick={() => {
                    if (!point || !center) return;
                    const at = toViewFrame.point(position, center);
                    view.current?.setCameraPose([at[0] + 6, at[1] + 7, at[2] + 8], at);
                }}
            >
                {t('mapPlacement.singleRoomLookAtPoint')}
            </Button>
            {far !== null && far > FAR_FROM_ROOM ? (
                <p role="status" className="m-0 text-ui-sm text-warn" data-room-point-far="">
                    {t(placement ? 'mapPlacement.singleRoomPointFar' : 'mapExport.roomPointFar', {distance: Math.round(far)})}
                </p>
            ) : null}
            {!placement && (
                <PropertyRow label={t('mapExport.roomPointFacing')}>
                    <NumberField
                        inline
                        disabled={!point}
                        value={point?.yaw ?? 0}
                        min={-nativeSingleMax}
                        max={nativeSingleMax}
                        step={5}
                        unit="°"
                        onValueChange={value => {
                            if (finiteSingle(value)) change({yaw: value});
                        }}
                    />
                </PropertyRow>
            )}
        </div>
    );
}
