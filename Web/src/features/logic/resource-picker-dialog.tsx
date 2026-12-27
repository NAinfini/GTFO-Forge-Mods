import type {GraphResourceKind} from '../../forge/generated/wire.ts';
import {useEffect, useState} from 'react';
import {DialogShellBody, openDialogShell, useDialogPrimary} from '../../shared/editor/dialog-shell.tsx';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {localized, t} from '../../shared/i18n/i18n.ts';
import {Empty} from '../../shared/ui/empty.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {
    authoredResourceKind,
    loadResourceKind,
    savedLevelsOf,
    savedLevelForScan,
    savedLevelForItem,
    savedLevelForGear,
    type ResourceCatalogEntry,
    type ResourceCatalogKind
} from './resource-data.ts';
import {SelectField} from '../../shared/ui/select.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import type {WeaponPropertyProfileProject} from '../../forge/weapon/weapon-property-profiles.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {filterResourceEntries, matchingResourceEntries, resourceEntryName, resourceReference, type ResourceReference} from './resource-selection.ts';
import {ResourcePickerEmpty, resourcePickerPrimary, resourceScroll} from './resource-picker-empty.tsx';
import {fixedItemName} from '../../forge/map/map-fixed-placement.ts';
import {objectiveResourceLabel} from './logic-objective-choices.ts';
import {nodeTerm} from '../../forge/logic-node-copy.ts';

// 选一项游戏内容（原版表里的一行，或地图里的一个波次）：选择浏览，搜索在上、每项一行，底栏「取消 · 选定」。
// 在别的弹窗里（成本表）就作为那个弹窗里进入的一层，点一行就选定并返回，不叠第二层。

export interface ResourcePickerOptions {
    /** The kind whose vanilla table is listed; it is what the reference is resolved through. */
    kind: GraphResourceKind;
    /** The name the node's own copy gives the parameter; the dialog never shows a code field name. */
    name: string;
    value?: ResourceReference;
    project?: MapProject | null;
    /** The card and entry the field belongs to: teleport/movement ranges and weapon profiles list what the author built in their host. */
    capabilityId?: string;
    port?: string;
    /** The weapon a weapon behaviour is attached to; its property profiles are the profile card's choices. */
    weapon?: WeaponPropertyProfileProject | null;
    /** Only these groups of the table (a mechanism's scans are the scene scans the author placed, never a vanilla preset;
     *  a counter's kind of enemy is a kind, not one enemy). */
    groups?: readonly NonNullable<ResourceCatalogEntry['group']>[];
}
/** One picked reference returned to the field that opened the dialog, or null when cancelled. */
export function showResourcePickerDialog(options: ResourcePickerOptions & {signal: AbortSignal}): Promise<ResourceReference | null> {
    return openDialogShell<ResourceReference>(
        options.signal,
        finish => (
            <DialogShellBody title={options.name + ' · ' + t('resourcePicker.title')} footer flush>
                <StandalonePicker {...options} finish={finish} />
            </DialogShellBody>
        ),
        {size: 'lg', className: 'sm:h-[min(40rem,80dvh)]'}
    );
}

function StandalonePicker({finish, ...options}: ResourcePickerOptions & {finish: (value: ResourceReference | null) => void}) {
    const [chosen, setChosen] = useState<ResourceReference | undefined>(options.value);
    const [table, setTable] = useState<ResourceCatalogKind | null | undefined>(undefined);
    useDialogPrimary(resourcePickerPrimary(options, chosen, table, finish, !!authoredResourceKind(options.capabilityId, options.port, options.kind)));
    return <ResourcePicker {...options} chosen={chosen} onChoose={setChosen} onPick={finish} onTable={setTable} />;
}

/** 一件原版物品的名字，与地图工坊的放置面板同一句（`fixedItemName`：同名物品带颜色或外观后缀）；名表外的物品用表里的名字。 */
export const itemResourceName = (id: string, publicName?: string) => (/^\d+$/.test(id) ? fixedItemName({itemId: Number(id), publicName}) : publicName || id);
/** 作者自己起名的资源（本关传送区域、扫描、武器属性档案）：名字照作者写的显示，内部编号不给人看。 */
const authoredEntry = (id: string, kind: GraphResourceKind) =>
    /^(teleport-area|weapon-profile):/.test(id) || ((kind === 'chained-puzzle' || kind === 'enemy') && !/^[1-9][0-9]*$/.test(id));
/** 一行游戏内容给人看的名字：表里只有程序名（带下划线或驼峰）时写成「种类 编号」；波次用地图里起的名字。 */
export function resourceEntryLabel(entry: ResourceCatalogKind['entries'][number], kind: GraphResourceKind, language: string): string {
    if (kind === 'objective') return objectiveResourceLabel(entry.id, language) ?? resourceEntryName(entry, language);
    const label = resourceEntryName(entry, language);
    if (kind === 'item') return entry.group === 'level' ? label : itemResourceName(entry.id, label);
    return kind !== 'wave' && !authoredEntry(entry.id, kind) && /_|[a-z][A-Z]/.test(label) ? `${nodeTerm('resourceKind', kind, language)} ${entry.id}` : label;
}

/** 列表本体：搜索、每项一行（选中的一行高亮），原版表里没有可选项时退回手填编号与版本。 */
export function ResourcePicker({
    kind,
    value,
    project,
    capabilityId,
    port,
    weapon,
    groups,
    chosen,
    onChoose,
    onPick,
    onTable
}: ResourcePickerOptions & {
    /** 单独弹窗里：点一行只是选中，双击或「选定」才返回。在别的弹窗里不给：点一行就选定。 */
    chosen?: ResourceReference;
    onChoose?: (value: ResourceReference | undefined) => void;
    onPick: (value: ResourceReference) => void;
    onTable?: (table: ResourceCatalogKind | null) => void;
}) {
    const language = useLanguage(),
        [search, setSearch] = useState(''),
        [table, setTable] = useState<ResourceCatalogKind | null | undefined>(undefined);
    const [levels, setLevels] = useState<Awaited<ReturnType<typeof savedLevelsOf>>>([]),
        [levelId, setLevelId] = useState('');
    const [attempt, setAttempt] = useState(0),
        [failure, setFailure] = useState(''),
        [levelFailure, setLevelFailure] = useState(false);
    const needsLevel = !project && (kind === 'chained-puzzle' || kind === 'item' || kind === 'weapon' || kind === 'tool');
    const selectedSource = levels.find(row => row.level.id === levelId);
    const level = project ?? selectedSource?.level.project ?? null;
    useEffect(() => {
        if (!needsLevel) return;
        let live = true;
        setLevelFailure(false);
        void (async () => {
            const rows = await savedLevelsOf(null),
                owner = value?.id
                    ? kind === 'item'
                        ? (await savedLevelForItem(value.id, value.revision, rows))?.level.project
                        : kind === 'weapon' || kind === 'tool'
                          ? (await savedLevelForGear(kind, value.id, value.revision, rows))?.level.project
                          : await savedLevelForScan(value.id, rows)
                    : null;
            if (live) {
                setLevels(rows);
                if (owner) setLevelId(rows.find(row => row.level.project.id === owner.id)?.level.id ?? '');
            }
        })().catch(() => {
            if (live) setLevelFailure(true);
        });
        return () => {
            live = false;
        };
    }, [needsLevel, value?.id, value?.revision, kind, attempt]);
    const [manual, setManual] = useState({id: value?.id ?? '', revision: value?.revision ?? ''});
    const authored = authoredResourceKind(capabilityId, port, kind);
    // `undefined` is still loading, `null` a load that failed; only the second one is a problem, and it can be tried again.
    useEffect(() => {
        let live = true;
        setTable(undefined);
        setFailure('');
        void loadResourceKind(kind, {level, source: needsLevel ? selectedSource : undefined, weapon, capabilityId, port}).then(
            loaded => {
                const next = groups && loaded ? {...loaded, entries: loaded.entries.filter(row => row.group && groups.includes(row.group))} : loaded;
                if (live) {
                    setTable(next);
                    onTable?.(next);
                }
            },
            error => {
                if (live) {
                    setTable(null);
                    setFailure(error instanceof Error ? error.message : '');
                    onTable?.(null);
                }
            }
        );
        return () => {
            live = false;
        };
    }, [kind, level, weapon, capabilityId, port, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
    // Waves require the native build. Authored areas require their owning level identity; export checks their placement.
    const unbuilt = table?.unavailable?.length ? (
        <PanelWarning className="items-start [&>span]:whitespace-normal [&>svg]:mt-0.5" data-resource-unbuilt="">
            {t(authored === 'area_field' ? 'logic.authoredResource.areasUnavailable' : 'logic.resourceWavesUnbuilt') +
                table.unavailable.map(row => t('glance.labelValue', {label: row.level, value: row.reason})).join(t('glance.itemSeparator'))}
        </PanelWarning>
    ) : null;
    const rows = table ? filterResourceEntries(table.entries, {query: search, limit: 60}) : [];
    const total = table ? matchingResourceEntries(table.entries, {query: search}) : 0;
    const writeManual = (next: {id: string; revision: string}) => {
        setManual(next);
        onChoose?.(next.id.trim() && next.revision.trim() ? {id: next.id.trim(), revision: next.revision.trim()} : undefined);
    };
    const scroll = resourceScroll;
    if (table === undefined)
        return (
            <div className={scroll} data-resource-picker-loading={kind}>
                <Empty variant="inline" title={t('logic.resourceLoading')} />
            </div>
        );
    if (table === null || !table.entries.length)
        return (
            <ResourcePickerEmpty
                kind={kind}
                authored={authored}
                table={table}
                failure={failure}
                project={project}
                weapon={weapon}
                onRetry={() => setAttempt(count => count + 1)}
                manual={manual}
                onManual={onChoose ? writeManual : undefined}
            >
                {unbuilt}
            </ResourcePickerEmpty>
        );
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {levelFailure && (
                <PanelWarning action={{label: t('logic.resourceRetry'), onClick: () => setAttempt(count => count + 1)}}>
                    {t('logic.failure.unknown')}
                </PanelWarning>
            )}
            {needsLevel && (
                <div className="shrink-0 border-b border-line px-5 py-2">
                    <PropertyRow label={t('logic.addressPicker.level')}>
                        <SelectField
                            inline
                            searchable
                            label={t('logic.addressPicker.level')}
                            value={levelId}
                            items={[
                                {value: '', label: t('logic.addressPicker.chooseLevel')},
                                ...levels.map(row => ({value: row.level.id, label: row.rundown.name + ' · ' + row.level.project.name}))
                            ]}
                            onValueChange={next => {
                                setLevelId(next);
                                onChoose?.(undefined);
                            }}
                        />
                    </PropertyRow>
                </div>
            )}
            <div className="flex shrink-0 items-center gap-2 border-b border-line px-5 py-2">
                <SearchInput
                    className="min-w-0 flex-1"
                    value={search}
                    onValueChange={setSearch}
                    label={t('resourcePicker.searchLabel')}
                    placeholder={t('resourcePicker.searchPlaceholder')}
                    clearLabel={t('logicShell.clearSearch')}
                    count={<span data-resource-match-count={total}>{total}</span>}
                />
            </div>
            <div className={scroll} role="listbox" aria-label={t('resourcePicker.listLabel')}>
                {unbuilt}
                {rows.map((entry, index) => {
                    const reference = resourceReference(entry),
                        shown = resourceEntryLabel(entry, kind, language),
                        technical = shown !== resourceEntryName(entry, language);
                    const current = onChoose ? chosen : value,
                        selected = current?.id === reference.id && current?.revision === reference.revision;
                    return (
                        <div key={entry.id}>
                            {entry.group && rows[index - 1]?.group !== entry.group && (
                                <p className="px-2 pt-3 text-ui-sm text-fg-3">
                                    {t('logic.resourceGroup.' + (entry.group === 'level' && kind === 'item' ? 'work' : entry.group))}
                                </p>
                            )}
                            <ListRow
                                role="option"
                                data-resource-option={entry.id}
                                data-resource-revision={entry.revision}
                                selected={selected}
                                title={shown}
                                secondary={entry.typeName && localized(entry.typeName, language)}
                                trailing={
                                    entry.group === 'level' ||
                                    kind === 'wave' ||
                                    kind === 'objective' ||
                                    authoredEntry(entry.id, kind) ||
                                    technical ||
                                    shown === entry.id ? undefined : (
                                        <span className="font-mono">{entry.id}</span>
                                    )
                                }
                                onClick={() => (onChoose ? onChoose(reference) : onPick(reference))}
                                onDoubleClick={() => onPick(reference)}
                            />
                        </div>
                    );
                })}
                {!rows.length && <Empty variant="inline" title={t('resourcePicker.noMatch')} />}
                {rows.length > 0 && rows.length < total && (
                    <p className="m-0 px-2 pt-2 text-ui-sm text-fg-3">{t('resourcePicker.showingSome', {shown: rows.length, total})}</p>
                )}
            </div>
        </div>
    );
}
