/** 放置物的分组：触发区、放置模型和交互点各自可以写一个组名。行为里「选取同组放置物」按组名一次选中全部，
 *  触发器的来源筛选写 `group:<组名>` 时导出展开成该组每个对象的地址。组名规则与模组 `MapObjectGroup` 一致。 */
import {placedModelAddress} from '../map-object-address.ts';
import {interactionPointAddress, triggerZoneAddress} from './map-object-address.ts';

/** 模组 `MapObjectGroup.Rule`（Mods/ForgeEngine/Map/Objects/MapObjectGroup.cs）读组名的上限，超出的游戏不认。 */
export const groupMaximumLength = 256;

type GroupedProject = {
    triggerZones?: readonly {id: string; group?: string}[];
    placedModels?: readonly {id: string; group?: string}[];
    interactionPoints?: readonly {id: string; group?: string}[];
};

/** 编辑框里写的组名，去掉首尾空白；空的就是不分组。 */
export const mapObjectGroupName = (value: string): string | undefined => value.trim() || undefined;

/** 文档里存的组名能不能被游戏读：非空、无首尾空白、不超过 256 个可打印字符。 */
export const mapObjectGroupValid = (value: unknown): boolean =>
    typeof value === 'string' && value.length > 0 && value.length <= groupMaximumLength && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);

/** 本关所有写过的组名，按字母序。 */
export function mapObjectGroups(project: GroupedProject): string[] {
    const names = new Set<string>();
    for (const row of [...(project.triggerZones ?? []), ...(project.placedModels ?? []), ...(project.interactionPoints ?? [])])
        if (row.group) names.add(row.group);
    return [...names].sort((a, b) => a.localeCompare(b));
}

/** 一个组在本关的全部对象地址（触发区、放置模型、交互点）。 */
export function mapObjectGroupAddresses(project: GroupedProject, group: string): string[] {
    const addresses: (string | null)[] = [];
    for (const row of project.triggerZones ?? []) if (row.group === group) addresses.push(triggerZoneAddress(row.id));
    for (const row of project.placedModels ?? []) if (row.group === group) addresses.push(placedModelAddress(row.id));
    for (const row of project.interactionPoints ?? []) if (row.group === group) addresses.push(interactionPointAddress(row.id));
    return addresses.filter((address): address is string => address !== null);
}
