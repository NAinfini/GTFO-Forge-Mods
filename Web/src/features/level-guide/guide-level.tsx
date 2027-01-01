import {guideAlarmNameText} from '../../forge/level-guide/guide-alarm.ts';
import {useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link, useLocation, useNavigate} from '@tanstack/react-router';
import {Box, Clock, Grid2x2, Map as MapIcon, Siren, TriangleAlert} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {IconTile, StatTile} from '../../shared/visual/pieces.tsx';
import {contentLooks} from '../../shared/visual/kinds.ts';
import {guideLayers, guideModules, guideSections, guideStrategyKinds} from '../../forge/level-guide/guide-source.ts';
import {layoutItemKey} from '../../forge/level-guide/guide-layout.ts';
import {selectedGuideBranches} from '../../forge/level-guide/guide-branches.ts';
import type {PublicLevelGuide, PublicLevelSummary, PublicObject, PublicTeamGroup} from '../../forge/level-guide/guide-public.ts';
import {guideLevelQuery, pick} from '../../shared/level-guide/guide-data.ts';
import {
    DifficultyBadge,
    GuideHeader,
    GuideSection,
    layerTone,
    objectLabel,
    paragraph,
    SectionNav,
    textLink,
    Thumb,
    TierGauge,
    tierTone,
    toneEdge,
    toneInk
} from './guide-parts.tsx';
import {moduleLooks, objectiveTypeIcon, sectionLooks} from './guide-looks.ts';
import {guideToolNames} from './guide-tools.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import {PlayerTag, playerColor} from '../../shared/level-guide/guide-players.tsx';
import {ItemSummary} from '../level-guide-map/map-details.tsx';
import {buildMapModel, layoutQuery} from '../level-guide-map/map-model.ts';
import type {MapModel} from '../level-guide-map/map-types.ts';
import {walkthroughSteps} from '../level-guide-map/map-steps.ts';
import {PairLines} from '../level-guide-map/map-pair-lines.tsx';
import {CheckpointPicker} from '../level-guide-map/map-checkpoints.tsx';
import {GuideCommandList} from '../../shared/level-guide/guide-command.tsx';
import {checkpointIndex, fillCheckpoints, readProgress, resolveObject, writeProgress, type GuideProgress} from '../../shared/level-guide/guide-checkpoints.ts';
import {GuideLevelReferences} from './guide-reference.tsx';
import {GuideTerminal} from './terminal/guide-terminal.tsx';
import {guideRouteMapUrl, guideRouteSteps} from './guide-route.ts';
import {GuideLevelCombatReference} from './guide-combat-level.tsx';
import {guideCombatQuery} from './guide-combat-reference.ts';

// 每关攻略按行动阅读；只有实质不同的通关方法才比较，分支不重复单一主流程。

type Sections = PublicLevelGuide['sections'];
const sectionAnchor = (id: string) => 'guide-' + id;
const guideLayerKeys = {main: 'levelGuide.layer.main', secondary: 'levelGuide.layer.secondary', third: 'levelGuide.layer.third'} as const satisfies Record<
    (typeof guideLayers)[number],
    string
>;
type ReadyStrategies = Extract<Sections['strategies'], {status: 'ready'}>;
// 校验保证通关方法要么没有、要么至少两种（只有一种时它就是通关流程），这里不再筛。
const strategyOptions = (section: Sections['strategies'] | null | undefined): ReadyStrategies['options'] =>
    section?.status === 'ready' ? section.options : [];

/** 四人配装：每人一件工具，编号与颜色和流程分队、攻略图队员标记一致；分组时每组写明去哪、做什么。 */
function Team({team}: {team: readonly PublicTeamGroup[]}) {
    const split = team.length > 1;
    // 缩略图取自与配装卡同一份目录：发布的攻略里存的文件名会随缩略图重出而失效。
    const tools = useQuery(guideCombatQuery).data?.tools;
    const toolThumbnail = (tool: string) => tools?.find(row => row.internalName === tool)?.models[0]?.thumbnail ?? null;
    return (
        <div
            data-guide-team=""
            aria-label={t('guideHome.team.label')}
            role="group"
            className={cn('mb-5 grid w-full gap-3', split && 'min-[760px]:grid-cols-2')}
        >
            {team.map(group => (
                <section
                    key={group.players.map(slot => slot.player).join('')}
                    data-guide-team-group={group.players.map(slot => slot.player).join('')}
                    className="flex min-w-0 flex-col gap-3 rounded-control border border-line bg-panel p-3 shadow-[inset_0_1px_0_var(--ui-edge-hair)]"
                >
                    <p className="m-0 flex items-start gap-2 text-ui-sm leading-[1.55] text-fg-2">
                        {split && (
                            <span className="flex shrink-0 gap-1">
                                {group.players.map(slot => (
                                    <PlayerTag key={slot.player} player={slot.player} />
                                ))}
                            </span>
                        )}
                        <span className={cn('min-w-0', split && 'pt-0.5')}>{group.role ? pick(group.role) : t('guideHome.team.whole')}</span>
                    </p>
                    <ul
                        className={cn(
                            'm-0 grid list-none gap-2 p-0',
                            split ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))]' : 'grid-cols-4 max-[600px]:grid-cols-2'
                        )}
                    >
                        {group.players.map(slot => {
                            const name = localText(guideToolNames[slot.tool]);
                            return (
                                <li
                                    key={slot.player}
                                    data-guide-team-player={slot.player}
                                    className="relative flex min-w-0 items-center gap-2.5 overflow-hidden rounded-control border border-line bg-raised py-2 pr-2 pl-3"
                                >
                                    <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5" style={{background: playerColor(slot.player)}} />
                                    <Thumb src={toolThumbnail(slot.tool)} alt={name} size="tool" />
                                    <span className="flex min-w-0 flex-col items-start gap-1">
                                        <PlayerTag player={slot.player} />
                                        <span className="text-ui-sm leading-[1.35] font-medium text-fg-1">{name}</span>
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </div>
    );
}

/** 概览：先读简介与各层任务，保留区域标签，再读注意事项和配装。
 *  宽屏两栏：左栏是说明，右栏是各层任务与区域编号的侧栏卡片；窄屏按简介、任务、其余的顺序排成一栏。 */
export function Overview({summary, section}: {summary: PublicLevelSummary; section: Sections['overview'] | null}) {
    const ready = section?.status === 'ready' ? section : null;
    return (
        <div
            data-guide-overview=""
            className="grid min-w-0 min-[1051px]:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] min-[1051px]:grid-rows-[auto_1fr] min-[1051px]:gap-x-10"
        >
            <div className="min-w-0">{ready?.brief && <p className={paragraph}>{pick(ready.brief)}</p>}</div>
            <dl className="m-0 mb-6 grid w-full content-start gap-3 min-[1051px]:sticky min-[1051px]:top-6 min-[1051px]:col-start-2 min-[1051px]:row-span-2 min-[1051px]:row-start-1 min-[1051px]:self-start">
                {summary.layers.map(layer => {
                    const objective = layer.dimension === 0 ? ready?.objectives?.[layer.layer === 'third' ? 'overload' : layer.layer] : undefined;
                    return (
                        <div
                            key={layer.layer + layer.dimension}
                            className={cn(
                                'grid gap-2 rounded-control border border-line bg-panel p-4',
                                layer.dimension === 0 && toneEdge[layerTone[layer.layer]!]
                            )}
                        >
                            <dt className={cn('text-ui font-semibold', layer.dimension > 0 ? 'text-fg-3' : toneInk[layerTone[layer.layer]!])}>
                                {layer.dimension > 0 ? t('levelGuide.overview.dimension', {dimension: layer.dimension}) : t(guideLayerKeys[layer.layer])}
                            </dt>
                            <dd className="m-0 text-ui text-fg-1">
                                {objective && <p className="m-0 mb-3 leading-[1.7]">{pick(objective)}</p>}
                                {layer.static ? (
                                    t('levelGuide.overview.staticDimension')
                                ) : (
                                    <span className="flex flex-wrap gap-1.5">
                                        {layer.zones.map(zone => (
                                            <span
                                                key={zone}
                                                className="rounded-key border border-line bg-raised px-1.5 py-0.5 font-mono text-ui-sm text-fg-2 tabular-nums"
                                            >
                                                {zone}
                                            </span>
                                        ))}
                                    </span>
                                )}
                            </dd>
                        </div>
                    );
                })}
            </dl>
            <div className="min-w-0">
                {!!ready?.cautions?.length && (
                    <>
                        <h3 className="m-0 mb-3 text-ui font-semibold text-fg-1">{t('levelGuide.overview.cautions')}</h3>
                        {ready.cautions.map((text, index) => (
                            <p key={index} className={paragraph}>
                                {pick(text)}
                            </p>
                        ))}
                    </>
                )}
                {ready && (
                    <>
                        <h3 className="m-0 mb-3 text-ui font-semibold text-fg-1">{t('levelGuide.overview.loadout')}</h3>
                        <Team team={ready.team} />
                        {ready.loadout.map((text, index) => (
                            <p key={index} className={paragraph}>
                                {pick(text)}
                            </p>
                        ))}
                        {ready.notes.map((text, index) => (
                            <p key={'n' + index} className={paragraph}>
                                {pick(text)}
                            </p>
                        ))}
                    </>
                )}
            </div>
        </div>
    );
}

/** 攻略图入口：先打开完整攻略图，再列出能直接在图上看的打法。 */
function GuideMap({level, strategies, branches}: {level: string; strategies: Sections['strategies'] | null; branches: readonly string[]}) {
    const plans = strategyOptions(strategies);
    return (
        <div className="gm-preview-links">
            <a className={textLink} href={guideRouteMapUrl(level, branches)}>
                {t('levelGuide.levelGuideMap.openMap')}
            </a>
            {plans.map(option => (
                <a key={option.id} className={textLink} href={guideRouteMapUrl(level, branches, {plan: option.id})}>
                    {t('levelGuide.levelGuideMap.seePlan', {title: pick(option.title)})}
                </a>
            ))}
        </div>
    );
}
/** 正文里只链接已识别的区域，并保留读者正在看的路线。 */
function RouteFocusText({text, level, objects, branches}: {text: string; level: string; objects: PublicObject[]; branches: readonly string[]}) {
    return (
        <>
            {text.split(/(ZONE\s+\d+)/g).map((part, index) => {
                const number = /^ZONE\s+(\d+)$/.exec(part);
                const object = number ? objects.find(object => object.kind === 'zone' && object.zone === Number(number[1])) : undefined;
                return object ? (
                    <a key={index} className={textLink} href={guideRouteMapUrl(level, branches, {focus: object.address})}>
                        {part}
                    </a>
                ) : (
                    part
                );
            })}
        </>
    );
}
/** 通关流程：每步的去向、正文、钥匙与电池配对、要查的随机位置、终端指令与确认项。
 *  检查点答案和确认项与攻略图共用本机进度，在这里选定后打开攻略图也是同一个答案。 */
function Route({
    level,
    guide,
    model,
    section,
    layered,
    branches,
    onBranches
}: {
    level: string;
    guide: PublicLevelGuide | undefined;
    model: MapModel | null;
    section: Sections['route'] | null;
    layered: boolean;
    branches: readonly string[];
    onBranches: (next: string[]) => void;
}) {
    const [progress, setProgressState] = useState<GuideProgress>(() => readProgress(level));
    const setProgress = (next: GuideProgress) => {
        setProgressState(next);
        writeProgress(level, next);
    };
    const mapSteps = useMemo(() => (model ? walkthroughSteps(model, guide, progress, {branches}) : []), [model, guide, progress, branches]);
    const rows = useMemo(() => (section?.status === 'ready' ? guideRouteSteps(section, branches, mapSteps) : []), [section, branches, mapSteps]);
    const checkpoints = useMemo(() => checkpointIndex(rows.map(row => row.step)), [rows]);
    if (section?.status !== 'ready') return null;
    const fill = (text: string) => fillCheckpoints(text, checkpoints, progress, objectLabel);
    return (
        <>
            {section.branchGroups.length > 0 && (
                <div className="mb-5 grid gap-3" data-guide-route-branches="">
                    {section.branchGroups.map((group, index) => (
                        <fieldset key={group.id} className="m-0 min-w-0 border-0 p-0">
                            <legend className="mb-2 text-ui font-medium text-fg-1">{pick(group.title)}</legend>
                            <ToggleGroup
                                variant="segmented"
                                className="min-w-0 max-w-full auto-cols-[minmax(0,1fr)] max-[600px]:w-full max-[600px]:grid-flow-row"
                                aria-label={pick(group.title)}
                                value={[branches[index]!]}
                                onValueChange={values => {
                                    const selected = values[0];
                                    if (!selected || selected === branches[index]) return;
                                    const next = [...branches];
                                    next[index] = String(selected);
                                    onBranches(next);
                                }}
                            >
                                {group.options.map(option => (
                                    <ToggleGroupItem
                                        key={option.id}
                                        value={option.id}
                                        className="h-auto min-h-control-sm min-w-0 whitespace-normal py-1.5 text-center"
                                    >
                                        {pick(option.label)}
                                    </ToggleGroupItem>
                                ))}
                            </ToggleGroup>
                        </fieldset>
                    ))}
                </div>
            )}
            <ol className="m-0 mb-5 grid w-full list-none gap-0 py-0 pr-0 pl-[13px]">
                {rows.map(({key, step, mapStep}, index) => {
                    const layers = guideLayers.filter((_, layer) => step.zones.some(object => object.address.split('/')[2] === String(layer)));
                    const seen = new Set<string>();
                    const resolved = step.zones.flatMap(object => resolveObject(object, checkpoints, progress).objects);
                    const group = step.branch ? section.branchGroups.find(group => group.id === step.branch!.group) : undefined;
                    const branch =
                        group && step.branch!.options.length < group.options.length ? group.options.find(option => branches.includes(option.id)) : undefined;
                    const locations = resolved.filter(object => {
                        // 普通门与目的区域不重复列牌；正文和地图仍保留完整路径。
                        if (
                            object.kind === 'door' &&
                            resolved.some(zone => zone.address === object.address.replace(/^door\//, 'zone/').replace(/\/security$/, '/zone'))
                        )
                            return false;
                        if (seen.has(object.address)) return false;
                        seen.add(object.address);
                        return true;
                    });
                    // 宽屏三栏：编号、正文、这一步去的地方（侧栏标签）；窄屏标签回到正文上方。
                    return (
                        <li
                            key={key}
                            data-guide-route-step={key}
                            className="grid grid-cols-[32px_minmax(0,1fr)] content-start gap-x-3 gap-y-2 border-l border-line pb-5 pl-0 last:border-l-transparent min-[1051px]:grid-cols-[32px_minmax(0,1fr)_minmax(200px,260px)] min-[1051px]:gap-x-8"
                        >
                            <span className="row-span-2 -ml-[13px] flex size-6 items-center justify-center rounded-full border border-line bg-raised font-mono text-ui-sm text-fg-2 tabular-nums">
                                {index + 1}
                            </span>
                            {locations.length > 0 && (
                                <span className="col-start-2 flex flex-wrap content-start gap-1.5 min-[1051px]:col-start-3 min-[1051px]:row-span-2 min-[1051px]:row-start-1">
                                    {locations.map(object => (
                                        <a key={object.address} href={guideRouteMapUrl(level, branches, {focus: object.address})} className={textLink}>
                                            <Badge variant="neutral" size="md">
                                                {objectLabel(object)}
                                            </Badge>
                                        </a>
                                    ))}
                                </span>
                            )}
                            <div className="col-start-2 flex min-w-0 flex-col gap-2 min-[1051px]:row-start-1">
                                {(layered || step.optional || branch) && (
                                    <span className="flex flex-wrap gap-2 text-ui-sm font-medium text-fg-2">
                                        {layered &&
                                            layers.map((layer: (typeof guideLayers)[number]) => (
                                                <span key={layer} className={toneInk[layerTone[layer]!]}>
                                                    {t(guideLayerKeys[layer])}
                                                </span>
                                            ))}
                                        {step.optional && <span>{t('levelGuide.route.optional')}</span>}
                                        {branch && (
                                            <span data-guide-route-branch={branch.id}>{t('levelGuide.route.branchOnly', {branch: pick(branch.label)})}</span>
                                        )}
                                    </span>
                                )}
                                <p className="m-0 w-full leading-[1.7] text-fg-1">
                                    <RouteFocusText text={fill(pick(step.text))} level={level} objects={resolved} branches={branches} />
                                </p>
                                {mapStep && <PairLines pairs={mapStep.pairs} />}
                                {step.checkpoints.map(checkpoint => (
                                    <CheckpointPicker key={checkpoint.id} checkpoint={checkpoint} progress={progress} onProgress={setProgress} />
                                ))}
                                <GuideCommandList commands={step.commands.map(command => ({text: command.text, purpose: fill(pick(command.purpose))}))} />
                            </div>
                        </li>
                    );
                })}
            </ol>
            {section.alarms.length > 0 && (
                <>
                    <h3 className="m-0 mt-7 mb-3 flex items-center gap-2 text-ui font-semibold text-fg-1">
                        <IconTile icon={Siren} tone="warn" size="sm" />
                        {t('levelGuide.alarm.title')}
                    </h3>
                    <div className="grid w-full gap-3 min-[1051px]:grid-cols-2">
                        {section.alarms.map(alarm => (
                            <article
                                key={alarm.door.address}
                                data-guide-alarm={alarm.door.address}
                                className="rounded-control border border-line border-l-warn bg-panel p-4"
                            >
                                <header className="mb-3 flex flex-wrap items-center gap-2">
                                    <strong className="text-ui text-fg-1">
                                        <a className={textLink} href={guideRouteMapUrl(level, branches, {focus: alarm.door.address})}>
                                            {objectLabel(alarm.door)}
                                        </a>
                                    </strong>
                                    <Badge variant="danger" size="md">
                                        {pick(guideAlarmNameText(alarm.alarmClass))}
                                    </Badge>
                                    <span className="text-ui-sm text-fg-3 tabular-nums">{t('levelGuide.alarm.scanCount', {count: alarm.scanCount})}</span>
                                </header>
                                <dl className="m-0 grid grid-cols-[minmax(64px,88px)_minmax(0,1fr)] gap-x-4 gap-y-2 text-ui max-[600px]:grid-cols-1">
                                    {(
                                        [
                                            ['scans', alarm.scans],
                                            ['enemies', alarm.enemies],
                                            ['waves', alarm.waves]
                                        ] as const
                                    ).map(([key, text]) => (
                                        <div key={key} className="contents">
                                            <dt className="text-fg-3">{t('levelGuide.alarm.' + key)}</dt>
                                            <dd className="m-0 leading-[1.6] text-fg-1">
                                                <RouteFocusText
                                                    text={fill(pick(text))}
                                                    level={level}
                                                    objects={rows.flatMap(({step}) =>
                                                        step.zones.flatMap(object => resolveObject(object, checkpoints, progress).objects)
                                                    )}
                                                    branches={branches}
                                                />
                                            </dd>
                                        </div>
                                    ))}
                                </dl>
                            </article>
                        ))}
                    </div>
                </>
            )}
        </>
    );
}

function Strategies({section}: {section: Sections['strategies'] | null}) {
    if (section?.status !== 'ready') return null;
    const methods = section.options.filter(option => option.kind === 'completion-method');
    return (
        <>
            {methods.length < 2 && (
                <p className={paragraph} data-guide-single-method="">
                    {t('levelGuide.strategy.singleMethod')}
                </p>
            )}
            {guideStrategyKinds.map(kind => {
                const options = section.options.filter(option => option.kind === kind);
                if (!options.length) return null;
                return (
                    <div key={kind} data-guide-strategy-kind={kind} className="mb-6">
                        <h3 className="m-0 mb-2 text-ui font-semibold text-fg-1">{t('levelGuide.strategy.kind.' + kind)}</h3>
                        <p className={paragraph}>{t('levelGuide.strategy.help.' + kind)}</p>
                        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-4">
                            {options.map(option => (
                                <article
                                    key={option.id}
                                    id={'strategy-' + option.id}
                                    className="flex flex-col gap-3 rounded-control border border-line bg-panel p-4"
                                >
                                    <header className="flex flex-wrap items-baseline justify-between gap-2">
                                        <strong className="text-section font-semibold text-fg-1">{pick(option.title)}</strong>
                                        {option.minutes && (
                                            <span className="inline-flex items-center gap-1.5 font-mono text-ui-sm text-fg-2 tabular-nums">
                                                <Clock aria-hidden="true" className="size-3.5 text-fg-3" />
                                                {t('levelGuide.strategy.minutes', {min: option.minutes.min, max: option.minutes.max})}
                                            </span>
                                        )}
                                    </header>
                                    <ol className="m-0 grid list-decimal gap-1.5 pl-5 text-ui text-fg-1 marker:text-fg-3">
                                        {option.steps.map((step, index) => (
                                            <li key={index}>{pick(step)}</li>
                                        ))}
                                    </ol>
                                    <p className="m-0 flex items-start gap-2 rounded-control bg-warn-soft px-3 py-2 text-ui-sm text-fg-1">
                                        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
                                        <span>
                                            <span className="font-medium text-warn">{t('levelGuide.strategy.risk')}</span> {pick(option.risk)}
                                        </span>
                                    </p>
                                </article>
                            ))}
                        </div>
                    </div>
                );
            })}
            {section.comparison.map((text, index) => (
                <p key={index} className={paragraph}>
                    {pick(text)}
                </p>
            ))}
        </>
    );
}

function Search({
    level,
    layout,
    model,
    section
}: {
    level: string;
    layout: {isPending: boolean; isError: boolean};
    model: MapModel | null;
    section: Sections['search'] | null;
}) {
    const ready = section?.status === 'ready' ? section : null;
    return (
        <>
            {layout.isPending ? (
                <LoadingRows label={t('levelGuide.loading')} className="mb-4" />
            ) : layout.isError ? (
                <InlineNotice tone="danger" className="mb-4" title={t('levelGuide.loadFailed')} />
            ) : model ? (
                <ul className="m-0 mb-4 grid w-full list-none gap-2 p-0 min-[1051px]:grid-cols-2 min-[1051px]:gap-x-6">
                    {model.layout.items.map((item, index) => (
                        <ItemSummary
                            key={layoutItemKey(item) + '/' + index}
                            model={model}
                            index={index}
                            note={ready?.itemNotes.find(note => note.item === layoutItemKey(item))?.text}
                        />
                    ))}
                </ul>
            ) : null}
            {ready ? (
                <>
                    {ready.notes.map((text, index) => (
                        <p key={index} className={paragraph}>
                            {pick(text)}
                        </p>
                    ))}
                </>
            ) : null}
            <div className="mt-6 grid gap-3">
                <GuideTerminal level={level} />
            </div>
        </>
    );
}

function Resources({section}: {section: Sections['resources'] | null}) {
    if (section?.status !== 'ready' || !section.advice.length) return null;
    return (
        <>
            <ul className="m-0 mb-4 grid w-full list-disc gap-2 pl-5 leading-[1.7] text-fg-1 marker:text-fg-3 min-[1051px]:grid-cols-2 min-[1051px]:gap-x-10">
                {section.advice.map((text, index) => (
                    <li key={index}>{pick(text)}</li>
                ))}
            </ul>
        </>
    );
}

/** 本关用到的机制：按模块分组，组头是模块的图标与颜色，条目带难度。 */
function Mechanics({section}: {section: Sections['mechanics'] | null}) {
    if (section?.status !== 'ready' || !section.entries.length) return null;
    const groups = guideModules
        .map(module => ({module, entries: section.entries.filter(entry => entry.module === module)}))
        .filter(group => group.entries.length);
    return (
        <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
            {groups.map(({module, entries}) => {
                const look = moduleLooks[module];
                return (
                    <section
                        key={module}
                        aria-label={t('levelGuide.module.' + module + '.title')}
                        className={cn('grid content-start gap-2 rounded-control border border-line bg-panel p-3', toneEdge[look.tone])}
                    >
                        <h3 className="m-0 flex items-center gap-2 text-ui font-semibold text-fg-1">
                            <IconTile icon={look.icon} tone={look.tone} size="sm" />
                            {t('levelGuide.module.' + module + '.title')}
                        </h3>
                        <ul className="m-0 grid list-none gap-1.5 p-0">
                            {entries.map(entry => (
                                <li key={entry.id} className="flex min-w-0 items-baseline gap-2">
                                    <Link to="/level-guides" search={{module: entry.module}} hash={entry.id} className={cn(textLink, 'min-w-0 flex-1 text-ui')}>
                                        {pick(entry.title)}
                                    </Link>
                                    <DifficultyBadge difficulty={entry.difficulty} />
                                </li>
                            ))}
                        </ul>
                    </section>
                );
            })}
        </div>
    );
}

const actionPrimary =
    'inline-flex min-h-9 items-center gap-2 rounded-control bg-accent px-4 text-ui font-medium text-accent-contrast no-underline hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const actionSecondary =
    'inline-flex min-h-9 items-center gap-2 rounded-control border border-line bg-raised px-4 text-ui font-medium text-fg-1 no-underline hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

/** 页头：关卡名、Rundown 与等级、区域数和各层任务目标，以及进入 2D / 3D 攻略图的入口。 */
function LevelHeader({summary, branches}: {summary: PublicLevelSummary; branches: readonly string[]}) {
    const zoneCount = summary.layers.reduce((total, layer) => total + layer.zones.length, 0);
    const objectives = summary.objectives.filter(objective => objective.type !== 'Empty');
    return (
        <GuideHeader
            look={contentLooks.level}
            eyebrow={
                <>
                    <span>{t('levelGuide.rundown', {rundown: summary.rundown.slice(1)})}</span>
                    <span aria-hidden="true">·</span>
                    <span className={cn('font-mono font-semibold', toneInk[tierTone(summary.tier)])}>{t('guideHome.tier', {tier: summary.tier})}</span>
                    <TierGauge tier={summary.tier} />
                </>
            }
            title={
                <>
                    <span className="font-mono">{summary.code}</span> <span className="text-fg-2">{summary.name}</span>
                </>
            }
        >
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-2">
                <StatTile
                    compact
                    icon={Grid2x2}
                    tone="map"
                    label={t('levelGuide.overview.zones')}
                    value={t('levelGuide.overview.zoneCount', {count: zoneCount})}
                />
                {objectives.map(objective => (
                    <StatTile
                        key={objective.layer}
                        compact
                        icon={objectiveTypeIcon(objective.type)}
                        tone={layerTone[objective.layer]!}
                        label={t(guideLayerKeys[objective.layer])}
                        value={<span className="font-sans">{t('levelGuide.objective.' + objective.type)}</span>}
                    />
                ))}
            </div>
            <div className="flex flex-wrap gap-3">
                <a className={actionPrimary} href={guideRouteMapUrl(summary.code, branches)}>
                    <MapIcon aria-hidden="true" className="size-4" />
                    {t('levelGuide.levelGuideMap.openMap')}
                </a>
                <a className={actionSecondary} href={guideRouteMapUrl(summary.code, branches, {view: '3d'})}>
                    <Box aria-hidden="true" className="size-4" />
                    {t('levelGuide.levelGuideMap.open3d')}
                </a>
            </div>
        </GuideHeader>
    );
}

export function LevelGuideView({summary}: {summary: PublicLevelSummary}) {
    const location = useLocation(),
        navigate = useNavigate();
    const guideQuery = useQuery({...guideLevelQuery(summary.code), enabled: summary.hasGuide});
    const guide = guideQuery.data;
    const sections = guide?.sections;
    // 通关流程和随机物品共用同一份布局模型，只建一次。
    const layout = useQuery(layoutQuery(summary.code));
    const model = useMemo(() => (layout.data ? buildMapModel(layout.data) : null), [layout.data]);
    const branchParam = new URLSearchParams(location.searchStr).get('branch') ?? '';
    const branches = useMemo(
        () => selectedGuideBranches(sections?.route.status === 'ready' ? sections.route.branchGroups : [], branchParam.split(',')),
        [sections?.route, branchParam]
    );
    const setBranches = (next: string[]) => {
        const search = new URLSearchParams(location.searchStr);
        search.set('level', summary.code);
        search.set('branch', next.join(','));
        for (const key of ['plan', 'step', 'focus']) search.delete(key);
        void navigate({to: '/level-guides', search: Object.fromEntries(search), hash: location.hash || undefined, resetScroll: false});
    };
    const titles = Object.fromEntries(guideSections.map(id => [id, t('levelGuide.section.' + id)]));
    const hasRoute = sections?.route.status === 'ready',
        hasStrategies = sections?.strategies.status === 'ready';
    const hasResources = sections?.resources.status === 'ready' && sections.resources.advice.length > 0;
    const hasMechanics = sections?.mechanics.status === 'ready' && sections.mechanics.entries.length > 0;
    // 攻略还没到时按「各节都有」排好但不露面，占住高度；到了再按实际有的显示。
    const pending = summary.hasGuide && guideQuery.isPending;
    const availableSections = guideSections.filter(id =>
        pending
            ? true
            : id === 'route'
              ? hasRoute
              : id === 'strategies'
                ? hasStrategies
                : id === 'resources'
                  ? hasResources
                  : id === 'mechanics'
                    ? hasMechanics
                    : true
    );
    const nav = [
        ...availableSections.map(id => ({id: sectionAnchor(id), title: titles[id]!})),
        {id: 'guide-references', title: t('levelGuide.reference.levelTitle')}
    ];
    return (
        <article
            data-level-guide={summary.code}
            className="mx-auto w-full min-w-0 max-w-[1120px] py-9 text-doc wrap-anywhere text-fg-1 max-[1050px]:pt-5 max-[1050px]:pb-8"
        >
            <LevelHeader summary={summary} branches={branches} />
            <div className="guide-page-reading">
                <SectionNav items={nav} className={cn(pending && 'invisible')} />
                <div className="w-full min-w-0">
                    {!summary.hasGuide && <InlineNotice tone="info" className="mb-8" title={t('levelGuide.noGuide')} />}
                    {guideQuery.isError && (
                        <InlineNotice
                            tone="danger"
                            className="mb-8"
                            title={t('levelGuide.loadFailed')}
                            action={
                                <Button variant="secondary" size="sm" onClick={() => void guideQuery.refetch()}>
                                    {t('levelGuide.levelGuideMap.retry')}
                                </Button>
                            }
                        />
                    )}
                    {/* 读取失败时只留错误提示：各节里也读同一份攻略，挂上去会触发重新读取，读取中又把各节卸掉，失败后再挂上，形成每秒几十次的读取循环。 */}
                    {guideQuery.isError ? null : pending ? (
                        <LoadingRows label={t('levelGuide.loading')} count={4} />
                    ) : (
                        <>
                            <GuideSection id={sectionAnchor('overview')} look={sectionLooks.overview} title={titles.overview!}>
                                <Overview summary={summary} section={sections?.overview ?? null} />
                                <GuideLevelCombatReference level={summary.code} />
                            </GuideSection>
                            <GuideSection id={sectionAnchor('map')} look={sectionLooks.map} title={titles.map!}>
                                <GuideMap level={summary.code} strategies={sections?.strategies ?? null} branches={branches} />
                            </GuideSection>
                            {hasRoute && (
                                <GuideSection id={sectionAnchor('route')} look={sectionLooks.route} title={titles.route!}>
                                    <Route
                                        key={summary.code}
                                        level={summary.code}
                                        guide={guide}
                                        model={model}
                                        section={sections?.route ?? null}
                                        layered={summary.objectives.length > 1}
                                        branches={branches}
                                        onBranches={setBranches}
                                    />
                                </GuideSection>
                            )}
                            {hasStrategies && (
                                <GuideSection id={sectionAnchor('strategies')} look={sectionLooks.strategies} title={titles.strategies!}>
                                    <Strategies section={sections?.strategies ?? null} />
                                </GuideSection>
                            )}
                            <GuideSection id={sectionAnchor('search')} look={sectionLooks.search} title={titles.search!}>
                                <Search level={summary.code} layout={layout} model={model} section={sections?.search ?? null} />
                            </GuideSection>
                            {hasResources && (
                                <GuideSection id={sectionAnchor('resources')} look={sectionLooks.resources} title={titles.resources!}>
                                    <Resources section={sections?.resources ?? null} />
                                </GuideSection>
                            )}
                            {hasMechanics && (
                                <GuideSection id={sectionAnchor('mechanics')} look={sectionLooks.mechanics} title={titles.mechanics!}>
                                    <Mechanics section={sections?.mechanics ?? null} />
                                </GuideSection>
                            )}
                            <GuideLevelReferences level={summary.code} />
                        </>
                    )}
                </div>
            </div>
        </article>
    );
}
