import {useEffect, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {Link} from '@tanstack/react-router';
import {Collapsible as CollapsiblePrimitive} from '@base-ui/react/collapsible';
import {ChevronDown, ChevronRight, House, ListTree} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '../../shared/ui/dialog.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Collapsible, CollapsibleContent} from '../../shared/ui/collapsible.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import type {Look} from '../../shared/visual/kinds.ts';
import {toneFill, toneInk, toneSoft, type Tone} from '../../shared/visual/tone.ts';
import type {GuideModule} from '../../forge/level-guide/guide-source.ts';
import type {PublicGuideIndex, PublicLevelSummary} from '../../forge/level-guide/guide-public.ts';
import {guideReferences} from '../../forge/level-guide/guide-reference.ts';
import {combatPages, isCombatPageReference} from './guide-combat-tabs.ts';
import {guideTiers, tierTone} from './guide-parts.tsx';
import {combatPageLooks, moduleLooks, referenceLooks} from './guide-looks.ts';

// 攻略左栏：搜索与首页；按官方 Rundown 顺序列出关卡（当前关卡所在的 Rundown 默认展开）；再平铺 11 个机制模块和查阅篇章。
// 颜色只说明它是什么：模块、篇章、战斗分页的图标方块取 guide-looks.ts；关卡左边的代号徽章按等级 A–E 取难度色阶。
// Rundown 编号本身没有颜色含义，保持中性。宽屏常驻，窄屏收成一条按钮。

const wide = '(min-width: 1051px)';
const subscribeWide = (callback: () => void) => {
    const query = matchMedia(wide);
    query.addEventListener('change', callback);
    return () => query.removeEventListener('change', callback);
};

const collectedReferences = guideReferences.filter(id => id !== 'combat');
export type ReferenceId = (typeof collectedReferences)[number] | (typeof combatPages)[number]['reference'];
export const isReference = (value: unknown): value is ReferenceId =>
    typeof value === 'string' && ((collectedReferences as readonly string[]).includes(value) || isCombatPageReference(value));

/** 一行的图标方块：比 ListRow 默认的 16px 图标位大一号，放 24px 含义色方块。 */
const tileRow = '[&>[data-slot=list-row-icon]]:size-6';
/** 自己写的折叠触发行：与 ListRow 同高同悬停，箭头在行尾。 */
const triggerRow =
    'group/rail-disclosure flex h-row w-full min-w-0 items-center gap-2 rounded-control border-0 bg-transparent pr-2 pl-2 text-left text-ui text-fg-1 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent';
const disclosureChevron =
    'size-3.5 shrink-0 text-fg-3 transition-transform duration-(--ui-dur-fast) ease-standard group-data-panel-open/rail-disclosure:rotate-90';
/** 展开后的子列表：左侧一条细线把它挂在上一行下面。 */
const nestedList = 'ml-[19px] grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px border-l border-line py-0.5 pl-1.5';

function Count({value, label}: {value: number; label?: string}) {
    return (
        <span className="font-mono text-ui-sm text-fg-3 tabular-nums" title={label}>
            {value}
        </span>
    );
}

/** 分组标题：13px / 600 / 主文字色，前面一条 2px 含义色前导条（DESIGN.md「分组与可扫性」）。 */
function SectionTitle({tone, title, count}: {tone: Tone; title: string; count?: ReactNode}) {
    return (
        <h2 className="m-0 flex min-h-7 items-center gap-2 px-2 pt-2 text-ui-sm font-semibold text-fg-1">
            <span aria-hidden="true" className={cn('h-3.5 w-0.5 shrink-0 rounded-full', toneFill[tone])} />
            <span className="min-w-0 flex-1 truncate">{title}</span>
            {count}
        </h2>
    );
}

function TierBadge({entry}: {entry: PublicLevelSummary}) {
    const tone = tierTone(entry.tier);
    return (
        <span
            aria-hidden="true"
            className={cn(
                'inline-flex h-5 w-8 shrink-0 items-center justify-center rounded-key font-mono text-label font-semibold tracking-normal tabular-nums',
                toneSoft[tone],
                toneInk[tone]
            )}
        >
            {entry.code.slice(entry.rundown.length)}
        </span>
    );
}

/** Rundown 行上的关卡构成：每个点是一关，按等级 A–E 分组并取难度色阶，和展开后的代号徽章同色。 */
function TierDots({levels}: {levels: readonly PublicLevelSummary[]}) {
    const groups = guideTiers.map(tier => ({tier, count: levels.filter(entry => entry.tier === tier).length})).filter(group => group.count);
    return (
        <span aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
            {groups.map(group => (
                <span key={group.tier} className="flex shrink-0 gap-0.5">
                    {Array.from({length: group.count}, (_, index) => (
                        <span key={index} className={cn('size-1.5 rounded-full', toneFill[tierTone(group.tier)])} />
                    ))}
                </span>
            ))}
        </span>
    );
}

type RailProps = {
    index: PublicGuideIndex | undefined;
    level: string | null;
    module: GuideModule | null;
    reference: ReferenceId | null;
    onPick: () => void;
    /** 搜索词由页面持有：首页用它同时过滤关卡网格。 */
    query: string;
    onQuery: (value: string) => void;
};
function RailContents({index, level, module, reference, onPick, query, onQuery}: RailProps) {
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    useEffect(() => {
        const current = index?.rundowns.find(rundown => rundown.levels.some(entry => entry.code === level));
        if (current) setExpanded(previous => ({...previous, [current.code]: true}));
    }, [index, level]);
    // 打开左栏时把当前页面那一行滚进视野（R8 的关卡在宽屏首屏之下，窄屏左栏只有 60vh）。
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block: 'nearest'});
    }, [index]);
    const needle = query.trim().toLocaleLowerCase();
    const rundowns = (index?.rundowns ?? [])
        .map(rundown => ({...rundown, levels: rundown.levels.filter(entry => !needle || (entry.code + ' ' + entry.name).toLocaleLowerCase().includes(needle))}))
        .filter(rundown => rundown.levels.length);
    const levelCount = rundowns.reduce((sum, rundown) => sum + rundown.levels.length, 0);
    const modules = (index?.modules ?? []).filter(entry => entry.entries > 0).map(entry => entry.id);
    const link = (search: Record<string, string>) => <Link to="/level-guides" search={search} className="no-underline" onClick={onPick} />;
    const tile = ({icon, tone}: Look) => <IconTile icon={icon} tone={tone} size="sm" />;
    // 单列且列宽可以缩到 0：英文长标题只截断，不把目录栏撑宽、也不把搜索框挤出去。
    return (
        <div ref={root} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
            <SearchInput
                value={query}
                onValueChange={value => {
                    onQuery(value);
                    setExpanded({});
                }}
                label={t('levelGuide.railSearch')}
                clearLabel={t('levelGuide.railSearchClear')}
                placeholder={t('levelGuide.railSearchHint')}
            />
            {!needle && (
                <ListRow
                    className={tileRow}
                    icon={tile({icon: House, tone: 'neutral'})}
                    title={t('levelGuide.homeTitle')}
                    selected={!level && !module && !reference}
                    render={link({})}
                />
            )}
            {/* 目录要等关卡索引：没到之前只放占位，不先画半截再被顶下去。 */}
            {!index ? (
                <LoadingRows label={t('levelGuide.loading')} count={8} />
            ) : (
                <>
                    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px" aria-label={t('levelGuide.railRundowns')}>
                        <SectionTitle
                            tone="map"
                            title={t('levelGuide.railRundowns')}
                            count={<Count value={levelCount} label={t('levelGuide.railLevelCount', {count: levelCount})} />}
                        />
                        {rundowns.map(rundown => {
                            const number = rundown.code.slice(1),
                                current = rundown.levels.some(entry => entry.code === level);
                            return (
                                <Collapsible
                                    key={rundown.code}
                                    open={expanded[rundown.code] ?? (!!needle || current)}
                                    onOpenChange={open => setExpanded(previous => ({...previous, [rundown.code]: open}))}
                                >
                                    <CollapsiblePrimitive.Trigger className={triggerRow}>
                                        <span
                                            aria-hidden="true"
                                            className={cn(
                                                'flex h-6 w-9 shrink-0 items-center justify-center rounded-control border font-mono text-ui-sm font-semibold tabular-nums',
                                                current ? 'border-accent-line bg-accent-soft text-accent-soft-ink' : 'border-line bg-raised text-fg-1'
                                            )}
                                        >
                                            {rundown.code}
                                        </span>
                                        <span className="sr-only">{t('levelGuide.rundown', {rundown: number})}</span>
                                        <TierDots levels={rundown.levels} />
                                        <Count value={rundown.levels.length} label={t('levelGuide.railLevelCount', {count: rundown.levels.length})} />
                                        <ChevronRight aria-hidden="true" className={disclosureChevron} />
                                    </CollapsiblePrimitive.Trigger>
                                    <CollapsibleContent>
                                        <div className={nestedList}>
                                            {rundown.levels.map((entry, position) => (
                                                <ListRow
                                                    key={entry.code}
                                                    selected={level === entry.code}
                                                    className={cn(position > 0 && rundown.levels[position - 1]!.tier !== entry.tier && 'mt-1')}
                                                    title={
                                                        <span className="flex min-w-0 items-center gap-2">
                                                            <TierBadge entry={entry} />
                                                            <span className="sr-only">{entry.code}</span>
                                                            <span className="min-w-0 truncate text-fg-2 group-aria-selected/list-row:text-accent-soft-ink">
                                                                {entry.name}
                                                            </span>
                                                        </span>
                                                    }
                                                    render={link({level: entry.code})}
                                                />
                                            ))}
                                        </div>
                                    </CollapsibleContent>
                                </Collapsible>
                            );
                        })}
                        {needle && !rundowns.length && <p className="m-0 px-2 py-1 text-ui-sm text-fg-3">{t('levelGuide.reference.noResults')}</p>}
                    </section>
                    {/* 模块与查阅篇章都不多，直接平铺；每行的图标方块与首页卡片、页面抬头同色。 */}
                    {!needle && (
                        <>
                            <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px" aria-label={t('levelGuide.modulesTitle')}>
                                <SectionTitle tone="mechanism" title={t('levelGuide.modulesTitle')} count={<Count value={modules.length} />} />
                                {modules.map(id => (
                                    <ListRow
                                        key={id}
                                        className={tileRow}
                                        icon={tile(moduleLooks[id])}
                                        title={t('levelGuide.module.' + id + '.title')}
                                        selected={module === id}
                                        trailing={<Count value={index?.modules.find(entry => entry.id === id)?.entries ?? 0} />}
                                        render={link({module: id})}
                                    />
                                ))}
                            </section>
                            <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-px" aria-label={t('levelGuide.reference.title')}>
                                <SectionTitle tone="guide" title={t('levelGuide.reference.title')} />
                                {collectedReferences.map(id => (
                                    <ListRow
                                        key={id}
                                        className={tileRow}
                                        icon={tile(referenceLooks[id])}
                                        title={t('levelGuide.reference.' + id + '.title')}
                                        selected={reference === id}
                                        render={link({reference: id})}
                                    />
                                ))}
                                {combatPages.map(page => (
                                    <ListRow
                                        key={page.reference}
                                        className={tileRow}
                                        icon={tile(combatPageLooks[page.category])}
                                        title={t('levelGuide.reference.combatCategory.' + page.category)}
                                        selected={reference === page.reference}
                                        render={link({reference: page.reference})}
                                    />
                                ))}
                            </section>
                        </>
                    )}
                </>
            )}
        </div>
    );
}

/** 窄屏按钮上写出当前所在的页面，收起时也知道自己在哪。 */
function currentLabel({index, level, module, reference}: Omit<RailProps, 'onPick'>) {
    if (level) {
        const entry = index?.rundowns.flatMap(rundown => rundown.levels).find(row => row.code === level);
        return entry ? entry.code + ' ' + entry.name : level;
    }
    if (module) return t('levelGuide.module.' + module + '.title');
    if (reference)
        return isCombatPageReference(reference)
            ? t('levelGuide.reference.combatCategory.' + combatPages.find(page => page.reference === reference)!.category)
            : t('levelGuide.reference.' + reference + '.title');
    return t('levelGuide.homeTitle');
}

export function GuideRail(props: Omit<RailProps, 'onPick'>) {
    const twoColumn = useSyncExternalStore(
        subscribeWide,
        () => matchMedia(wide).matches,
        () => true
    );
    const [open, setOpen] = useState(false);
    const toggleButton = useRef<HTMLButtonElement>(null);
    return (
        <nav
            aria-label={t('levelGuide.railLabel')}
            className="flex min-h-0 shrink-0 flex-col max-[1050px]:w-full max-[1050px]:border-b max-[1050px]:border-line max-[1050px]:py-2 min-[1051px]:w-[clamp(248px,19vw,300px)] min-[1051px]:border-r min-[1051px]:border-line min-[1051px]:pt-5"
        >
            {!twoColumn && (
                <button
                    ref={toggleButton}
                    type="button"
                    aria-expanded={open}
                    aria-haspopup="dialog"
                    aria-controls={open ? 'level-guide-rail' : undefined}
                    onClick={() => setOpen(!open)}
                    className="flex min-h-touch w-full min-w-0 items-center gap-2.5 rounded-control border border-line bg-panel px-2.5 text-left text-ui text-fg-1 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                    <IconTile icon={ListTree} tone="guide" size="sm" />
                    <span className="shrink-0 font-semibold">{t('levelGuide.railToggle')}</span>
                    <span className="min-w-0 flex-1 truncate text-ui-sm text-fg-3">{currentLabel(props)}</span>
                    <ChevronDown
                        aria-hidden="true"
                        className={cn('size-4 shrink-0 text-fg-3 transition-transform duration-(--ui-dur-fast) ease-standard', open && 'rotate-180')}
                    />
                </button>
            )}
            {twoColumn ? (
                <ScrollArea id="level-guide-rail" className="min-h-0 flex-1" viewportClassName="pr-4 pb-6">
                    <RailContents {...props} onPick={() => setOpen(false)} />
                </ScrollArea>
            ) : (
                <Dialog open={open} onOpenChange={setOpen}>
                    <DialogContent size="md" finalFocus={toggleButton} id="level-guide-rail" closeLabel={t('common.action.close')}>
                        <DialogHeader>
                            <DialogTitle>{t('levelGuide.railLabel')}</DialogTitle>
                            <DialogDescription>{t('levelGuide.railMobileHint')}</DialogDescription>
                        </DialogHeader>
                        <div data-slot="dialog-body" className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                            <RailContents {...props} onPick={() => setOpen(false)} />
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </nav>
    );
}
