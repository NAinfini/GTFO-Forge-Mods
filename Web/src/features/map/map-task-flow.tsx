import {ArrowLeft, ArrowRight, MapPin, Plus, Settings2, X} from 'lucide-react';
import type {ObjectiveContext} from '../../forge/map/map-native-objective-context.ts';
import {objectiveKey, type ChainedObjectiveType} from '../../forge/map/map-objective-zones.ts';
import {objectiveLayerMissing} from '../../forge/map/map-native-objective.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {ChoiceField} from './inspector/map-fields.tsx';
import {NativeAuthoring} from './inspector/map-native-editor.tsx';
import {openObjectiveTypeDialog} from './level/map-objective-layers.tsx';
import {openAdd} from './place/map-add-context.ts';
import {paletteRoomIds} from './place/map-place-actions.tsx';
import {roleRoomProblem, roleZones, taskDeviceKinds, taskRoles, type TaskDeviceKind, type TaskRole} from '../../forge/map/map-task-roles.ts';
import {requestTaskSetup, taskRoleObjective} from './map-task-context.ts';
import {authoringFields, useMapStore, type MapState} from './state/map-state.ts';

const ui = (key: string, params?: Record<string, unknown>) => t('mapFlow.task.' + key, params);
const deviceName = (kind: TaskDeviceKind) => t('mapProject.fixed_object_label_' + kind.replace('-', '_'));
const taskTypes: Record<TaskDeviceKind, readonly ChainedObjectiveType[]> = {
    terminal: [5],
    generator: [7, 9],
    'generator-cluster': [9],
    hsu: [0],
    'uplink-terminal': [8, 13],
    'download-terminal': [12]
};
const forObjective = (role: TaskRole, target: ObjectiveContext) => {
    const owner = taskRoleObjective(role);
    return owner !== null && objectiveKey(owner) === objectiveKey(target);
};

/** 与卡片和拖放共用现有添加入口，只预填任务角色；不会写第二份数量或摆放。 */
function placeNeed(store: MapState, role: TaskRole, preferredRoom: string | null): void {
    const project = store.doc.project;
    if (!project) return;
    const rooms = paletteRoomIds(project);
    const candidates = project.rooms.filter(room => rooms.has(room.id) && !roleRoomProblem(project, role, room.id));
    const room = candidates.find(row => row.id === preferredRoom) ?? candidates.find(row => row.id === role.placedRoomId);

    openAdd(store, {
        entry: {kind: 'task', id: 'task:' + role.choice.kind, device: role.choice.kind, title: deviceName(role.choice.kind)},
        roomId: room?.id,
        zoneId: role.zoneIds.length === 1 ? role.zoneIds[0] : undefined,
        taskRoleKey: role.key
    });
}

/** 任务页和任务检查器中的设备需求是原任务的投影，未摆放也能找到每一个角色。 */
export function MapTaskNeeds({store, target}: {store: MapState; target: ObjectiveContext}) {
    const project = store.doc.project;
    if (!project) return null;
    const roles = taskDeviceKinds.flatMap(kind => taskRoles(project, kind)).filter(role => forObjective(role, target));
    if (!roles.length) return null;
    const rooms = paletteRoomIds(project);
    return (
        <section className="grid min-w-0 gap-2" data-task-needs="" aria-label={ui('needs')}>
            <h4 className="m-0 flex items-center justify-between gap-2 text-ui-sm font-semibold text-fg-2">
                {ui('needs')}
                <span className="font-mono font-normal tabular-nums">{roles.length}</span>
            </h4>
            <ul className="m-0 grid list-none gap-2 p-0">
                {roles.map(role => {
                    const available = project.rooms.some(room => rooms.has(room.id) && !roleRoomProblem(project, role, room.id));
                    const problem = role.zoneIds.length ? t('mapShell.place.roleNoRoom') : t('mapShell.place.roleNoZone');
                    return (
                        <li key={role.key} className="flex min-w-0 items-center gap-2" data-task-need={role.key}>
                            <div className="grid min-w-0 flex-1 gap-0.5">
                                <span className="text-ui-sm text-fg-1">{role.title}</span>
                                <span className="text-ui-sm text-fg-3">
                                    {role.placedRoomId ? ui('placed') : ui('unplaced')}
                                    {role.zoneIds.length ? ' · ' + roleZones(project, role) : ''}
                                </span>
                            </div>
                            <IconButton
                                size="icon-sm"
                                icon={<Settings2 />}
                                label={ui('editNeed')}
                                onClick={() => void requestTaskSetup(store, role.choice.kind, store.sel.roomId, role)}
                            />
                            <IconButton
                                size="icon-sm"
                                icon={<MapPin />}
                                label={ui(role.placedRoomId ? 'move' : 'place')}
                                tooltip={!available ? {title: problem} : undefined}
                                disabled={!available}
                                data-task-need-place={role.key}
                                onClick={() => void placeNeed(store, role, store.sel.roomId)}
                            />
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/** 从添加流程去补任务时，一直保留原设备、角色和房间。任务数值在原表单里编辑，返回只继续摆放。 */
export function MapTaskFlowReturn({store}: {store: MapState}) {
    useMapStore(store, state => [...authoringFields(state), state.view.taskPlacement] as const);
    const intent = store.view.taskPlacement,
        project = store.doc.project;
    if (!intent || !project) return null;
    const roles = taskRoles(project, intent.device).filter(role => !intent.objective || forObjective(role, intent.objective));
    const role = roles.find(row => row.key === intent.roleKey),
        rooms = paletteRoomIds(project);
    const available = !!role && project.rooms.some(room => rooms.has(room.id) && !roleRoomProblem(project, role, room.id));
    const reason = !role ? ui('chooseNeed') : role.zoneIds.length ? t('mapShell.place.roleNoRoom') : t('mapShell.place.roleNoZone');
    const setRole = (key: string) => {
        const chosen = roles.find(row => row.key === key);
        if (!chosen) return;
        const objective = taskRoleObjective(chosen);
        store.view.taskPlacement = {...intent, roleKey: key, ...(objective ? {objective} : {})};
        store.emit();
    };
    return (
        <section className="grid min-w-0 gap-2 border-b border-line pb-3" data-task-flow="">
            <div className="flex min-w-0 items-center gap-2">
                <strong className="min-w-0 flex-1 text-ui-sm text-fg-1">{ui('settingUp', {device: deviceName(intent.device)})}</strong>
                <IconButton
                    size="icon-xs"
                    icon={<X />}
                    label={ui('cancel')}
                    onClick={() => {
                        store.view.taskPlacement = null;
                        store.emit();
                    }}
                />
            </div>
            {roles.length ? (
                <ChoiceField
                    searchable
                    label={ui('need')}
                    value={role?.key ?? ''}
                    choices={[{value: '', label: ui('chooseNeed')}, ...roles.map(row => ({value: row.key, label: row.title, group: row.group}))]}
                    onCommit={setRole}
                />
            ) : null}
            <div className="flex flex-wrap items-center gap-1.5">
                <NativeAuthoring store={store}>
                    {({controller}) =>
                        intent.objective ? (
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                    controller.focusObjective(intent.objective!);
                                    void store.openGoal('task');
                                }}
                            >
                                <Settings2 />
                                {ui('editNeed')}
                            </Button>
                        ) : (
                            <IconButton
                                size="icon-sm"
                                icon={<Plus />}
                                label={ui('createTask', {device: deviceName(intent.device)})}
                                data-task-flow-create=""
                                onClick={() => {
                                    const types = taskTypes[intent.device];
                                    void openObjectiveTypeDialog(store, controller, {
                                        mode: objectiveLayerMissing(project, 0) ? 'create' : 'add',
                                        layer: 0,
                                        types
                                    }).then(objective => {
                                        if (!objective || store.closed || store.view.taskPlacement !== intent) return;
                                        controller.focusObjective(objective);
                                        const next = store.doc.project;
                                        const matching = next ? taskRoles(next, intent.device).filter(row => forObjective(row, objective)) : [];
                                        store.view.taskPlacement = {...intent, objective, ...(matching[0] ? {roleKey: matching[0].key} : {})};
                                        void store.openGoal('placement');
                                        store.emit();
                                    });
                                }}
                            />
                        )
                    }
                </NativeAuthoring>
                <Button size="sm" variant="secondary" onClick={() => openAdd(store, {category: 'devices', roomId: intent.roomId ?? undefined})}>
                    <ArrowLeft />
                    {ui('backToAdd')}
                </Button>
                <Button
                    size="sm"
                    disabled={!available}
                    disabledReason={reason}
                    data-task-flow-continue=""
                    onClick={() => {
                        if (role) void placeNeed(store, role, intent.roomId);
                    }}
                >
                    <ArrowRight />
                    {ui('continue')}
                </Button>
            </div>
        </section>
    );
}
