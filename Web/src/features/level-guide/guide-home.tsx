import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {useMemo, useState} from 'react';
import {Link} from '@tanstack/react-router';
import {Blocks, SlidersHorizontal, X} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Toggle} from '../../shared/ui/toggle.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {toneFill, toneInk} from '../../shared/visual/tone.ts';
import type {Look} from '../../shared/visual/kinds.ts';
import type {PublicGuideIndex, PublicLevelSummary} from '../../forge/level-guide/guide-public.ts';
import {guideTiers, layerTone, TierGauge, tierTone, type GuideTier} from './guide-parts.tsx';
import {combatPageLooks, moduleLooks, objectiveTypeIcon, referenceLooks} from './guide-looks.ts';
import {combatPages} from './guide-combat-tabs.ts';

// 攻略首页：一行读数；吸顶的 Rundown 跳转、筛选按钮与已选条件；然后按官方 Rundown 顺序找关卡（宽屏是游戏里 Rundown 那样的五列，窄屏每个等级一行）；
// 最后是机制模块（配本模块的实机截图）和成就、日志、战斗数值查阅篇章。搜索只有左栏一个；筛选只在本页生效，不写进地址，展开与否记在本机。

type OptionalLayer = 'secondary' | 'third';

// Empty 是 DataBlock 里没有配置目标类型、任务由关卡事件驱动的层；首页不把它写成一种目标。
const objectivesOf = (level: PublicLevelSummary) => level.objectives.filter(objective => objective.type !== 'Empty');
function ObjectiveIcon({type, className}: {type: string; className?: string}) {
    const Icon = objectiveTypeIcon(type);
    return <Icon aria-hidden="true" className={cn('shrink-0', className)} />;
}

const zoneCount = (level: PublicLevelSummary) => level.layers.reduce((total, layer) => total + layer.zones.length, 0);
const cardLink = 'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent';

function LevelCard({level}: {level: PublicLevelSummary}) {
    const main = objectivesOf(level).filter(objective => objective.layer === 'main');
    const optional = objectivesOf(level).filter(objective => objective.layer !== 'main');
    return (
        <li className="min-w-0 list-none">
            <Link
                to="/level-guides"
                search={{level: level.code}}
                data-guide-home-level={level.code}
                className={cn(
                    'group/level relative flex h-full min-w-0 flex-col gap-2 overflow-hidden rounded-control border border-line bg-raised p-3 text-fg-1 no-underline',
                    'shadow-[inset_0_1px_0_var(--ui-edge-hair)] transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:bg-hover',
                    cardLink,
                    'before:pointer-events-none before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:bg-accent before:opacity-0 before:transition-opacity before:duration-(--ui-dur-fast) hover:before:opacity-100'
                )}
            >
                <span className="flex items-baseline justify-between gap-2">
                    <strong className="font-mono text-section leading-none font-semibold tracking-[.02em] transition-colors duration-(--ui-dur-fast) group-hover/level:text-accent-ink">
                        {level.code.slice(0, level.rundown.length)}
                        <span className={toneInk[tierTone(level.tier)]}>{level.code.slice(level.rundown.length)}</span>
                    </strong>
                    {level.hasGuide && (
                        <span className="shrink-0 font-mono text-label text-fg-3 tabular-nums">
                            {t('levelGuide.overview.zoneCount', {count: zoneCount(level)})}
                        </span>
                    )}
                </span>
                <span className="truncate text-ui-sm text-fg-2">{level.name}</span>
                {(main.length > 0 || optional.length > 0) && (
                    <span className="mt-auto flex min-w-0 items-center gap-2 border-t border-line pt-2">
                        {main.slice(0, 1).map(objective => (
                            <span key={objective.type} className="flex min-w-0 flex-1 items-center gap-1.5 text-ui-sm text-fg-1">
                                <ObjectiveIcon type={objective.type} className="size-4 text-fg-2" />
                                <span className="truncate">{t('levelGuide.objective.' + objective.type)}</span>
                            </span>
                        ))}
                        {/* 任务层状态灯：主要实心，次要、附加用层色圆点；悬停看是什么目标。 */}
                        <span
                            className="ml-auto flex shrink-0 items-center gap-1"
                            aria-label={[...new Set(objectivesOf(level).map(objective => t('levelGuide.layer.' + objective.layer)))].join(' · ')}
                        >
                            {[...new Set(objectivesOf(level).map(objective => objective.layer))].map(layer => (
                                <span
                                    key={layer}
                                    aria-hidden="true"
                                    title={
                                        t('levelGuide.layer.' + layer) +
                                        ' · ' +
                                        objectivesOf(level)
                                            .filter(objective => objective.layer === layer)
                                            .map(objective => t('levelGuide.objective.' + objective.type))
                                            .join(' / ')
                                    }
                                    className={cn('size-2 rounded-full', layer === 'main' ? 'bg-fg-2' : toneFill[layerTone[layer]!])}
                                />
                            ))}
                        </span>
                    </span>
                )}
            </Link>
        </li>
    );
}

/** 一个 Rundown：大号代号与关卡数，下面按难度等级排开；关卡顺序就是攻略目录（Rundown DataBlock）的顺序。 */
function RundownBand({code, levels}: {code: string; levels: readonly PublicLevelSummary[]}) {
    const present = guideTiers.filter(tier => levels.some(level => level.tier === tier));
    return (
        <section
            aria-labelledby={'guide-rundown-title-' + code}
            id={'guide-rundown-' + code}
            data-guide-home-rundown={code}
            className="@container scroll-mt-16 border-t border-line py-6 first-of-type:border-t-0 [content-visibility:auto] [contain-intrinsic-size:auto_640px]"
        >
            <header className="mb-4 flex items-baseline gap-3">
                <h3 id={'guide-rundown-title-' + code} className="m-0 font-mono text-display leading-none tracking-[-.04em] text-fg-1">
                    <span className="sr-only">Rundown </span>
                    {code}
                </h3>
                <span className="text-ui-sm text-fg-3 tabular-nums">{t('levelGuide.levelCount', {count: levels.length})}</span>
            </header>
            {/* 内容栏够宽（按本栏宽度而不是窗口宽度）时按等级分列，像游戏里的 Rundown；筛得只剩一两个等级时也按三列排，卡片不被拉满整行。
            不够宽时整个 Rundown 的关卡按等级顺序连成一张网格铺满整行（每个等级单独一行会在右边留下大片空白），等级写在卡片上。 */}
            <div
                className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,148px),1fr))] gap-2 @min-[600px]:grid-cols-[repeat(auto-fill,minmax(min(100%,184px),1fr))] @min-[780px]:gap-3 @min-[780px]:[grid-template-columns:repeat(var(--tiers),minmax(0,1fr))]"
                style={{'--tiers': Math.max(3, present.length)} as React.CSSProperties}
            >
                {present.map(tier => (
                    <div
                        key={tier}
                        className="contents @min-[780px]:grid @min-[780px]:min-w-0 @min-[780px]:grid-cols-1 @min-[780px]:content-start @min-[780px]:gap-2"
                    >
                        <div className="hidden @min-[780px]:flex @min-[780px]:flex-row @min-[780px]:items-center @min-[780px]:justify-between @min-[780px]:border-b @min-[780px]:border-line @min-[780px]:pb-2">
                            <span className={cn('font-mono text-section leading-none', toneInk[tierTone(tier)])}>
                                <span className="sr-only">{t('guideHome.tier', {tier})}</span>
                                <span aria-hidden="true">{tier}</span>
                            </span>
                            <TierGauge tier={tier} />
                        </div>
                        <ul className="contents @min-[780px]:m-0 @min-[780px]:grid @min-[780px]:list-none @min-[780px]:grid-cols-1 @min-[780px]:gap-2 @min-[780px]:p-0">
                            {levels
                                .filter(level => level.tier === tier)
                                .map(level => (
                                    <LevelCard key={level.code} level={level} />
                                ))}
                        </ul>
                    </div>
                ))}
            </div>
        </section>
    );
}

function FilterRow({label, children}: {label: string; children: React.ReactNode}) {
    return (
        <div role="group" aria-label={label} className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-x-4 gap-y-2 max-[600px]:grid-cols-1">
            <span aria-hidden="true" className="pt-1.5 text-label text-fg-3">
                {label}
            </span>
            <div className="flex min-w-0 flex-wrap gap-1.5">{children}</div>
        </div>
    );
}

const FILTERS_OPEN = 'forge.guide-home.filters-open';
const readFiltersOpen = () => {
    try {
        return localStorage.getItem(FILTERS_OPEN) === '1';
    } catch {
        return false;
    }
};

const chip = 'h-control-sm max-[600px]:min-h-touch max-[600px]:shrink-0 gap-1.5 px-2 text-ui-sm data-pressed:border-fg-3';

/** 分区标题：图标方块 + 标题 + 右侧补充。 */
function HomeHeading({id, look, title, aside}: {id: string; look: Look; title: string; aside?: React.ReactNode}) {
    return (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id={id} className="m-0 flex items-center gap-3 text-heading text-fg-1">
                <IconTile icon={look.icon} tone={look.tone} />
                {title}
            </h2>
            {aside}
        </div>
    );
}

/** 图文目录行：模块与查阅篇章共用。media 只取本模块自己的图片，没有就不放图。 */
function ShelfCard({
    look,
    title,
    meta,
    media,
    to,
    children
}: {
    look: Look;
    title: string;
    meta?: React.ReactNode;
    media?: string | null;
    to: Record<string, string>;
    children?: React.ReactNode;
}) {
    return (
        <div className="guide-page-shelf group relative grid min-w-0 content-start overflow-hidden">
            {media && (
                <span className="relative block aspect-square overflow-hidden rounded-control bg-stage">
                    <img src={media} alt="" loading="lazy" decoding="async" className="block size-full object-cover" />
                </span>
            )}
            <div className="flex min-w-0 items-start gap-3 p-3.5">
                <IconTile icon={look.icon} tone={look.tone} />
                <div className="grid min-w-0 flex-1 gap-1">
                    <span className="flex items-baseline justify-between gap-2">
                        <Link
                            to="/level-guides"
                            search={to}
                            className={cn(
                                'text-ui font-semibold text-fg-1 no-underline after:absolute after:inset-0 after:rounded-control group-hover:text-accent-ink',
                                'focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent'
                            )}
                        >
                            {title}
                        </Link>
                        {meta}
                    </span>
                    {children}
                </div>
            </div>
        </div>
    );
}

/** query：左栏那一个搜索框的内容（全攻略唯一的搜索），首页用它同时过滤关卡网格。 */
export function GuideHome({index, query, onQuery}: {index: PublicGuideIndex; query: string; onQuery: (value: string) => void}) {
    const language = useLanguage();
    const [tierFilter, setTierFilter] = useState<readonly GuideTier[]>([]);
    const [layerFilter, setLayerFilter] = useState<readonly OptionalLayer[]>([]);
    const [objectiveFilter, setObjectiveFilter] = useState<readonly string[]>([]);
    const [filtersOpen, setFiltersOpen] = useState(readFiltersOpen);
    const all = useMemo(() => index.rundowns.flatMap(rundown => rundown.levels), [index]);
    const objectiveTypes = useMemo(() => {
        const counts = new Map<string, number>();
        for (const level of all)
            for (const type of new Set(objectivesOf(level).map(objective => objective.type))) counts.set(type, (counts.get(type) ?? 0) + 1);
        return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([type]) => type);
    }, [all]);
    // 模块卡的图：本模块第一张已拍好的实机截图（游戏截图只给机制模块用）。
    const moduleImage = (id: string) => (modulePreviews.get().previews as Record<string, string>)[id] ?? null;
    const filteredLevels = useMemo(() => {
        const needle = query.trim().toLocaleLowerCase(),
            objectiveCounts = new Map<string, number>();
        const matchesBase = (level: PublicLevelSummary) =>
            (!needle || [level.code, level.name].join(' ').toLocaleLowerCase().includes(needle)) &&
            (!tierFilter.length || tierFilter.includes(level.tier)) &&
            layerFilter.every(layer => level.objectives.some(objective => objective.layer === layer));
        const base = new Set(all.filter(level => matchesBase(level)));
        for (const level of base)
            for (const type of new Set(objectivesOf(level).map(objective => objective.type))) objectiveCounts.set(type, (objectiveCounts.get(type) ?? 0) + 1);
        const rundowns = index.rundowns
            .map(rundown => ({
                code: rundown.code,
                levels: rundown.levels.filter(
                    level => base.has(level) && (!objectiveFilter.length || level.objectives.some(objective => objectiveFilter.includes(objective.type)))
                )
            }))
            .filter(rundown => rundown.levels.length);
        return {needle, objectiveCounts, rundowns};
    }, [all, index.rundowns, language, layerFilter, objectiveFilter, query, tierFilter]);
    const {needle, objectiveCounts, rundowns} = filteredLevels;
    const shown = rundowns.reduce((total, rundown) => total + rundown.levels.length, 0);
    const reset = () => {
        onQuery('');
        setTierFilter([]);
        setLayerFilter([]);
        setObjectiveFilter([]);
    };
    const toggle = <T,>(list: readonly T[], value: T, pressed: boolean) => (pressed ? [...list, value] : list.filter(item => item !== value));
    const modules = index.modules.filter(module => module.entries > 0);
    const openFilters = (open: boolean) => {
        setFiltersOpen(open);
        try {
            localStorage.setItem(FILTERS_OPEN, open ? '1' : '0');
        } catch {
            /* 本次访问照常 */
        }
    };
    // 已选条件回显成芯片，每个都能单独去掉；搜索词也算一个（它在左栏，这里看得见、去得掉）。
    const chosen = [
        ...(needle ? [{key: 'query', label: '“' + query.trim() + '”', remove: () => onQuery('')}] : []),
        ...tierFilter.map(tier => ({key: 'tier-' + tier, label: t('guideHome.tier', {tier}), remove: () => setTierFilter(toggle(tierFilter, tier, false))})),
        ...layerFilter.map(layer => ({
            key: 'layer-' + layer,
            label: t('levelGuide.layer.' + layer),
            remove: () => setLayerFilter(toggle(layerFilter, layer, false))
        })),
        ...objectiveFilter.map(type => ({
            key: 'objective-' + type,
            label: t('levelGuide.objective.' + type),
            remove: () => setObjectiveFilter(toggle(objectiveFilter, type, false))
        }))
    ];
    const filterCount = tierFilter.length + layerFilter.length + objectiveFilter.length;

    return (
        <article data-guide-home="" className="mx-auto w-full max-w-[1200px] pb-9 text-doc text-fg-1 max-[1050px]:pb-8">
            {/* 页名「关卡攻略」只在站壳顶栏上（全页唯一的 h1）；关数在工具行右端。 */}
            <h2 className="sr-only">{t('levelGuide.homeLevels')}</h2>

            <section className="mb-12 pt-5 max-[1050px]:pt-3" aria-labelledby="guide-home-levels">
                <h3 id="guide-home-levels" className="sr-only">
                    {t('levelGuide.homeLevels')}
                </h3>
                {/* 吸顶工具行：Rundown 跳转、筛选按钮、已选条件。 */}
                <div
                    data-guide-home-toolbar=""
                    className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-b border-line bg-page py-2.5 pr-4 pl-1"
                >
                    <nav aria-label={t('levelGuide.railRundowns')} className="flex flex-wrap gap-1">
                        {index.rundowns.map(rundown => {
                            const present = rundowns.some(entry => entry.code === rundown.code);
                            return (
                                <a
                                    key={rundown.code}
                                    href={'#guide-rundown-' + rundown.code}
                                    data-native-navigation=""
                                    aria-disabled={!present || undefined}
                                    className={cn(
                                        'inline-flex h-control-sm items-center rounded-control border border-line bg-raised px-2 font-mono text-ui-sm font-semibold text-fg-1 no-underline',
                                        'transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent',
                                        !present && 'pointer-events-none opacity-40'
                                    )}
                                >
                                    {rundown.code}
                                </a>
                            );
                        })}
                    </nav>
                    <Button
                        variant={filtersOpen ? 'secondary' : 'ghost'}
                        size="sm"
                        aria-expanded={filtersOpen}
                        aria-controls="guide-home-filters"
                        onClick={() => openFilters(!filtersOpen)}
                    >
                        <SlidersHorizontal aria-hidden="true" />
                        {t('guideHome.filter.button')}
                        {filterCount > 0 && (
                            <span className="ml-0.5 rounded-full bg-accent px-1.5 font-mono text-label leading-5 text-accent-contrast tabular-nums">
                                {filterCount}
                            </span>
                        )}
                    </Button>
                    {chosen.length > 0 && (
                        <ul className="m-0 flex list-none flex-wrap items-center gap-1 p-0" aria-label={t('guideHome.filter.chosen')}>
                            {chosen.map(entry => (
                                <li
                                    key={entry.key}
                                    className="guide-home-chip inline-flex h-control-sm items-center gap-1 rounded-control border border-accent-line bg-accent-soft pl-2 text-ui-sm text-accent-soft-ink"
                                >
                                    {entry.label}
                                    <button
                                        type="button"
                                        aria-label={t('guideHome.filter.remove', {name: entry.label})}
                                        onClick={entry.remove}
                                        className="grid size-6 place-items-center rounded-key border-0 bg-transparent text-accent-soft-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
                                    >
                                        <X aria-hidden="true" className="size-3.5" />
                                    </button>
                                </li>
                            ))}
                            <li>
                                <Button variant="ghost" size="sm" onClick={reset}>
                                    {t('guideHome.filter.reset')}
                                </Button>
                            </li>
                        </ul>
                    )}
                    <span role="status" className="ml-auto text-ui-sm text-fg-3 tabular-nums">
                        {t('guideHome.filter.result', {count: shown})}
                    </span>
                </div>
                {filtersOpen && (
                    <div
                        id="guide-home-filters"
                        role="group"
                        aria-label={t('guideHome.filter.label')}
                        data-guide-home-filters=""
                        className="guide-home-filters mt-3 grid gap-2.5 rounded-control border border-line bg-panel p-3"
                    >
                        <FilterRow label={t('guideHome.filter.tier')}>
                            {guideTiers.map(tier => (
                                <Toggle
                                    key={tier}
                                    size="sm"
                                    data-guide-filter-tier={tier}
                                    className={cn(chip, 'min-w-9 justify-center font-mono')}
                                    aria-label={t('guideHome.tier', {tier})}
                                    pressed={tierFilter.includes(tier)}
                                    onPressedChange={pressed => setTierFilter(toggle(tierFilter, tier, pressed))}
                                >
                                    {tier}
                                    <span className="max-[600px]:hidden">
                                        <TierGauge tier={tier} />
                                    </span>
                                </Toggle>
                            ))}
                        </FilterRow>
                        <FilterRow label={t('guideHome.filter.layers')}>
                            {(['secondary', 'third'] as const).map(layer => (
                                <Toggle
                                    key={layer}
                                    size="sm"
                                    data-guide-filter-layer={layer}
                                    className={chip}
                                    pressed={layerFilter.includes(layer)}
                                    onPressedChange={pressed => setLayerFilter(toggle(layerFilter, layer, pressed))}
                                >
                                    <span aria-hidden="true" className={cn('size-2 rounded-full', toneFill[layerTone[layer]!])} />
                                    {t('levelGuide.layer.' + layer)}
                                </Toggle>
                            ))}
                        </FilterRow>
                        <FilterRow label={t('guideHome.filter.objective')}>
                            {objectiveTypes.map(type => {
                                const count = objectiveCounts.get(type) ?? 0;
                                const pressed = objectiveFilter.includes(type);
                                return (
                                    <Toggle
                                        key={type}
                                        size="sm"
                                        data-guide-filter-objective={type}
                                        className={chip}
                                        disabled={!count && !pressed}
                                        pressed={pressed}
                                        onPressedChange={next => setObjectiveFilter(toggle(objectiveFilter, type, next))}
                                    >
                                        <ObjectiveIcon type={type} className="size-3.5 text-fg-3" />
                                        {t('levelGuide.objective.' + type)}
                                        <span className="font-mono text-label text-fg-3 tabular-nums">{count}</span>
                                    </Toggle>
                                );
                            })}
                        </FilterRow>
                    </div>
                )}
                {rundowns.length ? (
                    rundowns.map(rundown => <RundownBand key={rundown.code} code={rundown.code} levels={rundown.levels} />)
                ) : (
                    <div className="mt-6 flex flex-col items-start gap-3 rounded-control border border-dashed border-line-strong p-5">
                        <p className="m-0 text-ui text-fg-2">{t('guideHome.empty')}</p>
                        <Button variant="secondary" size="sm" onClick={reset}>
                            {t('guideHome.filter.reset')}
                        </Button>
                    </div>
                )}
            </section>

            <section className="mb-12" aria-labelledby="guide-home-modules">
                <HomeHeading id="guide-home-modules" look={{icon: Blocks, tone: 'mechanism'}} title={t('levelGuide.modulesTitle')} />
                <div className="guide-page-shelves">
                    {modules.map(module => (
                        <ShelfCard
                            key={module.id}
                            look={moduleLooks[module.id]}
                            to={{module: module.id}}
                            media={moduleImage(module.id)}
                            title={t('levelGuide.module.' + module.id + '.title')}
                            meta={
                                <span className="shrink-0 font-mono text-ui-sm text-fg-3 tabular-nums">
                                    {t('levelGuide.entryCount', {count: module.entries})}
                                </span>
                            }
                        />
                    ))}
                </div>
            </section>

            <section className="mb-10" aria-labelledby="guide-reference-title">
                <HomeHeading id="guide-reference-title" look={referenceLooks.achievements} title={t('levelGuide.reference.title')} />
                <div className="guide-page-shelves">
                    {(['achievements', 'logs'] as const).map(reference => (
                        <ShelfCard
                            key={reference}
                            look={referenceLooks[reference]}
                            to={{reference}}
                            title={t('levelGuide.reference.' + reference + '.title')}
                        />
                    ))}
                    <ShelfCard look={referenceLooks.combat} to={{reference: combatPages[0].reference}} title={t('levelGuide.reference.combat.title')}>
                        <span className="relative z-[1] mt-1.5 flex flex-wrap gap-1.5">
                            {combatPages.map(page => {
                                const look = combatPageLooks[page.category],
                                    Icon = look.icon;
                                return (
                                    <Link
                                        key={page.reference}
                                        to="/level-guides"
                                        search={{reference: page.reference}}
                                        className="inline-flex items-center gap-1 rounded-key border border-line bg-raised px-1.5 py-0.5 text-ui-sm text-fg-2 no-underline hover:border-line-strong hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-accent"
                                    >
                                        <Icon aria-hidden="true" className={cn('size-3.5', toneInk[look.tone])} />
                                        {t('levelGuide.reference.combatCategory.' + page.category)}
                                    </Link>
                                );
                            })}
                        </span>
                    </ShelfCard>
                </div>
            </section>
        </article>
    );
}

const modulePreviews = defineDataResource('data/catalogs/guide-module-previews.json', value => value as {previews: Record<string, string>});
