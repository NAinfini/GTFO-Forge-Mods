/** 一波敌人的档位：每种敌人一行，写明档位和它的实际数值。
 *
 *  数值按关卡里生效的那一份读：作者在敌人编辑器改过的变体读改后的块，没改的读原版块。
 *  点数波次的只数由游戏按点数现场抽，给不出准确数目，这一列如实写“按点数”，不编一个数。 */
import './map-wave-roster.css';
import {t} from '../../shared/i18n/i18n.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../forge/map/map-native-types.ts';
import {enemyDisplayName, enemyFamilyLabel, rushText, sizeText, statNumber} from './map-enemy-label.ts';
import {enemyWaveStats} from '../../forge/map/map-enemy-candidates.ts';
import {MapInfo} from './map-info.tsx';

export {enemyDisplayName, enemyFamilyLabel};

export interface WaveRosterRow {
    enemyId: number;
    /** 点数波次里这只敌人占的档位（弱小 / 普通 / 特殊 / 精英 / 首领）。 */
    role?: string;
}

/** 点数波次里同一只敌人占几个档位时，合成一行、档位并列写。 */
function mergeRows(rows: readonly WaveRosterRow[]): WaveRosterRow[] {
    const merged = new Map<number, WaveRosterRow>();
    for (const row of rows) {
        const seen = merged.get(row.enemyId);
        if (!seen) {
            merged.set(row.enemyId, {...row});
            continue;
        }
        if (row.role && row.role !== seen.role) seen.role = seen.role ? seen.role + ' · ' + row.role : row.role;
    }
    return [...merged.values()];
}

export function WaveRoster({game, data, rows: input}: {game: NativeEditingDocument; data: NativeGameData; rows: readonly WaveRosterRow[]}) {
    const rows = mergeRows(input);
    if (!rows.length) return <p className="map-wave-roster-empty">{t('mapWaves.noEnemies')}</p>;
    return (
        <section className="map-wave-roster" aria-label={t('mapWaves.roster')}>
            <header>
                <span>{t('mapWaves.roster')}</span>
                <MapInfo title={t('mapWaves.aboutStats')}>{t('mapWaves.statsHelp')}</MapInfo>
            </header>
            <ul>
                {rows.map(row => {
                    const stats = enemyWaveStats(game, data, row.enemyId);
                    const cells: [string, string][] = [
                        ['health', statNumber(stats.health)],
                        ['weakspot', statNumber(stats.weakspot, '×')],
                        ['armor', statNumber(stats.armor, '×')],
                        ['melee', statNumber(stats.melee)],
                        ...(stats.tentacle ? [['tentacle', statNumber(stats.tentacle)] as [string, string]] : []),
                        ['speed', statNumber(stats.speed, '×')],
                        ['rush', rushText(stats.rush)],
                        ['size', sizeText(stats.size)]
                    ];
                    return (
                        <li key={row.enemyId} data-wave-enemy={row.enemyId} data-wave-authored={stats.authored || undefined}>
                            <div className="map-wave-roster-title">
                                <strong>{enemyDisplayName(game, data, row.enemyId)}</strong>
                                {stats.authored ? <em className="map-wave-roster-variant">{t('mapWaves.variant')}</em> : null}
                                {row.role ? <small>{row.role}</small> : null}
                                <span data-wave-count="points">{t('mapWaves.byPoints')}</span>
                            </div>
                            <dl>
                                {cells.map(([id, value]) => (
                                    <div key={id} data-wave-stat={id}>
                                        <dt>{t('mapWaves.' + id)}</dt>
                                        <dd>{value}</dd>
                                    </div>
                                ))}
                            </dl>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
