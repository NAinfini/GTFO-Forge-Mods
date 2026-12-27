import {t} from '../../shared/i18n/i18n.ts';
import {nativeNumber} from '../../forge/map/map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from '../../forge/map/map-native-types.ts';
import type {NativeBlock} from '../../forge/map/map-types.ts';
import {enemyDisplayName} from './map-wave-roster.tsx';

const roles = [
    ['WaveRoleWeakling', 'mapDoorInspector.weakling'],
    ['WaveRoleStandard', 'mapDoorInspector.standard'],
    ['WaveRoleSpecial', 'mapDoorInspector.special'],
    ['WaveRoleMiniBoss', 'mapDoorInspector.miniBoss'],
    ['WaveRoleBoss', 'mapDoorInspector.boss']
] as const;

/** 原版人口表只列敌人和档位，不从原生行数推断敌人只数。 */
export function populationRows(population: NativeBlock | undefined) {
    return roles.flatMap(([key, label]) => {
        const enemyId = nativeNumber(population?.[key]);
        return enemyId ? [{enemyId, role: t(label)}] : [];
    });
}

/** 敌人组合按里面的敌人叫：玩家认得“白皮 · 大壮”，不认得数据块名。 */
export function populationTitle(game: NativeEditingDocument, data: NativeGameData, population: NativeBlock | undefined): string {
    const names = [...new Set(populationRows(population).map(row => enemyDisplayName(game, data, row.enemyId)))];
    return names.length ? names.join(' · ') : String(population?.name ?? t('mapInspector.objectiveWaveNoEnemies'));
}
