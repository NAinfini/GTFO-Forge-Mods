import {ArrowUp, ArrowDown, Copy, Trash2, Zap} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {ChoiceField, NumberInput} from './map-fields.tsx';
import {enemyGroupSettingChoices} from './map-enemy-group-settings.tsx';
import {nativeEnum, nativeField} from '../../../forge/map/native-schema.ts';
import {setZoneScoutWave} from '../../../forge/map/map-waves.ts';
import {
    setZoneEnemyPopulation,
    usableEnemyGroups,
    zoneEnemyPopulationRows,
    zoneRowDifficulties,
    zoneRowGroupTypes,
    type MapZonePopulationRow
} from '../../../forge/map/map-zone-population.ts';
import {chooseReinforcement} from '../level/map-reinforcements.tsx';
import {useNativePanel} from '../state/map-panel-data.ts';
import type {MapZone} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import {enemyRuleId} from '../../../forge/map/map-spawn-rules.ts';

export function ZonePopulationPanel({store, zone}: {store: MapState; zone: MapZone}) {
    const rows = zoneEnemyPopulationRows(zone),
        waves = store.doc.project?.waves ?? [];
    const {data, view} = useNativePanel(store),
        groups = data && view ? usableEnemyGroups(data, view) : [];
    const commit = (next: MapZonePopulationRow[]) => store.change(project => setZoneEnemyPopulation(project, zone.id, next));
    const edit = (index: number, patch: Partial<Pick<MapZonePopulationRow, 'GroupType' | 'Difficulty' | 'Distribution' | 'DistributionValue'>>) =>
        commit(rows.map((row, i) => (i === index ? {...row, ...patch} : row)));
    const move = (index: number, to: number) => {
        const next = [...rows];
        [next[index], next[to]] = [next[to], next[index]];
        commit(next);
    };
    const title = t('mapNativeChecks.zonePopulation.title');
    const distribution = nativeEnum(nativeField('EnemySpawningData', 'Distribution')!.type)!.members.map(member => ({
        value: String(member.value),
        label:
            member.name === 'None'
                ? t('mapNativeChecks.zonePopulation.none')
                : member.name === 'Force_One'
                  ? t('mapNativeChecks.zonePopulation.forceOne')
                  : t('mapNativeChecks.zonePopulation.relative')
    }));
    const scoutWaveChoices = [{value: '', label: t('mapLevel.scoutInheritTypeOrDefault')}, ...waves.map(w => ({value: w.id, label: w.name}))];
    return (
        <section className="grid min-w-0 gap-2 px-3 py-2" aria-label={title} data-zone-population="">
            <div className="grid min-w-0 gap-1 pb-1" data-zone-scout-wave="">
                <ChoiceField
                    label={t('mapLevel.scoutZoneWaveLabel')}
                    help={t('mapLevel.scoutZoneWaveHelp')}
                    value={zone.scoutWave ?? ''}
                    choices={scoutWaveChoices}
                    onCommit={value => store.change(project => setZoneScoutWave(project, zone.id, value || null))}
                />
                {zone.scoutWave ? (
                    <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => chooseReinforcement(store, zone.scoutWave!)}>
                        {t('mapLevel.scoutJumpWave')}
                    </Button>
                ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="m-0 inline-flex items-center gap-1 text-ui font-medium">
                    {title}
                    <FieldHelp text={t('mapNativeChecks.zonePopulation.help')} />
                </h4>
                <Button size="sm" variant="secondary" onClick={() => commit([...rows, {GroupType: 0, Difficulty: 0, Distribution: 2, DistributionValue: 1}])}>
                    {t('mapNativeChecks.zonePopulation.add')}
                </Button>
            </div>

            {rows.map((row, index) => (
                <PropertyGroup
                    key={index}
                    data-population-row={index}
                    title={t('mapNativeChecks.zonePopulation.row', {n: index + 1})}
                    actions={
                        <>
                            {(() => {
                                const ruleId = row.Distribution === 0 ? null : enemyRuleId(zone.id, row.GroupType, row.Difficulty);
                                return (
                                    <IconButton
                                        label={t('mapInspector.enemyRuleBehavior')}
                                        icon={<Zap />}
                                        size="icon-xs"
                                        disabled={!ruleId}
                                        onClick={() => {
                                            if (ruleId) void store.setSelection({type: 'enemy-rule', id: ruleId, zoneId: zone.id});
                                        }}
                                    />
                                );
                            })()}
                            <IconButton
                                label={t('mapNativeChecks.zonePopulation.up')}
                                icon={<ArrowUp />}
                                size="icon-xs"
                                disabled={index === 0}
                                onClick={() => move(index, index - 1)}
                            />
                            <IconButton
                                label={t('mapNativeChecks.zonePopulation.down')}
                                icon={<ArrowDown />}
                                size="icon-xs"
                                disabled={index === rows.length - 1}
                                onClick={() => move(index, index + 1)}
                            />
                            <IconButton
                                label={t('mapNativeChecks.zonePopulation.duplicate')}
                                icon={<Copy />}
                                size="icon-xs"
                                onClick={() => commit([...rows.slice(0, index + 1), {...row}, ...rows.slice(index + 1)])}
                            />
                            <IconButton
                                label={t('mapNativeChecks.zonePopulation.delete')}
                                icon={<Trash2 />}
                                variant="destructive-ghost"
                                size="icon-xs"
                                onClick={() => commit(rows.filter((_, i) => i !== index))}
                            />
                        </>
                    }
                >
                    <ChoiceField
                        label={t('mapPackageUi.enemyGroupType')}
                        value={String(row.GroupType)}
                        choices={enemyGroupSettingChoices('EnemyGroup', 'Type', row.GroupType, zoneRowGroupTypes)}
                        onCommit={value => {
                            const type = Number(value),
                                allowed = zoneRowDifficulties(groups, type);
                            edit(index, {GroupType: type, ...(allowed.has(row.Difficulty) || !allowed.size ? {} : {Difficulty: Math.min(...allowed)})});
                        }}
                    />
                    <ChoiceField
                        label={t('mapPackageUi.enemyGroupDifficulty')}
                        value={String(row.Difficulty)}
                        choices={enemyGroupSettingChoices('EnemyGroup', 'Difficulty', row.Difficulty, zoneRowDifficulties(groups, row.GroupType))}
                        onCommit={value => edit(index, {Difficulty: Number(value)})}
                    />
                    <ChoiceField
                        label={t('mapNativeChecks.zonePopulation.mode')}
                        value={String(row.Distribution)}
                        choices={distribution}
                        onCommit={value => edit(index, {Distribution: Number(value)})}
                    />
                    <NumberInput
                        label={t('mapNativeChecks.zonePopulation.value')}
                        help={row.Distribution === 2 ? t('mapNativeChecks.zonePopulation.valueRelative') : t('mapNativeChecks.zonePopulation.valueStored')}
                        value={row.DistributionValue}
                        onCommit={value => edit(index, {DistributionValue: value})}
                    />
                </PropertyGroup>
            ))}
        </section>
    );
}
