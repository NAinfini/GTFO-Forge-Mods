import {queryOptions} from '@tanstack/react-query';
import {workshopCatalogInputs, workshopCatalogResource} from '../../forge/equipment/workshop-data.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {buildGuideCombatEquipment, guideCombatEnemies} from './guide-combat-data.ts';

export type GuideCombatReference = Awaited<ReturnType<typeof loadGuideCombatReference>>;
/** 攻略数值目录与工具箱共用的一份查询：同一缓存，换页不重下。 */
export const guideCombatQuery = queryOptions({
    queryKey: ['level-guide', 'combat'],
    queryFn: ({signal}) => loadGuideCombatReference(signal),
    staleTime: Infinity
});

export async function loadGuideCombatReference(signal?: AbortSignal) {
    const [enemies] = await Promise.all([guideCombatEnemies.load(signal), preloadDataResources(workshopCatalogInputs, signal)]);
    // 与工坊同一份目录读取：同一页只解析一次。
    const catalog = await workshopCatalogResource.load(signal),
        equipment = buildGuideCombatEquipment(catalog);
    return {...equipment, catalog, enemies};
}
