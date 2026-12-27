// 「需要的模组」：按这份 Rundown 用到的功能、装备和社区内容自动列出的依赖。概况页的安装包信息卡和导出向导的摘要
// 读同一条路径（M6 直接用 `readRundownPackageDependencies`），不各自拼一份。
import {useEffect, useState} from 'react';
import {nativeExportBaseDependencies} from '../../../forge/forge-release.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {selectRundownExport} from '../../../forge/map/map-export-selection.ts';
import {rundownPackageInfo} from '../../../forge/map/rundown-package.ts';
import {mtfoRecordedLevels} from '../../../forge/map/rundown-unlock.ts';
import {getLanguage} from '../../../shared/i18n/i18n.ts';
import type {MapState} from '../state/map-state.ts';
import {errorMessage} from '../../../forge/json.ts';

/** 读出整份 Rundown 打包时一定会写进清单的依赖（不含作者另加的模组）。依赖只看用到的内容：
 *  没有关卡、关卡没填完都照样列出；导出才检查关卡是否完整。读不到原版数据时抛错。 */
export async function readRundownPackageDependencies(
    state: Pick<MapState, 'doc' | 'signal'>,
    rundown: MapRundown,
    language: string,
    signal: AbortSignal
): Promise<string[]> {
    if (rundown.packageSettings?.menuMode === 'mtfo') return nativeExportBaseDependencies(mtfoRecordedLevels(rundown).size > 0);
    const native = state.doc.native;
    if (!native) throw Error('Native map data is not loaded');
    const lifetime = AbortSignal.any([signal, state.signal]);
    const [{packageDependencies}, {loadRundownEquipmentCatalog, loadRundownEquipment}, context] = await Promise.all([
        import('../map-package.ts'),
        import('../../../shared/storage/rundown-equipment.ts'),
        native.context()
    ]);
    const selection = rundown.expeditions.some(entry => entry.exportEnabled !== false) ? selectRundownExport(rundown) : {...rundown, expeditions: []};
    const catalog = await loadRundownEquipmentCatalog(lifetime),
        equipment = await loadRundownEquipment(catalog, selection, lifetime);
    // 登记的关卡全局值按包身份编译：预览带上和真正导出同一个身份（团队名-包名），否则一直报「先确定包身份」。
    const identity = rundownPackageInfo(rundown).identity;
    return packageDependencies(selection, context.data, context.catalog, context.templates, catalog, {
        equipment,
        language,
        ...(identity ? {packageTeam: identity.team, packageName: identity.name} : {})
    });
}

/** The dependency list of `rundown`, read again whenever the rundown or the state changes; `rundown` on the result says which rundown it answers for.
 *  Nothing is read while `enabled` is false (the list is not on screen yet). */
export function useRundownPackageDependencies(state: Pick<MapState, 'doc' | 'signal'>, rundown: MapRundown, enabled = true) {
    const [dependencies, setDependencies] = useState<{rundown: MapRundown; values: readonly string[]; error?: string}>();
    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        void readRundownPackageDependencies(state, rundown, getLanguage(), controller.signal).then(
            values => {
                if (!controller.signal.aborted) setDependencies({rundown, values});
            },
            error => {
                if (!controller.signal.aborted) setDependencies({rundown, values: [], error: errorMessage(error)});
            }
        );
        return () => controller.abort();
    }, [rundown, state, enabled]);
    return dependencies;
}
