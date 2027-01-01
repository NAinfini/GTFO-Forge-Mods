import {graphEnumSets} from '../generated/wire.ts';
import {formatVersion} from '../forge-version.ts';
import {rowListProblems, deepCopyForgeJson} from '../json.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {MapProject} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** 一件可以背到背上的大件：换手按键、背着时的移动速度倍率、捡起要按住几秒（不写就是游戏原来的时间）。 */
export interface MapCarryOnBackItem {
    itemId: number;
    key: string;
    moveSpeed: number;
    holdSeconds?: number;
}
export const carryOnBackDefaults: Omit<MapCarryOnBackItem, 'itemId'> = {key: 'v', moveSpeed: 0.7};
const documentPath = mapPluginFolder + '/forge/carry-on-back.forge';
const maxFloat = 3.4028234663852886e38;

export function carryOnBackProblems(value: unknown): string[] {
    const seen = new Set<number>();
    return rowListProblems(value, ['itemId', 'key', 'moveSpeed', 'holdSeconds'], (row, problems) => {
        if (typeof row.itemId !== 'number' || !Number.isInteger(row.itemId) || row.itemId <= 0) problems.push('item');
        else if (seen.has(row.itemId)) problems.push('duplicate_item');
        else seen.add(row.itemId);
        if (!graphEnumSets.key_code.includes(row.key as never)) problems.push('key');
        // The game reads both as a 32-bit float; the native speed step multiplies by the rate and the pick-up step has no time limit.
        if (typeof row.moveSpeed !== 'number' || !(row.moveSpeed > 0 && row.moveSpeed <= maxFloat)) problems.push('move_speed');
        if (row.holdSeconds !== undefined && (typeof row.holdSeconds !== 'number' || !(row.holdSeconds >= 0 && row.holdSeconds <= maxFloat)))
            problems.push('hold');
    });
}
export function carryOnBackProblemText(problem: string): string {
    return t('mapLevel.carryOnBack.errors.' + problem);
}

/** 编辑器和教程生成器写同一行完整设置。 */
export function setMapCarryOnBack(project: MapProject, setting: MapCarryOnBackItem): void {
    const rows = [...(project.carryOnBack ?? []).filter(row => row.itemId !== setting.itemId), deepCopyForgeJson(setting)];
    const problems = carryOnBackProblems(rows);
    if (problems.length) throw Error(problems.map(carryOnBackProblemText).join('\n'));
    project.carryOnBack = rows;
}
export function removeMapCarryOnBack(project: MapProject, itemId: number): void {
    const rows = (project.carryOnBack ?? []).filter(row => row.itemId !== itemId);
    if (rows.length) project.carryOnBack = rows;
    else delete project.carryOnBack;
}

export function collectCarryOnBackDocuments(levels: readonly {project: MapProject; reference: string}[]): Record<string, string> {
    const rows = levels
        .filter(level => level.project.carryOnBack?.length)
        .map(({project, reference}) => {
            const problems = carryOnBackProblems(project.carryOnBack);
            if (problems.length) throw Error(problems.map(carryOnBackProblemText).join('\n'));
            return {level: reference, items: deepCopyForgeJson(project.carryOnBack!)};
        });
    return rows.length ? {[documentPath]: JSON.stringify({schemaVersion: formatVersion, levels: rows}) + '\n'} : {};
}
