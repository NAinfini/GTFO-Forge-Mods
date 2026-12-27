import {useState} from 'react';
import {openAdd} from '../place/map-add-context.ts';
import {Egg, Plus, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {IconButton} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {PanelSection} from '../../../shared/ui/panel-section.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {ChoiceField, NumberInput, VectorField} from './map-fields.tsx';
import {PointNumberDraft, PointPositionDraft, readPointNumberDraft, readPointPositionDraft} from './map-special-point-draft.tsx';
import type {MapState} from '../state/map-state.ts';
import type {MapFixedSack, MapRoom, MapZone} from '../../../forge/map/map-types.ts';

const tx = (key: string, params?: Record<string, unknown>) => t('mapFlow.respawn.' + key, params as never);

/** 卵荚只是区域重生的外观；编辑已有定点放置数据，不创建敌人或另一份重生规则。 */
export function RespawnSacksPanel({store, zone}: {store: MapState; zone: MapZone}) {
    const project = store.doc.project!,
        rooms = project.rooms.filter(room => room.zoneId === zone.id);
    const rows = rooms.flatMap(room => (room.respawnSacks ?? []).map(sack => ({room, sack})));
    const [editing, setEditing] = useState<string | null>(null);
    const open = rows.find(row => row.sack.id === editing),
        on = zone.nativeFields.EnemyRespawning === true;
    const unavailable = !on
        ? tx('enableFirst')
        : !rooms.length
          ? tx('noRoom')
          : rooms.every(room => (room.respawnSacks?.length ?? 0) >= 64)
            ? tx('full')
            : null;
    return (
        <PanelSection
            title={tx('title')}
            help={tx('appearanceOnly')}
            count={rows.length || undefined}
            data-respawn-sacks={zone.id}
            actions={
                <IconButton
                    size="icon-xs"
                    label={unavailable ?? tx('add')}
                    disabled={!!unavailable}
                    icon={<Plus />}
                    onClick={() => openAdd(store, {specialPoint: {kind: 'respawn-sack', zoneId: zone.id}})}
                />
            }
        >
            {rows.map(({room, sack}) => (
                <div key={sack.id} className="flex min-w-0 items-center gap-1" data-respawn-sack={sack.id}>
                    <ListRow
                        icon={<Egg />}
                        title={tx('variant.' + sack.variant)}
                        secondary={roomTitle(project, room, store.doc.nativeTemplates)}
                        selected={editing === sack.id}
                        aria-expanded={editing === sack.id}
                        onClick={() => setEditing(editing === sack.id ? null : sack.id)}
                    />
                    <IconButton
                        size="icon-sm"
                        variant="destructive-ghost"
                        label={t('map.delete') + ' ' + tx('variant.' + sack.variant)}
                        icon={<Trash2 />}
                        onClick={() => {
                            if (editing === sack.id) setEditing(null);
                            store.undoableDelete(t('map.deletedNamed', {name: tx('variant.' + sack.variant)}), () =>
                                store.change(next => {
                                    const owner = next.rooms.find(row => row.id === room.id);
                                    if (owner) owner.respawnSacks = owner.respawnSacks?.filter(row => row.id !== sack.id);
                                })
                            );
                        }}
                    />
                </div>
            ))}
            {/* 位置、朝向、缩放要反复微调：点一行就在列表下面直接改，3D 跟着变，不再开一层弹窗。 */}
            {open ? (
                <div className="grid min-w-0 gap-1 border-t border-line pt-2" data-respawn-sack-fields={open.sack.id}>
                    <RespawnSackFields store={store} room={open.room} sack={open.sack} />
                </div>
            ) : null}
        </PanelSection>
    );
}

export function RespawnSackCreateSession({store, zoneId, close}: {store: MapState; zoneId: string; close: () => void}) {
    const [id, setId] = useState<string | null>(null),
        row = store.doc.project?.rooms.flatMap(room => (room.respawnSacks ?? []).filter(sack => sack.id === id).map(sack => ({room, sack})))[0];
    if (!id) return <RespawnSackCreate store={store} zoneId={zoneId} close={close} created={setId} />;
    return (
        <DialogShell
            size="md"
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            title={row ? tx('variant.' + row.sack.variant) : tx('title')}
            help={tx('appearanceOnly')}
        >
            {row ? <RespawnSackFields store={store} room={row.room} sack={row.sack} /> : null}
        </DialogShell>
    );
}

function RespawnSackCreate({store, zoneId, close, created}: {store: MapState; zoneId: string; close: () => void; created: (id: string) => void}) {
    const project = store.doc.project!,
        rooms = project.rooms.filter(room => room.zoneId === zoneId && (room.respawnSacks?.length ?? 0) < 64);
    const [roomId, setRoomId] = useState(() => {
        const current = store.currentRoom();
        return current && rooms.some(room => room.id === current.id) ? current.id : '';
    });
    const [variant, setVariant] = useState<MapFixedSack['variant']>('large'),
        [scale, setScale] = useState('1'),
        [yaw, setYaw] = useState('0'),
        [position, setPosition] = useState(['', '', '']);
    const point = readPointPositionDraft(position),
        facing = readPointNumberDraft(yaw),
        size = readPointNumberDraft(scale);
    const ready =
        !!point &&
        facing !== null &&
        size !== null &&
        size > 0 &&
        rooms.some(room => room.id === roomId) &&
        project.zones.find(zone => zone.id === zoneId)?.nativeFields.EnemyRespawning === true;
    return (
        <DialogShell
            size="md"
            open
            onOpenChange={value => {
                if (!value) close();
            }}
            title={tx('add')}
            help={tx('createHelp')}
            primary={{
                label: tx('add'),
                disabled: !ready,
                onClick: () => {
                    if (!point || facing === null || size === null || !ready) return;
                    const id = 'sack:' + crypto.randomUUID();
                    if (
                        store.change(next => {
                            const room = next.rooms.find(row => row.id === roomId);
                            if (!room) throw Error(t('map.changedProject'));
                            (room.respawnSacks ??= []).push({id, position: point, yaw: facing, scale: size, variant});
                        })
                    )
                        created(id);
                }
            }}
        >
            <ChoiceField
                label={tx('room')}
                value={roomId}
                choices={rooms.map(room => [room.id, roomTitle(project, room, store.doc.nativeTemplates)])}
                onCommit={setRoomId}
            />
            <ChoiceField
                label={tx('variant')}
                value={variant}
                choices={(['large', 'small'] as const).map(value => [value, tx('variant.' + value)])}
                onCommit={value => setVariant(value as MapFixedSack['variant'])}
            />
            <PointPositionDraft value={position} onChange={setPosition} />
            <PointNumberDraft label={tx('yaw')} value={yaw} onChange={setYaw} />
            <PointNumberDraft label={tx('scale')} value={scale} positive onChange={setScale} />
        </DialogShell>
    );
}

function RespawnSackFields({store, room, sack}: {store: MapState; room: MapRoom; sack: MapFixedSack}) {
    const project = store.doc.project!;
    const edit = (update: (sack: MapFixedSack) => void) =>
        store.editRoom(room.id, next => {
            const current = next.respawnSacks?.find(row => row.id === sack.id);
            if (current) update(current);
        });
    return (
        <div className="grid min-w-0 gap-1" data-respawn-sack-editor={sack.id}>
            <ChoiceField
                label={tx('room')}
                value={room.id}
                choices={project.rooms
                    .filter(candidate => candidate.zoneId === room.zoneId)
                    .map(candidate => [candidate.id, roomTitle(project, candidate, store.doc.nativeTemplates)])}
                onCommit={roomId =>
                    store.change(next => {
                        const owner = next.rooms.find(row => row.id === room.id),
                            target = next.rooms.find(row => row.id === roomId),
                            point = owner?.respawnSacks?.find(row => row.id === sack.id);
                        if (!owner || !target || !point) throw Error(t('map.changedProject'));
                        if (owner === target) return;
                        owner.respawnSacks = owner.respawnSacks!.filter(row => row.id !== point.id);
                        (target.respawnSacks ??= []).push(point);
                    })
                }
            />
            <ChoiceField
                label={tx('variant')}
                value={sack.variant}
                choices={(['large', 'small'] as const).map(value => [value, tx('variant.' + value)])}
                onCommit={value =>
                    edit(point => {
                        point.variant = value as MapFixedSack['variant'];
                    })
                }
            />
            <VectorField
                label={t('map.position')}
                value={sack.position}
                onCommit={value =>
                    edit(point => {
                        point.position = value as [number, number, number];
                    })
                }
            />
            <NumberInput
                label={tx('yaw')}
                value={sack.yaw}
                onCommit={value =>
                    edit(point => {
                        point.yaw = value;
                    })
                }
            />
            <NumberInput
                label={tx('scale')}
                value={sack.scale}
                onCommit={value =>
                    edit(point => {
                        point.scale = value;
                    })
                }
            />
        </div>
    );
}
