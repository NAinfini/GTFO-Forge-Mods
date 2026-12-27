import {useEffect, useState} from 'react';
import {ChevronDown, MapPin, ScrollText, Terminal} from 'lucide-react';
import {useQuery} from '@tanstack/react-query';
import {Link, useRouterState} from '@tanstack/react-router';
import {t} from '../../shared/i18n/i18n.ts';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {FilterChips, IconTile, StatTile} from '../../shared/visual/pieces.tsx';
import {Donut} from '../../shared/visual/donut.tsx';
import {guideAchievementCategories, type GuideAchievement, type GuideLog, type PublicGuideReferences} from '../../forge/level-guide/guide-reference.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {guideContentWidth, GuideHeader, GuideSection, paragraph, textLink, toneInk, toneSoft} from './guide-parts.tsx';
import {achievementLooks, referenceLooks, sectionLooks, useLevelOrder} from './guide-looks.ts';
import {guideReferencesQuery} from '../../shared/level-guide/guide-reference-data.ts';
import {GuideCommand, GuideCommandList} from '../../shared/level-guide/guide-command.tsx';
import {GuideTerminal} from './terminal/guide-terminal.tsx';

// 成就与日志两个查阅篇章，以及每关攻略末尾的「本关成就与日志」。关卡一律按官方 Rundown 顺序列（useLevelOrder）。
// 游戏截图只给机制模块用（合同 §4.3.1），这里不放截图：成就靠类别色与图标区分，日志页配一台可输入的模拟终端练 LOGS / READ。

const matches = (query: string, ...values: string[]) => values.join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
const achievementAnchor = (id: string) => 'achievement-' + id;
const levelChip = 'rounded-key border border-line bg-raised px-1.5 font-mono text-ui-sm text-fg-1';

function ExpeditionLink({level}: {level: string}) {
    return level === 'Tutorial' ? (
        <span>{t('levelGuide.reference.tutorial')}</span>
    ) : (
        <Link to="/level-guides" search={{level}} className={cn(textLink, 'font-mono')}>
            {level}
        </Link>
    );
}

function AchievementLinks({ids, data}: {ids: readonly string[]; data: PublicGuideReferences}) {
    return (
        <span className="flex flex-wrap gap-x-3 gap-y-1 text-ui-sm">
            {ids.map(id => {
                const achievement = data.achievements.find(row => row.id === id);
                return (
                    achievement && (
                        <Link key={id} to="/level-guides" search={{reference: 'achievements'}} hash={achievementAnchor(id)} className={textLink}>
                            {achievement.name}
                        </Link>
                    )
                );
            })}
        </span>
    );
}

/** 圆环里顺时针的段序：标注依次落在右上、右下、左下、左上。 */
const donutOrder = ['hidden', 'challenge', 'collection', 'progression'] as const satisfies readonly (typeof guideAchievementCategories)[number][];

const referenceCommands = (text: string) => [...new Set(text.match(/\b(?:LOGS|LIST)\b|\bREAD [A-Z0-9_-]+(?:\.[A-Z0-9_-]+)?/g) ?? [])].map(text => ({text}));

/** 一项成就：收起时看名称、类别、条件与推荐关卡；展开看全部关卡与步骤。57 项的长清单，所以每项可收起，里面不再套折叠。 */
function AchievementCard({achievement, hasLogs, order}: {achievement: GuideAchievement; hasLogs: boolean; order: (a: string, b: string) => number}) {
    const hash = useRouterState({select: state => state.location.hash});
    const anchor = achievementAnchor(achievement.id);
    useEffect(() => {
        if (hash === anchor) {
            const target = document.getElementById(anchor);
            target?.scrollIntoView({block: 'start'});
            target?.focus({preventScroll: true});
        }
    }, [hash, anchor]);
    const look = achievementLooks[achievement.category],
        Icon = look.icon;
    const expeditions = [...achievement.expeditions].sort(order);
    return (
        <details
            id={anchor}
            open={hash === anchor || undefined}
            tabIndex={-1}
            data-guide-achievement={achievement.id}
            className="group scroll-mt-6 rounded-control border border-line bg-panel outline-none open:border-line-strong"
        >
            <summary className="grid cursor-pointer list-none grid-cols-[36px_minmax(0,1fr)_20px] items-start gap-3 p-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-[600px]:p-3 [&::-webkit-details-marker]:hidden">
                <span aria-hidden="true" className={cn('flex size-9 items-center justify-center rounded-control', toneSoft[look.tone], toneInk[look.tone])}>
                    <Icon className="size-4.5" />
                </span>
                <span className="grid min-w-0 gap-1.5">
                    <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <strong className="text-section font-semibold text-fg-1">{achievement.name}</strong>
                        <span className={cn('text-ui-sm', toneInk[look.tone])}>{t('levelGuide.reference.category.' + achievement.category)}</span>
                    </span>
                    <span className="leading-[1.65] text-fg-2">{pick(achievement.condition)}</span>
                    <span className="flex flex-wrap items-center gap-1.5">
                        {expeditions.slice(0, 6).map(level => (
                            <span key={level} className={levelChip}>
                                {level === 'Tutorial' ? t('levelGuide.reference.tutorial') : level}
                            </span>
                        ))}
                        {expeditions.length > 6 && <span className="text-ui-sm text-fg-3">+{expeditions.length - 6}</span>}
                        {achievement.steps.length > 0 && (
                            <span className="text-ui-sm text-fg-3">{t('levelGuide.reference.stepCount', {count: achievement.steps.length})}</span>
                        )}
                    </span>
                </span>
                <ChevronDown aria-hidden="true" className="mt-1 size-4 text-fg-3 transition-transform duration-(--ui-dur-fast) group-open:rotate-180" />
            </summary>
            <div className="grid gap-4 border-t border-line p-4 pl-[64px] max-[600px]:p-3">
                {expeditions.length > 0 && (
                    <div>
                        <h3 className="m-0 mb-2 text-ui font-semibold">{t('levelGuide.reference.recommendedLevels')}</h3>
                        <p className="m-0 flex flex-wrap gap-x-3 gap-y-1">
                            {expeditions.map(level => (
                                <ExpeditionLink key={level} level={level} />
                            ))}
                        </p>
                    </div>
                )}
                {achievement.steps.length > 0 && (
                    <div>
                        <h3 className="m-0 mb-2 text-ui font-semibold">{t('levelGuide.reference.howTo')}</h3>
                        <ol className="m-0 grid list-decimal gap-2 pl-5 leading-[1.65] marker:text-fg-3">
                            {achievement.steps.map((step, index) => {
                                const text = pick(step);
                                return (
                                    <li key={index}>
                                        {text}
                                        <GuideCommandList commands={referenceCommands(text)} className="mt-2" />
                                    </li>
                                );
                            })}
                        </ol>
                    </div>
                )}
                {hasLogs && (
                    <Link to="/level-guides" search={{reference: 'logs', q: achievement.name}} className={cn(textLink, 'text-ui')}>
                        {t('levelGuide.reference.relatedLogs')}
                    </Link>
                )}
            </div>
        </details>
    );
}

function AchievementIndex({data}: {data: PublicGuideReferences}) {
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState<GuideAchievement['category'] | null>(null);
    const order = useLevelOrder();
    const hash = useRouterState({select: state => state.location.hash});
    useEffect(() => {
        if (hash.startsWith('achievement-')) {
            setQuery('');
            setCategory(null);
        }
    }, [hash]);
    const list = data.achievements.filter(
        row =>
            (!category || row.category === category) &&
            matches(query, row.name, pick(row.condition), row.steps.map(step => pick(step)).join(' '), row.expeditions.join(' '))
    );
    const total = data.achievements.length;
    const countOf = (value: GuideAchievement['category']) => data.achievements.filter(row => row.category === value).length;
    return (
        <>
            <p className={paragraph}>{t('levelGuide.reference.achievementIntro')}</p>
            {/* 四类加起来就是全部成就：一个分段圆环看占比；下面一排同色胶囊按类别筛选。 */}
            <Donut
                className="mb-5"
                label={t('levelGuide.reference.achievementCategories')}
                center={{value: total, caption: t('levelGuide.reference.achievementTotal')}}
                parts={donutOrder.map(value => ({
                    key: value,
                    label: t('levelGuide.reference.category.' + value),
                    description: t('levelGuide.reference.categoryHelp.' + value),
                    tone: achievementLooks[value].tone,
                    count: countOf(value)
                }))}
            />
            <div className="mb-4 grid gap-3 rounded-control border border-line bg-panel p-3">
                <SearchInput
                    value={query}
                    onValueChange={setQuery}
                    label={t('levelGuide.reference.searchAchievements')}
                    clearLabel={t('levelGuide.railSearchClear')}
                    placeholder={t('levelGuide.reference.achievementSearchHint')}
                    count={
                        <span role="status" className="font-mono text-ui-sm text-fg-3 tabular-nums">
                            {t('levelGuide.reference.results', {count: list.length})}
                        </span>
                    }
                />
                <FilterChips
                    label={t('levelGuide.reference.achievementCategories')}
                    value={category}
                    onChange={setCategory}
                    items={guideAchievementCategories.map(value => ({
                        value,
                        label: t('levelGuide.reference.category.' + value),
                        icon: achievementLooks[value].icon,
                        tone: achievementLooks[value].tone,
                        count: countOf(value)
                    }))}
                />
            </div>
            <div className="grid gap-3">
                {list.map(row => (
                    <AchievementCard key={row.id} achievement={row} order={order} hasLogs={data.logs.some(log => log.achievementIds.includes(row.id))} />
                ))}
            </div>
            {!list.length && <p className={paragraph}>{t('levelGuide.reference.noResults')}</p>}
        </>
    );
}

const logPositionLabel = (location: GuideLog['locations'][number]) =>
    [
        location.dimension === 0 ? t('levelGuide.reference.logReality') : t('levelGuide.reference.logDimension', {dimension: location.dimension}),
        t('levelGuide.reference.logLayer.' + location.layer),
        location.zoneNumbers.length ? location.zoneNumbers.map(zone => 'ZONE ' + zone).join(' / ') : ''
    ].join(' · ');

/** 一关的日志：每份一行，文件名、位置、找终端的办法、读取指令与关联成就。 */
function LogRows({logs, level, data, order}: {logs: readonly GuideLog[]; level: string; data: PublicGuideReferences; order: (a: string, b: string) => number}) {
    return (
        <ul className="m-0 grid list-none gap-3 p-0">
            {logs.flatMap(log =>
                log.locations
                    .filter(location => location.expedition === level)
                    .map(location => (
                        <li
                            key={log.id + '-' + location.filename + '-' + location.zoneAddresses.join('-')}
                            className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 border-t border-line pt-3 first:border-0 first:pt-0"
                        >
                            <IconTile icon={ScrollText} tone="guide" size="sm" className="mt-0.5" />
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                    <strong className="font-mono text-ui font-medium">{location.filename}</strong>
                                    <span className="inline-flex items-center gap-1 text-ui-sm text-fg-2">
                                        <MapPin aria-hidden="true" className="size-3.5 text-fg-3" />
                                        {logPositionLabel(location)}
                                    </span>
                                </div>
                                {location.placement.terminalPlacement !== 'unknown' && (
                                    <p className="mb-2 mt-1 text-ui-sm leading-[1.65] text-fg-2">
                                        {t('levelGuide.reference.logPlacement.' + location.placement.terminalPlacement)}
                                    </p>
                                )}
                                <div className="my-2 grid gap-1 text-ui-sm leading-[1.65] text-fg-2">
                                    {location.access.requirements.map((requirement, index) => (
                                        <p key={index} className="m-0">
                                            {pick(requirement.text)}
                                        </p>
                                    ))}
                                    {location.access.note && <p className="m-0">{pick(location.access.note)}</p>}
                                </div>
                                <p className="my-2 inline-flex items-center gap-1.5 text-ui-sm text-fg-2">
                                    <Terminal aria-hidden="true" className="size-3.5 text-fg-3" />
                                    {location.terminalId ?? t('levelGuide.reference.findLogTerminal')}
                                </p>
                                <GuideCommand text={location.readCommand} className="my-2" />
                                {log.locations.length > 1 && (
                                    <p className="my-2 flex flex-wrap gap-x-2 text-ui-sm text-fg-2">
                                        {t('levelGuide.reference.sharedLog')}{' '}
                                        {log.locations
                                            .filter(other => other.expedition !== level)
                                            .map(other => other.expedition)
                                            .sort(order)
                                            .map(other => (
                                                <ExpeditionLink key={other} level={other} />
                                            ))}
                                    </p>
                                )}
                                <AchievementLinks
                                    ids={log.achievementIds.filter(id => data.achievements.find(row => row.id === id)?.category !== 'collection')}
                                    data={data}
                                />
                            </div>
                        </li>
                    ))
            )}
        </ul>
    );
}

function LogInstructions({data}: {data: PublicGuideReferences}) {
    return (
        <div className="mb-5 grid gap-3 leading-[1.65] text-fg-2">
            <p className="m-0">{t('levelGuide.reference.logInstructions')}</p>
            <GuideCommandList commands={referenceCommands(t('levelGuide.reference.logInstructions'))} />
            <AchievementLinks ids={data.achievements.filter(row => row.category === 'collection').map(row => row.id)} data={data} />
        </div>
    );
}

/** 关卡代号的 Rundown 部分（R1、R10……）；没有这个前缀的关卡（教程）用整个代号。 */
const rundownOf = (level: string) => /^R\d+/.exec(level)?.[0] ?? level;

function LogIndex({data}: {data: PublicGuideReferences}) {
    const linkedQuery = useRouterState({
        select: state => {
            const search = state.location.search as Record<string, unknown>;
            return typeof search.q === 'string' ? search.q : '';
        }
    });
    const [query, setQuery] = useState(linkedQuery);
    useEffect(() => setQuery(linkedQuery), [linkedQuery]);
    const order = useLevelOrder();
    const list = data.logs.filter(
        log =>
            log.locations.some(location =>
                matches(query, location.expedition, rundownOf(location.expedition), location.filename, ...location.zoneNumbers.map(String))
            ) || matches(query, ...log.achievementIds.map(id => data.achievements.find(row => row.id === id)?.name ?? ''))
    );
    const surveys = data.logSurveys
        .filter(survey => survey.status !== 'logs-found' && matches(query, survey.expedition))
        .sort((a, b) => order(a.expedition, b.expedition));
    const levels = [...new Set(list.flatMap(log => log.locations.map(location => location.expedition)))].sort(order);
    const countIn = (level: string) => list.filter(log => log.locations.some(location => location.expedition === level)).length;
    const rundowns = [...new Set(levels.map(rundownOf))]
        .map(rundown => ({rundown, levels: levels.filter(level => rundownOf(level) === rundown)}))
        .map(row => ({...row, count: list.filter(log => log.locations.some(location => rundownOf(location.expedition) === row.rundown)).length}));
    const sample = data.logs.flatMap(log => log.locations).find(location => location.dimension === 0 && location.zoneAddresses.length > 0);
    const locations = data.logs.reduce((count, log) => count + log.locations.length, 0);
    return (
        <>
            <div className="mb-6 grid grid-cols-3 gap-2 max-[600px]:grid-cols-1">
                <StatTile compact icon={ScrollText} tone="guide" label={t('levelGuide.reference.logStat.logs')} value={data.logs.length} />
                <StatTile compact icon={MapPin} tone="map" label={t('levelGuide.reference.logStat.locations')} value={locations} />
                <StatTile
                    compact
                    icon={Terminal}
                    tone="neutral"
                    label={t('levelGuide.reference.logStat.levels')}
                    value={new Set(data.logs.flatMap(log => log.locations.map(location => location.expedition))).size}
                />
            </div>
            <LogInstructions data={data} />
            {/* 日志篇章配一台终端：取第一份有区域的日志所在关卡的真实数据，练 LOGS 与 READ。 */}
            {sample && (
                <div className="mb-8 grid gap-3">
                    <GuideTerminal level={sample.expedition} zoneAddress={sample.zoneAddresses[0]} />
                </div>
            )}
            <div className="mb-5">
                <SearchInput
                    value={query}
                    onValueChange={setQuery}
                    label={t('levelGuide.reference.searchLogs')}
                    clearLabel={t('levelGuide.railSearchClear')}
                    placeholder={t('levelGuide.reference.logSearchHint')}
                    count={
                        <span role="status" className="font-mono text-ui-sm text-fg-3 tabular-nums">
                            {t('levelGuide.reference.results', {count: list.length})}
                        </span>
                    }
                />
            </div>
            {/* 按 Rundown 分组：组头写这一组的日志份数；每关一张卡，展开占满一行。 */}
            <div className="grid gap-8">
                {rundowns.map(row => (
                    <section key={row.rundown} aria-labelledby={'log-rundown-' + row.rundown}>
                        <header className="mb-3 flex items-center gap-3 border-b border-line pb-2">
                            <h2 id={'log-rundown-' + row.rundown} className="m-0 font-mono text-heading font-semibold text-fg-1">
                                {row.rundown}
                            </h2>
                            <span className="ml-auto font-mono text-ui-sm text-fg-3 tabular-nums">
                                {t('levelGuide.reference.logCount', {count: row.count})}
                            </span>
                        </header>
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))] gap-2">
                            {row.levels.map(level => {
                                const count = countIn(level),
                                    positions = [
                                        ...new Set(list.flatMap(log => log.locations.filter(location => location.expedition === level).map(logPositionLabel)))
                                    ];
                                return (
                                    <details
                                        key={level}
                                        open={query.trim() ? true : undefined}
                                        className="guide-page-log-level group rounded-control border border-line bg-panel open:col-span-full open:border-line-strong"
                                    >
                                        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-x-3 gap-y-1.5 p-3 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                                            <span className="font-mono text-ui font-semibold text-fg-1">{level}</span>
                                            <span className="inline-flex items-center gap-1.5 text-ui-sm text-fg-2">
                                                {t('levelGuide.reference.logCount', {count})}
                                            </span>
                                            <ChevronDown
                                                aria-hidden="true"
                                                className="size-4 text-fg-3 transition-transform duration-(--ui-dur-fast) group-open:rotate-180"
                                            />
                                            <span className="col-span-3 text-ui-sm leading-[1.6] text-fg-3">{positions.join(' / ')}</span>
                                        </summary>
                                        <div className="border-t border-line p-4 max-[600px]:p-3">
                                            <LogRows logs={list} level={level} data={data} order={order} />
                                            <p className="mb-0 mt-4 text-ui-sm">
                                                <ExpeditionLink level={level} />
                                            </p>
                                        </div>
                                    </details>
                                );
                            })}
                        </div>
                    </section>
                ))}
            </div>
            {!list.length && !surveys.length && <p className={paragraph}>{t('levelGuide.reference.noResults')}</p>}
            {surveys.map(survey => (
                <div key={survey.expedition} className="mt-4 border-t border-line pt-4 text-ui leading-[1.65]">
                    <ExpeditionLink level={survey.expedition} />
                    <p className="mb-0 mt-1 text-fg-2">{survey.status === 'confirmed-none' ? t('levelGuide.reference.logConfirmedNone') : pick(survey.note)}</p>
                </div>
            ))}
        </>
    );
}

/** 每关攻略末尾：本关可安排的成就与本关的故事日志，都直接平铺；四人配装在概览里的弹窗。 */
export function GuideLevelReferences({level}: {level: string}) {
    const query = useQuery(guideReferencesQuery);
    const order = useLevelOrder();
    const data = query.data;
    const logs = data?.logs.filter(log => log.locations.some(location => location.expedition === level)) ?? [];
    const achievements = data?.achievements.filter(row => row.expeditions.includes(level)) ?? [];
    const survey = data?.logSurveys.find(row => row.expedition === level);
    return (
        <GuideSection id="guide-references" look={sectionLooks.references} title={t('levelGuide.reference.levelTitle')}>
            {query.isError ? (
                <InlineNotice tone="danger" title={t('levelGuide.reference.loadFailed')} />
            ) : !data ? (
                <LoadingRows label={t('levelGuide.loading')} />
            ) : (
                <div className="grid gap-6">
                    {achievements.length > 0 && (
                        <div>
                            <h3 className="m-0 mb-3 text-ui font-semibold">{t('levelGuide.reference.levelAchievements')}</h3>
                            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-2 p-0">
                                {achievements.map(row => {
                                    const look = achievementLooks[row.category];
                                    return (
                                        <li
                                            key={row.id}
                                            className="flex min-w-0 items-start gap-2.5 rounded-control border border-line bg-panel p-3 text-ui leading-[1.55]"
                                        >
                                            <IconTile icon={look.icon} tone={look.tone} size="sm" />
                                            <span className="grid min-w-0 gap-0.5">
                                                <Link
                                                    to="/level-guides"
                                                    search={{reference: 'achievements'}}
                                                    hash={achievementAnchor(row.id)}
                                                    className={cn(textLink, 'font-medium')}
                                                >
                                                    {row.name}
                                                </Link>
                                                <span className="text-ui-sm text-fg-2">{pick(row.condition)}</span>
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    )}
                    <div>
                        <h3 className="m-0 mb-3 text-ui font-semibold">
                            {!logs.length && survey?.status !== 'confirmed-none'
                                ? t('levelGuide.reference.levelLogsIncomplete')
                                : t('levelGuide.reference.levelLogs', {count: logs.length})}
                        </h3>
                        {logs.length ? (
                            <>
                                <LogInstructions data={data} />
                                <LogRows logs={logs} level={level} data={data} order={order} />
                            </>
                        ) : (
                            <p className="m-0 text-ui text-fg-2">
                                {survey?.status === 'confirmed-none'
                                    ? t('levelGuide.reference.logConfirmedNone')
                                    : t('levelGuide.reference.logInvestigationIncomplete')}
                            </p>
                        )}
                    </div>
                    <p className="m-0 flex flex-wrap gap-x-4 gap-y-2 text-ui-sm">
                        <Link to="/level-guides" search={{reference: 'achievements'}} className={textLink}>
                            {t('levelGuide.reference.allAchievements')}
                        </Link>
                        <Link to="/level-guides" search={{reference: 'logs'}} className={textLink}>
                            {t('levelGuide.reference.allLogs')}
                        </Link>
                        <Link to="/level-guides" search={{reference: 'combat-loadouts'}} className={textLink}>
                            {t('levelGuide.reference.teamLoadouts')}
                        </Link>
                    </p>
                </div>
            )}
        </GuideSection>
    );
}

function CollectedReference({reference}: {reference: 'achievements' | 'logs'}) {
    const query = useQuery(guideReferencesQuery);
    return query.isError ? (
        <InlineNotice tone="danger" title={t('levelGuide.reference.loadFailed')} />
    ) : !query.data ? (
        <LoadingRows label={t('levelGuide.loading')} />
    ) : reference === 'achievements' ? (
        <AchievementIndex data={query.data} />
    ) : (
        <LogIndex data={query.data} />
    );
}

export function GuideReferenceView({reference}: {reference: 'achievements' | 'logs'}) {
    return (
        <article
            data-guide-reference={reference}
            className={cn(guideContentWidth, 'mx-auto py-9 text-doc wrap-anywhere text-fg-1 max-[1050px]:pt-5 max-[1050px]:pb-8')}
        >
            <GuideHeader look={referenceLooks[reference]} title={t('levelGuide.reference.' + reference + '.title')} />
            <CollectedReference key={reference} reference={reference} />
        </article>
    );
}
