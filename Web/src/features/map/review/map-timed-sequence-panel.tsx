/** 限时终端序列目标的一张卡：作者只勾选“能从哪些区域的终端里挑”，具体用哪几台由游戏自己挑。
 *  写入时每一组候选（原版 `ZonePlacementDatas`）都是同一批区域，并关掉按场景对象名指定来源终端。
 *  外层组序号与序列里第几台终端的对应关系未实测，所以不再让作者逐组配置。 */
import {Timer} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {editObjectivePlacements, editTimedTerminalObjective} from '../../../forge/map/map-native-objective.ts';
import type {ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import {CheckField} from '../inspector/map-fields.tsx';
import {MapPanelSection} from '../map-info.tsx';
import {objectivePlacementGroups} from '../map-native-objective-model.ts';
import {zonePositionWeights} from '../../../forge/map/map-zone-position.ts';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.timedSequence.' + key, params as never);

export function TimedSequencePanel({
    data,
    target,
    reference,
    objective,
    zones,
    zoneName,
    mutate
}: {
    data: NativeGameData;
    target: ObjectiveContext;
    reference: NativeBlock;
    objective: NativeBlock;
    zones: readonly NativeBlock[];
    zoneName: (index: number) => string;
    mutate: NativeMutate;
}) {
    const needed = Math.max(1, nativeNumber(objective.TimedTerminalSequence_NumberOfTerminals) ?? 1);
    const placements = objectivePlacementGroups(reference.ZonePlacementDatas);
    const groups = placements.map(group => group.map(candidate => candidate.LocalIndex));
    const chosen = new Set(groups.flat());
    // 候选身份属于每个组里的记录；同一区域在不同组也不能共用记录。
    const holders = zones.flatMap(zone => {
        const index = nativeNumber(zone.LocalIndex);
        return index === undefined || zone.ForbidTerminalsInZone === true ? [] : [{index, terminals: nativeObjects(zone.TerminalPlacements).length}];
    });
    const mixed = groups.some(group => group.length !== chosen.size || group.some(index => !chosen.has(index)));
    const named = objective.TimedTerminalSequence_UseFilterForSourceTerminalPicking === true;
    const total = holders.filter(zone => chosen.has(zone.index)).reduce((sum, zone) => sum + zone.terminals, 0);
    const toggle = (index: number, on: boolean) => {
        const next = holders.map(zone => zone.index).filter(zoneIndex => (zoneIndex === index ? on : chosen.has(zoneIndex)));
        const candidates = Array.from({length: Math.max(groups.length, needed)}, (_, index) =>
            next.map(LocalIndex => {
                const kept = placements[index]?.find(candidate => candidate.LocalIndex === LocalIndex);
                return kept ? structuredClone(kept) : {DimensionIndex: 0, LocalIndex, Weights: zonePositionWeights('any')};
            })
        );
        mutate(draft => {
            editObjectivePlacements(draft, data, target, candidates);
            editTimedTerminalObjective(draft, data, target, {useSourceFilter: false, sourceFilter: ''});
        });
    };
    return (
        <MapPanelSection title={ts('title')} icon={<Timer />} help={ts('help')} data-timed-sequence-panel="">
            {holders.map(zone => (
                <CheckField
                    key={zone.index}
                    label={ts('zone', {zone: zoneName(zone.index), n: zone.terminals})}
                    checked={chosen.has(zone.index)}
                    onCommit={value => toggle(zone.index, value)}
                />
            ))}
            {!holders.length ? (
                <p role="alert" className="map-help">
                    {ts('noHolders')}
                </p>
            ) : !chosen.size ? (
                <p role="alert" className="map-help">
                    {ts('noZone')}
                </p>
            ) : (
                <p className="map-help" data-timed-sequence-summary="">
                    {ts('summary', {zones: chosen.size, total, needed})}
                </p>
            )}
            {chosen.size > 0 && total < needed ? (
                <p role="alert" className="map-help">
                    {ts('tooFew')}
                </p>
            ) : null}
            {mixed ? <p className="map-help">{ts('mixed')}</p> : null}
            {named ? <p className="map-help">{ts('named')}</p> : null}
            <p className="map-help">{ts('unverified')}</p>
        </MapPanelSection>
    );
}
