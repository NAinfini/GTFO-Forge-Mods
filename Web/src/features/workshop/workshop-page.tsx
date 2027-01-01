import {workOriginOf} from '../../forge/published-project-identity.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {workshopEditorDataResources} from '../../forge/lib/data-resource-paths.ts';
import * as React from 'react';
import {useQuery} from '@tanstack/react-query';
import {useRouter, useSearch} from '@tanstack/react-router';
import {Boxes, HardDrive, MapPin, RefreshCw, Trash2} from 'lucide-react';
import {Button} from '../../shared/ui/button.tsx';
import {PublishedStart} from '../../shared/ui/published-project-picker.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {confirmDeleteUnreadable, deleteWork, type WorkRemoval} from '../../shared/ui/recycle-bin.tsx';
import {PreviewImage, WorkPreviewImage, WorksHome} from '../../shared/ui/works-home.tsx';
import {useWorkCaptureFailures, useWorkCaptureImages} from '../../shared/ui/work-capture-images.ts';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {PageLoading} from '../../shared/ui/loading-state.tsx';
import {getLanguage, languageTag, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {openLibraryDocuments} from '../../shared/storage/document-library.ts';
import {brokenEquipmentText, readEquipment} from '../../shared/storage/equipment-backup.ts';
import {openEquipmentRecords, type BrokenEquipment} from '../../shared/storage/workshop-projects.ts';
import {onWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import {backupFileAccept} from '../../shared/storage/project-file.ts';
import {backupErrorText, restoreBackupWithPrompts} from '../../shared/editor/backup-restore.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {documentKeyId, type DocumentStore} from '../../shared/storage/document-store.ts';
import {localDocumentKey} from '../../shared/storage/equipment-heads.ts';
import {showWhereUsed} from '../where-used/where-used-button.tsx';
import {defaultEquipmentType, equipmentProjectSchema, isConsumableProject, validateState, type EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {consumableBases, hackingToolBase, itemProjectBase} from '../../forge/equipment/consumable-data.ts';
import {errorMessage} from '../../forge/json.ts';
import {TEMPLATE_TYPES, equipmentStarts, fetchCatalog} from './equipment-assistant-catalog.ts';
import type {OpenedProject} from './workshop-editor.tsx';
import {brokenRecordName, rowsFromList, workshopRow} from './workshop-rows.ts';
import {createProject, type NewProjectOptions} from './new-project.ts';
import {equipmentText, equipmentTypeLabel, equipmentTypeShortLabel} from './equipment-copy.ts';
import {
    hackingToolCardSummary,
    toolTemplateCardSummary,
    type TemplateCardCopyKey,
    type TemplateCardFact,
    type TemplateCardSummary
} from './template-summary.ts';
import {HackingToolTemplateNotice} from './hacking-tool-template-notice.tsx';
import type {WorkshopCatalog, WorkshopRow} from './workshop-types.ts';
import './workshop.css';
import {formatNumber} from '../../shared/i18n/format.ts';

const loadWorkshopEditor = async () => {
    await preloadDataResources(workshopEditorDataResources);
    return import('./workshop-editor.tsx');
};
const loadConsumableEditor = async () => {
    await preloadDataResources(workshopEditorDataResources);
    return import('./consumable-editor.tsx');
};
const WorkshopEditor = React.lazy(() => loadWorkshopEditor().then(module => ({default: module.WorkshopEditor})));
const ConsumableEditor = React.lazy(() => loadConsumableEditor().then(module => ({default: module.ConsumableEditor})));

type Opened = {store: DocumentStore<EquipmentProject>; project?: OpenedProject; rows: WorkshopRow[]; skipped: BrokenEquipment[]};

/** 开工坊时的读取失败进提示，不当成没有。 */
const reportStartError = (error: unknown): null => {
    notify(errorMessage(error), {id: 'workshop-start-error'});
    return null;
};
/** Opens the device library. The route only enters an editor when ?project= names a real project. */
async function openWorkshop(catalog: WorkshopCatalog, requested: string | undefined, signal: AbortSignal): Promise<Opened> {
    const store = await openLibraryDocuments('weapon', catalog);
    try {
        const rows = rowsFromList(await store.list());
        const key = rows.find(row => row.key === requested)?.key;
        // 地址里那件作品读不出来时只少开它一件：作品库照常打开，原因进提示；页面随后按地址再读一次，读得出来就照常打开。
        const state = key ? await store.get(key, {resume: true}).catch(reportStartError) : null;
        const project = key && state ? {key, state} : undefined;
        const skipped = (await readEquipment()).broken;
        signal.throwIfAborted();
        return {store, project, rows, skipped};
    } catch (error) {
        store.close();
        throw error;
    }
}

type StartProps = {
    catalog: WorkshopCatalog;
    opened: Opened;
    type: TemplateType;
    onTypeChange: (type: TemplateType) => void;
    onOpen: (project: OpenedProject, rows?: WorkshopRow[]) => void;
    onRows: (rows: WorkshopRow[]) => void;
    onSkipped: (rows: BrokenEquipment[]) => void;
};

type TemplateType = (typeof TEMPLATE_TYPES)[number];

const templateText = (key: TemplateCardCopyKey) => equipmentText(key);
const templateFactValue = (fact: TemplateCardFact) => {
    const format = (item: number) => formatNumber(item, {maximumFractionDigits: 3});
    const value = typeof fact.value === 'number' ? format(fact.value) : fact.value.map(format).join('–');
    return value + (fact.unit === 'deg' ? '°' : (fact.unit ?? ''));
};
function TemplateSummary({summary}: {summary: TemplateCardSummary}) {
    return (
        <span className="grid gap-1 whitespace-normal" data-template-summary="">
            {summary.model && (
                <span className="truncate" data-template-model="">
                    {summary.model}
                </span>
            )}
            {summary.facts.length > 0 && (
                <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                    {summary.facts.map(item => (
                        <span key={item.label} className="whitespace-nowrap" data-template-fact={item.label}>
                            {templateText(item.label)} {templateFactValue(item)}
                        </span>
                    ))}
                </span>
            )}
        </span>
    );
}

const recordTime = (at: number | undefined) =>
    at && Number.isFinite(at) && at > 0 ? new Date(at).toLocaleString(languageTag()) : t('workshop.library.timeUnknown');

function WorkshopCardFacts({
    catalog,
    row,
    record,
    unreadable
}: {
    catalog: WorkshopCatalog;
    row: WorkshopRow;
    unreadable: boolean;
    record?: {updatedAt: number; origin?: {kind: 'file'; name: string; importedAt: number}};
}) {
    const templateName =
        row.templateId !== undefined
            ? catalog.templates.find(template => template.id === row.templateId)?.name
            : row.item !== undefined
              ? itemProjectBase(catalog, row.item)?.name
              : undefined;
    return (
        <span className="grid gap-1">
            {unreadable && <span className="text-warn">{t('workshop.repair.needsRepair')}</span>}
            {row.equipmentType && <span>{equipmentTypeLabel(row.equipmentType)}</span>}
            {templateName && <span data-workshop-based-on="">{t('common.basedOn.vanilla', {name: templateName})}</span>}
            <span>{t('workshop.library.savedTime', {time: recordTime(record?.updatedAt)})}</span>
            <span className="break-words" data-equipment-origin={record?.origin ? 'file' : 'unknown'}>
                {record?.origin
                    ? t('workshop.library.fileOrigin', {name: record.origin.name, time: recordTime(record.origin.importedAt)})
                    : t('workshop.library.originUnknown')}
            </span>
        </span>
    );
}

function WorkshopStartWithTabs(props: Omit<StartProps, 'type' | 'onTypeChange'>) {
    const [type, setType] = React.useState<TemplateType>('main');
    return <WorkshopStart {...props} type={type} onTypeChange={setType} />;
}

function WorkshopStart({catalog, opened, type, onTypeChange, onOpen, onRows, onSkipped}: StartProps) {
    const router = useRouter();
    const metadata = useQuery({
        queryKey: ['workshop', 'record-metadata'],
        queryFn: async () => {
            const records = await openEquipmentRecords();
            try {
                return new Map((await records.list()).map(row => [row.id, row]));
            } finally {
                records.close();
            }
        },
        staleTime: 0
    });
    React.useEffect(
        () =>
            onWorkshopSaved(() => {
                void metadata.refetch();
            }),
        [metadata.refetch]
    );
    // 列得出、但过不了校验的作品照常列着，卡片标出打不开；点开时读取照实报错，删除进回收区。
    const unreadable = React.useMemo(
        () =>
            new Set(
                [...(metadata.data?.values() ?? [])]
                    .filter(row => {
                        const parsed = equipmentProjectSchema.safeParse(row.data);
                        return !parsed.success || !validateState(catalog, parsed.data).valid;
                    })
                    .map(row => localDocumentKey(row.id))
            ),
        [catalog, metadata.data]
    );
    const [busy, setBusy] = React.useState(false);
    const importing = React.useRef(false),
        showingUses = React.useRef(false);
    const lifetime = React.useMemo(() => new AbortController(), []);
    React.useEffect(() => () => lifetime.abort(), [lifetime]);
    const input = React.useRef<HTMLInputElement>(null);
    const report = (error: unknown) => notify(errorMessage(error), {id: 'workshop-start-error'});
    async function create(options: NewProjectOptions) {
        setBusy(true);
        try {
            const draft = createProject(catalog, options, start => start);
            const key = await opened.store.create(draft),
                state = await opened.store.get(key);
            if (!state) throw Error(t('workshop.library.missing'));
            onOpen({key, state}, [workshopRow(key, state.name, state), ...opened.rows]);
            return true;
        } catch (error) {
            report(error);
            return false;
        } finally {
            setBusy(false);
        }
    }
    async function openSaved(key: string) {
        if (busy) return;
        setBusy(true);
        try {
            const state = await opened.store.get(key, {resume: true});
            if (!state) throw Error(t('workshop.library.missing'));
            onOpen({key, state});
        } catch (error) {
            report(error);
        } finally {
            setBusy(false);
        }
    }
    async function importFile(file: File) {
        if (busy || importing.current) return;
        importing.current = true;
        setBusy(true);
        try {
            // 和设置页恢复同一个读取器与合并恢复：备份里的装备作为新作品写入，原本就有的不重复写。
            if (!(await restoreBackupWithPrompts(file))) return;
            lifetime.signal.throwIfAborted();
            onRows(rowsFromList(await opened.store.list()));
        } catch (error) {
            if (!lifetime.signal.aborted) report(Error(backupErrorText(error), {cause: error}));
        } finally {
            importing.current = false;
            if (!lifetime.signal.aborted) setBusy(false);
        }
    }
    async function viewUses(row: WorkshopRow) {
        if (busy || showingUses.current) return;
        showingUses.current = true;
        setBusy(true);
        try {
            await showWhereUsed({kind: 'weapon', documentKey: row.key}, row.name, lifetime.signal);
        } catch (error) {
            if (!lifetime.signal.aborted) report(error);
        } finally {
            showingUses.current = false;
            if (!lifetime.signal.aborted) setBusy(false);
        }
    }
    // 删除先进回收区，可撤销，所以不再拦一次确认框；回收区写不进去时作品不删。改名直接在行里改。
    async function removeProject(row: WorkshopRow): Promise<boolean> {
        if (busy) return false;
        const removed = await deleteWork({
            name: row.name,
            remove: () => opened.store.remove(row.key),
            source: opened.store,
            onRestored: () => void opened.store.list().then(list => onRows(rowsFromList(list)))
        });
        if (removed) onRows(opened.rows.filter(item => item.key !== row.key));
        return removed;
    }
    // 读不成工程的记录：查不到用在哪，确认时照实说明；按存储键删那一行进回收区，不读它。
    const brokenRemoval = (row: BrokenEquipment): WorkRemoval => ({
        impact: async () => [{code: 'unreadable', text: brokenEquipmentText(row)}],
        run: async () => {
            const reload = () =>
                void readEquipment()
                    .then(data => onSkipped(data.broken))
                    .catch(report);
            const removed = await deleteWork({
                name: brokenRecordName(row),
                remove: () => opened.store.remove(localDocumentKey(row.id)),
                source: opened.store,
                onRestored: reload
            });
            if (removed) onSkipped(opened.skipped.filter(item => item.id !== row.id));
            return removed;
        }
    });
    async function removeBroken(row: BrokenEquipment) {
        if (!busy && (await confirmDeleteUnreadable(brokenRecordName(row), t('workshop.start.deleteProject')))) await brokenRemoval(row).run();
    }
    async function renameProject(key: string, name: string) {
        if (busy) return;
        setBusy(true);
        try {
            const state = await opened.store.get(key);
            if (!state) throw Error(t('workshop.library.missing'));
            opened.store.edit(key, {...state, name});
            await opened.store.flush(key);
            onRows(opened.rows.map(row => (row.key === key ? {...row, name} : row)));
        } catch (error) {
            report(error);
        } finally {
            setBusy(false);
        }
    }
    const itemThumbnail = (item?: number) => {
        const path = item === undefined ? undefined : catalog.itemThumbnails[item];
        return path ? '/' + path : null;
    };
    const hacking = type === 'tool' ? hackingToolBase(catalog) : undefined;
    const itemBases = type === 'consumable' ? consumableBases(catalog) : hacking ? [hacking] : [];
    const templates = [
        ...itemBases.map(base => {
            const summary = type === 'tool' ? hackingToolCardSummary(base) : undefined;
            return {
                key: 'item-' + base.item,
                title: base.name,
                meta: summary ? <TemplateSummary summary={summary} /> : undefined,
                thumbnail: itemThumbnail(base.item),
                data: {'data-consumable-base': String(base.item)},
                options: {equipmentType: type, item: base.item, name: ''} as NewProjectOptions
            };
        }),
        ...catalog.templates
            .filter(template => defaultEquipmentType(template).key === type)
            .map(template => {
                const summary = type === 'tool' ? toolTemplateCardSummary(template) : undefined;
                return {
                    key: String(template.id),
                    title: summary?.title ? templateText(summary.title) : template.name,
                    meta: summary ? <TemplateSummary summary={summary} /> : undefined,
                    thumbnail: template.thumbnail ? '/' + template.thumbnail : null,
                    data: {'data-template-id': String(template.id), 'data-template-purpose': summary?.title},
                    options: {templateId: template.id, equipmentType: type, name: ''} as NewProjectOptions
                };
            })
    ];
    const captures = useWorkCaptureImages('weapon'),
        captureFailures = useWorkCaptureFailures('weapon');
    // 作品没有自己的截图时，卡片用它所基于的官方模板的图，和模板卡同一个来源。
    const templateThumbnail = (templateId?: number) => {
        const path = catalog.templates.find(template => template.id === templateId)?.thumbnail;
        return path ? '/' + path : null;
    };
    return (
        <WorksHome
            id="workshop"
            kind="weapon"
            className="workshop-start"
            title={t('site.workshop')}
            busy={busy}
            commandStart={(key, name) => {
                const start = equipmentStarts(catalog).find(row => row.id === key);
                if (start) void create({...start.options, name: name?.trim() ?? ''});
                return !!start;
            }}
            newLabel={t('workshop.start.fromVanilla')}
            onImport={() => input.current?.click()}
            onDropFile={file => void importFile(file)}
            community={
                <PublishedStart
                    kind="weapon"
                    preview={() => import('./weapon-preview.ts').then(module => module.mountEquipmentPreview)}
                    onShare={id =>
                        void router.navigate({to: '/workshop', search: (previous: Record<string, unknown>) => ({...previous, project: undefined, share: id})})
                    }
                />
            }
            recycleBin={{source: opened.store, onRestored: () => void opened.store.list().then(list => onRows(rowsFromList(list)))}}
            notice={
                <>
                    {metadata.error && <InlineNotice tone="warn" title={t('workshop.library.metadataFailed')} description={errorMessage(metadata.error)} />}
                    {opened.skipped.length > 0 && (
                        <InlineNotice
                            tone="warn"
                            title={t('workshop.repair.brokenTitle', {count: opened.skipped.length})}
                            description={
                                <ul className="m-0 grid list-none gap-2 p-0">
                                    {opened.skipped.map(row => (
                                        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2" data-broken-equipment={row.id}>
                                            <div className="min-w-0 flex-1 break-words">
                                                <span>{brokenRecordName(row)}</span>
                                                <p className="m-0 text-ui-sm text-fg-3">{t('workshop.library.savedTime', {time: recordTime(row.updatedAt)})}</p>
                                                <p className="m-0 mt-1 text-ui-sm text-danger-ink" data-broken-reason="">
                                                    {brokenEquipmentText(row)}
                                                </p>
                                                <details className="mt-1 text-ui-sm text-fg-3">
                                                    <summary className="cursor-pointer">{t('workshop.repair.diagnostics')}</summary>
                                                    <p className="m-0 mt-1 break-all">{row.id}</p>
                                                </details>
                                            </div>
                                            <Button
                                                size="sm"
                                                variant="destructive"
                                                disabled={busy}
                                                data-action="delete-broken-equipment"
                                                onClick={() => void removeBroken(row).catch(report)}
                                            >
                                                <Trash2 />
                                                {t('workshop.start.deleteProject')}
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            }
                        />
                    )}
                </>
            }
            broken={opened.skipped.map(row => ({key: localDocumentKey(row.id), name: brokenRecordName(row), removal: brokenRemoval(row)}))}
            works={opened.rows.map(row => ({
                key: row.key,
                name: row.name,
                sourcePublication: row.sourcePublication,
                metaMultiline: true,
                meta: (
                    <WorkshopCardFacts catalog={catalog} row={row} unreadable={unreadable.has(row.key)} record={metadata.data?.get(documentKeyId(row.key))} />
                ),
                media: (
                    <WorkPreviewImage
                        capture={captures.get(documentKeyId(row.key))}
                        basedOn={row.item !== undefined ? itemThumbnail(row.item) : templateThumbnail(row.templateId)}
                        failure={captureFailures.get(documentKeyId(row.key))}
                        placeholder={<Boxes />}
                    />
                ),
                data: {'data-project-key': row.key},
                onOpen: () => void openSaved(row.key),
                onRename: name => void renameProject(row.key, name),
                removal: {impact: async () => [], run: () => removeProject(row)},
                actions: [
                    {
                        id: 'uses',
                        label: t('workshop.library.usedWhere'),
                        icon: <MapPin />,
                        data: {'data-action': 'equipment-uses'},
                        onSelect: () => void viewUses(row)
                    },
                    {
                        id: 'delete',
                        label: t('workshop.start.deleteProject'),
                        icon: <Trash2 />,
                        danger: true,
                        data: {'data-action': 'delete-project'},
                        onSelect: () => void removeProject(row)
                    }
                ]
            }))}
            templatesAside={
                <ToggleGroup
                    variant="segmented"
                    aria-label={t('workshop.start.templateType')}
                    value={[type]}
                    // 等宽的分段按长短不一的名字算宽度时会把「消耗品 / Consumable」挤出格子：按各自文字宽度排。
                    className="max-w-full flex-wrap [&>[data-slot=toggle-group-item]]:flex-auto"
                    onValueChange={value => {
                        const next = TEMPLATE_TYPES.find(item => item === value[0]);
                        if (next) onTypeChange(next);
                    }}
                >
                    {TEMPLATE_TYPES.map(item => (
                        <ToggleGroupItem key={item} value={item} data-template-type={item}>
                            {item === 'consumable' ? equipmentText('consumable') : equipmentTypeShortLabel(item)}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
            }
            templatesData={{'data-weapon-templates': ''}}
            templatesToolbar={type === 'tool' && <HackingToolTemplateNotice base={hacking} />}
            templates={templates.map(template => ({
                key: template.key,
                title: template.title,
                meta: template.meta ?? equipmentTypeLabel(type),
                data: template.data,
                media: <PreviewImage src={template.thumbnail} placeholder={<Boxes />} />,
                onUse: () => void create(template.options)
            }))}
        >
            <input
                ref={input}
                type="file"
                hidden
                accept={backupFileAccept}
                onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void importFile(file);
                }}
            />
        </WorksHome>
    );
}

/** 打开的作品用哪个编辑器：装备模板进武器编辑器，物品表工程进共用编辑器。换作品先回到作品库。 */
function ProjectEditor({catalog, store, project}: {catalog: WorkshopCatalog; store: DocumentStore<EquipmentProject>; project: OpenedProject}) {
    return (
        <React.Suspense fallback={<PageLoading editor label={t('workshop.library.loading')} />}>
            {isConsumableProject(project.state) ? (
                <ConsumableEditor catalog={catalog} store={store} projectKey={project.key} />
            ) : (
                <WorkshopEditor catalog={catalog} store={store} projectKey={project.key} />
            )}
        </React.Suspense>
    );
}

/** /workshop: start surface plus the equipment editor for projects saved on this device. */
export function WorkshopPage() {
    const router = useRouter();
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    // 地址只带作品 id（与地图一致）；本机存储的复合键在这里还原。
    const {project: requestedId, share} = useSearch({strict: false}) as {project?: string; share?: string};
    const requested = requestedId ? localDocumentKey(documentKeyId(requestedId)) : undefined;
    const catalog = useQuery({queryKey: ['workshop', 'catalog'], queryFn: fetchCatalog, staleTime: Infinity});
    const [opened, setOpened] = React.useState<{value?: Opened; error?: unknown}>({});
    const [attempt, setAttempt] = React.useState(0);
    React.useEffect(() => {
        if (!catalog.data) return;
        const controller = new AbortController();
        let value: Opened | undefined;
        setOpened({});
        openWorkshop(catalog.data, requested, controller.signal).then(
            result => {
                if (controller.signal.aborted) {
                    result.store.close();
                    return;
                }
                value = result;
                setOpened({value});
                if (result.skipped.length)
                    notify(t('workshop.library.skippedBroken', {count: result.skipped.length, first: brokenRecordName(result.skipped[0])}), {
                        type: 'warning',
                        id: 'workshop-skipped'
                    });
            },
            error => {
                if (!controller.signal.aborted) setOpened({error});
            }
        );
        return () => {
            controller.abort();
            if (!value) return;
            const closing = value.store;
            closing.close();
        };
    }, [catalog.data, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
    // Community imports belong to the page: the first project must also work from the
    // empty start screen. The editor's navigation blocker settles any existing work first.
    const store = opened.value?.store;
    React.useEffect(() => {
        if (!store) return;
        const controller = new AbortController(),
            signal = controller.signal;
        const fail = (error: unknown) => {
            if (!signal.aborted) notify(errorMessage(error), {id: 'workshop-start-error'});
        };
        if (share) {
            void (async () => {
                const {loadPublishedWeapon} = await import('../../shared/api/published-projects.ts');
                const {item, metadata} = await loadPublishedWeapon(share, signal);
                let state = equipmentProjectSchema.parse({...(item.project as object), origin: workOriginOf(metadata)});
                const checked = validateState(catalog.data!, state);
                if (!checked.valid) throw Error(t('workshop.error.importInvalid', {details: checked.errors.join(t('workshop.checkSeparator'))}));
                signal.throwIfAborted();
                const key = await store.create(state);
                await store.flush(key);
                state = (await store.get(key)) ?? state;
                const saved = store.entry(key);
                if (saved?.status !== 'saved') throw saved?.error || Error(t('workshop.library.failed'));
                const rows = rowsFromList(await store.list());
                signal.throwIfAborted();
                setOpened(current => (current.value ? {value: {...current.value, project: {key, state}, rows}} : current));
                await router.navigate({
                    to: '/workshop',
                    search: (previous: Record<string, unknown>) => ({...previous, project: documentKeyId(key), share: undefined}),
                    replace: true,
                    ignoreBlocker: true
                });
            })().catch(error => {
                fail(error);
                if (!signal.aborted)
                    void router
                        .navigate({
                            to: '/workshop',
                            search: (previous: Record<string, unknown>) => ({...previous, share: undefined}),
                            replace: true,
                            ignoreBlocker: true
                        })
                        .catch(fail);
            });
        } else if (!requested && opened.value?.project) {
            // 关闭编辑器并重读已保存的作品。
            setOpened(current => (current.value ? {value: {...current.value, project: undefined}} : current));
            void store
                .list()
                .then(list => {
                    if (!signal.aborted) setOpened(current => (current.value ? {value: {...current.value, rows: rowsFromList(list)}} : current));
                })
                .catch(fail);
        } else if (requested && !opened.value?.project) {
            void store
                .get(requested)
                .then(state => {
                    if (!state) throw Error(t('workshop.library.missing'));
                    if (!signal.aborted) setOpened(current => (current.value ? {value: {...current.value, project: {key: requested, state}}} : current));
                })
                .catch(fail);
        }
        return () => controller.abort();
    }, [requested, share, store]); // eslint-disable-line react-hooks/exhaustive-deps
    const error = catalog.error ?? opened.error,
        ready = !!(catalog.data && opened.value && !share);
    const enter = (project: OpenedProject, rows = opened.value!.rows) => {
        setOpened(current => (current.value ? {value: {...current.value, project, rows}} : current));
        void router.navigate({
            to: '/workshop',
            search: (previous: Record<string, unknown>) => ({...previous, project: documentKeyId(project.key)}),
            replace: true
        });
    };
    return (
        <div
            data-router-page="workshop"
            aria-busy={!ready && !error}
            lang={language}
            className="workshop-layout flex min-h-0 w-full flex-col bg-page text-fg-1"
        >
            {ready ? (
                opened.value!.project ? (
                    <ProjectEditor
                        key={attempt + opened.value!.project.key}
                        catalog={catalog.data!}
                        store={opened.value!.store}
                        project={opened.value!.project}
                    />
                ) : (
                    <WorkshopStartWithTabs
                        catalog={catalog.data!}
                        opened={opened.value!}
                        onOpen={enter}
                        onRows={rows => setOpened(current => (current.value ? {value: {...current.value, rows}} : current))}
                        onSkipped={skipped => setOpened(current => (current.value ? {value: {...current.value, skipped}} : current))}
                    />
                )
            ) : error ? (
                <StatusPage
                    size="area"
                    kind="failed"
                    title={t(catalog.error ? 'workshop.error.bootstrapTitle' : 'workshop.library.openFailed')}
                    body={errorMessage(error)}
                    actions={
                        <>
                            <Button
                                onClick={() => {
                                    if (catalog.error) void catalog.refetch();
                                    else setAttempt(value => value + 1);
                                }}
                            >
                                <RefreshCw />
                                {t('workshop.library.retry')}
                            </Button>
                            {!catalog.error && (
                                <Button variant="outline" nativeButton={false} role="link" render={<a href="/settings#settings-data" />}>
                                    <HardDrive />
                                    {t('documents.manageStorage')}
                                </Button>
                            )}
                        </>
                    }
                />
            ) : (
                <PageLoading label={t('workshop.preview.loadingInitial')} />
            )}
        </div>
    );
}
