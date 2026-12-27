/** 检查器的「触发」页：给选中对象挂行为的唯一入口，一张「当…时做…」表（`WhenDoSection`）。
 *
 *  每个时机一行，「＋」挨着那一行：原版时机（门、终端指令、区域）在前，对象自己的标准时机（`MapObjectTimingRows`）在后，
 *  挂在每个时机上的效果与行为列在那一行下面。没有自身时机的对象（房间、整关设置类的系统对象）只写一句话，加去能挂的地方的链接。
 *  画布右键与面板头「⋯」里的「挂行为…」打开的都是这一页。 */
import {useState} from 'react';
import {ArrowRight, DoorOpen, Layers3} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {zoneDoorBoundaries} from './map-inspector-sections.tsx';
import {mountedBehaviors} from '../map-behavior-host.ts';
import type {MapSelection, MapState} from '../state/map-state.ts';
import {levelRowOf} from './map-inspector-slot.ts';
import {MapObjectTimingRows, mapObjectTimingCount} from './map-object-triggers.tsx';
import {mapInspectorDeviceKind} from './map-device-triggers.ts';
import {MapResourceBehaviors} from './map-resource-behaviors.tsx';
import {MapTerminalInspector} from './map-authoring-panels.tsx';
import {ObjectiveWhen} from './map-objective-inspector.tsx';
import {MapZoneEvents} from './map-zone-native.tsx';
import {DoorAlarmSections} from './map-inspector.tsx';
import {WhenDoSection} from './map-when-do.tsx';

/** 交互装置的外观模型（复合装置里的那件模型）：它被子弹打中的时机挂在模型自己身上。 */
export const interactionAppearanceModel = (store: MapState, selection: MapSelection) =>
    selection.type === 'interaction-point'
        ? store.doc.project?.placedModels?.find(
              model => model.id === store.doc.project?.interactionPoints?.find(point => point.id === selection.id)?.appearance?.placedModelId
          )
        : undefined;

/** 页签上的数字：挂在这个对象（和它的外观模型）上的行为，加上区域自己的区域事件。原版事件表不计入（要读原生数据）。 */
export function mapTriggerCount(store: MapState): number {
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || !selection) return 0;
    const spec = store.featureSpec(),
        model = interactionAppearanceModel(store, selection);
    const zoneEvents =
        selection.type === 'zone' ? (project.zoneEvents ?? []).filter(row => row.zoneId === selection.id).reduce((sum, row) => sum + row.effects.length, 0) : 0;
    return (
        (spec ? mountedBehaviors(project, spec).length : 0) + (model ? mountedBehaviors(project, {category: 'model', target: model.id}).length : 0) + zoneEvents
    );
}

export function MapTriggerPage({store}: {store: MapState}) {
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || !selection) return null;
    const scanId = levelRowOf(selection, 'scans'),
        waveId = levelRowOf(selection, 'reinforcements');
    if (scanId !== null)
        return <MapResourceBehaviors key={scanId} store={store} kind="chained-puzzle" id={scanId} name={t('mapInspector.resourceBehaviorScan')} />;
    const wave = project.waves?.find(row => row.id === waveId);
    if (wave) return <MapResourceBehaviors key={wave.id} store={store} kind="wave" id={wave.id} name={wave.name} />;
    // 目标设备（反应堆、HSU、发电机组……）：触发是目标块自己的事件表。
    if (selection.type === 'objective') return <ObjectiveWhen store={store} id={selection.id} />;
    const spec = store.featureSpec(),
        device = mapInspectorDeviceKind(project, selection, spec);
    if (device === 'hsu')
        return (
            <MapResourceBehaviors
                store={store}
                kind="objective"
                id=""
                name={t('mapInspector.resourceBehaviorHsu')}
                unavailable={t('mapInspector.resourceBehaviorHsuUnavailable')}
            />
        );
    if (selection.type === 'room') return <RoomTriggers store={store} roomId={selection.id} />;
    const zone = selection.type === 'zone' ? project.zones.find(row => row.id === selection.id) : undefined;
    const model = interactionAppearanceModel(store, selection);
    if (!device && !spec && !zone)
        return (
            <NoTimings
                store={store}
                text={selection.type === 'system-object' ? t('mapInspector.inspectorWhenSystemObject') : t('mapInspector.inspectorWhenNone')}
            />
        );
    const own = device ? <MapObjectTimingRows store={store} kind={device} spec={spec ?? undefined} /> : null,
        ownCount = mapObjectTimingCount(store, spec);
    return (
        <div className="grid min-w-0 gap-4" data-trigger-page={selection.type}>
            {selection.type === 'door' ? (
                <DoorAlarmSections store={store} section="triggers" own={own} ownCount={ownCount} />
            ) : selection.type === 'terminal' ? (
                <MapTerminalInspector store={store} page="triggers" own={own} ownCount={ownCount} />
            ) : selection.type === 'terminal-command' ? (
                <MapTerminalInspector store={store} page="triggers" />
            ) : zone ? (
                <MapZoneEvents store={store} zone={zone} spec={spec ?? undefined} />
            ) : own ? (
                <WhenDoSection store={store} count={ownCount} triggers={() => []} own={own} data-map-object-behaviors={spec?.category} />
            ) : null}
            {model ? <AppearanceTimings key={model.id} store={store} model={model} /> : null}
        </div>
    );
}

/** 装置外观模型自己的时机（一发子弹结算）少有人用，收在「更多时机」后面；已经挂了行为就直接展开。 */
function AppearanceTimings({store, model}: {store: MapState; model: {id: string; name: string}}) {
    const spec = {category: 'model' as const, target: model.id, name: model.name},
        count = mapObjectTimingCount(store, spec),
        [open, setOpen] = useState(false);
    if (!open && !count)
        return (
            <Button type="button" size="sm" variant="ghost" className="justify-self-start" data-trigger-appearance-more="" onClick={() => setOpen(true)}>
                {t('mapInspector.triggerPage.moreTimings')}
            </Button>
        );
    return (
        <WhenDoSection
            store={store}
            count={count}
            triggers={() => []}
            data-trigger-appearance={model.id}
            own={<MapObjectTimingRows store={store} kind="model" spec={spec} />}
        />
    );
}

/** 房间没有自己的时机：说一句，再给能挂的地方——它所在的区域、进这间房的门。 */
function RoomTriggers({store, roomId}: {store: MapState; roomId: string}) {
    const project = store.doc.project!,
        room = project.rooms.find(row => row.id === roomId);
    if (!room) return null;
    const doors = zoneDoorBoundaries(project, room.zoneId).flatMap(row => (row.door ? [row.door] : []));
    return (
        <div className="grid min-w-0 gap-2" data-trigger-page="room">
            <p className="m-0 text-ui-sm text-fg-2">{t('mapInspector.triggerPage.roomNone')}</p>
            <div className="grid min-w-0 gap-0.5">
                <ListRow
                    icon={<Layers3 />}
                    title={zoneTitle(project, room.zoneId)}
                    secondary={t('mapInspector.triggerPage.goZone')}
                    trailing={<ArrowRight />}
                    data-trigger-link="zone"
                    onClick={() =>
                        void store.setSelection({id: room.zoneId, type: 'zone'}).then(ok => {
                            if (ok) store.openInspectorTab('when');
                        })
                    }
                />
                {doors.map(door => (
                    <ListRow
                        key={door.id}
                        icon={<DoorOpen />}
                        title={door.name}
                        secondary={t('mapInspector.triggerPage.goDoor')}
                        trailing={<ArrowRight />}
                        data-trigger-link="door"
                        onClick={() =>
                            void store.setSelection({id: door.id, type: 'door'}).then(ok => {
                                if (ok) store.openInspectorTab('when');
                            })
                        }
                    />
                ))}
            </div>
        </div>
    );
}

/** 没有自身时机的对象：一句话，加去「触发与变量」（整关、全体玩家的行为在那里挂）。 */
function NoTimings({store, text}: {store: MapState; text: string}) {
    return (
        <div className="grid min-w-0 justify-items-start gap-2" data-trigger-page="none">
            <p className="m-0 text-ui-sm text-fg-2">{text}</p>
            <Button type="button" size="sm" variant="secondary" data-trigger-link="level" onClick={() => void store.openLibrary('triggers')}>
                <ArrowRight />
                {t('mapInspector.triggerPage.goLevel')}
            </Button>
        </div>
    );
}
