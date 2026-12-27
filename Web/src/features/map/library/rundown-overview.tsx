// Rundown「概况」页：头图（5 张关卡平面拼贴，叠上名字、简介、统计和各层级关卡数），下面两列五张卡——名字与介绍、
// 主菜单位置、安装包信息、层级解锁条件、导出前。主菜单位置和安装包信息在 Rundown 上存一份；团队名、包名、版本在导出「方式」一步填。
import {Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode} from 'react';
import {Check, ChevronRight, Download, FileText, House, ImageUp, ListChecks, Map as MapIcon, Package, Pencil, Plus, TriangleAlert, X} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {Input, Textarea} from '../../../shared/ui/input.tsx';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {IconTile} from '../../../shared/visual/pieces.tsx';
import type {Tone} from '../../../shared/visual/tone.ts';
import {drawPackageIcon} from '../../../shared/render/map-logo.ts';
import type {MapRundown, MapPackageSettings} from '../../../forge/map/map-document.ts';
import type {NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {expeditionSlot, expeditionTiers, groupExpeditionsByTier} from '../../../forge/map/map-rundown.ts';
import {
    applyUnlockPreset,
    chooseLevelUnlock,
    levelsInMenuOrder,
    levelUnlock,
    levelUnlockModes,
    mtfoRecordedLevels,
    setLevelUnlock,
    setTierUnlock,
    tierOverridesLevelLocks,
    tierUnlockFields,
    tierUnlockTiers,
    unlockPreset,
    unlockPresets,
    type LevelUnlock,
    type LevelUnlockWhen
} from '../../../forge/map/rundown-unlock.ts';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {
    editRundownPackage,
    rundownPackageError,
    rundownPackageInfo,
    rundownReadmeDraft,
    rundownStoryFields,
    setRundownDescription,
    setRundownStory,
    setRundownTextLanguage,
    type RundownPackageChange,
    type RundownPackageField
} from '../../../forge/map/rundown-package.ts';
import {nameTextOf, textLanguages, type TextLanguage} from '../../../forge/text-resource.ts';
import {mapAuthoringLanguage} from '../../../forge/map/map-authoring-language.ts';
import {TextResourceField} from '../inspector/text-resource-field.tsx';
import {isRecord, errorMessage} from '../../../forge/json.ts';
import {CellNumber} from '../inspector/map-fields.tsx';
import {MapSelectField as SelectField} from '../inspector/map-select-field.tsx';
import {openRundownProblem, rundownProblemField} from '../review/map-problem-navigation.ts';
import type {MapProblemReader} from '../review/map-native-wave-check.ts';
import type {MapState} from '../state/map-state.ts';
import {CommitField} from './commit-field.tsx';
import {LevelPlan} from './level-plan.tsx';
import {FreeMenuSlotButton, MenuSlotGrid, takenMenuSlots} from './menu-slot-grid.tsx';
import type {LevelStatus} from './expedition-board.tsx';
import {levelProblems, levelStatus} from './level-status.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {enemyRangeText, levelEnemyTotals, sumLevelEnemies, type LevelEnemies} from '../review/map-balance.ts';
import {mainThreadBudget} from '../../../forge/lib/main-thread-budget.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import {useRundownPackageDependencies} from './rundown-package-reader.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);
const tierVar = (tier: string) => `var(--ui-tier-${expeditionTiers.indexOf(tier) + 1})`;

/** 一张卡：标题栏（色块图标、标题、右侧一句提示），下面是内容。 */
function OverviewCard({
    id,
    icon,
    tone,
    title,
    hint,
    action,
    children,
    className
}: {
    id: string;
    icon: typeof MapIcon;
    tone: Tone;
    title: string;
    hint?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    return (
        <section id={id} data-overview-card={id} className={cn('flex min-w-0 flex-col overflow-hidden rounded-overlay border border-line bg-panel', className)}>
            <header className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2.5">
                <IconTile icon={icon} tone={tone} />
                <h3 className="m-0 min-w-0 flex-1 truncate text-section text-fg-1">{title}</h3>
                {hint != null && <span className="shrink-0 text-ui-sm text-fg-3 max-sm:hidden">{hint}</span>}
                {action}
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">{children}</div>
        </section>
    );
}
/** 卡里的一行：左边标签，右边控件；窄卡里标签在上。 */
function Row({label, children, align = 'center'}: {label: string; children: ReactNode; align?: 'center' | 'start'}) {
    return (
        <div
            className={cn(
                'grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-1 max-sm:grid-cols-1',
                align === 'center' ? 'items-center' : 'items-start'
            )}
        >
            <span className={cn('text-ui text-fg-2', align === 'start' && 'pt-1.5')}>{label}</span>
            <div className="min-w-0">{children}</div>
        </div>
    );
}

/** 整份 Rundown 里的文字（简报、通讯、字牌……）：每种语言写了几条。 */
function rundownTextCoverage(rundown: MapRundown): {total: number; languages: Map<TextLanguage, number>} {
    let total = 0;
    const languages = new Map<TextLanguage, number>();
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const child of value) visit(child);
            return;
        }
        if (!isRecord(value)) return;
        if (typeof value.primaryLanguage === 'string' && textLanguages.includes(value.primaryLanguage as TextLanguage) && isRecord(value.texts)) {
            total++;
            for (const language of textLanguages) {
                const text = value.texts[language];
                if (typeof text === 'string' && text.trim()) languages.set(language, (languages.get(language) ?? 0) + 1);
            }
            return;
        }
        for (const child of Object.values(value)) visit(child);
    };
    for (const entry of rundown.expeditions) visit(entry.project);
    return {total, languages};
}

/** 敌人只数读各关的区域平衡账本相加（与地图区卡片同一来源）。每关的账本要建一份原版视图，几关一起算会卡住页面：
 *  作品换了才重算，一关算完让出一次页面线程；没算完、原版数据还没读到或某关读不出来时为 null（写「—」）。 */
function useRundownEnemyTotal(rundown: MapRundown, data: NativeGameData | null) {
    const [result, setResult] = useState<{rundown: MapRundown; data: NativeGameData; total: ReturnType<typeof sumLevelEnemies>} | null>(null);
    useEffect(() => {
        if (!data) return;
        let stopped = false;
        void (async () => {
            const page = mainThreadBudget(),
                levels: LevelEnemies[] = [];
            for (const entry of rundown.expeditions) {
                await page.yield();
                if (stopped) return;
                levels.push(levelEnemyTotals(entry.project, data));
            }
            setResult({rundown, data, total: sumLevelEnemies(levels)});
        })();
        return () => {
            stopped = true;
        };
    }, [rundown, data]);
    return result?.rundown === rundown && result.data === data ? result.total : null;
}

function Hero({
    rundown,
    templates,
    data,
    statuses,
    onFirstLevel,
    onProblem
}: {
    rundown: MapRundown;
    templates: readonly NativeRoomTemplate[];
    data: NativeGameData | null;
    statuses: Map<string, LevelStatus>;
    onFirstLevel: () => void;
    onProblem: (id: string) => void;
}) {
    const groups = groupExpeditionsByTier(rundown),
        levels = groups.flatMap(row => row.entries);
    const enemies = useRundownEnemyTotal(rundown, data);
    const totals = {
        zones: rundown.expeditions.reduce((sum, entry) => sum + entry.project.zones.length, 0),
        rooms: rundown.expeditions.reduce((sum, entry) => sum + entry.project.rooms.length, 0),
        enemies: enemyRangeText(enemies)
    };
    const worst = levels.find(({entry}) => statuses.get(entry.id)?.kind === 'problems');
    const worstStatus = worst ? (statuses.get(worst.entry.id) as Extract<LevelStatus, {kind: 'problems'}>) : undefined;
    const most = Math.max(1, ...groups.map(row => row.entries.length));
    const tiers = groups.length ? groups : [{tier: 'A', entries: []}];
    const chip = 'inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-panel/80 px-3 text-ui text-fg-2 backdrop-blur-sm';
    return (
        <section
            data-overview-hero=""
            className="relative grid min-h-[240px] min-w-0 grid-cols-[minmax(0,1fr)_280px] overflow-hidden rounded-overlay border border-line bg-panel max-lg:grid-cols-1"
        >
            {/* 拼贴：最多 5 关的平面，铺在右半边，从左往右渐显。 */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-[280px] left-[42%] grid grid-cols-5 gap-px opacity-70 max-lg:right-0 max-lg:left-[20%]"
            >
                {levels.slice(0, 5).map(({entry}) => (
                    <LevelPlan key={entry.id} project={entry.project} templates={templates} className="h-full" />
                ))}
                {levels.length === 0 && (
                    <span className="col-span-5 bg-[radial-gradient(circle_at_70%_40%,color-mix(in_oklab,var(--ui-hue-map)_24%,transparent),transparent_60%)]" />
                )}
            </div>
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 right-[280px] bg-[linear-gradient(90deg,var(--ui-bg-panel)_42%,color-mix(in_oklab,var(--ui-bg-panel)_55%,transparent)_70%,color-mix(in_oklab,var(--ui-bg-panel)_80%,transparent))] max-lg:right-0"
            />
            <div className="relative grid min-w-0 content-center gap-3 px-7 py-6 max-sm:px-4">
                <span className="flex items-center gap-1.5 text-eyebrow uppercase text-hue-map">
                    <MapIcon className="size-4" />
                    {tr('rundownOverview.eyebrow')}
                </span>
                <h1 className="m-0 flex min-w-0 items-center gap-2 text-display text-fg-1">
                    <span className="min-w-0 line-clamp-2 break-words" data-overview-name="" title={rundown.name}>
                        {rundown.name}
                    </span>
                    <IconButton
                        size="icon-sm"
                        variant="ghost"
                        label={tr('rundownOverview.editName')}
                        icon={<Pencil />}
                        onClick={() => document.querySelector<HTMLElement>('#rundown-name-field textarea')?.focus()}
                    />
                </h1>
                <p className={cn('m-0 max-w-[60ch] text-doc', rundown.description?.trim() ? 'text-fg-2' : 'text-fg-4')}>
                    {rundown.description?.trim() || tr('rundownOverview.noDescription')}
                </p>
                <div className="flex flex-wrap gap-2" data-overview-stats="">
                    <span className={chip}>
                        <b className="text-fg-1 tabular-nums">{rundown.expeditions.length}</b>
                        {tr('rundownOverview.statLevels')}
                    </span>
                    <span className={chip}>
                        <b className="text-fg-1 tabular-nums">{totals.zones}</b>
                        {tr('rundownOverview.statZones')}
                    </span>
                    <span className={chip}>
                        <b className="text-fg-1 tabular-nums">{totals.rooms}</b>
                        {tr('rundownOverview.statRooms')}
                    </span>
                    <span className={chip}>
                        <b className="text-fg-1 tabular-nums">{totals.enemies}</b>
                        {tr('rundownOverview.statEnemies')}
                    </span>
                    {worst && worstStatus && (
                        <button type="button" onClick={() => onProblem(worst.entry.id)} className={cn(chip, 'border-warn/50 text-warn hover:bg-warn-soft')}>
                            <TriangleAlert className="size-4" />
                            {tr('rundownOverview.statProblem', {code: worst.slot, name: worst.entry.project.name, count: worstStatus.count})}
                        </button>
                    )}
                    {!levels.length && (
                        <Button onClick={onFirstLevel} data-overview-first-level="">
                            <Plus />
                            {tr('rundownOverview.firstLevel')}
                        </Button>
                    )}
                </div>
            </div>
            <div
                className="relative grid content-center gap-2.5 border-l border-line bg-[color-mix(in_oklab,var(--ui-bg-stage)_70%,transparent)] px-6 py-5 backdrop-blur-sm max-lg:border-t max-lg:border-l-0"
                data-overview-tiers=""
            >
                {tiers.map(({tier, entries}) => (
                    <div key={tier} className="grid grid-cols-[1.25rem_minmax(0,1fr)_3rem] items-center gap-3">
                        <span className="text-ui font-bold" style={{color: tierVar(tier)}}>
                            {tier}
                        </span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-raised">
                            <span className="block h-full rounded-full" style={{width: `${(entries.length / most) * 100}%`, background: tierVar(tier)}} />
                        </span>
                        <span className="text-right text-ui-sm tabular-nums text-fg-2">{tr('rundownOverview.tierLevels', {count: entries.length})}</span>
                    </div>
                ))}
            </div>
        </section>
    );
}

function NameCard({state, rundown}: {state: MapState; rundown: MapRundown}) {
    // 要走遍整份 Rundown：只在作品换了时数一遍，不是每次重画都数。
    const coverage = useMemo(() => rundownTextCoverage(rundown), [rundown]);
    const used = textLanguages.filter(language => coverage.languages.has(language));
    return (
        <OverviewCard id="rundown-name-card" icon={FileText} tone="info" title={tr('rundownOverview.nameTitle')}>
            <Row label={tr('rundownOverview.name')} align="start">
                <div id="rundown-name-field" className="min-w-0">
                    <TextResourceField
                        label={tr('rundownName')}
                        value={nameTextOf(rundown, mapAuthoringLanguage())}
                        onChange={value => state.command('rundown.rename', {name: value})}
                    />
                </div>
            </Row>
            <Row label={tr('rundownOverview.description')} align="start">
                <CommitField
                    id="rundown-description-field"
                    label={tr('description')}
                    value={rundown.description ?? ''}
                    multiline
                    maxLength={2000}
                    className="min-h-24"
                    onCommit={value => state.setRundownField(next => setRundownDescription(next, value))}
                />
            </Row>
            <Row label={tr('player.defaultTextLanguage')}>
                <SelectField
                    inline
                    label={tr('player.defaultTextLanguage')}
                    value={rundown.defaultTextLanguage ?? ''}
                    items={[
                        {value: '', label: tr('player.followGameLanguage')},
                        ...textLanguages.map(language => ({value: language, label: tr('player.textLanguage.' + language)}))
                    ]}
                    onValueChange={language => state.setRundownField(next => setRundownTextLanguage(next, language as TextLanguage | ''))}
                />
            </Row>
            <Row label={tr('rundownOverview.textLanguages')} align="start">
                {coverage.total ? (
                    <div className="flex flex-wrap gap-2 pt-0.5" data-text-coverage="">
                        {used.map(language => {
                            const share = (coverage.languages.get(language) ?? 0) / coverage.total,
                                isDefault = language === rundown.defaultTextLanguage;
                            return (
                                <SimpleTooltip
                                    key={language}
                                    label={tr('rundownOverview.coverage', {done: coverage.languages.get(language) ?? 0, total: coverage.total})}
                                >
                                    <span
                                        className={cn(
                                            'inline-flex h-8 items-center gap-2 rounded-full border px-3 text-ui',
                                            isDefault ? 'border-accent-line bg-accent-soft text-accent-soft-ink' : 'border-line-strong text-fg-2'
                                        )}
                                    >
                                        {tr('player.textLanguage.' + language)}
                                        {isDefault && <span className="text-ui-sm">{tr('rundownOverview.defaultMark')}</span>}
                                        <span className="h-1 w-10 overflow-hidden rounded-full bg-raised">
                                            <span className="block h-full rounded-full bg-ok" style={{width: `${Math.round(share * 100)}%`}} />
                                        </span>
                                        <span className="text-ui-sm tabular-nums text-fg-3">{Math.round(share * 100)}%</span>
                                    </span>
                                </SimpleTooltip>
                            );
                        })}
                    </div>
                ) : (
                    <p className="m-0 pt-1.5 text-ui-sm text-fg-3">{tr('rundownOverview.noTexts')}</p>
                )}
            </Row>
        </OverviewCard>
    );
}

/** 关卡怎么解锁：上面一排预设，下面每关一行可单独改；当前是哪种预设由每关的设置和层级门槛推出来。 */
function LevelUnlockSection({state, rundown}: {state: MapState; rundown: MapRundown}) {
    const preset = unlockPreset(rundown),
        ordered = levelsInMenuOrder(rundown);
    const setLevel = (id: string, change: (unlock: LevelUnlock) => LevelUnlock) => state.setRundownField(next => void setLevelUnlock(next, id, change));
    const choose = (id: string, when: LevelUnlockWhen) => state.setRundownField(next => void chooseLevelUnlock(next, id, when));
    return (
        <div className="flex min-w-0 flex-col gap-2" data-level-unlock={preset}>
            <div className="flex items-center gap-2">
                <span className="text-ui text-fg-2">{tr('rundownOverview.levelUnlock.label')}</span>
                <FieldHelp
                    text={
                        rundown.packageSettings?.menuMode === 'mtfo' && mtfoRecordedLevels(rundown).size
                            ? t('mapExport.mtfoProgress')
                            : tr('rundownOverview.levelUnlock.help')
                    }
                />
            </div>
            <ToggleGroup
                size="sm"
                className="flex w-full flex-wrap"
                aria-label={tr('rundownOverview.levelUnlock.label')}
                value={preset === 'custom' ? [] : [preset]}
                disabled={!ordered.length}
                onValueChange={next => {
                    const chosen = unlockPresets.find(value => value === next[0]);
                    if (chosen) state.setRundownField(draft => applyUnlockPreset(draft, chosen));
                }}
            >
                {unlockPresets.map(value => (
                    <ToggleGroupItem key={value} value={value} data-unlock-preset={value}>
                        {tr('rundownOverview.levelUnlock.preset.' + value)}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
            <p className="m-0 text-ui-sm text-fg-3" data-unlock-about="">
                {preset === 'custom' && <strong className="font-medium text-fg-2">{tr('rundownOverview.levelUnlock.preset.custom')}：</strong>}
                {tr('rundownOverview.levelUnlock.about.' + preset)}
            </p>
            {tierOverridesLevelLocks(rundown) && (
                <p className="m-0 flex gap-1.5 text-ui-sm text-warn" data-unlock-tier-override="">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                    {tr('rundownOverview.levelUnlock.tierOverride')}
                </p>
            )}
            {ordered.length ? (
                <div className="flex min-w-0 flex-col divide-y divide-line">
                    {ordered.map(entry => {
                        const unlock = levelUnlock(entry),
                            code = expeditionSlot(rundown, entry.id),
                            missing = unlock.when === 'after' && !ordered.some(level => level.id === unlock.after);
                        return (
                            <div key={entry.id} className="flex min-w-0 flex-col gap-1.5 py-2" data-level-unlock-row={entry.id}>
                                <div className="flex min-w-0 items-center gap-2">
                                    <span className="w-7 shrink-0 text-ui font-bold" style={{color: tierVar(code.charAt(0))}}>
                                        {code}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-ui text-fg-1" title={entry.project.name}>
                                        {entry.project.name}
                                    </span>
                                    <label className={cn('flex shrink-0 items-center gap-1.5 text-ui-sm text-fg-2', unlock.when === 'open' && 'opacity-50')}>
                                        <Switch
                                            size="sm"
                                            checked={!!unlock.hidden}
                                            disabled={unlock.when === 'open'}
                                            onCheckedChange={hidden =>
                                                setLevel(entry.id, current => {
                                                    const {hidden: _drop, ...rest} = current;
                                                    return hidden ? {...rest, hidden: true} : rest;
                                                })
                                            }
                                        />
                                        {tr('rundownOverview.levelUnlock.hidden')}
                                    </label>
                                </div>
                                <div className="grid min-w-0 grid-cols-2 gap-2 pl-9 max-sm:grid-cols-1 max-sm:pl-0">
                                    <SelectField
                                        inline
                                        label={code + ' ' + tr('rundownOverview.levelUnlock.label')}
                                        value={unlock.when}
                                        items={levelUnlockModes.map(when => ({value: when, label: tr('rundownOverview.levelUnlock.when.' + when)}))}
                                        onValueChange={when => choose(entry.id, when as LevelUnlockWhen)}
                                    />
                                    {unlock.when === 'after' ? (
                                        <SelectField
                                            inline
                                            label={code + ' ' + tr('rundownOverview.levelUnlock.after')}
                                            value={missing ? '' : (unlock.after ?? '')}
                                            items={[
                                                ...(missing ? [{value: '', label: tr('rundownOverview.levelUnlock.afterMissing')}] : []),
                                                ...ordered
                                                    .filter(level => level.id !== entry.id)
                                                    .map(level => ({value: level.id, label: expeditionSlot(rundown, level.id) + ' ' + level.project.name}))
                                            ]}
                                            onValueChange={after => after && setLevel(entry.id, current => ({...current, after}))}
                                        />
                                    ) : null}
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <p className="m-0 text-ui-sm text-fg-3">{tr('rundownOverview.levelUnlock.noLevels')}</p>
            )}
        </div>
    );
}

/** 层级解锁与故事板：玩家要先通关多少区块才能到 B–E 层，以及选关界面上的故事板文字。 */
const unlockTiers = tierUnlockTiers,
    unlockFields = tierUnlockFields;
function UnlockCard({state, rundown}: {state: MapState; rundown: MapRundown}) {
    const story = rundown.story ?? {};
    const setUnlock = (tier: (typeof unlockTiers)[number], field: (typeof unlockFields)[number], count: number) =>
        state.setRundownField(next => setTierUnlock(next, tier, field, count));
    const setStory = (field: (typeof rundownStoryFields)[number], value: string) => state.setRundownField(next => setRundownStory(next, field, value));
    return (
        <OverviewCard
            id="rundown-unlock"
            icon={ListChecks}
            tone="warn"
            title={tr('rundownOverview.unlockTitle')}
            hint={<FieldHelp text={tr('rundownOverview.unlockHelp')} />}
        >
            <LevelUnlockSection state={state} rundown={rundown} />
            <div className="grid min-w-0 grid-cols-[3rem_repeat(3,minmax(0,1fr))] items-center gap-x-2 gap-y-1" data-rundown-unlock="">
                <span />
                {unlockFields.map(field => (
                    <span key={field} className="truncate text-ui-sm text-fg-3">
                        {tr('rundownOverview.unlock.' + field)}
                    </span>
                ))}
                {unlockTiers.map(tier => (
                    <Fragment key={tier}>
                        <span className="text-ui font-bold" style={{color: tierVar(tier)}}>
                            {tier}
                        </span>
                        {unlockFields.map(field => (
                            <CellNumber
                                key={field}
                                label={tier + ' ' + tr('rundownOverview.unlock.' + field)}
                                value={rundown.tierUnlock?.[tier]?.[field] ?? 0}
                                min={0}
                                integer
                                className="h-field"
                                onCommit={count => setUnlock(tier, field, count)}
                            />
                        ))}
                    </Fragment>
                ))}
            </div>
            {(['surfaceDescription', 'textLog', 'externalTitle'] as const).map(field => (
                <Row key={field} label={tr('rundownOverview.story.' + field)} align="start">
                    <CommitField
                        id={'rundown-story-' + field}
                        label={tr('rundownOverview.story.' + field)}
                        value={story[field] ?? ''}
                        multiline
                        maxLength={4000}
                        className="min-h-16"
                        onCommit={value => setStory(field, value)}
                    />
                </Row>
            ))}
        </OverviewCard>
    );
}
/** 原版主菜单的 8 个位置：点一格，这份作品就替换那一格的原版 Rundown。没选时整张卡呈提示态（导出步骤也会拦下）。
 *  标题行的开关切到「只显示这一份」：主菜单只出现这份 Rundown 并直接进入；关掉后回到选位置，所选位置保留。 */
function MenuSlotCard({state, menuMode, menuSlot}: {state: MapState; menuMode: NonNullable<MapPackageSettings['menuMode']>; menuSlot: number | undefined}) {
    const missing = menuMode === 'slot' && !menuSlot;
    const hint = (
        <span data-menu-slot-hint={menuMode !== 'slot' ? menuMode : menuSlot ? 'chosen' : 'missing'}>
            <FieldHelp
                text={menuMode === 'mtfo' ? t('mapExport.mtfoHelp') : menuMode === 'single' ? t('mapExport.menuSingleHelp') : t('mapExport.menuSlotHelp')}
            />
        </span>
    );
    return (
        <OverviewCard
            id="rundown-menu-slot"
            icon={House}
            tone="weapon"
            title={tr('rundownOverview.menuSlotTitle')}
            hint={hint}
            className={cn(missing && 'border-warn')}
        >
            <SelectField
                inline
                label={tr('rundownOverview.menuSlotTitle')}
                value={menuMode}
                items={[
                    {value: 'slot', label: t('mapExport.mtfoSlot')},
                    {value: 'single', label: tr('rundownOverview.menuSingle')},
                    {value: 'mtfo', label: t('mapExport.mtfoMenu')}
                ]}
                onValueChange={mode => state.setRundownField(next => editRundownPackage(next, {menuMode: mode as typeof menuMode}))}
            />
            {missing && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="m-0 flex items-center gap-1 text-ui-sm font-medium text-warn">
                        <TriangleAlert className="size-4" aria-hidden="true" />
                        {tr('rundownOverview.menuSlotNone')}
                    </p>
                    <FreeMenuSlotButton state={state} />
                </div>
            )}
            {menuMode !== 'slot' ? (
                <p className="m-0 text-ui text-fg-2">{menuMode === 'mtfo' ? t('mapExport.mtfoHelp') : tr('rundownOverview.menuSingleBody')}</p>
            ) : (
                <MenuSlotGrid
                    value={menuSlot}
                    taken={takenMenuSlots(state)}
                    onChoose={slot => state.setRundownField(next => editRundownPackage(next, {menuSlot: slot}))}
                />
            )}
        </OverviewCard>
    );
}

/** 选一张图做封面：缩放进 256×256 的 PNG。 */
async function coverFromFile(file: File): Promise<string> {
    if (file.size > 10 * 1024 * 1024) throw Error(t('mapPackageUi.imageMustBeAtMost10Mb'));
    const bitmap = await createImageBitmap(file),
        surface = document.createElement('canvas');
    surface.width = surface.height = 256;
    const context = surface.getContext('2d');
    if (!context) throw Error(t('mapExport.iconFailed'));
    const scale = Math.max(256 / bitmap.width, 256 / bitmap.height),
        width = bitmap.width * scale,
        height = bitmap.height * scale;
    context.drawImage(bitmap, (256 - width) / 2, (256 - height) / 2, width, height);
    bitmap.close();
    return surface.toDataURL('image/png');
}

/** 一格文字：打字只改草稿，回车或失焦写入；不合格时不写，下面说哪里不对。 */
export function PackageInput({
    id,
    field,
    value,
    placeholder,
    disabled,
    label,
    mono,
    end,
    rundown,
    onCommit
}: {
    id: string;
    field: RundownPackageField;
    value: string;
    placeholder?: string;
    disabled?: boolean;
    label: string;
    mono?: boolean;
    end?: ReactNode;
    rundown?: MapRundown;
    onCommit: (value: string) => void;
}) {
    const [draft, setDraft] = useState(value),
        [error, setError] = useState<string | null>(null);
    useEffect(() => {
        setDraft(value);
        setError(null);
    }, [value]);
    const commit = () => {
        const next = draft.trim();
        if (next === value) {
            setError(null);
            return;
        }
        const problem = rundownPackageError(field, next, rundown);
        setError(problem);
        if (!problem) onCommit(next);
    };
    return (
        <div className="grid gap-1">
            <div className="relative">
                <Input
                    id={id}
                    aria-label={label}
                    aria-invalid={!!error || undefined}
                    value={draft}
                    placeholder={placeholder}
                    disabled={disabled}
                    autoComplete="off"
                    className={cn(mono && 'font-mono', end != null && 'pr-16')}
                    onChange={event => setDraft(event.target.value)}
                    onBlur={commit}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            commit();
                        }
                        if (event.key === 'Escape') {
                            setDraft(value);
                            setError(null);
                        }
                    }}
                />
                {end != null && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ui-sm text-fg-4">{end}</span>}
            </div>
            {error && (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {tr('rundownPackage.invalid.' + error)}
                </p>
            )}
        </div>
    );
}

function PackageCard({state, rundown}: {state: MapState; rundown: MapRundown}) {
    const info = rundownPackageInfo(rundown);
    const canvas = useRef<HTMLCanvasElement>(null),
        file = useRef<HTMLInputElement>(null);
    const [failure, setFailure] = useState(''),
        [readme, setReadme] = useState<string | null>(null),
        [pin, setPin] = useState(''),
        [pinError, setPinError] = useState(false);
    // 列依赖要按导出把整份 Rundown 准备一遍（大作品几十秒）：依赖这一栏滚进视野才开始读，不挡打开作品。
    const dependencyList = useRef<HTMLUListElement>(null),
        [dependenciesShown, setDependenciesShown] = useState(false);
    useEffect(() => {
        const list = dependencyList.current;
        if (dependenciesShown || !list) return;
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) setDependenciesShown(true);
        });
        observer.observe(list);
        return () => observer.disconnect();
    }, [dependenciesShown]);
    const dependencies = useRundownPackageDependencies(state, rundown, dependenciesShown);
    useEffect(() => {
        if (canvas.current && !info.icon) drawPackageIcon(canvas.current, rundown.name, 'rundown');
    }, [rundown.name, info.icon]);
    const change = (update: RundownPackageChange) => {
        state.setRundownField(next => editRundownPackage(next, update));
    };
    const choose = async (event: ChangeEvent<HTMLInputElement>) => {
        const picked = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!picked) return;
        try {
            change({icon: await coverFromFile(picked)});
            setFailure('');
        } catch (error) {
            setFailure(errorMessage(error));
        }
    };
    const addPin = () => {
        const value = pin.trim();
        if (!value) return;
        if (rundownPackageError('extraDependencies', [value])) {
            setPinError(true);
            return;
        }
        change({extraDependencies: [...new Set([...info.extraDependencies, value])]});
        setPin('');
        setPinError(false);
    };
    return (
        <OverviewCard id="rundown-package" icon={Package} tone="behavior" title={tr('rundownPackage.title')}>
            <div className="grid min-w-0 grid-cols-[148px_minmax(0,1fr)] gap-4 max-sm:grid-cols-1">
                {/* 默认封面上画着作品名：换封面的按钮放在封面下面，不压在图上。 */}
                <div className="grid w-[148px] content-start gap-1.5">
                    <div
                        className="size-[148px] overflow-hidden rounded-control border border-line bg-stage"
                        data-package-cover={info.icon ? 'custom' : 'default'}
                    >
                        {info.icon ? (
                            <img src={info.icon} alt={t('mapPackageUi.packageIconPreview')} className="size-full object-cover" />
                        ) : (
                            <canvas ref={canvas} width={256} height={256} className="size-full" aria-label={t('mapPackageUi.packageIconPreview')} />
                        )}
                    </div>
                    <span className="flex min-w-0 items-center gap-2">
                        <Button size="xs" variant="link" className="px-0" onClick={() => file.current?.click()}>
                            <ImageUp />
                            {tr('rundownPackage.changeCover')}
                        </Button>
                        {info.icon && (
                            <Button size="xs" variant="link" className="ml-auto px-0 text-fg-3" onClick={() => change({icon: null})}>
                                {tr('rundownPackage.defaultCover')}
                            </Button>
                        )}
                    </span>
                    <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => void choose(event)} />
                </div>
                <div className="grid min-w-0 content-start gap-2.5">
                    <Row label={tr('rundownPackage.website')}>
                        <PackageInput
                            id="rundown-package-website"
                            field="websiteUrl"
                            label={tr('rundownPackage.website')}
                            value={info.websiteUrl}
                            placeholder={tr('rundownPackage.optional')}
                            onCommit={websiteUrl => change({websiteUrl})}
                        />
                    </Row>
                </div>
            </div>
            {failure && (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {failure}
                </p>
            )}
            <Row label={tr('rundownPackage.readme')}>
                <div
                    className="flex min-h-control flex-wrap items-center gap-x-2 gap-y-1 rounded-control border border-dashed border-line-strong px-3 py-1.5 text-ui-sm text-fg-2"
                    data-package-readme={info.readme === null ? 'auto' : 'custom'}
                >
                    <span className="min-w-0 flex-1">
                        {info.readme === null ? tr('rundownPackage.readmeAuto') : tr('rundownPackage.readmeCustom', {count: info.readme.length})}
                    </span>
                    <Button size="xs" variant="link" onClick={() => setReadme(info.readme ?? rundownReadmeDraft(rundown, tr('rundownPackage.readmeLevels')))}>
                        {tr(info.readme === null ? 'rundownPackage.readmeRewrite' : 'rundownPackage.readmeEdit')}
                    </Button>
                    {info.readme !== null && (
                        <Button size="xs" variant="link" onClick={() => change({readme: null})}>
                            {tr('rundownPackage.readmeReset')}
                        </Button>
                    )}
                </div>
            </Row>
            <Row label={tr('rundownPackage.dependencies')} align="start">
                <ul ref={dependencyList} className="m-0 grid list-none gap-1 p-0 pt-1 text-ui-sm" data-package-dependencies="">
                    {dependencies?.rundown !== rundown && (
                        <li className="text-fg-3" role="status">
                            {tr('rundownPackage.dependenciesReading')}
                        </li>
                    )}
                    {dependencies?.rundown === rundown && dependencies.error && (
                        <li role="alert" className="text-danger-ink">
                            {t('workshop.pack.dependenciesFailed', {reason: dependencies.error})}
                        </li>
                    )}
                    {dependencies?.rundown === rundown && !dependencies.error && !dependencies.values.length && (
                        <li className="text-fg-3">{tr('rundownPackage.dependenciesNone')}</li>
                    )}
                    {dependencies?.rundown === rundown &&
                        dependencies.values.map(value => (
                            <li key={value} className="flex min-w-0 items-center gap-2 text-fg-2">
                                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-ok" />
                                <span className="min-w-0 truncate font-mono">{value}</span>
                                <span className="shrink-0 text-fg-4">{tr('rundownPackage.dependencyAuto')}</span>
                            </li>
                        ))}
                    {info.extraDependencies.map(value => (
                        <li key={value} className="flex min-w-0 items-center gap-2 text-fg-2">
                            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-fg-4" />
                            <span className="min-w-0 truncate font-mono">{value}</span>
                            <IconButton
                                size="icon-xs"
                                variant="ghost"
                                label={tr('rundownPackage.removeDependency', {name: value})}
                                icon={<X />}
                                onClick={() => change({extraDependencies: info.extraDependencies.filter(row => row !== value)})}
                            />
                        </li>
                    ))}
                    <li className="flex min-w-0 items-center gap-2 pt-1">
                        <Input
                            value={pin}
                            aria-label={tr('rundownPackage.addDependency')}
                            aria-invalid={pinError || undefined}
                            placeholder={tr('rundownPackage.addDependencyPlaceholder')}
                            className="h-control-sm max-w-72 font-mono text-ui-sm"
                            onChange={event => {
                                setPin(event.target.value);
                                setPinError(false);
                            }}
                            onKeyDown={event => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    addPin();
                                }
                            }}
                        />
                        <Button size="sm" variant="secondary" disabled={!pin.trim()} onClick={addPin}>
                            <Plus />
                            {tr('rundownPackage.add')}
                        </Button>
                    </li>
                    {pinError && (
                        <li role="alert" className="text-danger-ink">
                            {tr('rundownPackage.invalid.extraDependencies')}
                        </li>
                    )}
                </ul>
            </Row>
            <DialogShell
                open={readme !== null}
                onOpenChange={open => {
                    if (!open) setReadme(null);
                }}
                size="lg"
                title={tr('rundownPackage.readmeTitle')}
                primary={{
                    label: t('common.action.save'),
                    onClick: () => {
                        change({readme: readme ?? ''});
                        setReadme(null);
                    }
                }}
            >
                <Textarea
                    value={readme ?? ''}
                    rows={16}
                    aria-label={tr('rundownPackage.readmeTitle')}
                    className="font-mono text-ui-sm"
                    onChange={event => setReadme(event.target.value)}
                />
            </DialogShell>
        </OverviewCard>
    );
}

interface ReadinessRow {
    id: string;
    tier?: string;
    tone: 'ok' | 'warn' | 'danger' | 'neutral';
    text: string;
    action: string;
    run: () => void;
}
function ExportCard({rows, onBackup}: {rows: readonly ReadinessRow[]; onBackup: () => void}) {
    const tone = {ok: 'text-ok-ink', warn: 'text-warn', danger: 'text-danger-ink', neutral: 'text-fg-3'} as const;
    return (
        <OverviewCard id="rundown-export-check" icon={ListChecks} tone="ok" title={tr('rundownOverview.exportTitle')}>
            <ul className="m-0 grid list-none gap-2 p-0" data-export-readiness="">
                {rows.map(row => (
                    <li key={row.id}>
                        <button
                            type="button"
                            onClick={row.run}
                            data-readiness={row.id}
                            className="flex min-h-12 w-full min-w-0 items-center gap-3 rounded-control border border-line bg-stage/60 px-3 py-2 text-left transition-colors hover:border-line-strong hover:bg-hover"
                        >
                            {row.tier ? (
                                <span
                                    className="grid size-6 shrink-0 place-items-center rounded-key text-ui-sm font-bold text-[var(--ui-bg-page)]"
                                    style={{background: tierVar(row.tier)}}
                                >
                                    {row.tier}
                                </span>
                            ) : (
                                <span className={cn('grid size-6 shrink-0 place-items-center', tone[row.tone])}>
                                    {row.tone === 'ok' ? <Check className="size-4" /> : <TriangleAlert className="size-4" />}
                                </span>
                            )}
                            <span className="min-w-0 flex-1 truncate text-ui text-fg-1">{row.text}</span>
                            <span className={cn('flex shrink-0 items-center gap-0.5 text-ui-sm', row.tone === 'ok' ? 'text-ok-ink' : 'text-accent-ink')}>
                                {row.action}
                                {row.tone !== 'ok' && <ChevronRight className="size-3.5" />}
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
            {/* 整份 Rundown 的备份：连同用到的本机房间和本机装备作品，换一个浏览器也能原样恢复。 */}
            <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3">
                <Button id="rundown-backup" size="sm" variant="secondary" onClick={onBackup}>
                    <Download />
                    {tr('backupRundownJson')}
                </Button>
            </div>
        </OverviewCard>
    );
}

/** 右栏「没选中东西」时的作品概览：各层级有哪几关、每关的状态（点开就进那一关），以及发布前还差什么。 */
export function RundownSummary({state, rundown, problems}: {state: MapState; rundown: MapRundown; problems: MapProblemReader}) {
    const groups = groupExpeditionsByTier(rundown),
        info = rundownPackageInfo(rundown);
    const dot: Record<LevelStatus['kind'], string> = {ready: 'bg-ok', problems: 'bg-danger', fresh: 'bg-warn', checking: 'bg-fg-4'};
    const missing = [info.menuMissing && tr('rundownOverview.needMenuSlot')].filter((text): text is string => !!text);
    return (
        <div className="grid min-w-0 gap-4 p-4" data-rundown-summary="">
            <div className="grid gap-1">
                <span className="text-eyebrow uppercase text-hue-map">{tr('rundownOverview.eyebrow')}</span>
                <h2 className="m-0 truncate text-section text-fg-1">{rundown.name}</h2>
                <span className="text-ui-sm text-fg-2">{tr('rundownOverview.tierLevels', {count: rundown.expeditions.length})}</span>
            </div>
            {groups.map(({tier, entries}) => (
                <section key={tier} className="grid gap-1 border-t border-line pt-3">
                    <h3 className="m-0 text-ui-sm font-bold" style={{color: tierVar(tier)}}>
                        {tier}
                    </h3>
                    {entries.map(({entry, slot}) => {
                        const status = levelStatus(entry, problems(rundown, entry.id));
                        return (
                            <button
                                key={entry.id}
                                type="button"
                                onClick={() => state.openExpedition(entry.id)}
                                className="flex min-h-row min-w-0 items-center gap-2 rounded-control px-2 text-left text-ui text-fg-1 hover:bg-hover"
                            >
                                <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', dot[status.kind])} />
                                <span className="w-8 shrink-0 font-mono text-ui-sm text-fg-2">{slot}</span>
                                <span className="min-w-0 flex-1 truncate">{entry.project.name}</span>
                                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-3" />
                            </button>
                        );
                    })}
                </section>
            ))}
            {missing.length ? (
                <section className="grid gap-1 border-t border-line pt-3">
                    {missing.map(text => (
                        <p key={text} className="m-0 flex items-start gap-2 text-ui-sm text-warn">
                            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                            {text}
                        </p>
                    ))}
                    <div className="flex flex-wrap gap-2">
                        <FreeMenuSlotButton state={state} />
                        <Button size="sm" variant="secondary" onClick={() => state.openRundownPage('general')}>
                            {tr('rundownOverview.goFill')}
                        </Button>
                    </div>
                </section>
            ) : null}
        </div>
    );
}

export function RundownOverview({
    state,
    rundown,
    problems,
    onAddFirstLevel
}: {
    state: MapState;
    rundown: MapRundown;
    problems: MapProblemReader;
    onAddFirstLevel: () => void;
}) {
    const groups = groupExpeditionsByTier(rundown),
        levels = groups.flatMap(row => row.entries);
    const {data} = useMapSpawnData(state);
    const statuses = new Map(levels.map(({entry}) => [entry.id, levelStatus(entry, problems(rundown, entry.id))]));
    const info = rundownPackageInfo(rundown);
    const openFirstProblem = (id: string) => {
        const first = levelProblems(problems(rundown, id)).find(row => row.field);
        if (!(first?.field && openRundownProblem(state, rundown, rundownProblemField(id, first.field).field))) state.openExpedition(id);
    };
    const focus = (id: string) => {
        const target = document.getElementById(id);
        target?.scrollIntoView({block: 'center', behavior: 'smooth'});
        (target?.querySelector('input,button') as HTMLElement | null)?.focus({preventScroll: true});
    };
    const rows: ReadinessRow[] = [];
    if (info.menuMissing)
        rows.push({
            id: 'menu-slot',
            tone: 'warn',
            text: tr('rundownOverview.needMenuSlot'),
            action: tr('rundownOverview.goChoose'),
            run: () => focus('rundown-menu-slot')
        });
    const ready = levels.filter(({entry}) => statuses.get(entry.id)?.kind === 'ready');
    if (ready.length)
        rows.push({
            id: 'ready',
            tone: 'ok',
            text: tr('rundownOverview.readyLevels', {codes: ready.map(row => row.slot).join('、')}),
            action: tr('rundownOverview.ready'),
            run: () => state.openRundownPage('levels')
        });
    for (const {entry, slot} of levels) {
        const status = statuses.get(entry.id)!,
            tier = slot.slice(0, 1),
            name = slot + ' ' + entry.project.name;
        if (status.kind === 'problems')
            rows.push({
                id: 'level:' + entry.id,
                tier,
                tone: 'danger',
                text: tr('rundownOverview.levelProblem', {name, problem: status.first, count: status.count}),
                action: tr('rundownOverview.goFix', {code: slot}),
                run: () => openFirstProblem(entry.id)
            });
        else if (status.kind === 'fresh')
            rows.push({
                id: 'level:' + entry.id,
                tier,
                tone: 'warn',
                text: tr('rundownOverview.levelFresh', {name, count: status.missing}),
                action: tr('rundownOverview.openLevel', {code: slot}),
                run: () => state.openExpedition(entry.id)
            });
        else if (status.kind === 'checking')
            rows.push({
                id: 'level:' + entry.id,
                tier,
                tone: 'neutral',
                text: tr('rundownOverview.levelChecking', {name}),
                action: tr('rundownOverview.openLevel', {code: slot}),
                run: () => state.openExpedition(entry.id)
            });
    }
    const levelIds = rundown.expeditions.map(entry => entry.id + ':');
    for (const problem of levelProblems(problems.all(rundown))
        .filter(row => !levelIds.some(prefix => row.id.startsWith(prefix)) && (row.severity === 'blocker' || row.id.startsWith('equipment:')))
        .slice(0, 3))
        rows.push({
            id: 'rundown:' + problem.id,
            tone: problem.severity === 'blocker' ? 'danger' : 'warn',
            text: problem.message,
            action: tr(problem.id.startsWith('equipment:') ? 'rundownOverview.goEquipment' : 'rundownOverview.goCheck'),
            run: () => (problem.id.startsWith('equipment:') ? state.openRundownPage('equipment') : state.openCheck())
        });
    if (!levels.length)
        rows.push({id: 'no-levels', tone: 'warn', text: tr('rundownOverview.noLevels'), action: tr('rundownOverview.firstLevel'), run: onAddFirstLevel});
    return (
        <div className="mx-auto grid w-full max-w-[1400px] gap-5" data-rundown-overview="">
            <Hero
                rundown={rundown}
                templates={state.doc.nativeTemplates}
                data={data}
                statuses={statuses}
                onFirstLevel={onAddFirstLevel}
                onProblem={openFirstProblem}
            />
            <div className="grid min-w-0 grid-cols-2 gap-5 max-lg:grid-cols-1">
                <NameCard state={state} rundown={rundown} />
                <MenuSlotCard state={state} menuMode={info.menuMode} menuSlot={info.menuSlot} />
                <PackageCard state={state} rundown={rundown} />
                <UnlockCard state={state} rundown={rundown} />
                <ExportCard rows={rows} onBackup={() => void state.backupRundown()} />
            </div>
        </div>
    );
}
