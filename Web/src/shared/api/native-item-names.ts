import {loadGameCatalog, loadNativeTable} from '../../forge/map/editor-game-data.ts';
import {fixedItemCatalog} from '../../forge/map/map-fixed-placement.ts';

/** 物品编号 → 游戏里的物品名。只读原版数据里的物品表（与地图工坊同一份文件、同样核对哈希），
 *  给不带地图编辑器的页面（行为编辑器的对象选择器）显示物品名，而不是编号。读一次，之后共用。 */
let names: Promise<ReadonlyMap<number, string>> | null = null;
export function loadItemNames(): Promise<ReadonlyMap<number, string>> {
    return (names ??= (async () => {
        const catalog = await loadGameCatalog();
        if (!catalog.files.Item) return new Map();
        const items = await loadNativeTable(catalog, 'Item');
        return new Map(fixedItemCatalog(items.Blocks).map(item => [item.itemId, item.publicName]));
    })().catch(error => {
        names = null;
        throw error;
    }));
}
