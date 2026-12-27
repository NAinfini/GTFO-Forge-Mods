import type {ReactNode} from 'react';
import {ListOrdered} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {resolveObjectiveContext, type ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import {
    objectiveRounds,
    setObjectiveRound,
    setObjectiveRoundOption,
    uplinkNativeWaits,
    type TimedRound,
    type UplinkRound
} from '../../../forge/map/map-objective-rounds.ts';
import {sceneScans} from '../../../forge/map/map-native-scene-scan.ts';
import {nativeNumber} from '../../../forge/map/map-native-values.ts';
import type {NativeGameData, NativeGameDocument} from '../../../forge/map/map-native-types.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import {MapPanelSection} from '../map-info.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {CheckField, MapField} from './map-fields.tsx';
import type {NativeMutate} from './map-native-editor-model.ts';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.objectiveRounds.' + key, params as never);
type Props = {game: NativeGameDocument; data: NativeGameData; target: ObjectiveContext; objective: NativeBlock; mutate: NativeMutate};

function useRoundEdits({game, data, target, mutate}: Props) {
    const id = resolveObjectiveContext(game, data, target).objective?.persistentID;
    const edit = (change: (objective: NativeBlock) => void) => {
        if (id === undefined) throw Error(t('map.changedProject'));
        mutate(draft => editNativeBlock(draft, data, 'WardenObjective', id, change));
    };
    // 扫描从关卡里摆好的场景扫描里选；不选就是这一轮不用扫描。
    const scanChoices = [
        ['', ts('noScan')] as const,
        ...sceneScans(game, data).flatMap((row, index) => {
            const id = row.placement.authorId;
            return id ? [[id, ts('scanChoice', {n: index + 1, zone: row.zoneIndex})] as const] : [];
        })
    ];
    return {edit, scanChoices};
}

/** 和原版一样的值不存：字段显示的总是这一轮实际用的时长。 */
const override = (value: number, native: number) => (value === native ? undefined : value);

function ScanPrompt({objective, edit}: {objective: NativeBlock; edit: (change: (objective: NativeBlock) => void) => void}) {
    return (
        <MapField
            control="map-objective-rounds.scanPrompt"
            value={objectiveRounds(objective).scanPrompt ?? ''}
            onCommit={value => edit(row => setObjectiveRoundOption(row, {scanPrompt: value || undefined}))}
        />
    );
}

/** 一轮一项：轮次标题加这一轮的字段。 */
function RoundList({count, fields}: {count: number; fields: (round: number) => ReactNode}) {
    if (!count) return null;
    return Array.from({length: count}, (_, round) => (
        <PropertyGroup key={round} title={ts('round', {n: round + 1})} data-objective-round={round}>
            {fields(round)}
        </PropertyGroup>
    ));
}

export function UplinkRoundsPanel(props: Props) {
    const {objective} = props,
        {edit, scanChoices} = useRoundEdits(props);
    const count = nativeNumber(objective.Uplink_NumberOfVerificationRounds) ?? 0,
        rows = objectiveRounds(objective).uplink ?? [];
    const set = (round: number, patch: Partial<UplinkRound>) => edit(row => setObjectiveRound(row, 'uplink', round, patch));
    return (
        <MapPanelSection title={ts('uplinkTitle')} icon={<ListOrdered />} help={ts('uplinkHelp')} data-objective-rounds="uplink">
            <RoundList
                count={count}
                fields={round => {
                    const row = rows.find(entry => entry.round === round);
                    return (
                        <>
                            <MapField
                                control="map-objective-rounds.uplinkStart"
                                value={row?.startSeconds ?? uplinkNativeWaits.startSeconds}
                                onCommit={value => set(round, {startSeconds: override(value, uplinkNativeWaits.startSeconds)})}
                            />
                            <MapField
                                control="map-objective-rounds.uplinkComplete"
                                value={row?.completeSeconds ?? uplinkNativeWaits.completeSeconds}
                                onCommit={value => set(round, {completeSeconds: override(value, uplinkNativeWaits.completeSeconds)})}
                            />
                            <MapField
                                control="map-objective-rounds.uplinkRestore"
                                value={row?.restoreSeconds ?? uplinkNativeWaits.restoreSeconds}
                                onCommit={value => set(round, {restoreSeconds: override(value, uplinkNativeWaits.restoreSeconds)})}
                            />
                            <MapField
                                control="map-objective-rounds.endScan"
                                value={row?.endScan ?? ''}
                                choices={scanChoices}
                                onCommit={value => set(round, {endScan: value || undefined})}
                            />
                        </>
                    );
                }}
            />
            {rows.some(row => row.endScan !== undefined) ? <ScanPrompt objective={objective} edit={edit} /> : null}
        </MapPanelSection>
    );
}

export function TimedRoundsPanel(props: Props & {zoneName: (index: number) => string; poolZones: readonly number[]}) {
    const {objective, zoneName, poolZones} = props,
        {edit, scanChoices} = useRoundEdits(props);
    const count = nativeNumber(objective.TimedTerminalSequence_NumberOfRounds) ?? 0,
        rounds = objectiveRounds(objective),
        rows = rounds.timed ?? [];
    const nativeSeconds = nativeNumber(objective.TimedTerminalSequence_TimePerRound) ?? 0,
        nativeConfirm = nativeNumber(objective.TimedTerminalSequence_TimeForConfirmation) ?? 0;
    const set = (round: number, patch: Partial<TimedRound>) => edit(row => setObjectiveRound(row, 'timed', round, patch));
    return (
        <MapPanelSection title={ts('timedTitle')} icon={<ListOrdered />} help={ts('timedHelp')} data-objective-rounds="timed">
            <MapField
                control="map-objective-rounds.noRepeat"
                value={rounds.noRepeat === true}
                onCommit={value => edit(row => setObjectiveRoundOption(row, {noRepeat: value || undefined}))}
            />
            <RoundList
                count={count}
                fields={round => {
                    const row = rows.find(entry => entry.round === round),
                        zones = row?.receiverZones ?? [];
                    return (
                        <>
                            <MapField
                                control="map-objective-rounds.timedSeconds"
                                value={row?.seconds ?? nativeSeconds}
                                onCommit={value => set(round, {seconds: override(value, nativeSeconds)})}
                            />
                            <MapField
                                control="map-objective-rounds.timedConfirm"
                                value={row?.confirmSeconds ?? nativeConfirm}
                                onCommit={value => set(round, {confirmSeconds: override(value, nativeConfirm)})}
                            />
                            <MapField
                                control="map-objective-rounds.endScan"
                                value={row?.endScan ?? ''}
                                choices={scanChoices}
                                onCommit={value => set(round, {endScan: value || undefined})}
                            />
                            {poolZones.map(zone => (
                                <CheckField
                                    key={zone}
                                    label={ts('receiverZone', {zone: zoneName(zone)})}
                                    checked={zones.includes(zone)}
                                    onCommit={on =>
                                        set(round, {receiverZones: on ? [...zones, zone].sort((a, b) => a - b) : zones.filter(row => row !== zone)})
                                    }
                                />
                            ))}
                        </>
                    );
                }}
            />
            {rows.some(row => row.endScan !== undefined) ? <ScanPrompt objective={objective} edit={edit} /> : null}
        </MapPanelSection>
    );
}
