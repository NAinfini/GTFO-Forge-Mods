import {useState} from 'react';
import {PencilLine} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {Checkbox} from '../../../shared/ui/checkbox.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {budgetEnemyTarget, budgetRuleType, budgetZoneRole, authoredEnemyBlock} from '../../../forge/map/map-enemy-mounts.ts';
import {resourcePackUses} from '../../../forge/map/map-fixed-placement.ts';
import {zoneOrder} from '../../../forge/map/map-zone-tree.ts';
import {zoneAliases} from '../../../forge/map/map-zone-alias.ts';
import {zoneLightDraft} from '../../../forge/map/map-zone-light.ts';
import {isRecord} from '../../../forge/json.ts';
import type {MapProject, MapZone} from '../../../forge/map/map-types.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {enemyRange, zoneEnemySum, type BalanceAnalysis} from './map-balance.ts';
import {balanceSupplyKinds, type BalanceSupplyKind} from './map-balance-inventory.ts';

type SupplyUses = {value: number | null; minimum: number};
export interface ZoneBalanceRow {
    id: string;
    name: string;
    enemies: {min: number; max: number} | null;
    spawnPoints: number | null;
    supplies: Record<BalanceSupplyKind, SupplyUses>;
    terminals: number | null;
    respawn: boolean | null;
    light: 'on' | 'off' | 'template' | null;
}

/** A configured random budget becomes one native EnemyGroup with MaxScore = count × cost (a Single, not rounded),
 * the same product the compiler writes. Fixed enemies are counted as enemies, but do not consume this random spawn score. */
function spawnPoints(project: MapProject, zone: MapZone, data: NativeGameData | null): number | null {
    let total = 0;
    for (const budget of zone.enemies) {
        if (!Number.isFinite(budget.count) || budget.count < 0) return null;
        if (!budget.count) continue;
        if (!data) return null;
        const target = budgetEnemyTarget(project, budgetRuleType(budget.enemyId, budget.typeId), budget.enemyId).target;
        if (!target) return null;
        let cost: number;
        try {
            cost = budgetZoneRole(data, target, budget.role).Cost;
            if (target.blockId) {
                const authored = authoredEnemyBlock(project, target.blockId)?.profile?.blocks['forge.eec.Property.SpawnCost'];
                if (authored !== undefined) {
                    if (!isRecord(authored)) return null;
                    const override = authored.SpawnCost;
                    if (override !== undefined) {
                        if (typeof override !== 'number' || !Number.isFinite(override) || override < 0) return null;
                        cost = override;
                    }
                }
            }
        } catch {
            return null;
        }
        if (cost < 0) return null;
        total += budget.count * cost;
        if (!Number.isFinite(total)) return null;
    }
    return total;
}

function zoneBalanceRows(project: MapProject, analysis: BalanceAnalysis | null, data: NativeGameData | null): ZoneBalanceRow[] {
    const facts = new Map((analysis?.zones ?? []).map(zone => [zone.id, zone]));
    const zones = new Map(project.zones.map(zone => [zone.id, zone]));
    return zoneOrder(project).flatMap(id => {
        const zone = zones.get(id);
        if (!zone) return [];
        // 敌人只数读平衡分析的同一份区域账本（随机、定点、原版敌群、血门与确定的波次），不在这里另算一遍。
        const observed = facts.get(id),
            enemies = observed ? zoneEnemySum(observed) : null;
        const supplies = Object.fromEntries(
            balanceSupplyKinds.map(kind => {
                const supply = observed?.supply[kind],
                    minimum = (supply?.fixed ?? 0) * resourcePackUses;
                return [
                    kind,
                    {value: supply?.random === null || supply?.random === undefined ? null : (supply.random + supply.fixed) * resourcePackUses, minimum}
                ];
            })
        ) as Record<BalanceSupplyKind, SupplyUses>;
        const placements = zone.nativeFields.TerminalPlacements;
        let light: ZoneBalanceRow['light'] = 'template';
        try {
            const draft = zoneLightDraft(zone);
            if (draft) light = draft.brightness > 0 ? 'on' : 'off';
        } catch {
            light = null;
        }
        return [
            {
                id,
                name: zoneName(project, id),
                enemies,
                spawnPoints: spawnPoints(project, zone, data),
                supplies,
                terminals: placements === undefined ? 0 : Array.isArray(placements) && placements.every(isRecord) ? placements.length : null,
                respawn:
                    zone.nativeFields.EnemyRespawning === true
                        ? true
                        : zone.nativeFields.EnemyRespawning === false || zone.nativeFields.EnemyRespawning === undefined
                          ? false
                          : null,
                light
            }
        ];
    });
}

export interface MapZoneBalanceProps {
    project: MapProject;
    analysis: BalanceAnalysis | null;
    data: NativeGameData | null;
    selectZone: (id: string) => void;
    /** 勾选的区域交给检查器多选，在那里一起改随机补给、敌人重生与灯光（同一份字段，只有一个家）。 */
    editZones: (ids: readonly string[]) => void;
}
const tx = (key: string, params?: Record<string, unknown>) => t('mapReview.zoneBalance.' + key, params);
/** 区域名：作者看到的是游戏里的区域号，写成「区域 N」；区域树还不成立时写问号。 */
const zoneName = (project: MapProject, id: string) => tx('zoneName', {n: zoneAliases(project).get(id) ?? '?'});
const display = (value: number | null) => (value === null ? '—' : String(Number(value.toFixed(2))));
/** Enemy budgets and random points are shown as configured and as exported, not rounded to two decimals. */
const exact = (value: number | null) => (value === null ? '—' : String(Number(value.toPrecision(12))));
const supplyText = ({value, minimum}: SupplyUses) => (value !== null ? display(value) : minimum > 0 ? tx('atLeast', {count: display(minimum)}) : '—');

/** 区域总表只读：点区域名在画布上选中它；勾几行后「一起改」把它们多选进检查器。 */
export function MapZoneBalance({project, analysis, data, selectZone, editZones}: MapZoneBalanceProps) {
    const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
    const rows = zoneBalanceRows(project, analysis, data),
        ids = rows.map(row => row.id),
        chosen = ids.filter(id => selected.has(id));
    const toggle = (id: string, checked: boolean) =>
        setSelected(previous => {
            const next = new Set(previous);
            if (checked) next.add(id);
            else next.delete(id);
            return next;
        });
    return (
        <section className="map-balance-block min-w-0" aria-label={tx('title')} data-zone-balance-table="">
            <div className="mb-1.5 flex min-h-7 min-w-0 items-center gap-1">
                <h3 className="m-0 flex items-center gap-1 text-ui font-medium">
                    {tx('title')}
                    <FieldHelp text={tx('help') + ' ' + tx('limits')} />
                </h3>
                <span className="min-w-0 flex-1" />
                {chosen.length > 0 && (
                    <Button size="sm" variant="secondary" data-zone-balance-edit="" onClick={() => editZones(chosen)}>
                        <PencilLine />
                        {tx('editTogether', {count: chosen.length})}
                    </Button>
                )}
            </div>
            <div className="map-balance-scroll">
                <table className="map-balance-table" aria-label={tx('title')}>
                    <thead>
                        <tr>
                            <th>
                                <Checkbox
                                    aria-label={tx('selectAll')}
                                    checked={chosen.length === ids.length && ids.length > 0}
                                    indeterminate={chosen.length > 0 && chosen.length < ids.length}
                                    onCheckedChange={checked => setSelected(checked === true ? new Set(ids) : new Set())}
                                />
                            </th>
                            <th>{tx('zone')}</th>
                            <th>{tx('enemies')}</th>
                            <th>{tx('points')}</th>
                            {balanceSupplyKinds.map(kind => (
                                <th key={kind}>{tx('supply.' + kind)}</th>
                            ))}
                            <th>{tx('terminals')}</th>
                            <th>{tx('respawn')}</th>
                            <th>{tx('lighting')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(row => (
                            <tr key={row.id} data-zone-balance-row={row.id}>
                                <td>
                                    <Checkbox
                                        aria-label={tx('selectZone', {zone: row.name})}
                                        checked={selected.has(row.id)}
                                        onCheckedChange={checked => toggle(row.id, checked === true)}
                                    />
                                </td>
                                <th scope="row">
                                    <Button variant="link" size="xs" onClick={() => selectZone(row.id)}>
                                        {row.name}
                                    </Button>
                                </th>
                                <td data-label={tx('enemies')}>{row.enemies ? enemyRange(row.enemies) : '—'}</td>
                                <td data-label={tx('points')}>{exact(row.spawnPoints)}</td>
                                {balanceSupplyKinds.map(kind => (
                                    <td key={kind} data-label={tx('supply.' + kind)}>
                                        {supplyText(row.supplies[kind])}
                                    </td>
                                ))}
                                <td data-label={tx('terminals')}>{display(row.terminals)}</td>
                                <td data-label={tx('respawn')}>{row.respawn === null ? '—' : tx(row.respawn ? 'on' : 'off')}</td>
                                <td data-label={tx('lighting')}>{row.light === null ? '—' : tx(row.light)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
