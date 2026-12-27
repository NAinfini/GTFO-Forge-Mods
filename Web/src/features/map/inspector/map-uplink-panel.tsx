import {mapControlsVisible} from '../../../forge/map/map-fields.ts';
import {MapField} from './map-fields.tsx';
/** 上行（普通 / 腐化）目标的一张卡：要几台上行终端、每台从哪个区域的哪一段来、验证几轮，以及上行时的敌潮与出怪方位。
 *  每台上行终端对应一组候选区域（原版 `ZonePlacementDatas` 的第 i 组；外层序号与第 i 台的对应关系未实测），
 *  游戏在候选区域里挑一台终端做上行。改动只替换被改的候选，保留维度、位置权重和超出台数的组。 */
import {Plus, Radio, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeGameData, type NativeGameDocument} from '../../../forge/map/map-native-types.ts';
import {editObjectivePlacements, editUplinkObjective} from '../../../forge/map/map-native-objective.ts';
import type {ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';

import {MapPanelSection} from '../map-info.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {objectivePlacementGroups, parameterWavePositions, type NativeObjectivePlacement} from '../map-native-objective-model.ts';
import {zonePositionWeights} from '../../../forge/map/map-zone-position.ts';
import {ZonePositionField} from '../map-zone-position-field.tsx';
import type {NativeMutate} from './map-native-editor-model.ts';
import {waveEstimate, waveEstimateText} from './map-scout-panel.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.uplink.' + key, params as never);

export function UplinkPanel({
    type,
    game,
    data,
    target,
    reference,
    objective,
    zones,
    zoneName,
    mutate
}: {
    type: 8 | 13;
    game: NativeGameDocument;
    data: NativeGameData;
    target: ObjectiveContext;
    reference: NativeBlock;
    objective: NativeBlock;
    zones: readonly NativeBlock[];
    zoneName: (index: number) => string;
    mutate: NativeMutate;
}) {
    const terminals = Math.max(1, nativeNumber(objective.Uplink_NumberOfTerminals) ?? 1),
        rounds = nativeNumber(objective.Uplink_NumberOfVerificationRounds) ?? 0;
    const groups = objectivePlacementGroups(reference.ZonePlacementDatas);
    const holders = zones.filter(zone => zone.ForbidTerminalsInZone !== true);
    const zoneChoices = holders.flatMap(zone => {
        const index = nativeNumber(zone.LocalIndex);
        return index === undefined ? [] : [[String(index), zoneName(index)] as const];
    });
    const current = Array.from({length: terminals}, (_, index) => groups[index] ?? []);
    const writeGroups = (next: NativeObjectivePlacement[][]) =>
        mutate(draft => editObjectivePlacements(draft, data, target, [...next, ...groups.slice(terminals)]));
    const editGroup = (index: number, edit: (row: NativeObjectivePlacement[]) => NativeObjectivePlacement[]) =>
        writeGroups(current.map((row, i) => (i === index ? edit(row) : row)));
    const change = (index: number, at: number, patch: {LocalIndex?: number; Weights?: Record<string, number>}) =>
        editGroup(index, row => row.map((old, j) => (j === at ? {...old, ...patch} : old)));
    const setCount = (count: number) => mutate(draft => editUplinkObjective(draft, data, target, {terminalCount: count}));
    const activation = nativeObjects(objective.WavesOnActivate),
        waves = activation.length;
    const estimate = waveEstimateText(
        waveEstimate(
            activation.map(wave => ({
                settings: blockFor(game, data, 'SurvivalWaveSettings', nativeNumber(wave.WaveSettings) ?? 0),
                population: blockFor(game, data, 'SurvivalWavePopulation', nativeNumber(wave.WavePopulation) ?? 0)
            }))
        )
    );
    const where = parameterWavePositions.find(([value]) => value === nativeNumber(objective.Uplink_WaveSpawnType));
    const missing = current.some(group => !group.length);
    return (
        <MapPanelSection
            title={ts(type === 13 ? 'titleCorrupted' : 'title')}
            icon={<Radio />}
            help={ts(type === 13 ? 'helpCorrupted' : 'help')}
            data-uplink-panel={type}
        >
            <div className="map-field-pair">
                <MapField control="map-uplink-panel.uplink.terminals" value={terminals} onCommit={setCount} />
                <MapField
                    control="map-uplink-panel.uplink.rounds"
                    value={rounds}
                    onCommit={value => mutate(draft => editUplinkObjective(draft, data, target, {verificationRounds: value}))}
                />
            </div>
            <p className="map-help">{ts('summary', {terminals, rounds, total: terminals * rounds, count: terminals * rounds})}</p>
            {current.map((group, index) => (
                <PropertyGroup
                    key={index}
                    data-uplink-terminal={index}
                    title={type === 13 && index === terminals - 1 && terminals > 1 ? ts('receiver') : ts('terminalTitle', {n: index + 1})}
                    help={ts('terminalHelp')}
                >
                    {group.map((candidate, at) => {
                        const dimension = candidate.DimensionIndex ?? 0,
                            here = mapControlsVisible('map-uplink-panel.visible.1', {dimension});
                        return (
                            <PropertyGroup
                                key={at}
                                data-uplink-candidate={at}
                                title={ts('candidateTitle', {n: at + 1})}
                                meta={here ? zoneChoices.find(([value]) => value === String(candidate.LocalIndex))?.[1] : undefined}
                                actions={
                                    <IconButton
                                        variant="destructive-ghost"
                                        size="icon-xs"
                                        label={ts('removeZone')}
                                        icon={<Trash2 />}
                                        onClick={() => editGroup(index, row => row.filter((_, j) => j !== at))}
                                    />
                                }
                            >
                                {here ? (
                                    <MapField
                                        control="map-uplink-panel.uplink.zone"
                                        value={String(candidate.LocalIndex)}
                                        choices={zoneChoices}
                                        onCommit={value => change(index, at, {LocalIndex: Number(value)})}
                                    />
                                ) : (
                                    <p className="map-help">{ts('otherDimension', {dimension, zone: candidate.LocalIndex})}</p>
                                )}
                                <ZonePositionField
                                    weights={candidate.Weights}
                                    onCommit={weights => change(index, at, {Weights: {...candidate.Weights, ...weights}})}
                                />
                            </PropertyGroup>
                        );
                    })}
                    {!group.length ? (
                        <p role="alert" className="map-help">
                            {ts('noZone')}
                        </p>
                    ) : null}
                    <Button
                        size="sm"
                        variant="secondary"
                        className="justify-self-start"
                        disabled={!zoneChoices.length}
                        onClick={() => {
                            const first = zoneChoices.find(
                                ([value]) => !group.some(candidate => (candidate.DimensionIndex ?? 0) === 0 && candidate.LocalIndex === Number(value))
                            );
                            if (first)
                                editGroup(index, row => [...row, {DimensionIndex: 0, LocalIndex: Number(first[0]), Weights: zonePositionWeights('any')}]);
                        }}
                    >
                        <Plus />
                        {ts('addZone')}
                    </Button>
                </PropertyGroup>
            ))}
            <p className="map-help" data-uplink-waves="">
                {waves
                    ? ts('waves', {n: waves, where: where ? t(where[1]) : ts('whereUnknown')}) + (estimate ? ts('wavesEstimate', {estimate}) : '')
                    : ts('noWaves')}
            </p>
            {type === 13 ? <p className="map-help">{ts('corruptedUnverified')}</p> : null}
        </MapPanelSection>
    );
}
