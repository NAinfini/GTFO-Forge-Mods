import type {LayoutEventEffect} from '../../forge/level-guide/guide-effects.ts';
import {effectVisibility, indexNativeEffects, nativeEffectIdentity} from '../../forge/level-guide/guide-effects.ts';
import type {MapStep} from './map-steps.ts';
import type {GuideScene} from './map-scene.ts';
import type {MapModel} from './map-types.ts';
import {getLanguage, localized, t} from '../../shared/i18n/i18n.ts';

export type StepEffect = {entry: LayoutEventEffect};
const verb = (text: string) => text.trim().split(/\s+/)[0]!.toUpperCase();
const zoneOf = (address: string) =>
    /^(terminal|terminal-source|door)\//.test(address) ? 'zone/' + address.split('/').slice(1, 4).join('/') + '/zone' : address;

/** 使用命令和动作身份；经过同一区域不能冒充已输入命令、插入电池或完成任务。 */
export function stepEventEffects(
    model: MapModel,
    step: Pick<MapStep, 'targets' | 'commands' | 'text' | 'zones' | 'cellActions'> & {motion: GuideScene}
): StepEffect[] {
    const acts = step.motion.acts,
        observed = new Set(acts.flatMap(act => act.operations ?? []));
    const results: StepEffect[] = [];
    const layerOf = (address: string) => address.split('/')[1];
    for (const entry of indexNativeEffects(model.layout.effects ?? []).values()) {
        let match = observed.has(nativeEffectIdentity(entry));
        if (!match) {
            // 原生分段和世界对象事件必须有精确操作身份。区域、标题与后果文字都不参与触发。
            if (
                entry.on === 'world-trigger' ||
                entry.on.startsWith('world-scan-') ||
                entry.on === 'boss-death' ||
                (entry.on === 'objective-activate' && entry.sequenceGroup !== null)
            )
                continue;
            if (entry.on === 'generator-cell')
                match =
                    entry.cell !== null &&
                    entry.cell !== undefined &&
                    !!step.cellActions?.some(action => action.source === entry.source && action.cells.includes(entry.cell!));
            else if (entry.on === 'generator-fog-step') continue;
            else if (entry.on === 'reactor-wave')
                match = entry.effect.kind === 'timer' && acts.some(act => act.nativeRound?.source === entry.source && act.nativeRound.round === entry.step);
            else if (entry.on.startsWith('terminal-sequence-')) continue;
            else if (entry.on === 'terminal-command') {
                const command = verb(entry.command ?? '');
                match =
                    step.commands.some(entry => verb(entry.text) === command) &&
                    step.targets.some(target => target.kind === 'terminal' && target.address === entry.source) &&
                    acts.some(act => act.kind === 'terminal' && act.commands);
            } else if (entry.on.startsWith('door-')) {
                match = step.motion.pulses.some(pulse => pulse.address === entry.source) && !step.motion.before.done.includes(entry.source);
            } else if (entry.on === 'elevator-land') match = acts.some(act => act.kind === 'entry' && act.zone === model.layout.start);
            else if (entry.on === 'zone-enter') match = acts.some(act => act.zone === entry.source) && !step.motion.before.done.includes(entry.source);
            else if (entry.on === 'portal-warp') match = acts.some(act => act.warp?.source === entry.source);
            else if (entry.on === 'terminal-alarm-disabled') match = acts.some(act => act.alarmOff && (entry.sourceZones ?? []).includes(act.zone));
            else if (entry.on.includes('exit') || entry.on === 'exit-scan-progress')
                match =
                    model.layout.extraction?.kind !== 'world-scan' &&
                    acts.some(act => act.kind === 'extract' && model.byAddress.get(act.zone)?.zone.layer === layerOf(entry.source));
            else if (entry.on === 'objective-complete' && entry.objectiveType === 'GatherSmallItems') {
                const need = model.layout.objectiveNeeds?.find(need => need.target === entry.source),
                    relevant = new Set(model.layout.items.flatMap((item, index) => (item.target === entry.source ? [index] : [])));
                const before = Object.entries(step.motion.before.gathered).reduce((sum, [item, count]) => sum + (relevant.has(Number(item)) ? count : 0), 0);
                const after = before + acts.flatMap(act => act.gathered).reduce((sum, pickup) => sum + (relevant.has(pickup.item) ? pickup.count : 0), 0);
                match = need?.requiredCount !== null && need?.requiredCount !== undefined && before < need.requiredCount && after >= need.requiredCount;
            } else if (['objective-activate', 'objective-activation-scan', 'objective-mid-scan', 'hsu-activate'].includes(entry.on)) {
                match = acts.some(
                    act => !act.nativeRound && act.kind === 'objective' && act.objective === entry.objectiveType && (entry.sourceZones ?? []).includes(act.zone)
                );
            }
        }
        if (match) results.push({entry});
    }
    return results;
}

type Copy = (key: string, params?: Record<string, string | number>) => string;
const uiCopy: Copy = (key, params) => t('levelGuide.stepEffect.' + key, params);
const uiWaveCopy: Copy = (key, params) => t('levelGuide.levelGuideMap.card.' + key, params);
export function effectAction(entry: LayoutEventEffect, zoneName: (zone: string) => string, copy: Copy = uiCopy): string {
    const place =
        (entry.sourceZones ?? []).map(zoneName).join(' / ') || (entry.source.startsWith('objective/') ? copy('layer.' + entry.source.split('/')[1]) : '');
    const stage = entry.objectiveStage !== null ? copy('stage', {stage: entry.objectiveStage}) + ' · ' : '';
    if (entry.on === 'terminal-command') return copy('commandAction', {place: place || zoneName(zoneOf(entry.source)), command: entry.command ?? ''});
    if (entry.on === 'generator-cell') return copy('cellAction', {place, cell: entry.cell ?? entry.step ?? 0});
    if (entry.on === 'objective-activate' && entry.objectiveCommand) return stage + copy('commandAction', {place, command: entry.objectiveCommand});
    if (entry.on === 'objective-activate' && entry.activationOnSolve && ['RetrieveBigItems', 'GatherSmallItems'].includes(entry.objectiveType ?? ''))
        return stage + copy('on.item-pickup', {place});
    if (entry.on.startsWith('door-')) return copy('on.' + entry.on, {place: zoneName(zoneOf(entry.source))});
    if (entry.on === 'reactor-wave') return stage + copy('on.reactor-wave', {step: entry.step ?? 0});
    return stage + copy('on.' + entry.on, {place, step: entry.step ?? 0});
}

/** 一条短后果；数字只取原生配置，点数预算不冒充固定敌人只数。copy 可由离线核对工具注入。 */
/** A native alarm class name ("Class IV Surge Alarm") read in the given language; a name of another shape stays as the game spells it. */
const alarmClassName = (value: string, language: string) => {
    const match = /^Class (.+?) (Diminished |Surge )?Alarm$/.exec(value);
    return match ? t('levelGuide.alarmClass.' + (match[2] ? match[2].trim().toLowerCase() : 'plain'), {name: match[1]}, language) : value;
};
export function effectResult(
    entry: LayoutEventEffect,
    zoneName: (zone: string) => string,
    copy: Copy = uiCopy,
    language: string = getLanguage(),
    waveCopy: Copy = uiWaveCopy
): string {
    if (effectVisibility(entry) === 'none') return '';
    const effect = entry.effect;
    const enemyList = (enemies: readonly {name: {zh: string; en: string}; count: number | null}[]) =>
        [
            ...new Set(
                enemies.filter(enemy => enemy.count !== 0).map(enemy => localized(enemy.name, language) + (enemy.count !== null ? ' ×' + enemy.count : ''))
            )
        ].join(t('glance.listSeparator', {}, language));
    const duration = (seconds: number) => (seconds === 0 ? copy('immediate') : copy('timeValue', {seconds}));
    const waveInterval = (pause: {min: number; max: number}) => {
        const {min, max} = pause;
        // 零范围不提供波次间隔；原生还会按场上敌人消耗判定下一波，不假称每零秒重刷。
        return min === 0 && max === 0 ? '' : min === max ? duration(min) : copy('timeRange', {min: duration(min), max: duration(max)});
    };
    const place = entry.target.zone ? zoneName(entry.target.zone) : '';
    switch (effect.kind) {
        case 'lights':
            return (
                copy('lights.' + effect.scope + '.' + effect.mode, {place}) + (effect.duration > 0 ? ' · ' + copy('duration', {seconds: effect.duration}) : '')
            );
        case 'wave':
            return !effect.resolved
                ? ''
                : copy(effect.endless ? (effect.alarm ? 'errorAlarm' : 'endlessWave') : effect.alarm ? 'alarmWave' : 'wave') +
                      (effect.enemies?.length ? '（' + enemyList(effect.enemies) + '）' : '') +
                      (effect.points && effect.wavePause
                          ? ' · ' +
                            [
                                effect.points.total !== null
                                    ? waveCopy('waveTotal', {total: effect.points.total})
                                    : effect.endless
                                      ? waveCopy('waveContinuous')
                                      : '',
                                waveCopy('wavePoints', {start: effect.points.perWave.start, end: effect.points.perWave.end}),
                                copy((effect.endless ? 'endlessPoints' : 'wavePoints') + (waveInterval(effect.wavePause) ? '' : 'NoInterval'), {
                                    interval: waveInterval(effect.wavePause)
                                }),
                                effect.pauseBetweenGroups !== null && effect.pauseBetweenGroups > 0
                                    ? waveCopy('waveGroupWait', {seconds: effect.pauseBetweenGroups})
                                    : ''
                            ]
                                .filter(Boolean)
                                .join(' · ')
                          : '') +
                      (effect.spawn && (effect.spawn.fixed || effect.spawn.type)
                          ? ' · ' +
                            copy(
                                effect.spawn.fixed || effect.spawn.type === 'OnSpawnPoints'
                                    ? 'fixedSpawn'
                                    : effect.spawn.type === 'FromElevatorDirection'
                                      ? 'spawnElevator'
                                      : effect.spawn.type?.startsWith('InSuppliedCourseNode')
                                        ? 'spawnReference'
                                        : 'spawnRelative',
                                {distance: effect.spawn.distance ?? 0}
                            )
                          : '');
        case 'point-spawn':
            return copy(effect.perPoint ? 'pointSpawnPerPoint' : effect.count === null ? 'pointSpawnNamed' : 'pointSpawn', {
                name: localized(effect.enemy.name, language),
                count: effect.count ?? 1,
                place
            });
        case 'blood-wave':
            return (
                copy('blood.' + effect.side, {place, groups: effect.groups, names: enemyList(effect.enemies)}) +
                (effect.estimate ? ' · ' + copy('bloodEstimate', {min: effect.estimate[0] * effect.groups, max: effect.estimate[1] * effect.groups}) : '')
            );
        case 'fog':
            return !effect.profile
                ? ''
                : copy(
                      effect.repeat
                          ? effect.transition === 0
                              ? 'repeatingFogImmediate'
                              : 'repeatingFog'
                          : effect.profile.enabled
                            ? effect.transition === 0
                                ? 'fogImmediate'
                                : 'fog'
                            : effect.transition === 0
                              ? 'fogOffImmediate'
                              : 'fogOff',
                      {height: effect.profile?.height ?? 0, seconds: effect.transition}
                  ) + (effect.profile && effect.profile.infection > 0 ? ' · ' + copy('infection') : '');
        case 'scan':
            return effect.alarm === null
                ? ''
                : (effect.completionWaves
                      ? copy('scanThenEndless')
                      : effect.alarm && effect.alarmClass
                        ? effect.alarmClass === 'Class ://ERROR! Alarm'
                            ? copy('alarmScanError')
                            : copy('alarmScanNamed', {name: alarmClassName(effect.alarmClass, language)})
                        : copy(effect.endless ? 'errorAlarm' : effect.alarm ? 'alarmScan' : 'scan')) +
                      ((effect.scanCount ?? 0) > 0 ? ' · ' + copy('scanCount', {count: effect.scanCount!}) : '') +
                      (effect.enemies?.length ? '（' + enemyList(effect.enemies) + '）' : '') +
                      (effect.alarm
                          ? effect.stopOnComplete
                              ? ' · ' + copy('scanStopsWave')
                              : effect.endless
                                ? ' · ' +
                                  copy(effect.stopZone ? 'scanStopTerminal' : 'scanNeedsStop', {place: effect.stopZone ? zoneName(effect.stopZone) : ''})
                                : ''
                          : '') +
                      (effect.completionWaves?.map(wave => ' · ' + effectResult({...entry, effect: wave}, zoneName, copy, language, waveCopy)).join('') ?? '');
        case 'door':
            return copy('door.' + effect.mode, {place});
        case 'timer': {
            if (effect.mode === 'reactor' && effect.reactor) {
                const reactor = effect.reactor;
                return (
                    copy('reactorTimes', {warmup: duration(reactor.warmup), wave: duration(reactor.wave), verify: duration(effect.seconds)}) +
                    ' · ' +
                    copy('reactorRetry', {warmup: duration(reactor.warmupFail), verify: duration(reactor.verifyFail)}) +
                    ' · ' +
                    (reactor.verifyInOtherZone
                        ? reactor.codeZone
                            ? copy('reactorCodeZone', {place: zoneName(reactor.codeZone)})
                            : ''
                        : copy('reactorCodeHud'))
                );
            }
            return copy('timer.' + effect.mode + (effect.seconds === 0 ? 'Immediate' : ''), {seconds: effect.seconds});
        }
        case 'terminal':
            return (
                copy(effect.enabled ? 'terminalOn' : 'terminalOff', {
                    command: effect.commandName ?? copy('terminalName.' + (/^UniqueCommand\d+$/.test(effect.command) ? 'unique' : effect.command))
                }) + (effect.rule === 'OnlyOnce' || effect.rule === 'OnlyOnceDelete' ? ' · ' + copy('onlyOnce') : '')
            );
        case 'objective':
            return copy('objective.' + (effect.mode === 'win' && entry.on === 'world-trigger' ? 'winTrigger' : effect.mode));
        case 'warp':
            return copy('warp.' + effect.mode + (effect.mode === 'flash' && effect.duration === 0 ? 'Immediate' : ''), {
                place: entry.target.zone ? place : copy('dimension', {dimension: entry.target.dimension ?? 0}),
                seconds: effect.duration
            });
        case 'presentation':
            return copy('presentation.' + effect.mode);
        default:
            return copy(effect.kind);
    }
}
function effectDelay(entry: LayoutEventEffect): number | null {
    const wave = entry.effect.kind === 'wave' ? entry.effect.spawnDelay : 0;
    return entry.delay === null ? (entry.effect.kind === 'wave' ? wave : null) : entry.delay + wave;
}
export function effectTiming(entry: LayoutEventEffect, copy: Copy = uiCopy): string {
    const delay = effectDelay(entry);
    return [
        delay === 0 ? copy('immediate') : delay !== null ? copy(delay < 0 ? 'offset' : 'delay', {seconds: delay}) : '',
        (entry.effect.kind === 'wave' || entry.effect.kind === 'scan') && (entry.effect.startDelay ?? 0) > 0
            ? copy('waveStartupDelay', {seconds: entry.effect.startDelay!})
            : '',
        entry.phase && entry.phase !== 'None' ? copy('phase.' + entry.phase) : ''
    ]
        .filter(Boolean)
        .join(' · ');
}
