/** 检查器的「关联」页：它连着谁、谁用到了它，每一行点一下跳过去。
 *
 *  连着谁：所在区域（钥匙是候选区域）、区域的门、钥匙开的门、钥匙卡对应的门；目标的所在层与区域；终端的指令目标。
 *  谁用到了它：画布上的关系线（指令目标、需求），以及在行为里被点名（行为卡片或挂载要填的空写了它的地址）。
 *  这些原来散在设置页最上面一行和末尾；没有任何关联时这一页不出现。 */
import type {ReactNode} from 'react';
import {DoorOpen, Layers3, MessageSquare, Workflow} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {bulkheadDoorId, bulkheadDoorZone, zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {systemObjectZoneId} from '../../../forge/map/map-system-objects.ts';
import {behaviorReferences, objectMessages} from '../../../forge/map/map-connection-model.ts';
import {selectionRelations} from '../canvas/map-plan-relations.ts';
import {MapCanvasRelations} from '../review/map-review.tsx';
import {mountHostName} from '../../../forge/map/map-mounts.ts';
import {MapFieldHeading} from '../map-info.tsx';
import type {MapSelection, MapState} from '../state/map-state.ts';
import {zoneDoorBoundaries} from './map-inspector-sections.tsx';
import {MapTerminalRelations} from './map-authoring-panels.tsx';
import {ObjectiveRelations} from './map-objective-inspector.tsx';

interface RelationLink {
    key: string;
    relation: string;
    icon: ReactNode;
    title: string;
    select: MapSelection;
}

/** 它连着谁：所在区域（钥匙是候选区域）、区域的门、钥匙开的门、钥匙卡对应的门。 */
function relationLinks(store: MapState, selection: MapSelection): RelationLink[] {
    const project = store.doc.project!;
    const itemRoom = selection.type === 'fixed-item' ? project.rooms.find(room => room.fixedItems?.some(item => item.id === selection.id)) : undefined;
    const item = itemRoom?.fixedItems?.find(row => row.id === selection.id);
    const key = selection.type === 'key' ? project.pickups.find(row => row.id === selection.id) : undefined;
    const systemObject = selection.type === 'system-object' ? project.systemObjects?.find(row => row.id === selection.id) : undefined;
    const zoneIds =
        selection.type === 'zone' || selection.type === 'objective' || selection.type === 'level-row'
            ? []
            : key
              ? key.candidateZoneIds
              : selection.type === 'door'
                ? [zoneForDoor(project, selection.id)]
                : selection.type === 'power'
                  ? (project.doors.find(door => door.id === selection.id)?.power?.candidateZoneIds ?? [])
                  : selection.type === 'terminal'
                    ? [selection.roomId]
                    : selection.type === 'enemy-budget'
                      ? [project.zones.find(zone => zone.enemies.some(enemy => enemy.id === selection.id))?.id]
                      : selection.type === 'system-object'
                        ? [systemObject ? systemObjectZoneId(project, systemObject) : null]
                        : selection.type === 'enemy'
                          ? [project.rooms.find(room => room.enemySpawns.some(enemy => enemy.id === selection.id))?.zoneId]
                          : selection.type === 'fixed-item'
                            ? [itemRoom?.zoneId]
                            : selection.type === 'trigger-zone'
                              ? [project.rooms.find(room => room.id === project.triggerZones?.find(row => row.id === selection.id)?.roomId)?.zoneId]
                              : [selection.zoneId ?? project.rooms.find(room => room.id === selection.roomId)?.zoneId ?? store.sel.zoneId];
    const zones = [...new Set(zoneIds)].filter((id): id is string => !!id && project.zones.some(zone => zone.id === id));
    const door = (id: string, name: string, relation: string): RelationLink => ({
        key: relation + ':' + id,
        relation,
        icon: <DoorOpen />,
        title: name,
        select: {id, type: 'door'}
    });
    const links: RelationLink[] = zones.map(id => ({
        key: 'zone:' + id,
        relation: 'zone',
        icon: <Layers3 />,
        title: zoneTitle(project, id),
        select: {id, type: 'zone'}
    }));
    if (selection.type === 'zone') {
        for (const boundary of zoneDoorBoundaries(project, selection.id))
            if (boundary.door) links.push(door(boundary.door.id, t('mapInspector.boundaryDoor', {name: boundary.door.name}), 'zone-door'));
        const bulkhead = bulkheadDoorId(selection.id);
        if (bulkheadDoorZone(project, bulkhead)) links.push(door(bulkhead, t('mapInspector.bulkhead.name'), 'bulkhead-entry'));
    }
    if (key) for (const row of project.doors.filter(row => row.keyId === key.id)) links.push(door(row.id, row.name, 'key-door'));
    const linkedDoor = item?.kind === 'door-key' ? project.doors.find(row => row.id === item.doorId) : undefined;
    if (linkedDoor) links.push(door(linkedDoor.id, linkedDoor.name, 'item-door'));
    return links;
}

/** 这个选中在行为地址里的作者身份：终端按摆放身份，其余就是对象 id。 */
const selectionObjectIds = (store: MapState, selection: MapSelection): ReadonlySet<string> => {
    const spec = store.featureSpec();
    return new Set([selection.id, ...(spec ? [spec.target] : [])].filter(Boolean));
};

/** 页签上的数字：上面几类关联的行数（目标、终端各自的关联组件另算一项）。 */
export function mapRelationCount(store: MapState): number {
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || !selection) return 0;
    const canvas = selectionRelations(project, selection);
    return (
        relationLinks(store, selection).length +
        canvas.outgoing.length +
        canvas.incoming.length +
        canvas.requirements.length +
        behaviorReferences(project, selectionObjectIds(store, selection)).length +
        objectMessages(project, selectionObjectIds(store, selection)).length +
        (selection.type === 'objective' || selection.type === 'terminal' ? 1 : 0)
    );
}

export function MapRelationsPage({store}: {store: MapState}) {
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || !selection) return null;
    const ids = selectionObjectIds(store, selection),
        links = relationLinks(store, selection),
        behaviors = behaviorReferences(project, ids),
        messages = objectMessages(project, ids);
    return (
        <div className="grid min-w-0 gap-3" data-relations-page={selection.type}>
            {links.length ? (
                <section className="grid min-w-0 gap-0.5" data-relation-links="">
                    <MapFieldHeading title={t('mapInspector.relationsPage.linked')} />
                    {links.map(link => (
                        <ListRow
                            key={link.key}
                            data-relation={link.relation}
                            icon={link.icon}
                            title={link.title}
                            onClick={() => void store.setSelection(link.select)}
                        />
                    ))}
                </section>
            ) : null}
            {selection.type === 'objective' ? <ObjectiveRelations store={store} id={selection.id} /> : null}
            {selection.type === 'terminal' ? <MapTerminalRelations store={store} /> : null}
            {behaviors.length ? (
                <section className="grid min-w-0 gap-0.5" data-relation-behaviors="">
                    <MapFieldHeading title={t('mapInspector.relationsPage.behaviors')} />
                    {behaviors.map(row => (
                        <ListRow
                            key={row.key}
                            icon={<Workflow className="text-hue-behavior" />}
                            title={row.name}
                            secondary={t('mapInspector.relationsPage.behaviorHost', {host: mountHostName(row.host)})}
                            onClick={() => void store.openObjectBehavior(row.host, {documentId: row.documentId})}
                        />
                    ))}
                </section>
            ) : null}
            {messages.length ? (
                <section className="grid min-w-0 gap-0.5" data-relation-messages="">
                    <MapFieldHeading title={t('mapInspector.relationsPage.messages')} />
                    {messages.map(row => {
                        const names = (ends: typeof row.senders) => [...new Set(ends.map(end => end.label))].join('、');
                        const other = (row.sends ? row.receivers : row.senders).find(end => end.host && end.documentId);
                        const lines = [
                            row.sends
                                ? row.receivers.length
                                    ? t('mapInspector.relationsPage.messageSendsTo', {names: names(row.receivers)})
                                    : t('mapInspector.relationsPage.messageNoListener')
                                : '',
                            row.listens
                                ? row.senders.length
                                    ? t('mapInspector.relationsPage.messageHeardFrom', {names: names(row.senders)})
                                    : t('mapInspector.relationsPage.messageNoSender')
                                : ''
                        ].filter(Boolean);
                        return (
                            <ListRow
                                key={row.text}
                                data-relation-message={row.text}
                                icon={<MessageSquare className="text-hue-behavior" />}
                                title={row.label}
                                secondary={lines.join(' · ')}
                                onClick={other ? () => void store.openObjectBehavior(other.host!, {documentId: other.documentId}) : undefined}
                            />
                        );
                    })}
                </section>
            ) : null}
            <MapCanvasRelations state={store} />
        </div>
    );
}
