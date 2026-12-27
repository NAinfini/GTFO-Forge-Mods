import {pendingObjectCopy, commitObjectCopy} from '../map-object-actions.ts';
import {useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {landingRoomAccepts} from '../../../forge/map/map-dimension-landings.ts';
import {extractionPoint} from '../../../forge/map/map-extraction.ts';
import {landingZoneAllowed} from '../../../forge/map/map-entry-landing.ts';
import {interactionPointAtModelPose} from '../../../forge/map/map-interaction-point.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {useMapStore, type MapSelection, type MapState} from '../state/map-state.ts';
import {ChoiceField, VectorField} from '../inspector/map-fields.tsx';
import {commitPalettePlacement, paletteRoomIds, pendingPalettePlacement} from './map-place-actions.tsx';

/** 新建对话框里的「到 3D 里点选位置」：对话框先关掉，3D 里点到的房间与地面点交给 `onPick` 写进工程。
 *  `onPick` 返回 true 才结束选点；不收这间房时它自己说明原因，作者接着点。Esc 或退出摆放丢掉这次选点，工程不变。 */
interface PointPick {
    target: MapSelection;
    title: string;
    onPick: (roomId: string, position: [number, number, number]) => boolean;
}
const pointPicks = new WeakMap<MapState, PointPick>();
export function pendingPointPick(store: MapState): PointPick | undefined {
    const pick = pointPicks.get(store);
    if (pick && store.sel.pointPlacement !== pick.target) {
        pointPicks.delete(store);
        return undefined;
    }
    return pick;
}
export function pickPointIn3d(store: MapState, title: string, onPick: PointPick['onPick'], roomId?: string): void {
    const target: MapSelection = {type: 'fixed-item', id: crypto.randomUUID(), roomId};
    pointPicks.set(store, {target, title, onPick});
    store.sel.pointPlacement = target;
    store.show3D();
    store.revealViewport();
    store.emit();
}

/** 一次摆放（新增的待放对象或已有对象换位置）的两种落点来源共用这一个提交：3D 真实地面点击、
 *  摆放条里填的房间与坐标。坐标都是房间发布帧（米）。定点摆放只在 3D 里做，平面图不取点。 */
export async function commitPointPlacement(store: MapState, roomId: string, position: number[]): Promise<boolean> {
    if (pendingObjectCopy(store)) return commitObjectCopy(store, roomId, position);
    if (pendingPalettePlacement(store)) return commitPalettePlacement(store, roomId, position);
    const pick = pendingPointPick(store);
    if (pick) {
        if (!pick.onPick(roomId, [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0])) return false;
        pointPicks.delete(store);
        store.cancelPointPlacement();
        notify(t('mapPlacement.addedAtPoint'), {type: 'success', id: 'map-place-result'});
        return true;
    }
    const target = store.sel.pointPlacement;
    if (!target) return false;
    const created = store.placingCreated(),
        revision = store.doc.revision;
    store.placeSelectedAt(roomId, position);
    const done = !store.sel.pointPlacement && store.doc.revision !== revision;
    if (done) {
        const interaction = created && target.type === 'interaction-point';
        notify(
            t(
                target.type === 'extraction-point'
                    ? 'mapExtraction.placed'
                    : interaction
                      ? 'mapInteractionPoint.placed'
                      : created
                        ? 'mapPlacement.addedAtPoint'
                        : 'mapPlacement.movedAtPoint'
            ),
            {
                type: 'success',
                id: 'map-place-result',
                action: interaction ? {label: t('mapInteractionPoint.addEffects'), onClick: () => store.openInspectorTab('when')} : undefined
            }
        );
    }
    return done;
}

/** 正在摆放时，这间房能不能接落点：搬运只认它选好的那间房，其它摆放认所有能定位的房间。 */
function placementAcceptsRoom(store: MapState, project: MapProject, roomId: string): boolean {
    if (!store.sel.pointPlacement) return false;
    if (store.sel.pointPlacement.type === 'dimension-landing') {
        const point = project.rooms.flatMap(room => room.dimensionLandings ?? []).find(row => row.id === store.sel.pointPlacement!.id);
        return !!point && landingRoomAccepts(project, roomId, point.slot, point.id) && paletteRoomIds(project).has(roomId);
    }
    if (store.sel.pointPlacement.type === 'entry-landing') {
        const room = project.rooms.find(row => row.id === roomId);
        return !!room && landingZoneAllowed(project, room.zoneId) && paletteRoomIds(project).has(roomId);
    }
    const transfer = store.placementTransferRoomId();
    return transfer ? transfer === roomId : paletteRoomIds(project).has(roomId);
}

/** 正在换位置的已有对象现在在哪：摆放条的坐标从这里开始填。新增的待放对象没有位置，从房间原点开始。 */
function currentPose(project: MapProject, target: MapSelection): {roomId: string; position: number[]} | null {
    if (target.type === 'model') {
        const model = project.placedModels?.find(row => row.id === target.id);
        return model ? {roomId: model.roomId, position: model.position} : null;
    }
    if (target.type === 'enemy') {
        const room = project.rooms.find(row => row.enemySpawns.some(enemy => enemy.id === target.id));
        const enemy = room?.enemySpawns.find(row => row.id === target.id);
        return room && enemy ? {roomId: room.id, position: enemy.position} : null;
    }
    if (target.type === 'fixed-item') {
        const room = project.rooms.find(row => row.fixedItems?.some(item => item.id === target.id));
        const item = room?.fixedItems?.find(row => row.id === target.id);
        return room && item ? {roomId: room.id, position: item.position} : null;
    }
    if (target.type === 'dimension-landing') {
        const room = project.rooms.find(row => row.dimensionLandings?.some(point => point.id === target.id));
        const point = room?.dimensionLandings?.find(row => row.id === target.id);
        return room && point ? {roomId: room.id, position: point.position} : null;
    }
    if (target.type === 'extraction-point') {
        const point = extractionPoint(project);
        return point ? {roomId: point.roomId, position: point.position} : null;
    }
    if (target.type === 'entry-landing') return project.entryLanding ? {roomId: project.entryLanding.roomId, position: project.entryLanding.position} : null;
    if (target.type === 'system-object') {
        const object = project.systemObjects?.find(row => row.id === target.id);
        return object?.roomId ? {roomId: object.roomId, position: object.position ?? [0, 0, 0]} : null;
    }
    if (target.type === 'interaction-point') {
        const point = project.interactionPoints?.find(row => row.id === target.id);
        return point ? interactionPointAtModelPose(point, project.placedModels ?? []) : null;
    }
    if (target.type === 'trigger-zone') {
        const zone = project.triggerZones?.find(row => row.id === target.id);
        return zone ? {roomId: zone.roomId, position: zone.position} : null;
    }
    return null;
}

/** 3D 摆放条里的「填坐标」：选房间、填 XYZ、点「放在这个坐标」。和点 3D 地面走同一次提交。 */
export function TypedPlacement({store}: {store: MapState}) {
    useMapStore(store, s => [s.sel.pointPlacement, s.doc.project] as const);
    const project = store.doc.project,
        target = store.sel.pointPlacement;
    const pose = project && target ? currentPose(project, target) : null;
    const transfer = store.placementTransferRoomId();
    const rooms = project ? project.rooms.filter(room => placementAcceptsRoom(store, project, room.id)) : [];
    const [roomId, setRoomId] = useState<string | null>(null),
        [position, setPosition] = useState<number[] | null>(null);
    if (!project || !target) return null;
    const room = rooms.find(row => row.id === (roomId ?? transfer ?? pose?.roomId ?? target.roomId)) ?? rooms[0];
    const at = position ?? pose?.position ?? [0, 0, 0];
    return (
        <div className="grid min-w-0 gap-1.5" data-placement-typed="">
            <ChoiceField
                searchable
                label={t('map.placeTypedRoom')}
                value={room?.id ?? ''}
                choices={rooms.map(row => [row.id, roomTitle(project, row, store.doc.nativeTemplates)] as [string, string])}
                onCommit={setRoomId}
            />
            <VectorField label={t('map.placeTypedPosition')} value={at} onCommit={setPosition} />
            <Button
                size="sm"
                variant="secondary"
                className="justify-self-start"
                data-placement-typed-commit=""
                disabled={!room}
                onClick={() => {
                    if (room) void commitPointPlacement(store, room.id, [at[0] ?? 0, at[1] ?? 0, at[2] ?? 0]);
                }}
            >
                {t('map.placeTyped')}
            </Button>
        </div>
    );
}
