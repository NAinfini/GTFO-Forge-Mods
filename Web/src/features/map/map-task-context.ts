import type {ObjectiveContext} from '../../forge/map/map-native-objective-context.ts';
import type {MapState} from './state/map-state.ts';
import type {TaskDeviceKind, TaskRole} from '../../forge/map/map-task-roles.ts';

export function taskRoleObjective(role: TaskRole): ObjectiveContext | null {
    const target = role.choice.role;
    return 'layer' in target ? {layer: target.layer, ...(target.chainId === undefined ? {} : {chainId: target.chainId})} : null;
}

/** 只携带导航上下文；需求、数量、候选区域和设备身份仍由现有任务与放置事务拥有。 */
export async function requestTaskSetup(store: MapState, device: TaskDeviceKind, roomId: string | null, role?: TaskRole): Promise<void> {
    const previous = store.view.taskPlacement?.device === device ? store.view.taskPlacement : null;
    const objective = role ? taskRoleObjective(role) : (previous?.objective ?? null);
    const roleKey = role?.key ?? previous?.roleKey;
    store.view.taskPlacement = {device, roomId: roomId ?? previous?.roomId ?? null, ...(roleKey ? {roleKey} : {}), ...(objective ? {objective} : {})};
    // 任务在目标弹窗里编辑：弹窗换到这一项，不选中画布上的目标。
    if (objective) store.doc.native?.focusObjective(objective);
    await store.openGoal(objective ? 'placement' : 'task');
}
