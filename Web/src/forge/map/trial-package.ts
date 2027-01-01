// 本地工坊「装进游戏」装的试装包（FORGE-FRAMEWORK §3.7「试装的包身份」）：队名固定，工坊设置与导出页都按它认。
// 桌面主进程也引用，所以这里不带别的依赖。
export const trialTeam = 'ForgeLocal';

/** 工坊装进一个档案、还留在那里的试装包。菜单字段读自它的 rundown.forge；纯 MTFO 的包没有这个文件，`menuMode` 是 `mtfo`。 */
export interface InstalledTrialPackage {
    package: string;
    title: string | null;
    menuMode: 'slot' | 'single' | 'mtfo' | null;
    menuSlot: number | null;
    modified: string;
}
/** 没删掉的试装包和后端给的原因代码。 */
export interface TrialRemoval {
    removed: string[];
    failed: {package: string; code: string}[];
}

/** 装 `target` 之前该先删掉的试装包：同一件作品自己的那一个（`own`），或在主菜单上和它只能留一个的。游戏对两个包的取舍：
 *  同一格只载入一个；`single` 独占整个主菜单；纯 MTFO 一次只能有一份。 */
export function trialConflicts<T extends Pick<InstalledTrialPackage, 'package' | 'menuMode' | 'menuSlot'>>(
    installed: readonly T[],
    target: {package: string; own?: string; menuMode: 'slot' | 'single' | 'mtfo'; menuSlot?: number}
): T[] {
    return installed.filter(row => {
        if (row.package === target.package) return false;
        if (row.package === target.own) return true;
        if (row.menuMode === null) return false;
        if (row.menuMode === 'mtfo' || target.menuMode === 'mtfo') return row.menuMode === target.menuMode;
        return row.menuMode === 'single' || target.menuMode === 'single' || row.menuSlot === target.menuSlot;
    });
}
