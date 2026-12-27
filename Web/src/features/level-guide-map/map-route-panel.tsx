import {memo, useLayoutEffect, useMemo, useRef, type ReactNode} from 'react';
import type {LucideIcon} from 'lucide-react';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {objectLabel} from '../../shared/level-guide/guide-parts.tsx';
import {GuideCommandList} from '../../shared/level-guide/guide-command.tsx';
import {fillCheckpoints, type GuideProgress} from '../../shared/level-guide/guide-checkpoints.ts';
import type {PublicCheckpoint} from '../../forge/level-guide/guide-public.ts';
import {mapObjectIcons} from './guide-icons.ts';
import type {MapStep, StepIcon} from './map-steps.ts';
import {CheckpointPicker} from './map-checkpoints.tsx';
import {adviceIcon as AdviceIcon} from './map-symbols.ts';
import type {StepAdvice} from './map-tactics.ts';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '../../shared/ui/collapsible.tsx';
import {enemyName, formatNumber, nameList} from './map-format.ts';
import './guide-items.css';
import {StepEffects} from './map-effects.tsx';
import type {MapModel} from './map-types.ts';
import {guideBulkheadPlan, zoneTitle} from './map-model.ts';
import {StepItemLines} from './map-item-lines.tsx';
import {PairLines} from './map-pair-lines.tsx';
import {StepTermText} from './guide-terms.tsx';
import {GuideRoundTable, GuideWaveTimeline} from './guide-rounds.tsx';
import {GuideStepRoles, GuideStepStatus} from './guide-step-status.tsx';
import {stepCardBody, stepCardSuccess} from './map-step-card.ts';
import {SelectField} from '../../shared/ui/select.tsx';

/** 不停的警报从这一步开始刷时写一句刷什么怪；地图上只演刷怪，不写种类。 */
function EndlessLine({step, mobile, seen}: {step: MapStep; mobile: boolean; seen: Set<string>}) {
    const starts = step.motion.acts.filter(act => act.unending);
    if (!starts.length) return null;
    const names = [...new Set(starts.flatMap(act => act.enemies))].map(enemyName);
    return (
        <span className="gm-step-text" data-guide-endless="">
            <StepTermText
                text={names.length ? t('levelGuide.levelGuideMap.endlessStart', {names: nameList(names)}) : t('levelGuide.levelGuideMap.endlessStartPlain')}
                step={step}
                mobile={mobile}
                seen={seen}
            />
        </span>
    );
}

const stepIcons: Record<StepIcon, LucideIcon> = {
    zone: mapObjectIcons.elevator,
    door: mapObjectIcons.door,
    alarm: mapObjectIcons.alarm,
    terminal: mapObjectIcons.terminal,
    objective: mapObjectIcons.objective
};

/** 采用已核准的行动首行，不按动画的清路、读码、返程顺序重写主要操作。 */
function guideStepTitle(step: MapStep): string {
    const first = step.text
        ? pick(step.text)
              .split('\n')
              .find(line => line.trim())
        : undefined;
    return first?.trim() ?? t('levelGuide.levelGuideMap.action.goTo', {target: step.targets.at(-1) ? objectLabel(step.targets.at(-1)!) : ''});
}

/** 效果提示里的区域名：本关摆出来的区域按区名，摆不上的不写。 */
const zoneNamer = (model: MapModel) => (address: string) => {
    const placed = model.byAddress.get(address);
    return placed ? zoneTitle(placed.zone) : '';
};

type Props = {
    model: MapModel;
    header: ReactNode;
    steps: MapStep[];
    optionalSteps?: MapStep[];
    active?: string;
    pinned?: string;
    /** 播放控制，和进度放在同一行。 */
    branchControl?: ReactNode;
    mobile?: boolean;
    visible?: boolean;
    /** 地图上悬停的区域、门或物品涉及的步骤：列表里一起突出。 */
    related?: ReadonlySet<string>;
    progress: GuideProgress;
    onProgress: (next: GuideProgress) => void;
    checkpoints: ReadonlyMap<string, PublicCheckpoint>;
    onHover: (key: string | undefined) => void;
    onPin: (step: MapStep | undefined) => void;
    onUplink?: (connection: string, source: string) => void;
    onHoverPair?: (pair: string | undefined) => void;
    onHoverZone?: (zone: string | undefined) => void;
    /** 没有通关流程时，空状态下的那一个按钮。 */
    emptyAction?: ReactNode;
    /** 挂在步骤上的防守方案与可选目标建议（不是路线）。 */
    advice?: ReadonlyMap<string, StepAdvice[]>;
};

/** 右侧的通关步骤。悬停一步在地图上动画演示这一步；点击选中并把地图移到这一步。
 *  当前步（选中的一步，或第一个没完成的一步）展开指令和检查点；其余步骤只留一句话，列表不至于太长。 */
export const MapRoutePanel = memo(function MapRoutePanel({
    model,
    header,
    branchControl,
    steps,
    optionalSteps = [],
    active,
    pinned,
    related,
    progress,
    onProgress,
    checkpoints,
    onHover,
    onPin,
    onHoverPair,
    onHoverZone,
    onUplink,
    mobile = false,
    visible = true,
    advice,
    emptyAction
}: Props) {
    // map-steps 的 key 尾段保存原始步骤下标；分开显示主路与可选分支后，先恢复原始顺序再分配用途。
    const routeSteps = useMemo(
        () => [...steps, ...optionalSteps].sort((a, b) => Number(a.key.slice(a.key.lastIndexOf('-') + 1)) - Number(b.key.slice(b.key.lastIndexOf('-') + 1))),
        [steps, optionalSteps]
    );
    const keyPlan = useMemo(() => guideBulkheadPlan(model, routeSteps), [model, routeSteps]);
    const current = pinned ?? steps[0]?.key;
    // 点选与播放都将当前行动移到固定控件下，滚动只发生在流程面板里。
    const list = useRef<HTMLOListElement>(null);
    useLayoutEffect(() => {
        if (!visible) return;
        // 只滚动步骤列表所在的面板：scrollIntoView 会连同页面外壳一起滚，把整页往上拖。
        const box = list.current?.closest('.gm-side-panel,.gm-mobile-route-body');
        const stage = current ? list.current?.querySelector(`[data-guide-stage="${CSS.escape(current)}"]`) : null;
        if (!stage || !box) return;
        // 面板顶上吸住的标题与播放控件不挡住这一步。
        const stuck = (element: Element | null) => (element && getComputedStyle(element).position === 'sticky' ? element.getBoundingClientRect().height : 0);
        const align = (behavior: ScrollBehavior) => {
            const cover = stuck(box.querySelector('.gm-steps>header')) + stuck(box.querySelector(':scope>[data-slot="panel-header"]'));
            const top = box.scrollTop + stage.getBoundingClientRect().top - box.getBoundingClientRect().top - cover;
            box.scrollTo({top: Math.max(0, top), behavior});
        };
        align(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
        // 当前步展开、上一步收起会改变列表高度：高度变了就按新位置再对齐一次（只在切换后的短时间内）。
        let height = list.current!.offsetHeight;
        const observer = new ResizeObserver(() => {
            const next = list.current?.offsetHeight ?? height;
            if (next === height) return;
            height = next;
            align('auto');
        });
        observer.observe(list.current!);
        // 读者自己动了面板就不再跟。
        const release = () => observer.disconnect();
        box.addEventListener('wheel', release, {once: true, passive: true});
        box.addEventListener('pointerdown', release, {once: true});
        const stop = setTimeout(release, 4000);
        return () => {
            clearTimeout(stop);
            release();
            box.removeEventListener('wheel', release);
            box.removeEventListener('pointerdown', release);
        };
        // 步骤数据晚于选中的步骤到达（直接打开带 step 的链接）时，到达后再滚一次。
    }, [current, steps.length, visible]);
    // 面板顶上：标题（或过法选择），下面播放控制；列表里当前步展开，其余步骤只留一行去向，点一下跳过去。
    return (
        <section className="gm-steps" aria-label={t('levelGuide.levelGuideMap.walkthrough')}>
            <header>
                {branchControl}
                <div className="gm-steps-head">{header}</div>
            </header>
            {steps.length === 0 ? (
                <div className="gm-steps-empty">
                    <p>{t('levelGuide.levelGuideMap.stepsEmpty')}</p>
                    {emptyAction}
                </div>
            ) : (
                <ol ref={list} onMouseLeave={() => onHover(undefined)}>
                    {steps.map((step, position) => {
                        const Glyph = stepIcons[step.icon];
                        const label = t(step.scope === 'shared' ? 'levelGuide.levelGuideMap.step.shared' : 'levelGuide.levelGuideMap.layer.' + step.scope);
                        const summary = step.targets.length > 3 ? [step.targets[0]!, step.targets.at(-1)!] : step.targets;
                        const open = current === step.key;
                        const fill = (text: string) => fillCheckpoints(text, checkpoints, progress, objectLabel);
                        const language = getLanguage();
                        const seen = new Set<string>(),
                            title = guideStepTitle(step),
                            body = stepCardBody(step.text, language),
                            success = stepCardSuccess(step, model, t, language);
                        const selectStep = () => onPin(pinned === step.key ? undefined : step);
                        const timeline = (step.effects ?? []).filter(({entry}) => entry.on === 'reactor-wave' || entry.on.startsWith('terminal-sequence-'));
                        const effects = (step.effects ?? []).filter(warning => !timeline.includes(warning));
                        const uplinks = (model.plan?.terrain.uplinkBindings?.pairs ?? []).filter(pair => pair.target === step.uplink?.target);
                        const endpoint = (value: (typeof uplinks)[number]['sender']) => {
                            const zone = model.byAddress.get(value.zone)?.zone;
                            return (zone ? zoneTitle(zone) + ' / ' : '') + (value.name || 'TERMINAL_' + value.serial);
                        };
                        const pairLabel = (pair: (typeof uplinks)[number]) => endpoint(pair.sender) + ' → ' + endpoint(pair.receiver);
                        return (
                            <li
                                key={step.key}
                                data-guide-stage={step.key}
                                data-step-scope={step.scope}
                                data-current={open || undefined}
                                data-related={related?.has(step.key) || undefined}
                            >
                                {(position === 0 || steps[position - 1]!.scope !== step.scope) && <h3 className="gm-step-group">{label}</h3>}
                                <div className="gm-step-card">
                                    <div className="gm-step-row">
                                        <div
                                            className="gm-step-main"
                                            data-step-key={step.key}
                                            data-active={active === step.key || undefined}
                                            data-pinned={pinned === step.key || undefined}
                                            onMouseEnter={() => onHover(step.key)}
                                        >
                                            <button
                                                type="button"
                                                className="gm-step-select"
                                                aria-pressed={pinned === step.key}
                                                aria-label={t('levelGuide.guidePage.selectStep', {number: step.number})}
                                                onFocus={() => onHover(step.key)}
                                                onBlur={() => onHover(undefined)}
                                                onClick={selectStep}
                                            >
                                                <span className="gm-step-number">{formatNumber(step.number)}</span>
                                            </button>
                                            <div className="gm-step-body">
                                                <span className="gm-step-target">
                                                    <Glyph aria-hidden="true" data-icon={step.icon} />
                                                    <span>
                                                        <StepTermText text={title} step={step} mobile={mobile} seen={seen} />
                                                    </span>
                                                </span>
                                                <button
                                                    type="button"
                                                    className="gm-step-path gm-step-route-select"
                                                    onClick={selectStep}
                                                    aria-label={t('levelGuide.guidePage.selectStep', {number: step.number})}
                                                >
                                                    {summary.map(objectLabel).join(' → ')}
                                                </button>
                                                {open && success.text && (
                                                    <span
                                                        className="gm-step-text gm-step-success"
                                                        data-guide-step-success=""
                                                        data-success-kinds={success.kinds.join(' ')}
                                                    >
                                                        <StepTermText text={success.text} step={step} mobile={mobile} seen={seen} />
                                                    </span>
                                                )}
                                                {open && step.uplink && onUplink && model.plan?.terrain.uplinkBindings && (
                                                    <div className="gm-step-text grid gap-1" data-guide-uplink-choice="">
                                                        <span>{t('levelGuide.levelGuideMap.object.terminal')}</span>
                                                        <SelectField
                                                            label={t('levelGuide.levelGuideMap.object.terminal')}
                                                            value={step.uplink.selected ?? ''}
                                                            onValueChange={value => onUplink(step.uplink!.connection, value)}
                                                            items={[
                                                                {value: '', label: '—'},
                                                                ...uplinks.map((pair, index) => {
                                                                    const label = pairLabel(pair),
                                                                        duplicate = uplinks.filter(other => pairLabel(other) === label).length > 1;
                                                                    return {
                                                                        value: pair.source,
                                                                        label: label + (duplicate ? ' · ' + formatNumber(index + 1) : '')
                                                                    };
                                                                })
                                                            ]}
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    {/* 当前步：要拿的东西和它在哪、要填的检查点、最多 3 个动作标签；其余说明收在「更多说明」里。其余步骤只留一行。 */}
                                    {open && (
                                        <div className="gm-step-extra" onMouseEnter={() => onHover(step.key)}>
                                            <PairLines pairs={step.pairs.filter(entry => entry.pair.kind !== 'bulkhead-key')} onHoverPair={onHoverPair} />
                                            <StepItemLines model={model} step={step} jobs={keyPlan.jobs} />
                                            {step.checkpoints.map(checkpoint => (
                                                <CheckpointPicker
                                                    key={checkpoint.id}
                                                    checkpoint={checkpoint}
                                                    progress={progress}
                                                    onProgress={onProgress}
                                                    onHoverZone={onHoverZone}
                                                    renderRead={text => <StepTermText text={text} step={step} mobile={mobile} seen={seen} />}
                                                />
                                            ))}
                                            <GuideStepStatus step={step} />
                                            <details className="gm-step-details" data-guide-step-more="">
                                                <summary>{t('levelGuide.levelGuideMap.step.more')}</summary>
                                                <div className="gm-step-more">
                                                    {body && (
                                                        <span className="gm-step-text">
                                                            <StepTermText text={body} step={step} mobile={mobile} seen={seen} />
                                                        </span>
                                                    )}
                                                    <GuideStepRoles step={step} />
                                                    <GuideRoundTable model={model} steps={routeSteps} step={step} />
                                                    <EndlessLine step={step} mobile={mobile} seen={seen} />
                                                    <StepEffects
                                                        warnings={effects}
                                                        zoneName={zoneNamer(model)}
                                                        renderText={text => <StepTermText text={text} step={step} mobile={mobile} seen={seen} />}
                                                    />
                                                    <GuideWaveTimeline
                                                        model={model}
                                                        warnings={timeline}
                                                        renderText={text => <StepTermText text={text} step={step} mobile={mobile} seen={seen} />}
                                                    />
                                                    <GuideCommandList
                                                        commands={step.commands.map(command => ({text: command.text, purpose: fill(pick(command.purpose))}))}
                                                        renderPurpose={text => <StepTermText text={text} step={step} mobile={mobile} seen={seen} />}
                                                    />
                                                    {advice?.get(step.key)?.map(entry => (
                                                        <div key={entry.id} className="gm-step-advice" data-step-advice={entry.kind}>
                                                            <p className="gm-step-advice-title">
                                                                <AdviceIcon aria-hidden="true" />
                                                                {t('levelGuide.levelGuideMap.stepAdvice.' + entry.kind, {title: pick(entry.title)})}
                                                            </p>
                                                            <ol>
                                                                {entry.steps.map((text, index) => (
                                                                    <li key={index}>
                                                                        <StepTermText text={pick(text)} step={step} mobile={mobile} seen={seen} />
                                                                    </li>
                                                                ))}
                                                            </ol>
                                                            {pick(entry.risk) && (
                                                                <p>{t('levelGuide.levelGuideMap.stepAdvice.risk', {text: pick(entry.risk)})}</p>
                                                            )}
                                                        </div>
                                                    ))}
                                                    {step.details.length > 1 &&
                                                        step.details.map((detail, at) => (
                                                            <p key={at} data-guide-movement="">
                                                                <span>{detail.targets.map(objectLabel).join(' → ')}</span>
                                                                {detail.text && (
                                                                    <span>
                                                                        <StepTermText text={pick(detail.text)} step={step} mobile={mobile} seen={seen} />
                                                                    </span>
                                                                )}
                                                            </p>
                                                        ))}
                                                </div>
                                            </details>
                                        </div>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ol>
            )}
            {optionalSteps.length > 0 && (
                <Collapsible className="gm-optional-steps">
                    <CollapsibleTrigger>
                        {t('levelGuide.levelGuideMap.optionalGroup')} · {optionalSteps.length}
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                        <p>{t('levelGuide.levelGuideMap.optionalDemo')}</p>
                        <ul>
                            {optionalSteps.map(step => {
                                const seen = new Set<string>(),
                                    success = stepCardSuccess(step, model, t, getLanguage());
                                return (
                                    <li key={step.key} data-optional-stage={step.key}>
                                        <button type="button" className="gm-optional-step" aria-pressed={pinned === step.key} onClick={() => onPin(step)}>
                                            {step.targets.map(objectLabel).join(' → ')}
                                        </button>
                                        {step.text && (
                                            <p className="gm-step-text">
                                                <StepTermText text={pick(step.text)} step={step} mobile={mobile} seen={seen} />
                                            </p>
                                        )}
                                        {success.text && (
                                            <p className="gm-step-text" data-guide-step-success="" data-success-kinds={success.kinds.join(' ')}>
                                                <StepTermText text={success.text} step={step} mobile={mobile} seen={seen} />
                                            </p>
                                        )}
                                        {pinned === step.key && <GuideStepStatus step={step} />}
                                        {pinned === step.key && (
                                            <GuideCommandList
                                                commands={step.commands.map(command => ({text: command.text, purpose: pick(command.purpose)}))}
                                                renderPurpose={text => <StepTermText text={text} step={step} mobile={mobile} seen={seen} />}
                                            />
                                        )}
                                        <StepItemLines model={model} step={step} jobs={guideBulkheadPlan(model, routeSteps, step.key).jobs} />
                                        {pinned === step.key && (
                                            <StepEffects
                                                warnings={step.effects ?? []}
                                                zoneName={zoneNamer(model)}
                                                renderText={text => <StepTermText text={text} step={step} mobile={mobile} seen={seen} />}
                                            />
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </CollapsibleContent>
                </Collapsible>
            )}
        </section>
    );
});
