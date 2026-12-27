import {useEffect, useMemo, useRef, useState} from 'react';
import {Crosshair, Pause, Play, SkipBack, SkipForward} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {createPlanCanvas, planNavigationKeys, type PlanCanvas} from './plan-canvas.ts';
import {createPlanLegend} from './plan-legend.ts';
import {prefersReducedMotion} from './plan-theme.ts';
import {loadPlanDoorImages, planDoorImageId} from './plan-door-images.ts';
import {createPlanPlayback, type PlanPlayback} from './playback/plan-playback.ts';
import type {PlanEvent, PlanEventKind, PlanScript} from './playback/plan-script.ts';
import type {GuidePlan} from './guide-plan.ts';
import './guide-plan-view.css';

const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.plan.' + key, values);
const clock = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
const RATE_KEY = 'forge.guide-plan.rate';
const savedRate = (): 1 | 2 | 4 => {
    try {
        const value = Number(localStorage.getItem(RATE_KEY));
        return value === 2 || value === 4 ? value : 1;
    } catch {
        return 1;
    }
};

/** 一步的关键动作按先后看重：扫描、交火、强敌、开门、守点、操作装置……跳到这一步时停在它刚开始的那一刻，而不是这一步的第一帧。 */
const KEY_ACTIONS: readonly PlanEventKind[] = [
    'scan',
    'fight',
    'boss',
    'door',
    'hold',
    'reactor',
    'uplink',
    'terminal',
    'insert',
    'deliver',
    'alarm-off',
    'collect',
    'search',
    'extract',
    'warp',
    'setup',
    'spot'
];
function keyMoment(script: PlanScript, index: number): number | null {
    const step = script.steps[index];
    if (!step) return null;
    let best: PlanEvent | null = null,
        rank = Infinity;
    for (const event of script.events) {
        if (event.step !== step.key) continue;
        const r = KEY_ACTIONS.indexOf(event.kind);
        if (r >= 0 && (r < rank || (r === rank && best && event.t < best.t))) {
            best = event;
            rank = r;
        }
    }
    // 这一步里近战解决的第一个敌人（清触手、清睡眠群）：排在开门之后、守点之前，停在队员贴上去的那一刻。
    const kill = (script.enemies ?? [])
        .flatMap(enemy => (enemy.death && enemy.death.how === 'melee' && enemy.death.t > step.t0 && enemy.death.t <= step.t1 ? [enemy.death.t] : []))
        .sort((a, b) => a - b)[0];
    if (kill !== undefined && rank > KEY_ACTIONS.indexOf('door')) return Math.max(step.t0, kill - 0.5);
    if (!best) return null;
    // 稍微进到动作里：扫描圈、交火牌已经画出来。
    return Math.max(step.t0, Math.min(step.t1 - 0.05, best.t + Math.min(0.6, best.dur * 0.35)));
}
/** 跳到某一步：镜头按这一步取景，时间停在这一步的关键动作上（减少动画时照播放器给出这一步的完成状态）。 */
function jumpTo(playback: PlanPlayback, script: PlanScript, index: number, animate = true) {
    const target = Math.max(0, Math.min(script.steps.length - 1, index));
    playback.stepTo(target, {animate});
    const moment = prefersReducedMotion() ? null : keyMoment(script, target);
    if (moment !== null) playback.seek(moment);
}

interface GuidePlanViewProps {
    plan: GuidePlan;
    level: string;
    /** 当前步骤（地址里的 step）。 */
    step?: string;
    /** 步骤列表里悬停的那一步：图上描出它经过的区。 */
    hoverStep?: string;
    /** 选中的对象（页面地址）。 */
    focus?: string;
    /** 要看的维度：换维度时镜头移过去。 */
    dimension: number;
    onStep: (key: string | undefined) => void;
    onSelect: (address: string) => void;
}

/**
 * 方块图：区按真实走向摆成方块，门是压在门洞上的方牌（门的预览图）；时间轴播放整关的推进动画，镜头跟着每一步走。
 * 步骤列表（右栏）与这里的播放同步：播到哪一步，地址里的 step 就是哪一步；点列表里的一步，这里跳过去。
 */
export function GuidePlanView({plan, level, step, hoverStep, focus, dimension, onStep, onSelect}: GuidePlanViewProps) {
    const host = useRef<HTMLDivElement>(null),
        legendHost = useRef<HTMLDivElement>(null);
    const scrub = useRef<HTMLInputElement>(null),
        timeLabel = useRef<HTMLSpanElement>(null),
        progress = useRef<HTMLDivElement>(null);
    const [live, setLive] = useState<{canvas: PlanCanvas; playback: PlanPlayback | null} | null>(null);
    const [state, setState] = useState({step: -1, playing: false, following: true});
    const [rate, setRate] = useState<1 | 2 | 4>(savedRate);
    const latest = useRef({onStep, onSelect, plan, step});
    latest.current = {onStep, onSelect, plan, step};
    const selected = useRef<string | null>(null);
    const script = plan.script;

    // 画布与播放：换关或重新编译时重建。
    useEffect(() => {
        const element = host.current!;
        let canvas: PlanCanvas | null = null,
            playback: PlanPlayback | null = null,
            disposed = false;
        canvas = createPlanCanvas(element, {
            mode: 'readOnly',
            grid: {minor: 1, major: 10},
            focusOverlay: true,
            label: tr('canvasLabel', {level}),
            fitPadding: 0.06,
            keys: planNavigationKeys(
                () => canvas,
                () => selected.current
            ),
            describe: id =>
                plan.scene.blocks.find(block => block.id === id)?.label ??
                plan.scene.links.find(link => link.id === id)?.label ??
                plan.scene.icons.find(icon => icon.id === id)?.label ??
                '',
            onPick: id => {
                const address = id ? latest.current.plan.targets.get(id) : undefined;
                if (address) latest.current.onSelect(address);
            },
            onHover: id => {
                const lines = id ? plan.scene.lines.filter(line => line.kind === 'relation' && (line.from === id || line.to === id)).map(line => line.id) : [];
                canvas?.setVisibleLines(selectedLines(lines));
                canvas?.setSelection({selected: selected.current ? [selected.current] : [], hovered: id});
            }
        });
        const selectedLines = (extra: string[]) => [
            ...extra,
            ...plan.scene.lines
                .filter(line => line.kind === 'relation' && selected.current && (line.from === selected.current || line.to === selected.current))
                .map(line => line.id)
        ];
        // 没有推进动画的关：画布第一次有场景时自己按全部区块取景（与地图工坊同一套）。
        canvas.setScene(plan.scene);
        void canvas.ready.then(() => {
            if (disposed || !canvas) return;
            if (script) {
                playback = createPlanPlayback(canvas, script);
                playback.setRate(savedRate());
                // 打开就是跟随小队：地址里有步骤就直接落到那一步，否则直接落在小队起点（第 1 步的取景），不先看整关再飞过去。
                const index = latest.current.step ? plan.stepKeys.indexOf(latest.current.step) : -1;
                if (index > 0) jumpTo(playback, script, index, false);
                else {
                    playback.seek(0);
                    playback.resetView({animate: false});
                }
                let last = playback.step;
                playback.onChange(next => {
                    const duration = script.duration || 1;
                    if (scrub.current && document.activeElement !== scrub.current) scrub.current.value = String(Math.round((next.time / duration) * 1000));
                    if (progress.current) progress.current.style.setProperty('--plan-progress', String(next.time / duration));
                    if (timeLabel.current) timeLabel.current.textContent = clock(next.time) + ' / ' + clock(duration);
                    setState(previous =>
                        previous.step === next.step && previous.playing === next.playing && previous.following === next.following
                            ? previous
                            : {step: next.step, playing: next.playing, following: next.following}
                    );
                    // 播到新的一步（或开始播放）时，地址里的 step 跟上，步骤列表随之高亮。
                    if (next.step !== last || next.playing) {
                        last = next.step;
                        const key = plan.stepKeys[next.step];
                        if (key !== latest.current.step) latest.current.onStep(key);
                    }
                });
                setState({step: playback.step, playing: false, following: true});
                if (timeLabel.current) timeLabel.current.textContent = clock(playback.time) + ' / ' + clock(script.duration);
            }
            setLive({canvas, playback});
        });
        return () => {
            disposed = true;
            playback?.destroy();
            canvas?.destroy();
            setLive(null);
            setState({step: -1, playing: false, following: true});
        };
    }, [plan, script, level]);

    // 门的游戏内预览图（与地图工坊同一张）：读到后补进场景，门的方牌里换成预览图。
    const [doorImages, setDoorImages] = useState<ReadonlyMap<string, string>>(new Map());
    useEffect(() => {
        const abort = new AbortController();
        loadPlanDoorImages(abort.signal).then(setDoorImages, error => {
            // A cancelled read is expected; any other failure leaves the door plates as icons.
            if (!abort.signal.aborted) console.error('Guide door previews unavailable:', error);
        });
        return () => abort.abort();
    }, []);
    useEffect(() => {
        const canvas = live?.canvas;
        if (!canvas || !doorImages.size) return;
        canvas.setScene({
            ...plan.scene,
            links: plan.scene.links.map(link => {
                const image = doorImages.get(planDoorImageId(link.kind, link.width));
                return image ? {...link, image} : link;
            })
        });
    }, [live, doorImages, plan]);

    // 外部换了步骤（点了步骤列表）：跳过去。
    useEffect(() => {
        const playback = live?.playback;
        if (!playback || !step) return;
        const index = plan.stepKeys.indexOf(step);
        if (index >= 0 && index !== playback.step) jumpTo(playback, script!, index);
    }, [live, step, plan]);

    // 选中与悬停：选中的对象描琥珀边，并显示它的配对连线；步骤列表里悬停的那一步描出它经过的区。
    const focusIcon = useMemo(() => {
        if (!focus) return null;
        for (const [id, address] of plan.targets) if (address === focus && id.startsWith('pair:')) return id;
        return plan.targets.has(focus) ? focus : ([...plan.targets].find(([, address]) => address === focus)?.[0] ?? null);
    }, [focus, plan]);
    useEffect(() => {
        const canvas = live?.canvas;
        if (!canvas) return;
        selected.current = focusIcon;
        const hovered = hoverStep ? (script?.steps[plan.stepKeys.indexOf(hoverStep)]?.blocks ?? []) : [];
        canvas.setSelection({selected: [...(focusIcon ? [focusIcon] : []), ...hovered]});
        canvas.setVisibleLines(
            focusIcon
                ? plan.scene.lines.filter(line => line.kind === 'relation' && (line.from === focusIcon || line.to === focusIcon)).map(line => line.id)
                : []
        );
    }, [live, focusIcon, hoverStep, plan, script]);

    // 换维度：镜头框住那个维度的方块组。
    const firstDimension = useRef(true);
    useEffect(() => {
        const canvas = live?.canvas;
        if (!canvas) return;
        if (firstDimension.current) {
            firstDimension.current = false;
            return;
        }
        const frame = plan.blocks.dimensions.find(entry => entry.dimension === dimension);
        if (frame) {
            live.playback?.pause();
            canvas.frame(frame.rect, {animate: true, padding: 0.08});
        }
    }, [live, dimension, plan]);

    // 图例：只列这张图上出现的符号。
    useEffect(() => {
        const element = legendHost.current;
        if (!element) return;
        // 图例图标经 React 渲染成 SVG（flushSync），不能在本组件的提交阶段里做，排到下一轮任务。
        let remove: (() => void) | null = null;
        const timer = setTimeout(() => {
            remove = createPlanLegend(
                element,
                plan.legend.map(entry => ({
                    glyph: entry.glyph,
                    family: entry.family,
                    text: entry.text ?? t(entry.textKey),
                    ...(entry.pair ? {pair: entry.pair} : {}),
                    ...(entry.chip ? {chip: entry.chip} : {})
                }))
            );
        });
        return () => {
            clearTimeout(timer);
            remove?.();
        };
    }, [plan]);

    const playback = live?.playback ?? null;
    // 当前步以地址里的 step 为准（与右栏高亮同一来源）；地址里没有步骤（或不在方块图的步骤里）时才用播放器自己的位置。
    const urlIndex = step ? plan.stepKeys.indexOf(step) : -1;
    const current = urlIndex >= 0 ? urlIndex : Math.max(0, state.step);
    const segments = useMemo(
        () =>
            script
                ? script.steps.map(entry => ({
                      key: entry.key,
                      start: entry.t0 / (script.duration || 1),
                      width: Math.max(0, (entry.t1 - entry.t0) / (script.duration || 1))
                  }))
                : [],
        [script]
    );
    const keyDown = (event: React.KeyboardEvent) => {
        if (event.key === ' ' && playback && event.target === event.currentTarget) {
            event.preventDefault();
            playback.toggle();
        }
    };
    return (
        <section className="gp" aria-label={tr('title')}>
            <div className="gp-stage">
                <div className="gp-canvas" ref={host} onKeyDown={keyDown} />
                {/* 按钮必须在画布宿主之外：宿主在 pointerdown 上抓取指针，按钮在里面时 click 会被改投给宿主，点不动。 */}
                {playback && !state.following && (
                    <IconButton label={tr('followSquad')} icon={<Crosshair />} variant="default" className="gp-follow" onClick={() => playback.resetView()} />
                )}
            </div>
            {script && (
                <div className="gp-timeline" role="group" aria-label={tr('timeline')}>
                    <IconButton
                        label={state.playing ? tr('pause') : tr('play')}
                        icon={state.playing ? <Pause /> : <Play />}
                        variant="default"
                        size="icon-sm"
                        disabled={!playback}
                        onClick={() => playback?.toggle()}
                    />
                    <IconButton
                        label={tr('previous')}
                        icon={<SkipBack />}
                        size="icon-sm"
                        disabled={!playback || current <= 0}
                        onClick={() => playback && jumpTo(playback, script, current - 1)}
                    />
                    <IconButton
                        label={tr('next')}
                        icon={<SkipForward />}
                        size="icon-sm"
                        disabled={!playback || current >= script.steps.length - 1}
                        onClick={() => playback && jumpTo(playback, script, current + 1)}
                    />
                    <div className="gp-track" ref={progress}>
                        <ol className="gp-segments" aria-hidden="true">
                            {segments.map((segment, index) => (
                                <li
                                    key={segment.key}
                                    data-current={index === current || undefined}
                                    data-done={index < current || undefined}
                                    style={{left: segment.start * 100 + '%', width: segment.width * 100 + '%'}}
                                />
                            ))}
                        </ol>
                        <input
                            ref={scrub}
                            type="range"
                            min={0}
                            max={1000}
                            defaultValue={0}
                            aria-label={tr('scrub')}
                            disabled={!playback}
                            onInput={event => playback?.seek((Number(event.currentTarget.value) / 1000) * script.duration, {scrub: true})}
                            onChange={() => {}}
                            onPointerUp={() => playback?.endScrub()}
                            onKeyUp={() => playback?.endScrub()}
                            onBlur={() => playback?.endScrub()}
                        />
                    </div>
                    <span className="gp-step-count">{tr('stepOf', {step: current + 1, total: script.steps.length})}</span>
                    <span className="gp-time" ref={timeLabel}>
                        0:00
                    </span>
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-label={tr('rate')}
                        value={[String(rate)]}
                        onValueChange={values => {
                            const next = Number(values[0]) as 1 | 2 | 4;
                            if (next !== 1 && next !== 2 && next !== 4) return;
                            setRate(next);
                            playback?.setRate(next);
                            try {
                                localStorage.setItem(RATE_KEY, String(next));
                            } catch {
                                /* 本次访问照常 */
                            }
                        }}
                    >
                        {([1, 2, 4] as const).map(value => (
                            <ToggleGroupItem key={value} value={String(value)} className="gp-rate">
                                {value}×
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </div>
            )}
            <div className="gp-legend" ref={legendHost} />
        </section>
    );
}
