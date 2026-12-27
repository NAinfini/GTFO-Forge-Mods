/** 玩家认得的敌人名，和一只敌人在这个关卡里生效的数值。
 *
 *  原版里同一种敌人（白皮、大壮……）有好几块 Enemy：休眠版、波次版、巡逻版……它们用名表里的变体名区分（「白皮 · 刷怪」）。
 *  仍然同名的几只（例如作者起了同样的名字）会拿数据逐项比较，只把真的不同的项写进标签；相同的项不重复写。
 *  数值按关卡里生效的那一份读：作者在敌人编辑器改过的变体读改后的块，没改的读原版块。 */
import {t, localized} from '../../shared/i18n/i18n.ts';
import {blockFor} from '../../forge/map/map-native-lookup.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from '../../forge/map/map-native-types.ts';
import {officialEnemyType} from '../../forge/map/map-enemy-mounts.ts';
import {enemyAbilityNames, enemyFamilyNames, enemyWaveStats, type EnemyWaveStats} from '../../forge/map/map-enemy-candidates.ts';
import {fixedEnemyTypeLabel} from '../../forge/map/map-fixed-placement.ts';

export const statNumber = (value: number | null, suffix = '') => (value === null ? '—' : Number(value.toFixed(2)).toString() + suffix);
/** 原版的冲锋距离 -1 只出现在远程 / 不近战的敌人上（射手、飞行者、母体…）：它们不会冲过来。 */
export const rushText = (value: number | null) => (value !== null && value < 0 ? t('mapWaves.noRush') : statNumber(value, ' m'));
export const sizeText = (size: EnemyWaveStats['size']) =>
    !size ? '—' : size.min === size.max ? statNumber(size.min, '×') : statNumber(size.min) + '–' + statNumber(size.max, '×');

/** 一种敌人（模型家族）的叫法：白皮、大壮……；名表里没有的家族用调用方给的原名。 */
export function enemyFamilyLabel(family: string, fallback: string): string {
    const name = enemyFamilyNames()[family];
    return name ? localized(name) : fallback;
}

/** 关卡里能刷的敌人块：作者改过的覆盖原版。 */
function enemyBlocks(game: Pick<NativeEditingDocument, 'blocks'>, data: NativeGameData): NativeDataBlock[] {
    return [...new Map([...(data.Enemy?.Blocks ?? []), ...(game.blocks.Enemy ?? [])].map(row => [row.persistentID, row])).values()];
}

/** 不看同名时的叫法：原版敌人用所有选择器共用的那一句（「白皮 · 刷怪」，`fixedEnemyTypeLabel`）；作者变体用作者起的名字。 */
function soloName(game: NativeEditingDocument, data: NativeGameData, id: number): string {
    if (officialEnemyType(id)?.family) return fixedEnemyTypeLabel(id);
    const block = blockFor(game, data, 'Enemy', id);
    return String(block?.name ?? t(block ? 'mapWaves.unnamedEnemy' : 'mapWaves.enemyMissing'));
}
/** 同名组共用的叫法：家族名（作者变体就是它自己的名字），不带数值。 */
function groupLabel(game: NativeEditingDocument, data: NativeGameData, id: number): string {
    const block = blockFor(game, data, 'Enemy', id),
        type = officialEnemyType(id),
        family = type?.family ? enemyFamilyNames()[type.family] : undefined;
    if (!family) return String(block?.name ?? t(block ? 'mapWaves.unnamedEnemy' : 'mapWaves.enemyMissing'));
    return localized(family);
}

/** 数据名里认得的词：出生方式（休眠 / 波次 / 巡逻）和几个形容。认不得的词原样写，不编意思。 */
const nameTokens = new Set([
    'Hibernate',
    'Wave',
    'Patrol',
    'Fast',
    'Boss',
    'Big',
    'Complex',
    'Infection',
    'RapidFire',
    'VS',
    'Child',
    'Bullrush',
    'Shadow',
    'Berserk',
    'Nightmare',
    'Zoomer'
]);
const tokenText = (token: string) => (nameTokens.has(token) ? t('mapWaves.enemyToken.' + token) : token);
const dataName = (game: NativeEditingDocument, data: NativeGameData, id: number) => String(blockFor(game, data, 'Enemy', id)?.name ?? id);

/** 同名几只的区别：每项只在它们之间真的不同时才写出来。 */
function facetsOf(game: NativeEditingDocument, data: NativeGameData, ids: readonly number[]): Map<number, string[]> {
    const stats = new Map(ids.map(id => [id, enemyWaveStats(game, data, id)] as const));
    const tokens = new Map(ids.map(id => [id, dataName(game, data, id).split('_').filter(Boolean)] as const));
    // 数据名常以同一个前缀开头（Striker_…）：去掉共同前缀，剩下的才是它们之间的区别。
    let common = 0;
    while (ids.every(id => (tokens.get(id)?.length ?? 0) > common + 1 && tokens.get(id)![common] === tokens.get(ids[0]!)![common])) common++;
    const rows: {key: string; value: (id: number) => string}[] = [
        {key: 'spawn', value: id => tokens.get(id)!.slice(common).map(tokenText).join(' ')},
        {
            key: 'speed',
            value: id => {
                const value = stats.get(id)!.speed;
                return value === null ? '' : t('mapWaves.enemyFacet.speed', {value: statNumber(value, '×')});
            }
        },
        {
            key: 'health',
            value: id => {
                const value = stats.get(id)!.health;
                return value === null ? '' : t('mapWaves.enemyFacet.health', {value: statNumber(value)});
            }
        },
        {
            key: 'size',
            value: id => {
                const value = stats.get(id)!.size;
                return value === null ? '' : t('mapWaves.enemyFacet.size', {value: sizeText(value)});
            }
        },
        {
            key: 'melee',
            value: id => {
                const value = stats.get(id)!.melee;
                return value === null ? '' : t('mapWaves.enemyFacet.melee', {value: statNumber(value)});
            }
        },
        {
            key: 'tentacle',
            value: id => {
                const value = stats.get(id)!.tentacle;
                return value === null ? '' : t('mapWaves.enemyFacet.tentacle', {value: statNumber(value)});
            }
        },
        {
            key: 'rush',
            value: id => {
                const value = stats.get(id)!.rush;
                return value === null ? '' : t('mapWaves.enemyFacet.rush', {value: rushText(value)});
            }
        },
        {
            key: 'abilities',
            value: id => {
                const value = stats.get(id)!.abilities;
                return value.length
                    ? t('mapWaves.enemyFacet.abilities', {value: value.map(type => t('enemy.abilitySlot.' + (enemyAbilityNames[type] ?? 'None'))).join(' / ')})
                    : '';
            }
        }
    ];
    const result = new Map<number, string[]>(ids.map(id => [id, []]));
    for (const row of rows) {
        const values = ids.map(id => row.value(id));
        if (new Set(values).size < 2) continue;
        ids.forEach((id, index) => {
            if (values[index]) result.get(id)!.push(values[index]!);
        });
    }
    return result;
}

/** 玩家认得的敌人名。同名的几只会拿原版数据比较，把真的不同的项写在名字后面（出生方式、速度、生命、体型、伤害、冲锋、能力）；
 *  比不出区别的，末尾写它的原版数据名。 */
export function enemyDisplayName(game: NativeEditingDocument, data: NativeGameData, id: number): string {
    const solo = soloName(game, data, id),
        siblings = enemyBlocks(game, data)
            .map(row => row.persistentID)
            .filter(other => other !== id && soloName(game, data, other) === solo);
    if (!siblings.length) return solo;
    const ids = [id, ...siblings].sort((a, b) => a - b),
        facets = facetsOf(game, data, ids),
        label = (other: number) => [groupLabel(game, data, other), ...facets.get(other)!].join(' · ');
    const mine = label(id);
    if (ids.every(other => other === id || label(other) !== mine)) return mine;
    const name = dataName(game, data, id),
        clash = ids.filter(other => label(other) + ' · ' + dataName(game, data, other) === mine + ' · ' + name);
    return clash.length > 1 ? mine + ' · ' + name + ' #' + id : mine + ' · ' + name;
}
