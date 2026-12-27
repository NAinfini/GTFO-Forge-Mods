import {Timer} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import type {LayoutEventEffect} from '../../forge/level-guide/guide-effects.ts';
import {effectVisibility} from '../../forge/level-guide/guide-effects.ts';
import {StepEffects} from './map-effects.tsx';
import {effectAction, type StepEffect} from './map-step-effects.ts';
import {zoneTitle} from './map-model.ts';
import type {MapModel} from './map-types.ts';
import type {MapStep} from './map-steps.ts';
import type {ReactNode} from 'react';

const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.guidePage.' + key, values);
type GuideRound = {
    source: string;
    round: number;
    hold: string[];
    code: string[];
    verify: number | null;
    warmup: number | null;
    wave: number | null;
    warmupFail: number | null;
    verifyFail: number | null;
    confirmation: number | null;
    zoneSelection: 'fixed' | 'runtime';
    waves: NonNullable<MapModel['layout']['objectiveRounds']>[number]['rounds'][number]['waves'];
};

/** 同一时机、同一延迟的敌潮合成一行「×N」，按原生出现顺序排列。 */
function waveGroups(waves: GuideRound['waves']) {
    const groups = new Map<string, {on: string; delay: number | null; count: number}>();
    for (const wave of waves) {
        const key = wave.on + '/' + wave.delay;
        const group = groups.get(key) ?? {on: wave.on, delay: wave.delay, count: 0};
        group.count++;
        groups.set(key, group);
    }
    return [...groups.values()];
}

export function guideRounds(model: MapModel, steps: readonly MapStep[]): GuideRound[] {
    const scopes = new Set(steps.map(step => step.scope));
    const rows: GuideRound[] = [];
    for (const entry of model.layout.objectiveRounds ?? []) {
        if (
            !entry.rounds.some(round =>
                round.sources.some(
                    source =>
                        source.kind === 'datablock' &&
                        /ReactorWaves\[|Uplink_NumberOfVerificationRounds|TimedTerminalSequence_NumberOfRounds/.test(source.field)
                )
            )
        )
            continue;
        if (
            !scopes.has(entry.target.split('/')[1] as MapStep['scope']) &&
            !steps.some(step => step.motion.acts.some(act => act.nativeRound?.source === entry.target))
        )
            continue;
        for (const round of entry.rounds)
            rows.push({
                source: entry.target,
                round: round.round,
                hold: round.guardZones,
                code: round.codeZone ? [round.codeZone] : entry.type.startsWith('Reactor') ? round.guardZones : round.codeZones,
                verify: round.verify,
                warmup: round.warmup,
                wave: round.wave,
                warmupFail: round.retryWarmup,
                verifyFail: round.retryVerify,
                confirmation: round.confirmation,
                zoneSelection: round.zoneSelection,
                waves: round.waves
            });
    }
    return rows.sort((a, b) => a.source.localeCompare(b.source) || a.round - b.round);
}

/** 同一入口、轮次、阶段内的同秒事件组成一个时间点；原始小数延迟仍由 StepEffects 显示。 */
function guideTimePoints(warnings: readonly StepEffect[]): {entry: LayoutEventEffect; second: number | null; warnings: StepEffect[]}[] {
    const points = new Map<string, {entry: LayoutEventEffect; second: number | null; warnings: StepEffect[]}>();
    for (const warning of warnings) {
        const entry = warning.entry,
            second = entry.delay === null ? null : Math.floor(entry.delay + (entry.effect.kind === 'wave' ? entry.effect.spawnDelay : 0));
        const key = JSON.stringify([entry.source, entry.on, entry.step, entry.sequenceGroup, entry.phase, second]);
        const point = points.get(key) ?? {entry, second, warnings: []};
        point.warnings.push(warning);
        points.set(key, point);
    }
    return [...points.values()].sort((a, b) => (a.entry.step ?? 0) - (b.entry.step ?? 0) || (a.second ?? 0) - (b.second ?? 0));
}

export function GuideRoundTable({model, steps, step}: {model: MapModel; steps: MapStep[]; step: MapStep}) {
    const rows = guideRounds(model, steps);
    const native = step.motion.acts.flatMap(act => (act.nativeRound ? [act.nativeRound] : []));
    const sources = new Set(
        (step.effects ?? [])
            .filter(({entry}) => entry.on === 'reactor-wave' || entry.on.startsWith('terminal-sequence-') || entry.on.startsWith('uplink-'))
            .map(({entry}) => entry.source)
    );
    for (const action of native) sources.add(action.source);
    if (!sources.size) return null;
    const current = rows.filter(row => sources.has(row.source));
    if (!current.length) return null;
    const zoneName = (address: string) => {
        const zone = model.byAddress.get(address)?.zone;
        return zone ? zoneTitle(zone) : '';
    };
    const seconds = (value: number | null) => (value === null ? '' : tr('seconds', {seconds: value}));
    // 每列先算出每轮的取值；所有轮都相同的列只在表上方写一次，表里只留逐轮不同的列，窄面板里不必横向滚动。
    const columns: {label: string; key: (row: GuideRound) => string; cell: (row: GuideRound) => ReactNode}[] = [
        {
            label: tr('holdPoint'),
            key: row => JSON.stringify([row.hold, row.zoneSelection, row.warmup, row.wave]),
            cell: row => (
                <>
                    {row.hold.length ? row.hold.map(zoneName).join(' / ') : ''}
                    {row.zoneSelection === 'runtime' && row.hold.length > 0 && <small>{tr('roundZoneCandidates')}</small>}
                    {row.warmup !== null && row.wave !== null && <small>{tr('prepareAndHold', {warmup: row.warmup, wave: row.wave})}</small>}
                </>
            )
        },
        {label: tr('codeZone'), key: row => JSON.stringify(row.code), cell: row => (row.code.length ? row.code.map(zoneName).join(' / ') : tr('codeOnHud'))},
        {label: tr('verifyWindow'), key: row => String(row.verify), cell: row => seconds(row.verify)},
        ...(current.some(row => row.confirmation !== null)
            ? [{label: tr('confirmationWindow'), key: (row: GuideRound) => String(row.confirmation), cell: (row: GuideRound) => seconds(row.confirmation)}]
            : []),
        {
            label: tr('retryWindow'),
            key: row => JSON.stringify([row.warmupFail, row.verifyFail]),
            cell: row =>
                row.warmupFail === null && row.verifyFail === null ? (
                    ''
                ) : (
                    <>
                        <span>{row.warmupFail === null ? '' : tr('retryWarmup', {seconds: row.warmupFail})}</span>
                        <span>{row.verifyFail === null ? '' : tr('retryVerify', {seconds: row.verifyFail})}</span>
                    </>
                )
        },
        ...(current.some(row => row.waves.length > 0)
            ? [
                  {
                      label: tr('roundWaves'),
                      key: (row: GuideRound) => JSON.stringify(row.waves),
                      cell: (row: GuideRound) =>
                          row.waves.length
                              ? waveGroups(row.waves).map(({on, delay, count}) => (
                                    <span key={on + '/' + delay} data-round-wave={on} data-wave-delay={delay}>
                                        {tr('waveOn.' + on)} · {seconds(delay)}
                                        {count > 1 ? ' ×' + count : ''}
                                    </span>
                                ))
                              : '—'
                  }
              ]
            : [])
    ];
    const uniform = current.length > 1 ? columns.filter(column => new Set(current.map(column.key)).size === 1) : [];
    const varying = columns.filter(column => !uniform.includes(column));
    return (
        <section className="gm-rounds" aria-label={tr('rounds')}>
            <div className="gm-rounds-heading">
                <Timer aria-hidden="true" />
                <strong>{tr('rounds')}</strong>
            </div>
            {uniform.length > 0 && (
                <dl className="gm-rounds-shared">
                    {uniform.map(column => (
                        <div key={column.label}>
                            <dt>{column.label}</dt>
                            <dd>{column.cell(current[0]!)}</dd>
                        </div>
                    ))}
                </dl>
            )}
            {varying.length === 0 ? (
                <ol className="gm-round-chips" aria-label={tr('round')}>
                    {current.map(row => (
                        <li key={row.source + '/' + row.round}>{row.round}</li>
                    ))}
                </ol>
            ) : (
                <div className="gm-round-table-scroll" tabIndex={0}>
                    <table>
                        <thead>
                            <tr>
                                <th scope="col">{tr('round')}</th>
                                {varying.map(column => (
                                    <th key={column.label} scope="col">
                                        {column.label}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {current.map(row => {
                                return (
                                    <tr key={row.source + '/' + row.round}>
                                        <th scope="row">{row.round}</th>
                                        {varying.map(column => (
                                            <td key={column.label}>{column.cell(row)}</td>
                                        ))}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}

export function GuideWaveTimeline({
    model,
    warnings,
    renderText = text => text
}: {
    model: MapModel;
    warnings: StepEffect[];
    renderText?: (text: string) => ReactNode;
}) {
    const visible = warnings.filter(({entry}) => effectVisibility(entry) === 'main');
    if (!visible.length) return null;
    const zoneName = (address: string) => {
        const zone = model.byAddress.get(address)?.zone;
        return zone ? zoneTitle(zone) : '';
    };
    const points = guideTimePoints(visible);
    return (
        <details className="gm-wave-timeline">
            <summary>
                <Timer aria-hidden="true" />
                {tr('waveTimeline', {count: points.length})}
            </summary>
            <ol>
                {points.map((point, index) => (
                    <li key={index} data-guide-timepoint="">
                        <div className="gm-timepoint-heading">
                            <span>{renderText(effectAction(point.entry, zoneName))}</span>
                            {point.second !== null && <time>{tr('seconds', {seconds: point.second})}</time>}
                        </div>
                        <StepEffects warnings={point.warnings} zoneName={zoneName} renderText={renderText} />
                    </li>
                ))}
            </ol>
        </details>
    );
}
