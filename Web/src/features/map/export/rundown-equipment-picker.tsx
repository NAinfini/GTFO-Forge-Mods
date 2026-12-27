import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {CircleHelp, Lock, Plus} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {Checkbox} from '../../../shared/ui/checkbox.tsx';
import {SearchInput} from '../../../shared/ui/search-input.tsx';
import {PreviewThumbnail} from '../../../shared/ui/preview-thumbnail.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../../shared/ui/tooltip.tsx';
import {ToneBadge} from '../../../shared/visual/pieces.tsx';
import {slotLooks} from '../../../shared/visual/kinds.ts';
import type {Tone} from '../../../shared/visual/tone.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import {
    equipmentBehavior,
    equipmentProjectSchema,
    isConsumableProject,
    type EquipmentProject,
    type WorkshopCatalog,
    type WorkshopTemplate
} from '../../../forge/equipment/workshop-data.ts';
import {
    equipmentReferenceKey,
    resolveRundownEquipment,
    type RundownEquipmentReference,
    type WorkshopEquipmentItem
} from '../../../forge/rundown-equipment-reference.ts';
import {mapFixedItemEquipmentReferences} from '../../../forge/map/map-consumables.ts';
import {rundownLoadoutMode, rundownOfficialGear, type RundownLoadoutMode} from '../../../forge/map/rundown-loadout.ts';
import {officialGearCatalog} from '../../../forge/map/rundown-official-equipment.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {mapEquipmentReferenceReadState, type MapEquipmentLibrary} from '../review/map-equipment-problems.ts';
import {isFiniteNumber} from '../../../forge/json.ts';

// Rundown 装备的唯一选择面：官方装备、我的工坊作品与已选社区作品放在同一张表里，一起勾选。
// 选择仍是作品里原来的两份事实：官方装备是 `loadout.officialGear`（只在「只带勾选的」时生效；「全部带上」时
// 原版装备整表保留，所以这里显示为锁定的已选），作品是 `weapons` 里的精确引用。地图房间里放置的物品引用
// 不论勾不勾都会随包，这里显示为锁定的必需项并写出是哪几关需要它，绝不悄悄丢掉。

const tr = (key: string, params?: Record<string, unknown>) => t('mapExport.picker.' + key, params as never);

type Source = 'official' | 'mine' | 'community';
type Category = 'main' | 'special' | 'melee' | 'tool' | 'consumable' | 'unknown';
const sources: readonly Source[] = ['official', 'mine', 'community'];
const categories: readonly Category[] = ['main', 'special', 'melee', 'tool', 'consumable', 'unknown'];
const categoryText: Record<Category, string> = {
    main: 'workshop.equipment.main',
    special: 'workshop.equipment.special',
    melee: 'workshop.equipment.melee',
    tool: 'workshop.equipment.tool',
    consumable: 'equipmentAuthoring.consumable',
    unknown: 'map.weaponPage.slot.unknown'
};
const sourceTone: Record<Source, Tone> = {official: 'info', mine: 'weapon', community: 'community'};
const officialCategory = {GearStandard: 'main', GearSpecial: 'special', GearClass: 'tool', GearMelee: 'melee'} as const;

/** 一次勾选（单项、整类、整个来源或当前列表）是一笔改动，在作品里是一次撤销。 */
export interface EquipmentSelectionChange {
    mode?: RundownLoadoutMode;
    official?: {add: readonly number[]; remove: readonly number[]};
    references?: {add: readonly RundownEquipmentReference[]; remove: readonly string[]};
}
/** 把一笔改动写进作品。 */
export function applyEquipmentSelection(rundown: MapRundown, catalog: WorkshopCatalog | null, change: EquipmentSelectionChange): void {
    if (change.mode) rundown.loadout = {...rundown.loadout, mode: change.mode};
    if (change.official && (change.official.add.length || change.official.remove.length)) {
        if (!catalog) throw Error(t('map.weaponPage.loadFailed'));
        const remove = new Set(change.official.remove),
            ids = rundownOfficialGear(rundown, catalog).filter(id => !remove.has(id));
        for (const id of change.official.add) if (!ids.includes(id)) ids.push(id);
        rundown.loadout = {...rundown.loadout, officialGear: ids};
    }
    if (change.references) {
        const remove = new Set(change.references.remove);
        const references = (rundown.weapons ?? []).filter(reference => !remove.has(equipmentReferenceKey(reference)));
        const keys = new Set(references.map(equipmentReferenceKey));
        for (const reference of change.references.add) {
            const key = equipmentReferenceKey(reference);
            if (keys.has(key)) continue;
            keys.add(key);
            references.push(structuredClone(reference));
        }
        rundown.weapons = references;
    }
}

interface PickerRow {
    key: string;
    source: Source;
    category: Category;
    name: string;
    thumbnail: string | null;
    facts: string;
    selected: boolean;
    /** 锁定的原因：地图需要它，或原版装备选了全部带上。锁定项不能在这里取消。 */
    locked?: string;
    /** 地图需要它：原因写在这一行上。官方装备「全部带上」的锁由汇总里的开关说明，不在每行重复。 */
    required?: boolean;
    /** 读不到、正在读或已不在目录：只能取消，不能新加。 */
    status?: {tone: 'loading' | 'error'; text: string};
    officialId?: number;
    reference?: RundownEquipmentReference;
}

const statNumber = (value: unknown) => (isFiniteNumber(value) ? String(Math.round(value * 100) / 100) : '—');
function templateFacts(template: WorkshopTemplate | undefined, stats: Readonly<Record<string, unknown>> | undefined): string {
    if (!template) return '';
    const values = stats ?? (template.stats as Readonly<Record<string, unknown>>);
    if (template.kind === 'tool' || template.kind === 'sentry') {
        try {
            return t('workshop.equipment.' + equipmentBehavior(template).key);
        } catch {
            return '';
        }
    }
    if (template.kind === 'melee') return tr('facts.melee', {light: statNumber(values.LightAttackDamage), charged: statNumber(values.ChargedAttackDamage)});
    return tr('facts.gun', {damage: statNumber(values.Damage), magazine: statNumber(values.DefaultClipSize)});
}
const thumbnailOf = (template: WorkshopTemplate | undefined) => (template?.thumbnail ? '/' + template.thumbnail.replace(/^\//, '') : null);

/** 每件作品的行：精确引用决定身份，名称与类别只从读到的内容来。 */
function workRow(
    key: string,
    item: WorkshopEquipmentItem,
    catalog: WorkshopCatalog | null,
    library: MapEquipmentLibrary,
    selected: boolean,
    locked: string | undefined
): PickerRow {
    const reference = item.reference;
    const parsed = equipmentProjectSchema.safeParse(item.state),
        source: Source = parsed.data?.origin ? 'community' : 'mine';
    let project: EquipmentProject | null = parsed.success ? parsed.data : null,
        error = !!item.error || !parsed.success;
    if (project && !error) {
        try {
            project = resolveRundownEquipment({weapons: [reference]}, [item])[0]!;
        } catch {
            error = true;
        }
    }
    const template = project && !isConsumableProject(project) ? catalog?.templates.find(row => row.id === project.templateId) : undefined;
    const readState = item.state == null ? mapEquipmentReferenceReadState(library, key) : undefined;
    const name = project?.name || item.name || reference.displayName || t('rundownEquipment.unnamed');
    return {
        key,
        source,
        category: (project?.equipmentType as Category | undefined) ?? 'unknown',
        name,
        thumbnail: thumbnailOf(template),
        facts: project && !isConsumableProject(project) ? templateFacts(template, project.stats as Readonly<Record<string, unknown>>) : '',
        selected,
        locked,
        reference,
        ...(readState === 'loading'
            ? {status: {tone: 'loading' as const, text: t('mapExport.equipmentLoading')}}
            : error || readState === 'failed'
              ? {status: {tone: 'error' as const, text: t('mapExport.equipmentMissing')}}
              : {})
    };
}

export interface RundownEquipmentFocus {
    key: string;
    serial: number;
}
export interface RundownEquipmentPickerProps {
    /** 这次导出的范围；地图必需项也只看这些关卡。 */
    rundown: MapRundown;
    library: MapEquipmentLibrary;
    onChange: (change: EquipmentSelectionChange) => void;
    onBrowseCommunity: () => void;
    focus?: RundownEquipmentFocus;
    onFocused?: () => void;
}

export function RundownEquipmentPicker({rundown, library, onChange, onBrowseCommunity, focus, onFocused}: RundownEquipmentPickerProps) {
    const language = useLanguage();
    const [source, setSource] = useState<'all' | Source>('all'),
        [category, setCategory] = useState<'all' | Category>('all');
    const [search, setSearch] = useState(''),
        [selectedOnly, setSelectedOnly] = useState(false);
    const [requested, setRequested] = useState<RundownEquipmentFocus | undefined>(focus);
    const root = useRef<HTMLDivElement>(null);
    const catalog = library.catalog;
    let mode: RundownLoadoutMode | null = null;
    try {
        mode = rundownLoadoutMode(rundown);
    } catch {
        /* 装备方式字段无效：不预选任何方式，由装备方式问题检查报告 */
    }
    const references = rundown.weapons ?? [];
    const rows = useMemo(() => {
        const selectedKeys = new Set(
            references.flatMap(reference => {
                try {
                    return [equipmentReferenceKey(reference)];
                } catch {
                    return [];
                }
            })
        );
        // 地图房间里放置的物品：哪几关需要它。
        const required = new Map<string, {reference: RundownEquipmentReference; levels: string[]}>();
        for (const level of rundown.expeditions)
            for (const reference of mapFixedItemEquipmentReferences(level.project)) {
                const key = equipmentReferenceKey(reference),
                    entry = required.get(key) ?? {reference, levels: []};
                if (!entry.levels.includes(level.project.name)) entry.levels.push(level.project.name);
                required.set(key, entry);
            }
        const lockedBy = (key: string) => {
            const entry = required.get(key);
            return entry ? tr('required', {levels: entry.levels.join(t('mapExport.conflictSeparator'))}) : undefined;
        };
        const result: PickerRow[] = [];
        if (catalog) {
            // 读不出的保存选择由检查步报出；这里只列出它实际存着的编号。
            let chosen: number[] = [];
            if (mode === 'replace') {
                try {
                    chosen = rundownOfficialGear(rundown, catalog);
                } catch {
                    chosen = [...(rundown.loadout.officialGear ?? [])];
                }
            }
            const official = officialGearCatalog(catalog);
            // 装备池只管主要武器、次要武器与工具三栏（游戏侧 GearLoadoutSession 不碰近战栏），所以原版近战总在。
            const always = (gear: (typeof official)[number]) =>
                mode !== 'replace' ? tr('officialAllLocked') : gear.slot === 'GearMelee' ? tr('meleeAlways') : undefined;
            for (const gear of official)
                result.push({
                    key: 'official:' + gear.id,
                    source: 'official',
                    category: officialCategory[gear.slot],
                    name: gear.name,
                    thumbnail: thumbnailOf(gear.template),
                    facts: templateFacts(gear.template, undefined),
                    officialId: gear.id,
                    selected: !!always(gear) || chosen.includes(gear.id),
                    locked: always(gear)
                });
            for (const id of chosen)
                if (!official.some(gear => gear.id === id))
                    result.push({
                        key: 'official:' + id,
                        source: 'official',
                        category: 'unknown',
                        name: tr('officialMissing', {id}),
                        thumbnail: null,
                        facts: '',
                        officialId: id,
                        selected: true,
                        status: {tone: 'error', text: t('map.weaponPage.officialUnavailable', {id})}
                    });
        }
        const items = new Map<string, WorkshopEquipmentItem>();
        for (const item of library.items) {
            let key: string;
            try {
                key = equipmentReferenceKey(item.reference);
            } catch {
                continue;
            }
            if (items.has(key)) continue;
            items.set(key, item);
        }
        // 已选或地图需要、但这次没读到的引用照样列出，读不到就写明，不从表里消失。
        for (const reference of [...references, ...[...required.values()].map(entry => entry.reference)]) {
            const key = equipmentReferenceKey(reference);
            if (!items.has(key)) items.set(key, {reference, source: 'user', name: '', state: null});
        }
        for (const [key, item] of items)
            result.push({...workRow(key, item, catalog, library, selectedKeys.has(key) || required.has(key), lockedBy(key)), required: required.has(key)});
        return result;
    }, [catalog, library, rundown, mode, language]); // eslint-disable-line react-hooks/exhaustive-deps -- references 来自 rundown

    useLayoutEffect(() => {
        if (focus) setRequested(focus);
    }, [focus]);
    useLayoutEffect(() => {
        if (requested) {
            setSource('all');
            setCategory('all');
            setSearch('');
            setSelectedOnly(false);
        }
    }, [requested]);
    useLayoutEffect(() => {
        if (!requested || source !== 'all' || category !== 'all' || search || selectedOnly) return;
        const row = [...(root.current?.querySelectorAll<HTMLElement>('[data-map-equipment-reference]') ?? [])].find(
            row => row.dataset.mapEquipmentReference === requested.key
        );
        if (row) {
            row.scrollIntoView({block: 'center'});
            row.focus({preventScroll: true});
            setRequested(undefined);
            onFocused?.();
        }
    }, [requested, source, category, search, selectedOnly, rows, onFocused]);

    const query = search.trim().toLocaleLowerCase();
    const shown = rows.filter(
        row =>
            (source === 'all' || row.source === source) &&
            (category === 'all' || row.category === category) &&
            (!selectedOnly || row.selected) &&
            (!query || row.name.toLocaleLowerCase().includes(query))
    );
    const busy = library.loading || !!library.error;
    /** 能在这里改的行：锁定的不行；新加需要读到的内容、官方装备在「只带勾选的」下。 */
    const canSet = (row: PickerRow, checked: boolean) =>
        !row.locked && row.selected !== checked && (!checked || (!row.status && (row.officialId !== undefined ? mode === 'replace' : !busy)));
    const setRows = (targets: readonly PickerRow[], checked: boolean) => {
        const changing = targets.filter(row => canSet(row, checked));
        if (!changing.length) return;
        const official = changing.flatMap(row => (row.officialId !== undefined ? [row.officialId] : []));
        const works = changing.flatMap(row => (row.reference ? [row.reference] : []));
        onChange({
            ...(official.length ? {official: checked ? {add: official, remove: []} : {add: [], remove: official}} : {}),
            ...(works.length ? {references: checked ? {add: works, remove: []} : {add: [], remove: works.map(equipmentReferenceKey)}} : {})
        });
    };
    const count = (list: readonly PickerRow[]) => ({selected: list.filter(row => row.selected).length, total: list.length});
    const total = count(rows);
    const groups = categories.map(value => ({category: value, rows: shown.filter(row => row.category === value)})).filter(group => group.rows.length);
    const categoryName = (value: Category) => t(categoryText[value]);

    return (
        <div ref={root} className="grid min-w-0 gap-3" data-rundown-equipment-picker="">
            <div className="grid min-w-0 gap-3 rounded-control border border-line bg-raised p-3" data-equipment-summary="" aria-label={tr('summary')}>
                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
                    <p className="m-0 text-ui font-semibold text-fg-1 tabular-nums" data-equipment-total={total.selected}>
                        {tr('total', {count: total.selected})}
                    </p>
                    <ul className="m-0 flex min-w-0 flex-1 list-none flex-wrap gap-1.5 p-0">
                        {categories.map(value => {
                            const selected = rows.filter(row => row.category === value && row.selected).length;
                            if (!selected && (value === 'unknown' || value === 'consumable')) return null;
                            const look = value === 'unknown' ? {icon: CircleHelp, tone: 'neutral' as const} : slotLooks[value];
                            return (
                                <li key={value}>
                                    <ToneBadge {...look} data-equipment-category-count={value} className="tabular-nums">
                                        {categoryName(value)} {selected}
                                    </ToneBadge>
                                </li>
                            );
                        })}
                    </ul>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-ui-sm text-fg-2" id="rundown-official-mode">
                        {tr('officialMode')}
                    </span>
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-labelledby="rundown-official-mode"
                        value={mode ? [mode] : []}
                        onValueChange={values => {
                            const next = values[0] as RundownLoadoutMode | undefined;
                            if (next && next !== mode) onChange({mode: next});
                        }}
                    >
                        <ToggleGroupItem value="merge" data-official-mode="merge">
                            {tr('officialAll')}
                        </ToggleGroupItem>
                        <ToggleGroupItem value="replace" data-official-mode="replace">
                            {tr('officialChosen')}
                        </ToggleGroupItem>
                    </ToggleGroup>
                </div>
            </div>

            <div className="grid min-w-0 gap-2">
                <ToggleGroup
                    variant="segmented"
                    aria-label={tr('sourceLabel')}
                    value={[source]}
                    onValueChange={values => setSource((values[0] as typeof source | undefined) ?? 'all')}
                    className="max-w-full overflow-x-auto"
                >
                    {(['all', ...sources] as const).map(value => {
                        const numbers = count(value === 'all' ? rows : rows.filter(row => row.source === value));
                        return (
                            <ToggleGroupItem key={value} value={value} data-equipment-source={value}>
                                {tr('source.' + value)}
                                <span className="tabular-nums text-fg-3" data-equipment-source-count={value}>
                                    {numbers.selected}/{numbers.total}
                                </span>
                            </ToggleGroupItem>
                        );
                    })}
                </ToggleGroup>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <ToggleGroup
                        size="sm"
                        aria-label={tr('categoryLabel')}
                        value={[category]}
                        onValueChange={values => setCategory((values[0] as typeof category | undefined) ?? 'all')}
                        className="max-w-full flex-wrap"
                    >
                        {(['all', ...categories] as const)
                            .filter(value => value === 'all' || rows.some(row => row.category === value))
                            .map(value => (
                                <ToggleGroupItem key={value} value={value} data-equipment-category={value}>
                                    {value === 'all' ? tr('category.all') : categoryName(value)}
                                </ToggleGroupItem>
                            ))}
                    </ToggleGroup>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <SearchInput
                        label={tr('search')}
                        placeholder={tr('search')}
                        value={search}
                        onValueChange={setSearch}
                        clearLabel={t('map.clearSearch')}
                        className="min-w-48 flex-1"
                    />
                    <label className="flex items-center gap-2 text-ui-sm text-fg-2">
                        <Checkbox checked={selectedOnly} onCheckedChange={checked => setSelectedOnly(checked === true)} data-equipment-selected-only="" />
                        {tr('selectedOnly')}
                    </label>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant="secondary"
                        data-equipment-select-visible=""
                        disabled={!shown.some(row => canSet(row, true))}
                        onClick={() => setRows(shown, true)}
                    >
                        {tr('selectVisible', {count: shown.length})}
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        data-equipment-clear-visible=""
                        disabled={!shown.some(row => canSet(row, false))}
                        onClick={() => setRows(shown, false)}
                    >
                        {tr('clearVisible')}
                    </Button>
                    {(source === 'all' || source === 'community') && (
                        <Button size="sm" variant="outline" data-equipment-browse-community="" disabled={busy} onClick={onBrowseCommunity}>
                            <Plus />
                            {t('mapExport.communityWeapons')}
                        </Button>
                    )}
                </div>
            </div>

            {groups.length ? (
                <div className="grid min-w-0 gap-3" role="group" aria-label={tr('listLabel')}>
                    {groups.map(group => {
                        const look = group.category === 'unknown' ? {icon: CircleHelp, tone: 'neutral' as const} : slotLooks[group.category];
                        const numbers = count(group.rows),
                            toggleable = group.rows.filter(row => !row.locked && (row.selected || canSet(row, true)));
                        const all = toggleable.length > 0 && toggleable.every(row => row.selected),
                            some = toggleable.some(row => row.selected);
                        return (
                            <section
                                key={group.category}
                                className="grid min-w-0 overflow-hidden rounded-control border border-line"
                                data-equipment-group={group.category}
                            >
                                <header className="flex min-w-0 items-center gap-3 border-b border-line bg-raised px-3 py-1.5">
                                    <Checkbox
                                        checked={all}
                                        indeterminate={!all && some}
                                        disabled={!toggleable.length}
                                        aria-label={tr('selectGroup', {category: categoryName(group.category)})}
                                        data-equipment-group-toggle={group.category}
                                        onCheckedChange={() => setRows(group.rows, !all)}
                                    />
                                    <ToneBadge {...look}>{categoryName(group.category)}</ToneBadge>
                                    <span className="text-ui-sm text-fg-3 tabular-nums">{tr('groupCount', numbers)}</span>
                                    {/* 整组都因同一个开关锁定（官方全部带上、原版近战）时，原因写在组头，不在每行重复。 */}
                                    {!toggleable.length && group.rows.every(row => row.locked && !row.required && row.locked === group.rows[0]!.locked) && (
                                        <span className="inline-flex min-w-0 items-center gap-1 text-ui-sm text-fg-2" data-equipment-group-lock="">
                                            <Lock aria-hidden="true" className="size-3.5 shrink-0" />
                                            {group.rows[0]!.locked}
                                        </span>
                                    )}
                                </header>
                                <ul className="m-0 grid list-none p-0">
                                    {group.rows.map(row => (
                                        <EquipmentRow
                                            key={row.key}
                                            row={row}
                                            disabled={!canSet(row, !row.selected)}
                                            onToggle={checked => setRows([row], checked)}
                                        />
                                    ))}
                                </ul>
                            </section>
                        );
                    })}
                </div>
            ) : (
                <p className="m-0 text-ui-sm text-fg-3" data-equipment-empty="">
                    {query || selectedOnly || category !== 'all'
                        ? t('map.weaponPage.noMatch')
                        : source === 'mine'
                          ? t('map.weaponPage.noneAvailable')
                          : source === 'community'
                            ? tr('noCommunity')
                            : library.loading
                              ? t('mapExport.equipmentLoading')
                              : t('map.weaponPage.noMatch')}
                </p>
            )}
        </div>
    );
}

function EquipmentRow({row, disabled, onToggle}: {row: PickerRow; disabled: boolean; onToggle: (checked: boolean) => void}) {
    return (
        <li
            tabIndex={-1}
            aria-label={row.name}
            data-equipment-row={row.key}
            data-equipment-selected={row.selected}
            data-equipment-locked={row.locked ? '' : undefined}
            {...(row.reference ? {'data-map-equipment-reference': row.key} : {})}
            {...(row.officialId !== undefined ? {'data-official-gear': row.officialId} : {})}
            className={cn(
                'grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5 last:border-b-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                row.selected && !row.locked && 'bg-accent-soft/40'
            )}
        >
            <Tooltip disabled={!row.locked}>
                <TooltipTrigger render={<span className="flex" />}>
                    <Checkbox
                        checked={row.selected}
                        disabled={disabled}
                        aria-label={tr('select', {name: row.name})}
                        onCheckedChange={checked => onToggle(checked === true)}
                    />
                </TooltipTrigger>
                <TooltipContent>{row.locked}</TooltipContent>
            </Tooltip>
            <PreviewThumbnail src={row.thumbnail} label={row.name} icon="box" ratio="room" className="h-9 w-14 shrink-0 rounded-key [&>img]:object-contain!" />
            <div className="grid min-w-0 gap-0.5">
                <span className="truncate text-ui font-medium text-fg-1">{row.name}</span>
                {(row.facts || row.required || row.status) && (
                    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-ui-sm">
                        {row.facts && <span className="text-fg-3 tabular-nums">{row.facts}</span>}
                        {row.required && (
                            <span className="inline-flex min-w-0 items-center gap-1 text-fg-2" data-equipment-lock-reason="">
                                <Lock aria-hidden="true" className="size-3.5 shrink-0" />
                                {row.locked}
                            </span>
                        )}
                        {row.status && (
                            <span
                                role={row.status.tone === 'error' ? 'alert' : 'status'}
                                className={row.status.tone === 'error' ? 'text-danger-ink' : 'text-fg-3'}
                            >
                                {row.status.text}
                            </span>
                        )}
                    </span>
                )}
            </div>
            <ToneBadge tone={sourceTone[row.source]} className="max-sm:col-start-3 max-sm:row-start-2 max-sm:justify-self-start">
                {tr('source.' + row.source)}
            </ToneBadge>
        </li>
    );
}
