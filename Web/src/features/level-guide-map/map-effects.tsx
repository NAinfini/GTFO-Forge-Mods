import type {LayoutEventEffect} from '../../forge/level-guide/guide-effects.ts';
import {effectVisibility} from '../../forge/level-guide/guide-effects.ts';
import {t, getLanguage} from '../../shared/i18n/i18n.ts';
import {Timer, Volume2} from 'lucide-react';
import {mapObjectIcons} from './guide-icons.ts';
import {formatNumber} from './map-format.ts';
import {effectAction, effectResult, effectTiming, type StepEffect} from './map-step-effects.ts';
import type {ReactNode} from 'react';

function effectGlyph(effect: LayoutEventEffect['effect']) {
    if (effect.kind === 'lights') return mapObjectIcons[effect.mode === 'off' ? 'lightsOff' : 'lightsOn'];
    if (effect.kind === 'fog' || effect.kind === 'stop-repeat') return mapObjectIcons.fogFull;
    if (effect.kind === 'point-spawn') return mapObjectIcons.enemy;
    if (effect.kind === 'blood-wave') return mapObjectIcons.bloodDoor;
    if (effect.kind === 'wave' || effect.kind === 'stop-waves') return mapObjectIcons.alarm;
    if (effect.kind === 'scan') return mapObjectIcons.scan;
    if (effect.kind === 'door') return mapObjectIcons[effect.mode === 'lock' ? 'locked' : 'door'];
    if (effect.kind === 'terminal') return mapObjectIcons.terminal;
    if (effect.kind === 'timer') return Timer;
    if (effect.kind === 'warp') return mapObjectIcons.warp;
    if (effect.kind === 'presentation' && effect.mode === 'sound') return Volume2;
    return mapObjectIcons.objective;
}
function groupWarnings(warnings: readonly StepEffect[], key: (warning: StepEffect) => string): Map<string, StepEffect[]> {
    const groups = new Map<string, StepEffect[]>();
    for (const warning of warnings) {
        const id = key(warning),
            group = groups.get(id) ?? [];
        group.push(warning);
        groups.set(id, group);
    }
    return groups;
}

function EffectWarnings({
    warnings,
    zoneName,
    visibility,
    renderText = text => text
}: {
    warnings: readonly StepEffect[];
    zoneName: (address: string) => string;
    visibility: 'main' | 'other';
    renderText?: (text: string) => ReactNode;
}) {
    const groups = groupWarnings(warnings, warning =>
        JSON.stringify([
            warning.entry.source,
            warning.entry.on,
            warning.entry.cell,
            warning.entry.step,
            warning.entry.objectiveStage,
            warning.entry.triggerFilter
        ])
    );
    return (
        <ul className="gm-step-effects" data-effect-list={visibility} aria-label={t('levelGuide.stepEffect.title')}>
            {[...groups].map(([key, entries]) => {
                const first = entries[0]!.entry;
                const rows = groupWarnings(entries, warning => effectResult(warning.entry, zoneName, undefined, getLanguage()));
                return (
                    <li key={key} className="gm-step-effect-group">
                        <strong>{renderText(effectAction(first, zoneName))}</strong>
                        <ul>
                            {[...rows].map(([result, values]) => {
                                const entry = values[0]!.entry,
                                    Glyph = effectGlyph(entry.effect),
                                    timing = [...new Set(values.map(value => effectTiming(value.entry)).filter(Boolean))];
                                return (
                                    <li
                                        key={result}
                                        data-step-effect={entry.effect.kind}
                                        data-effect-mode={'mode' in entry.effect ? entry.effect.mode : undefined}
                                        data-effect-alarm={entry.effect.kind === 'scan' ? String(entry.effect.alarm) : undefined}
                                        data-effect-on={entry.on}
                                        data-effect-cell={entry.cell ?? undefined}
                                    >
                                        <Glyph aria-hidden="true" />
                                        <span>
                                            <span>{renderText(result)}</span>
                                            {timing.length > 0 && <span className="gm-step-effect-timing">{renderText(timing.join(' / '))}</span>}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    </li>
                );
            })}
        </ul>
    );
}

/** 玩家后果默认可见；声音、提示与普通扫描共用一处默认收起的补充信息。 */
export function StepEffects({
    warnings,
    zoneName,
    compact = false,
    renderText
}: {
    warnings: readonly StepEffect[];
    zoneName: (address: string) => string;
    compact?: boolean;
    renderText?: (text: string) => ReactNode;
}) {
    const known = warnings.filter(warning => !!effectResult(warning.entry, zoneName, undefined, getLanguage()));
    const main = known.filter(warning => effectVisibility(warning.entry) === 'main');
    const other = known.filter(warning => effectVisibility(warning.entry) === 'other');
    if (!main.length && !other.length) return null;
    const urgent = main.find(warning => ['lights', 'wave', 'point-spawn', 'blood-wave', 'timer', 'door', 'scan', 'fog'].includes(warning.entry.effect.kind));
    const shown = compact && main.length ? [urgent ?? main[0]!] : main;
    return (
        <div className="gm-step-effect-block" data-has-wave={main.some(({entry}) => entry.effect.kind === 'wave' || entry.effect.kind === 'scan') || undefined}>
            {shown.length > 0 && <EffectWarnings warnings={shown} zoneName={zoneName} visibility="main" renderText={renderText} />}
            {compact && main.length > 1 && <span className="gm-step-effect-more">{t('levelGuide.stepEffect.mainMore', {count: main.length - 1})}</span>}
            {other.length > 0 && (
                <details className="gm-step-effect-other">
                    <summary>{t('levelGuide.stepEffect.more', {count: other.length})}</summary>
                    <EffectWarnings warnings={other} zoneName={zoneName} visibility="other" renderText={renderText} />
                </details>
            )}
        </div>
    );
}

const copy = (key: string, params: Record<string, unknown> = {}) =>
    t(
        'levelGuide.levelGuideMap.effect.' + key,
        Object.fromEntries(Object.entries(params).map(([name, value]) => [name, typeof value === 'number' ? formatNumber(value) : value]))
    );

/** 原生条件编号留在公开数据与来源里；尚未解析条件含义时只说明正反条件，不把槽号当作玩家任务。 */
export function eventTiming(event: {phase: string | null; delay: number | null; condition: {index: number; value: boolean} | null}): string[] {
    return [
        event.phase ? (['None', 'OnStart', 'OnMid', 'OnEnd'].includes(event.phase) ? copy('phase.' + event.phase) : '') : '',
        event.delay === 0
            ? t('levelGuide.stepEffect.immediate')
            : event.delay !== null
              ? copy(event.delay < 0 ? 'offset' : 'delay', {seconds: event.delay})
              : ''
    ].filter(Boolean);
}

type Props = {
    effects: LayoutEventEffect[];
    zoneName: (address: string) => string;
    dimensionName: (dimension: number) => string;
    onSelect?: (address: string) => void;
};

/** 效果只放详情卡，不添旅行路线或推断出来的级联依赖线。详情卡只列影响游玩的效果（刷敌、警报、灯光、门、传送等），
 *  装置动画、任务位置提示这类只在步骤里折叠显示的效果不进详情卡。 */
export function EventEffects({effects, zoneName, dimensionName, onSelect}: Props) {
    effects = effects.filter(
        entry => effectVisibility(entry) === 'main' && entry.condition === null && !!effectResult(entry, zoneName, undefined, getLanguage())
    );
    if (!effects.length) return null;
    const target = (entry: LayoutEventEffect) => {
        if (entry.target.zone)
            return onSelect ? (
                <button type="button" className="gm-card-link" onClick={() => onSelect(entry.target.zone!)}>
                    {zoneName(entry.target.zone)}
                </button>
            ) : (
                zoneName(entry.target.zone)
            );
        if (entry.target.objectFilter) return copy('sceneTarget');
        if (entry.effect.kind === 'fog' && entry.target.dimension !== null) return dimensionName(entry.target.dimension);
        return null;
    };
    return (
        <section className="gm-card-section gm-effect-list">
            <h3>{copy('title')}</h3>
            {effects.some(entry => entry.on === 'generator-fog-step') && <p className="gm-card-note">{copy('generatorSequence')}</p>}
            {effects.map((entry, index) => {
                const {effect} = entry;
                const Glyph = effectGlyph(effect);
                const title = effectResult(entry, zoneName, undefined, getLanguage());
                const destination = target(entry);
                const timing = eventTiming(entry);
                return (
                    <div
                        className="gm-card-row"
                        key={index}
                        data-effect-kind={effect.kind}
                        data-effect-source={entry.source}
                        data-tone={(effect.kind === 'wave' && effect.alarm) || (effect.kind === 'scan' && effect.alarm) ? 'danger' : undefined}
                    >
                        <Glyph aria-hidden="true" />
                        <div>
                            <span className="gm-card-strong">{title}</span>
                            <span className="gm-card-sub">{effectAction(entry, zoneName)}</span>
                            {entry.objectiveStage !== null && <span className="gm-card-sub">{copy('objectiveStage', {stage: entry.objectiveStage})}</span>}
                            {timing.length > 0 && <span className="gm-card-sub">{timing.join(' · ')}</span>}
                            {destination && <span className="gm-card-sub">{destination}</span>}
                            {effect.kind === 'lights' && (
                                <>
                                    {effect.count !== null && effect.count > 0 && (
                                        <span className="gm-card-sub">{copy('lightLimit', {count: effect.count})}</span>
                                    )}
                                    {effect.duration > 0 && <span className="gm-card-sub">{copy('duration', {seconds: effect.duration})}</span>}
                                </>
                            )}
                            {effect.kind === 'wave' && (
                                <>
                                    {!effect.resolved && effect.alarm && <span className="gm-card-sub">{copy('alarmRequested')}</span>}
                                    {effect.spawnDelay > 0 && <span className="gm-card-sub">{copy('spawnDelay', {seconds: effect.spawnDelay})}</span>}
                                </>
                            )}
                            {effect.kind === 'fog' && (
                                <>
                                    {effect.transition > 0 && <span className="gm-card-sub">{copy('transition', {seconds: effect.transition})}</span>}
                                    {effect.profile ? (
                                        <>
                                            <span className="gm-card-sub">
                                                {effect.profile.enabled ? copy('fogHeight', {height: effect.profile.height}) : copy('fogDisabled')}
                                            </span>
                                            {effect.profile.enabled && effect.profile.infection > 0 && (
                                                <span className="gm-card-sub">{copy('infectious')}</span>
                                            )}
                                            {effect.profile.enabled && effect.previousHeight !== null && (
                                                <span className="gm-card-sub">
                                                    {copy(
                                                        effect.profile.height > effect.previousHeight
                                                            ? 'higherTarget'
                                                            : effect.profile.height < effect.previousHeight
                                                              ? 'lowerTarget'
                                                              : 'sameTarget'
                                                    )}
                                                </span>
                                            )}
                                        </>
                                    ) : null}
                                    {effect.repeat && (
                                        <>
                                            <span className="gm-card-sub">
                                                {t('levelGuide.stepEffect.repeatSchedule', {
                                                    duration:
                                                        effect.repeat.stateDuration === 0
                                                            ? t('levelGuide.stepEffect.immediate')
                                                            : t('levelGuide.stepEffect.duration', {seconds: effect.repeat.stateDuration}),
                                                    delay:
                                                        effect.repeat.startDelay === 0
                                                            ? t('levelGuide.stepEffect.immediate')
                                                            : t('levelGuide.stepEffect.delay', {seconds: effect.repeat.startDelay})
                                                })}{' '}
                                                ·{' '}
                                                {effect.repeat.states === -1 ? copy('repeatUntilStopped') : copy('repeatStates', {count: effect.repeat.states})}
                                            </span>
                                        </>
                                    )}
                                </>
                            )}
                            {effect.kind === 'stop-repeat' && <span className="gm-card-sub">{copy('repeatTarget')}</span>}
                        </div>
                    </div>
                );
            })}
        </section>
    );
}
