import {useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ChoiceField} from './map-fields.tsx';
import {MapField} from './map-fields.tsx';
import {terminalDoorRoom, terminalDoorPoint} from '../../../forge/map/map-terminal-door-point.ts';
import {terminalTargetRows} from '../canvas/map-plan-relations.ts';
import {roomPlacementGround} from '../place/map-ground-picker.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {TerminalSettingsProps} from './map-terminal-presenter.tsx';
import type {MapRoomPoint} from '../../../forge/map/map-room-point.ts';
import {sameEdition} from '../state/edition.ts';

const tx = (key: string) => t('mapPlacement.' + key);
export function TerminalPrecisePlacement({store, zoneId, terminalIndex, terminal}: TerminalSettingsProps) {
    const [roomId, setRoomId] = useState(''),
        [doorId, setDoorId] = useState(''),
        [busy, setBusy] = useState(false);
    const [position, setPosition] = useState<number[]>([0, 0, 0]),
        [yaw, setYaw] = useState(0);
    const project = store.doc.project!,
        placementId = typeof terminal.authorId === 'string' ? terminal.authorId : null;
    const rooms = project.rooms.filter(room => room.zoneId === zoneId && room.id !== project.entryRoomId);
    const placed = project.rooms.flatMap(room =>
        (room.fixedItems ?? []).flatMap(item => (item.kind === 'terminal' && item.role.placementId === placementId ? [{room, item}] : []))
    )[0];
    const doors = project.doors.filter(door => terminalDoorRoom(project, zoneId, door.id));
    const controlled = terminalTargetRows(project, zoneId, terminalIndex).find(row => row.selection.type === 'door')?.selection.id;
    const chosenDoor = doors.find(door => door.id === (doorId || controlled)) ?? doors[0];
    const chosenRoom = rooms.find(room => room.id === (roomId || placed?.room.id)) ?? rooms[0];
    const place = async (nearDoor: boolean) => {
        if (!placementId || !store.doc.drafts.commitAll().ok) return;
        const current = store.doc.project;
        if (!current) return;
        setBusy(true);
        try {
            const side = nearDoor && chosenDoor ? terminalDoorRoom(current, zoneId, chosenDoor.id) : null,
                room = side ? side.room : nearDoor ? null : chosenRoom;
            if (!room) throw Error(tx('terminalNoRoom'));
            const ground = side ? await roomPlacementGround(store, room) : null;
            if (!sameEdition(store.doc.project, current)) return;
            const point: MapRoomPoint | null =
                side && ground
                    ? terminalDoorPoint(room, side.doorwayId, store.doc.nativeTemplates, ground)
                    : {roomId: room.id, position: position as [number, number, number], yaw};
            if (!point) throw Error(tx('terminalDoorFloorMissing'));
            store.command('terminal.place', {zone: zoneId, placement: placementId, room: room.id, position: point.position, yaw: point.yaw});
        } catch (error) {
            store.report(nearDoor ? Error(tx('terminalDoorFloorMissing')) : error);
        } finally {
            setBusy(false);
        }
    };
    const edit = (change: {position?: number[]; yaw?: number}) => {
        if (placed) store.command('item.move', {id: placed.item.id, room: placed.room.id, position: [...placed.item.position], ...change});
    };
    return (
        <div className="grid min-w-0 gap-1.5" data-terminal-precise-placement="">
            {placed ? (
                <>
                    <MapField control="map-inspector.position.2" value={placed.item.position} onCommit={value => edit({position: [...value]})} />
                    <MapField control="map-inspector.yaw.2" value={placed.item.yaw} onCommit={value => edit({yaw: value})} />
                    <div className="grid grid-cols-2 gap-1.5">
                        <Button
                            size="sm"
                            variant="secondary"
                            className="w-full"
                            onClick={() => void store.setSelection({type: 'fixed-item', id: placed.item.id, roomId: placed.room.id})}
                        >
                            {tx('terminalAdjust')}
                        </Button>
                        <Button size="sm" variant="ghost" className="w-full" onClick={() => store.command('item.remove', {id: placed.item.id})}>
                            {tx('terminalRandom')}
                        </Button>
                    </div>
                </>
            ) : (
                <>
                    <ChoiceField
                        label={tx('terminalRoom')}
                        value={chosenRoom?.id ?? ''}
                        choices={rooms.map(room => [room.id, roomTitle(project, room, store.doc.nativeTemplates)] as const)}
                        onCommit={setRoomId}
                    />
                    <MapField control="map-inspector.position.2" value={position} onCommit={setPosition} />
                    <MapField control="map-inspector.yaw.2" value={yaw} onCommit={value => setYaw(value)} />
                    <Button size="sm" variant="secondary" className="w-full" disabled={busy || !chosenRoom || !placementId} onClick={() => void place(false)}>
                        {tx('terminalExact')}
                    </Button>
                </>
            )}
            <ChoiceField
                label={tx('terminalDoor')}
                value={chosenDoor?.id ?? ''}
                choices={doors.map(door => [door.id, door.name] as const)}
                onCommit={setDoorId}
            />
            <Button size="sm" variant="secondary" className="w-full" disabled={busy || !chosenDoor || !placementId} onClick={() => void place(true)}>
                {tx('terminalBesideDoor')}
            </Button>
        </div>
    );
}
