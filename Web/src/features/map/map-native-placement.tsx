import {useContext, useEffect, useRef, useState} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {CircleDot, Pencil, Plus, Trash2} from 'lucide-react';
import {ToneBadge} from '../../shared/visual/pieces.tsx';
import {MapDraftContext} from './inspector/map-fields.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyGroup} from '../../shared/ui/property-row.tsx';
import {ChoiceField, NumberInput} from './inspector/map-fields.tsx';
import type {Choice} from './inspector/map-fields.tsx';
import type {RunTask} from './inspector/map-native-zone.tsx';
import {nativeNumber} from '../../forge/map/map-native-values.ts';
import type {NativeBlock} from '../../forge/map/map-types.ts';
import {zonePositionOf, zonePositionWeights, type ZoneWeights} from '../../forge/map/map-zone-position.ts';
import {ZonePositionField} from './map-zone-position-field.tsx';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {MapDrafts, RetainedMapDraft} from './state/map-drafts.ts';

/** 候选区域与区域分布写入既有原生摆放数据；复杂分组只在高级表单编辑。 */

/** 一个候选摆放：本层的一个区域加它的起始/中段/末段权重。 */
type ObjectivePlacementCandidate = {authorId?: string; DimensionIndex?: number; LocalIndex: number; Weights?: Record<string, number>};

/** 一个候选在列表与当前选项里的说明：维度里的候选不写区域名，后面跟它在区域里的位置偏好。 */
function candidateCaption(candidate: ObjectivePlacementCandidate, zoneName: (index: number) => string): string {
    const where =
        (candidate.DimensionIndex ?? 0) === 0 ? zoneName(candidate.LocalIndex) : 'Dimension ' + candidate.DimensionIndex + ' / Zone ' + candidate.LocalIndex;
    return `${where} · ${t('mapShell.zonePosition.' + zonePositionOf(candidate.Weights))}`;
}

/** 一次编辑的组数上限：0–100 组，超出报同一句文案，绝不截断已有数据。 */
function placementGroupGuard(count: number): void {
    if (!Number.isSafeInteger(count) || count < 0 || count > 100) throw Error(t('mapNativePlacementUi.thisFormEdits0100GroupsAtOnceSetMoreGroupsInTheZ'));
}

/** 重设只交出区域编号：新的候选组一律等权重，旧数据由 `resetObjectiveSupplies` 等写入方决定。 */
function placementResetPayload(groups: readonly (readonly ObjectivePlacementCandidate[])[]): number[][] {
    return groups.map(group => group.map(candidate => candidate.LocalIndex));
}

export interface ObjectivePlacementsProps {
    draftScope: string;
    groups: readonly (readonly ObjectivePlacementCandidate[])[];
    zones: readonly NativeBlock[];
    zoneName: (index: number) => string;
    run: RunTask;
    onSave: (groups: ObjectivePlacementCandidate[][]) => unknown;
    onReset: (zoneIndexes: number[][]) => unknown;
    resetCount?: number;
    resetLabel?: string;
}

/** Composite placement input lives in the map's existing draft owner. Panel unmount is not a discard. */
function usePlacementDraft<T>(key: string, current: T, apply: (value: T) => unknown) {
    const context = useContext(MapDraftContext),
        fallback = useRef<MapDrafts | null>(null);
    fallback.current ??= new MapDrafts();
    const owner = context ?? fallback.current,
        [, redraw] = useState(0),
        source = JSON.stringify(current);
    const input = {
        source,
        apply,
        isCurrent: (value: T) => JSON.stringify(value) === source,
        changedError: t('map.changedProject'),
        refusedError: t('map.changedProject')
    };
    const draft = owner.retain(key, () => new RetainedMapDraft(owner, key, input));
    draft.update(input);
    useEffect(() => draft.subscribe(() => redraw(version => version + 1)), [draft]);
    return {value: draft.read(current), dirty: draft.dirty(), error: draft.error, stage: draft.stage, commit: draft.commit, discard: draft.discard};
}
const Unapplied = () => (
    <ToneBadge tone="warn" icon={CircleDot} data-placement-unapplied="">
        {t('mapPlacement.unapplied')}
    </ToneBadge>
);

/** 普通数量对应单区域、等权的独立摆放；不能表达的数据绝不转换。 */
function ordinaryPlacementCounts(groups: ObjectivePlacementsProps['groups'], zones: readonly NativeBlock[]): Record<number, number> | null {
    const counts: Record<number, number> = Object.fromEntries(zones.map(zone => [Number(zone.LocalIndex), 0]));
    for (const group of groups) {
        const candidate = group[0];
        if (
            group.length !== 1 ||
            !candidate ||
            (candidate.DimensionIndex ?? 0) !== 0 ||
            !Object.hasOwn(counts, candidate.LocalIndex) ||
            Object.keys(candidate).some(key => !['authorId', 'DimensionIndex', 'LocalIndex', 'Weights'].includes(key)) ||
            zonePositionOf(candidate.Weights) !== 'any' ||
            Object.keys(candidate.Weights ?? {}).some(key => !['Start', 'Middle', 'End'].includes(key)) ||
            Object.values(candidate.Weights ?? {}).some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)
        )
            return null;
        counts[candidate.LocalIndex]++;
    }
    return counts;
}

function ordinaryPlacementGroups(
    groups: ObjectivePlacementsProps['groups'],
    zones: readonly NativeBlock[],
    counts: Record<number, number>
): ObjectivePlacementCandidate[][] {
    if (!ordinaryPlacementCounts(groups, zones)) throw Error(t('mapNativePlacementUi.advancedPlacementsHelp'));
    for (const [zone, count] of Object.entries(counts))
        if (!zones.some(row => Number(row.LocalIndex) === Number(zone)) || !Number.isSafeInteger(count) || count < 0) throw Error(t('map.changedProject'));
    placementGroupGuard(Object.values(counts).reduce((sum, count) => sum + count, 0));
    const remaining = {...counts},
        result: ObjectivePlacementCandidate[][] = [];
    for (const group of groups) {
        const index = group[0].LocalIndex;
        if (remaining[index] > 0) {
            result.push(structuredClone([...group]));
            remaining[index]--;
        }
    }
    for (const zone of zones) {
        const index = Number(zone.LocalIndex);
        for (let i = 0; i < (remaining[index] ?? 0); i++) result.push([{DimensionIndex: 0, LocalIndex: index, Weights: zonePositionWeights('any')}]);
    }
    return result;
}

export function ObjectivePlacements(props: ObjectivePlacementsProps) {
    const counts = ordinaryPlacementCounts(props.groups, props.zones),
        [advanced, setAdvanced] = useState(counts === null);
    const showAdvanced = advanced || counts === null;
    return (
        <div className="grid gap-2">
            {showAdvanced ? (
                <>
                    {counts === null ? (
                        <p className="map-help">{t('mapNativePlacementUi.advancedPlacementsHelp')}</p>
                    ) : (
                        <Button variant="ghost" size="sm" onClick={() => setAdvanced(false)}>
                            {t('mapNativePlacementUi.ordinaryPlacements')}
                        </Button>
                    )}
                    <AdvancedObjectivePlacements {...props} />
                </>
            ) : (
                <OrdinaryObjectivePlacements {...props} counts={counts} onAdvanced={() => setAdvanced(true)} />
            )}
        </div>
    );
}

function OrdinaryObjectivePlacements({
    draftScope: _draftScope,
    groups,
    zones,
    zoneName,
    run,
    onSave,
    counts,
    onAdvanced
}: ObjectivePlacementsProps & {counts: Record<number, number>; onAdvanced: () => void}) {
    const [error, setError] = useState('');
    const commitCounts = (next: Record<number, number>) => {
        try {
            setError('');
            run(() => onSave(ordinaryPlacementGroups(groups, zones, next)));
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    return (
        <PanelSection
            title={t('mapNativePlacementUi.ordinaryPlacements')}
            help={t('mapNativePlacementUi.ordinaryPlacementsHelp')}
            data-objective-placements="ordinary"
        >
            {zones.map(zone => {
                const index = Number(zone.LocalIndex),
                    selected = (counts[index] ?? 0) > 0;
                return (
                    <div key={index} className="grid gap-1">
                        <label className="flex items-center gap-2 text-ui-sm">
                            <Checkbox
                                checked={selected}
                                aria-label={zoneName(index)}
                                onCheckedChange={checked => commitCounts({...counts, [index]: checked === true ? 1 : 0})}
                            />
                            {zoneName(index)}
                        </label>
                        {selected ? (
                            <NumberInput
                                label={t('mapNativePlacementUi.zonePlacementCount', {zone: zoneName(index)})}
                                value={counts[index]}
                                min={1}
                                integer
                                onCommit={value => commitCounts({...counts, [index]: value})}
                            />
                        ) : null}
                    </div>
                );
            })}
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => run(onAdvanced)}>
                    {t('mapNativePlacementUi.advancedPlacements')}
                </Button>
            </div>
            {error ? (
                <p className="m-0 text-ui-sm text-danger-ink" role="alert">
                    {error}
                </p>
            ) : null}
        </PanelSection>
    );
}

type AdvancedPlacementDraft = {groups: ObjectivePlacementCandidate[][]; resetting: boolean};
function AdvancedObjectivePlacements({
    draftScope,
    groups,
    zones,
    zoneName,
    run,
    onSave,
    onReset,
    resetCount = groups.length,
    resetLabel = t('mapNativePlacementUi.resetCandidateGroups')
}: ObjectivePlacementsProps) {
    const current: AdvancedPlacementDraft = {groups: groups.map(group => group.map(candidate => structuredClone(candidate))), resetting: false};
    const form = usePlacementDraft('placement:' + draftScope + ':advanced', current, draft =>
        draft.resetting ? onReset(placementResetPayload(draft.groups)) : onSave(draft.groups)
    );
    const draft = form.dirty ? form.value.groups : null,
        resetting = form.value.resetting;
    const [count, setCount] = useState(resetCount);
    const zoneIndexes = zones.map(zone => {
        const index = nativeNumber(zone.LocalIndex);
        if (index === undefined) throw Error('Invalid objective zone index');
        return index;
    });
    const zoneChoices: Choice[] = zoneIndexes.map(index => ({value: String(index), label: zoneName(index)}));
    const changeCandidate = (groupIndex: number, position: number, zoneIndex: number) =>
        form.stage({
            ...form.value,
            groups: form.value.groups.map((group, index) =>
                index === groupIndex
                    ? group.map((candidate, at) => (at === position ? {...candidate, DimensionIndex: 0, LocalIndex: zoneIndex} : candidate))
                    : group
            )
        });
    const changeWeights = (groupIndex: number, position: number, weights: ZoneWeights) =>
        form.stage({
            ...form.value,
            groups: form.value.groups.map((group, index) =>
                index === groupIndex
                    ? group.map((candidate, at) => (at === position ? {...candidate, Weights: {...candidate.Weights, ...weights}} : candidate))
                    : group
            )
        });
    return (
        <PanelSection
            title={t('mapNativePlacementUi.candidateZoneGroupsAndWeights')}
            help={t('mapNativePlacementUi.parameterSavesPreserveTheseGroupsEditingExisting')}
            count={groups.length}
            data-objective-placements=""
            actions={
                <>
                    <IconButton
                        size="icon-sm"
                        icon={<Plus />}
                        label={t('mapNativePlacementUi.addCandidateGroup')}
                        data-placement-group-add=""
                        onClick={() =>
                            run(() => {
                                placementGroupGuard(form.value.groups.length + 1);
                                form.stage({groups: [...form.value.groups, []], resetting: false});
                            })
                        }
                    />
                    {groups.length ? (
                        <IconButton
                            size="icon-sm"
                            icon={<Pencil />}
                            label={t('mapNativePlacementUi.editExistingCandidateGroups')}
                            data-placement-group-edit=""
                            onClick={() =>
                                run(() => {
                                    placementGroupGuard(groups.length);
                                    form.stage({
                                        groups: groups.map(group =>
                                            group.map(candidate => ({...candidate, ...(candidate.Weights ? {Weights: {...candidate.Weights}} : {})}))
                                        ),
                                        resetting: false
                                    });
                                })
                            }
                        />
                    ) : null}
                </>
            }
        >
            <ol className="m-0 grid list-decimal gap-0.5 pl-5 text-ui-sm text-fg-2">
                {groups.slice(0, 100).map((group, index) => (
                    <li key={index}>{group.map(candidate => candidateCaption(candidate, zoneName)).join('; ')}</li>
                ))}
            </ol>
            {groups.length > 100 ? <p>{t('mapNativePlacementUi.showingGroupsNote', {total: groups.length})}</p> : null}
            <div>
                {draft
                    ? draft.map((group, groupIndex) => (
                          <PropertyGroup
                              key={groupIndex}
                              data-placement-group={groupIndex}
                              title={t('mapNativePlacementUi.candidateGroupNumber', {index: groupIndex + 1})}
                              actions={
                                  <IconButton
                                      variant="destructive-ghost"
                                      size="icon-xs"
                                      icon={<Trash2 />}
                                      label={t('mapNativePlacementUi.removeGroup')}
                                      onClick={() =>
                                          run(() => form.stage({...form.value, groups: form.value.groups.filter((_, index) => index !== groupIndex)}))
                                      }
                                  />
                              }
                          >
                              {group.map((candidate, position) => (
                                  <PropertyGroup
                                      key={position}
                                      data-placement-candidate={position}
                                      title={t('mapNativePlacementUi.candidateNumber', {index: position + 1})}
                                      meta={candidateCaption(candidate, zoneName)}
                                      actions={
                                          <IconButton
                                              variant="destructive-ghost"
                                              size="icon-xs"
                                              icon={<Trash2 />}
                                              label={t('mapNativePlacementUi.removeCandidate')}
                                              onClick={() =>
                                                  run(() =>
                                                      form.stage({
                                                          ...form.value,
                                                          groups: form.value.groups.map((group, index) =>
                                                              index === groupIndex ? group.filter((_, at) => at !== position) : group
                                                          )
                                                      })
                                                  )
                                              }
                                          />
                                      }
                                  >
                                      <ChoiceField
                                          searchable
                                          label={t('mapNativePlacementUi.candidateZone')}
                                          value="current"
                                          choices={[{value: 'current', label: candidateCaption(candidate, zoneName)}, ...zoneChoices]}
                                          onCommit={value => {
                                              if (value !== 'current') changeCandidate(groupIndex, position, Number(value));
                                          }}
                                      />
                                      {resetting ? null : (
                                          <ZonePositionField weights={candidate.Weights} onCommit={weights => changeWeights(groupIndex, position, weights)} />
                                      )}
                                  </PropertyGroup>
                              ))}
                              <Button
                                  variant="secondary"
                                  size="xs"
                                  className="justify-self-start"
                                  disabled={!zoneIndexes.length}
                                  onClick={() =>
                                      run(() => {
                                          const first = zoneIndexes[0];
                                          if (first === undefined) return;
                                          form.stage({
                                              ...form.value,
                                              groups: form.value.groups.map((group, index) =>
                                                  index === groupIndex
                                                      ? [...group, {DimensionIndex: 0, LocalIndex: first, Weights: zonePositionWeights('any')}]
                                                      : group
                                              )
                                          });
                                      })
                                  }
                              >
                                  {t('mapNativePlacementUi.addCandidateZone')}
                              </Button>
                          </PropertyGroup>
                      ))
                    : null}
            </div>
            {draft ? (
                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant={resetting ? 'destructive' : 'default'} className="justify-self-start" onClick={() => run(form.commit)}>
                        {resetting ? resetLabel : t('mapNativePlacementUi.saveGroupsAndWeights')}
                    </Button>
                    <Unapplied />
                </div>
            ) : null}
            {form.error ? (
                <p className="m-0 text-ui-sm text-danger-ink" role="alert">
                    {form.error}
                </p>
            ) : null}
            <NumberInput label={t('mapNativePlacementUi.groupsToReset')} value={count} min={0} integer onCommit={setCount} />
            <Button
                variant="secondary"
                size="sm"
                className="justify-self-start"
                onClick={() =>
                    run(() => {
                        placementGroupGuard(count);
                        form.stage({groups: Array.from({length: count}, () => []), resetting: true});
                    })
                }
            >
                {t('mapNativePlacementUi.configureNewCandidateGroups')}
            </Button>
        </PanelSection>
    );
}

export interface ZoneDistributionProps {
    draftScope: string;
    zones: readonly NativeBlock[];
    fieldName: string;
    title: string;
    help?: string;
    zoneName: (index: number) => string;
    run: RunTask;
    onSave: (rows: {zoneIndex: number; count: number}[]) => unknown;
}

/** 一个字段在各区域的分布：每行是区域名加一个数量，改后即时保存。 */
export function ZoneDistribution({draftScope: _draftScope, zones, fieldName, title, help, zoneName, run, onSave}: ZoneDistributionProps) {
    const [error, setError] = useState('');
    const rows = zones.map(zone => {
        const index = nativeNumber(zone.LocalIndex);
        if (index === undefined) throw Error('Invalid objective zone index');
        return {index, count: nativeNumber(zone[fieldName]) ?? 0};
    });
    const commitRow = (zoneIndex: number, value: number) => {
        try {
            setError('');
            run(() => onSave(rows.map(row => ({zoneIndex: row.index, count: row.index === zoneIndex ? value : row.count}))));
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };
    return (
        <PanelSection title={title} help={help} data-zone-distribution={fieldName}>
            {rows.map(row => (
                <NumberInput key={row.index} label={zoneName(row.index)} value={row.count} min={0} integer onCommit={value => commitRow(row.index, value)} />
            ))}
            {error ? (
                <p className="m-0 text-ui-sm text-danger-ink" role="alert">
                    {error}
                </p>
            ) : null}
        </PanelSection>
    );
}
