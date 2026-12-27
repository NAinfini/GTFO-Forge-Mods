import {prepareCoordinateMigration} from '../../forge/map/map-coordinate-migration.ts';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Check, ChevronLeft, ChevronRight, RefreshCw, TriangleAlert} from 'lucide-react';
import {Button} from '@/shared/ui/button.tsx';
import {Accordion, AccordionItem, AccordionTrigger, AccordionContent} from '@/shared/ui/accordion.tsx';
import {Skeleton} from '@/shared/ui/skeleton.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {projectLook} from '../../shared/visual/kinds.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {toneInk} from '../../shared/visual/tone.ts';
import {Field, FieldControl, FieldLabel} from '@/shared/ui/field.tsx';
import {InlineNotice} from '@/shared/ui/inline-notice.tsx';
import {Input, Textarea} from '@/shared/ui/input.tsx';
import {ListRow} from '@/shared/ui/list-row.tsx';
import {SearchInput} from '@/shared/ui/search-input.tsx';
import {SelectField} from '@/shared/ui/select.tsx';
import {fetchCommunityAccount} from '../../shared/api/published-projects.ts';
import {endpoints} from '../../forge/api-contract.ts';
import {publishCommunityProject} from '../../shared/api/community-publish.ts';
import {onPublishStage} from '../../shared/api/publish-job.ts';
import {PublicationPackFields, workIcon} from '../../shared/editor/export-destinations.tsx';
import {PublishConsentFields, newConsentDraft, publishConsentWork} from '../../shared/editor/publish-consent.tsx';
import {publicationPackKey, type PackIdentity} from '../../shared/editor/content-pack-draft.ts';
import {readPackIdentity} from '../../shared/storage/content-pack-identities.ts';
import type {ContentPackOutput} from '../../forge/content-pack.ts';
import {contentPackZipBytes} from '../../shared/lib/content-pack-zip.ts';
import type {SessionResponse, ProjectKind} from '../../forge/api-contract.ts';
import {onSessionChange} from '../../shared/lib/session.ts';
import {cn} from '../../shared/lib/utils.ts';
import {readEquipment} from '../../shared/storage/equipment-backup.ts';
import {graphRecord} from '../../shared/storage/behavior-heads.ts';
import {newestFirst} from '../../shared/storage/work-kinds.ts';
import {localDocumentKey} from '../../shared/storage/equipment-heads.ts';
import {
    projectsFromData,
    projectPost,
    projectSession,
    publishedCopies,
    type LibraryProject,
    type ProjectPreview
} from '../../shared/storage/project-library.ts';
import {projectEditorPath, projectKinds, projectKindLabel} from '../../shared/storage/project-kinds.ts';
import {t, getLanguage, languageTag, onLanguageChange} from '../../shared/i18n/i18n.ts';
import {failureText} from '../../shared/api/community-resources.ts';
import '../../shared/ui/ui.css';
import {notify} from '../../shared/ui/toast.tsx';
import {notifyPublishWarnings} from '../../shared/ui/publish-warnings.ts';
import {isRecord} from '../../forge/json.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {validateRundown} from '../../forge/map/map-rundown.ts';
import {roomPublication} from '../../shared/editor/community-draft.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';
import {workStorage, type RundownLibrary} from '../../shared/host-ports.ts';

/** 发布按钮上显示的进度：浏览器自己的上传，加服务器任务上报的阶段。 */
const publishStages: Record<string, string> = {
    upload: 'stageUpload',
    queued: 'stageQueued',
    starting: 'stageQueued',
    assembling: 'stageChecking',
    validating: 'stageChecking',
    admitting: 'stageChecking',
    committing: 'stageCommitting'
};
const tr = (key: string, params?: Record<string, string | number>) =>
    projectKinds.some(kind => kind === key) ? projectKindLabel(key) : t('hub.' + key, params);
/** Rundown 走地图编辑器的导出确认（按关选择、房间闭包）：社区页把作者带到地图并打开发布那一项。 */
type RundownPublisher = (
    rundown: MapRundown,
    documentId: string,
    expeditionId: string | undefined,
    navigate: (href: string) => Promise<unknown>
) => Promise<unknown>;
/** 预览归条目所属的功能：固定类型的编辑器传自己的预览，社区页传按类型分派的预览。 */
type Options = {
    preview: () => Promise<ProjectPreview>;
    publishRundown: () => Promise<RundownPublisher>;
    navigate: (href: string) => Promise<unknown>;
    signal: AbortSignal;
    onDirtyChange?: (dirty: boolean) => void;
    onPublished?: () => void;
    buildContentPack?: (item: LibraryProject, identity: PackIdentity, signal: AbortSignal) => Promise<ContentPackOutput>;
    /** 发布前由条目所属功能补齐快照（行为先发布它锁定的本机模块版本）；社区页按类型分派。 */
    preparePublication?: (item: LibraryProject, signal: AbortSignal) => Promise<LibraryProject>;
};
type Row = {
    id: string;
    name: string;
    kind?: ProjectKind;
    project?: LibraryProject;
    localMap?: boolean;
    author?: string;
    description?: string;
    created?: number;
};
type ProjectStore = RundownLibrary;
interface PublicationChecks {
    checks: string[];
    warnings: string[];
}
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
function publicationChecks(value: unknown): PublicationChecks {
    if (!isRecord(value) || !isRecord(value.checks) || !stringList(value.checks.checks) || !stringList(value.checks.warnings)) throw Error(tr('loadFailed'));
    return {checks: value.checks.checks, warnings: value.checks.warnings};
}
async function withMaps<T>(action: (store: ProjectStore) => Promise<T>): Promise<T> {
    const store = await workStorage().rundowns.open();
    try {
        return await action(store);
    } finally {
        store.close();
    }
}

// 「我的作品」按种类各读各的本机库，与首页「继续工作」读的是同一批库。
async function weaponRows(): Promise<Row[]> {
    return (await readEquipment()).library.projects.map(item => ({
        id: item.id,
        name: item.state.name,
        kind: 'weapon' as const,
        project: {id: item.id, name: item.state.name, kind: 'weapon', project: item.state, sourceDocumentId: JSON.stringify([null, item.id])} as LibraryProject
    }));
}
async function rundownRows(): Promise<Row[]> {
    return (await workStorage().rundowns.heads()).sort(newestFirst).map(item => ({id: item.id, name: item.name, kind: 'rundown' as const, localMap: true}));
}
/** 敌人草稿就是发布快照（与敌人工坊的发布同一形状）。 */
async function enemyRows(): Promise<Row[]> {
    const local = await workStorage().enemies.open();
    try {
        const rows: Row[] = [];
        for (const head of await local.list()) {
            const draft = await local.get(head.id);
            if (!isRecord(draft) || typeof draft.id !== 'string' || !draft.id) continue;
            rows.push({
                id: head.id,
                name: head.name,
                kind: 'enemy',
                project: {id: localDocumentKey(head.id), sourceDocumentId: draft.id, kind: 'enemy', name: head.name, project: draft}
            });
        }
        return rows;
    } finally {
        local.close?.();
    }
}
/** 行为读出后按接口判断是普通行为还是复合模块；读不成行为图的那一条照样列出，带上原因且不能发布。 */
async function behaviorRows(): Promise<Row[]> {
    const [{readGraphDocument}, {isBehaviorModule}] = await Promise.all([import('../../forge/graph-document.ts'), import('../../forge/behavior-module.ts')]);
    return (await workStorage().behaviors.rows()).map(graphRecord).map(record => {
        const key = localDocumentKey(record.id);
        try {
            const document = readGraphDocument(JSON.parse(record.json)),
                kind = isBehaviorModule(document) ? ('behavior-module' as const) : ('behavior' as const);
            return {id: record.id, name: record.name, kind, project: {id: key, sourceDocumentId: key, kind, name: record.name, project: document}};
        } catch (error) {
            return {
                id: record.id,
                name: record.name,
                kind: 'behavior' as const,
                project: {id: key, sourceDocumentId: key, kind: 'behavior' as const, name: record.name, project: null, error: failureText(error)}
            };
        }
    });
}
async function roomRows(): Promise<Row[]> {
    return (await workStorage().rooms.heads()).map(head => ({
        id: head.id,
        name: head.name,
        kind: 'room' as const
    }));
}
async function modelRows(): Promise<Row[]> {
    return (await listComposedModels()).models.map(({model}) => ({
        id: model.reference.id,
        name: model.name,
        kind: 'model' as const,
        project: {id: model.reference.id, sourceDocumentId: model.reference.id, kind: 'model', name: model.name, project: model}
    }));
}
const localSources: {kinds: readonly ProjectKind[]; read: () => Promise<Row[]>}[] = [
    {kinds: ['weapon'], read: weaponRows},
    {kinds: ['rundown'], read: rundownRows},
    {kinds: ['enemy'], read: enemyRows},
    {kinds: ['behavior', 'behavior-module'], read: behaviorRows},
    {kinds: ['room'], read: roomRows},
    {kinds: ['model'], read: modelRows}
];
/** 一个库读不出来只影响它那一类：其余照常列出，读不出的类别连同原因一起报出。 */
async function localRows(kind: ProjectKind | ''): Promise<{rows: Row[]; failures: string[]}> {
    const sources = localSources.filter(source => !kind || source.kinds.includes(kind));
    const settled = await Promise.allSettled(sources.map(source => source.read()));
    const rows: Row[] = [],
        failures: string[] = [];
    settled.forEach((result, index) => {
        if (result.status === 'fulfilled') rows.push(...result.value);
        else failures.push(tr('localFailed', {kind: tr(sources[index]?.kinds[0] ?? ''), reason: failureText(result.reason)}));
    });
    return {rows, failures};
}

/** 预览由条目所属功能挂载进这个宿主；它只负责给预览一个有高度的位置。 */
function CommunityPreview({item, preview}: {item: LibraryProject; preview: Options['preview']}) {
    const host = useRef<HTMLDivElement>(null);
    useEffect(() => {
        let closed = false,
            dispose = () => {};
        void preview()
            .then(mount => {
                const node = host.current;
                if (!closed && node) dispose = mount(node, item);
            })
            .catch(error => {
                const node = host.current;
                if (!closed && node) {
                    node.replaceChildren();
                    notify(failureText(error), {id: 'project-hub-preview-error'});
                }
            });
        return () => {
            closed = true;
            dispose();
        };
    }, [item, preview]);
    return (
        <div
            ref={host}
            className="community-project-preview min-w-0 [&_.community-preview-stage]:h-[clamp(240px,50vh,520px)] [&_canvas]:max-w-full [&>label]:my-2 [&>label]:grid [&>label]:gap-2"
        />
    );
}

/** 自动检查报告：通过项和需要注意的项各是一组，默认都展开。 */
function PublicationChecklist({report}: {report: PublicationChecks}) {
    const line = 'flex min-w-0 items-start gap-2 px-3 text-ui-sm wrap-anywhere';
    return (
        <Accordion defaultValue={['checks', 'warnings']} className="rounded-control border border-line bg-panel">
            <AccordionItem value="checks">
                <AccordionTrigger trailing={<span className="text-ui-sm text-fg-3 tabular-nums">{report.checks.length}</span>}>
                    {t('publication.title')}
                </AccordionTrigger>
                <AccordionContent>
                    <ul className="m-0 grid list-none gap-1.5 p-0">
                        {report.checks.map(key => (
                            <li key={key} className={cn(line, 'text-fg-2')}>
                                <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-ok-ink" />
                                {t('publication.' + key)}
                            </li>
                        ))}
                    </ul>
                </AccordionContent>
            </AccordionItem>
            {report.warnings.length > 0 && (
                <AccordionItem value="warnings">
                    <AccordionTrigger trailing={<span className="text-ui-sm text-fg-3 tabular-nums">{report.warnings.length}</span>}>
                        {tr('warnings')}
                    </AccordionTrigger>
                    <AccordionContent>
                        <ul className="m-0 grid list-none gap-1.5 p-0">
                            {report.warnings.map(key => (
                                <li key={key} className={cn(line, 'text-warn')}>
                                    <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                                    {t('publication.' + key)}
                                </li>
                            ))}
                        </ul>
                    </AccordionContent>
                </AccordionItem>
            )}
        </Accordion>
    );
}

function Library({options}: {options: Options}) {
    useSyncExternalStore(onLanguageChange, getLanguage);
    const [checks, setChecks] = useState<PublicationChecks | null>(null),
        [replacesId, setReplacesId] = useState('');
    const [kind, setKind] = useState<ProjectKind | ''>(''),
        [query, setQuery] = useState(''),
        [rows, setRows] = useState<Row[]>([]),
        [selected, setSelected] = useState<LibraryProject | null>(null),
        [error, setError] = useState(''),
        [notice, setNotice] = useState(''),
        [busy, setBusy] = useState(false),
        [session, setSession] = useState<SessionResponse | null>(null),
        [publishing, setPublishing] = useState(false),
        [title, setTitle] = useState(''),
        [description, setDescription] = useState(''),
        [limit, setLimit] = useState<number | null>(null),
        [stage, setStage] = useState('');
    useEffect(() => onPublishStage(setStage), []);
    const [published, setPublished] = useState<{id: string; kind: LibraryProject['kind']} | null>(null);
    const [consent, setConsent] = useState(newConsentDraft);
    const generation = useRef(0),
        owner = useRef<string | null>(null),
        locked = useRef(false),
        operation = useRef<AbortController | null>(null);
    function invalidate() {
        generation.current++;
        operation.current?.abort();
        operation.current = null;
        locked.current = false;
    }
    useEffect(
        () =>
            onSessionChange(value => {
                const id = value?.user.id || null;
                if (id !== owner.current) {
                    if (owner.current !== null) {
                        invalidate();
                        setBusy(false);
                        setSelected(null);
                        setPublishing(false);
                        setPublished(null);
                        setLimit(null);
                        setRows([]);
                    }
                    owner.current = id;
                }
                setSession(value);
            }),
        []
    );
    useEffect(() => {
        options.onDirtyChange?.(busy || (publishing && (title !== (selected?.name || '') || description !== '')));
        return () => options.onDirtyChange?.(false);
    }, [busy, publishing, title, description, selected, options]);
    function pick(item: LibraryProject) {
        setSelected(structuredClone(item));
        setTitle(item.name);
        setDescription('');
        setPublishing(false);
        setPublished(null);
        setNotice('');
    }
    async function run(action: (signal: AbortSignal, assertActive: () => void) => Promise<void>) {
        if (locked.current || options.signal.aborted) return;
        const controller = new AbortController(),
            ticket = generation.current,
            abort = () => controller.abort();
        operation.current = controller;
        const assertActive = () => {
            controller.signal.throwIfAborted();
            options.signal.throwIfAborted();
            if (ticket !== generation.current) throw new DOMException('Project changed', 'AbortError');
        };
        options.signal.addEventListener('abort', abort, {once: true});
        locked.current = true;
        setBusy(true);
        setStage('');
        setError('');
        setNotice('');
        try {
            await action(controller.signal, assertActive);
        } catch (error) {
            if (!controller.signal.aborted && !options.signal.aborted && ticket === generation.current) setError(failureText(error));
        } finally {
            options.signal.removeEventListener('abort', abort);
            if (operation.current === controller) {
                operation.current = null;
                locked.current = false;
                setBusy(false);
            }
        }
    }
    async function load() {
        const ticket = ++generation.current;
        setError('');
        setBusy(true);
        try {
            const {rows: result, failures} = await localRows(kind);
            if (ticket !== generation.current) return;
            setRows(result);
            if (failures.length) setError(failures.join(' '));
        } catch (error) {
            if (ticket === generation.current) setError(failureText(error));
        } finally {
            if (ticket === generation.current) setBusy(false);
        }
    }
    useEffect(() => {
        setSelected(null);
        setPublishing(false);
        setPublished(null);
        setRows([]);
        setNotice('');
        load();
        return invalidate;
    }, [kind]);
    const visible = rows.filter(row => (!kind || row.kind === kind) && row.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
    async function preparePublish(item: LibraryProject, signal: AbortSignal, assertActive: () => void) {
        const prepared = options.preparePublication ? await options.preparePublication(item, signal) : item;
        assertActive();
        const snapshot = structuredClone(prepared),
            account = await projectSession(snapshot.owner ?? owner.current ?? undefined);
        assertActive();
        snapshot.owner = account.user.id;
        const data = await fetchCommunityAccount(signal);
        assertActive();
        const latest = publishedCopies(snapshot, data.shares)[0]?.id ?? '';
        const result: unknown = await projectPost(endpoints.community + '/check', {kind: snapshot.kind, project: snapshot.project}, snapshot.owner, signal);
        assertActive();
        setSelected(snapshot);
        setLimit(data.limits.jsonBytes);
        setReplacesId(latest);
        setChecks(publicationChecks(result));
        setPublished(null);
        setConsent(newConsentDraft());
        setPublishing(true);
    }
    async function choose(row: Row) {
        await run(async (signal, assertActive) => {
            if (row.kind === 'room') {
                const store = await workStorage().rooms.open();
                let archive;
                try {
                    archive = await store.snapshotOne(row.id);
                } finally {
                    store.close();
                }
                const item = await roomPublication(archive);
                assertActive();
                pick(item);
                return;
            }
            if (row.project) {
                pick(row.project);
                return;
            }
            if (row.localMap) {
                const raw = await withMaps(store => store.text(row.id));
                assertActive();
                if (!raw) throw Error(tr('empty'));
                await prepareCoordinateMigration(raw);
                assertActive();
                const parsed: unknown = JSON.parse(raw),
                    items = projectsFromData(parsed);
                if (items.length !== 1) throw Error(tr('wrongKind'));
                const item = items[0];
                if (!item) throw Error(tr('empty'));
                pick({...item, id: row.id, sourceDocumentId: JSON.stringify([null, row.id])});
                return;
            }
        });
    }
    const shareHref = published ? projectEditorPath(published.kind) + '?share=' + encodeURIComponent(published.id) : '';
    return (
        <div className="min-w-0 text-ui text-fg-2">
            {!session && (
                <Button variant="link" nativeButton={false} render={<a href="/account" />}>
                    {tr('signin')}
                </Button>
            )}
            {error && <InlineNotice tone="danger" title={error} className="my-3" />}
            {notice && <InlineNotice tone="ok" title={notice} className="my-3" />}
            {selected ? (
                <>
                    <Button
                        variant="outline"
                        size="sm"
                        className="mb-3"
                        disabled={busy}
                        onClick={() => {
                            setSelected(null);
                            setPublishing(false);
                            setNotice('');
                        }}
                    >
                        <ChevronLeft />
                        {tr('back')}
                    </Button>
                    <div className="mb-4 flex items-center justify-between gap-4 rounded-control border border-line bg-panel p-4 max-[600px]:flex-col max-[600px]:items-start">
                        <div className="flex min-w-0 items-center gap-3">
                            {(() => {
                                const look = projectLook(selected.kind);
                                return <IconTile icon={look.icon} tone={look.tone} size="lg" />;
                            })()}
                            <div className="min-w-0">
                                <h3 className="m-0 text-section wrap-anywhere text-fg-1">{selected.name}</h3>
                                <p className="mt-0.5 mb-0 text-ui-sm text-fg-3">{tr(selected.kind)}</p>
                            </div>
                        </div>
                        {!publishing && (
                            <Button
                                variant="outline"
                                className="shrink-0 max-[600px]:w-full"
                                disabled={busy || !session || !!selected.error}
                                onClick={() =>
                                    // Rundown 去地图的导出确认：跳转不经 run，否则 run 占着的离开拦截会挡住这次跳转。
                                    selected.kind === 'rundown'
                                        ? void options
                                              .publishRundown()
                                              .then(publish =>
                                                  publish(validateRundown(selected.project), selected.sourceDocumentId || '', undefined, options.navigate)
                                              )
                                              .catch(error => setError(failureText(error)))
                                        : run((signal, assertActive) => preparePublish(selected, signal, assertActive))
                                }
                            >
                                {tr('publish')}
                            </Button>
                        )}
                    </div>
                    {publishing ? (
                        <form
                            className="grid min-w-0 gap-4"
                            onSubmit={event => {
                                event.preventDefault();
                                run(async (signal, assertActive) => {
                                    // 地图与 Rundown 按块上传，每块的上限由服务器按块判；其余种类整份不能超过上限。
                                    if (
                                        !limit ||
                                        (selected.kind !== 'map' &&
                                            selected.kind !== 'rundown' &&
                                            new TextEncoder().encode(JSON.stringify(selected.project)).length > limit)
                                    )
                                        throw Error(tr('tooLarge'));
                                    const saved = readPackIdentity(publicationPackKey(selected));
                                    const archive =
                                        options.buildContentPack && saved.status === 'found'
                                            ? await contentPackZipBytes(
                                                  await options.buildContentPack(
                                                      selected,
                                                      {...saved.identity, icon: await workIcon(saved.identity.displayName, selected.kind)},
                                                      signal
                                                  )
                                              )
                                            : undefined;
                                    const account = await projectSession(selected.owner),
                                        shared = await publishConsentWork(consent, selected.project, account.csrf, signal);
                                    assertActive();
                                    const result = await publishCommunityProject(
                                        {
                                            item: {...selected, project: shared.project},
                                            title,
                                            description,
                                            replaces: replacesId || undefined,
                                            ...(archive ? {archive} : {}),
                                            consent: shared.consent
                                        },
                                        signal
                                    );
                                    assertActive();
                                    notifyPublishWarnings(result.warnings);
                                    setPublishing(false);
                                    setPublished({id: result.source.id, kind: selected.kind});
                                    setNotice(tr('published'));
                                    notify(tr('published'), {type: 'success', id: 'project-hub-published'});
                                    options.onPublished?.();
                                });
                            }}
                        >
                            <p className="m-0 text-ui-sm wrap-anywhere text-fg-3">{tr('publicHelp')}</p>
                            <CommunityPreview item={selected} preview={options.preview} />
                            {checks && <PublicationChecklist report={checks} />}
                            <p className="m-0 text-ui-sm text-fg-3">{t('community.' + (replacesId ? 'publish.update' : 'publish.new'))}</p>
                            <p className="m-0 text-ui-sm text-fg-3">{limit ? tr('limit', {size: limit / 1048576}) : tr('loading')}</p>
                            {(selected.kind === 'map' || selected.kind === 'rundown') && (
                                <>
                                    <Field className="gap-1.5">
                                        <FieldLabel required>{tr('titleField')}</FieldLabel>
                                        <FieldControl
                                            render={<Input />}
                                            name="title"
                                            value={title}
                                            required
                                            disabled={busy}
                                            onChange={event => setTitle(event.target.value)}
                                        />
                                    </Field>
                                    <Field className="gap-1.5">
                                        <FieldLabel>{tr('description')}</FieldLabel>
                                        <FieldControl
                                            render={<Textarea className="min-h-25" />}
                                            name="description"
                                            value={description}
                                            maxLength={2000}
                                            disabled={busy}
                                            onChange={event => setDescription(event.target.value)}
                                        />
                                    </Field>
                                </>
                            )}
                            <PublicationPackFields
                                key={selected.kind + ':' + selected.id}
                                item={selected}
                                build={options.buildContentPack ? (identity, signal) => options.buildContentPack!(selected, identity, signal) : undefined}
                            />
                            <PublishConsentFields draft={consent} project={selected.project} />
                            <div className="mt-2 flex flex-wrap justify-end gap-2 border-t border-line pt-4 max-[600px]:*:flex-1">
                                <Button type="button" variant="outline" disabled={busy} onClick={() => setPublishing(false)}>
                                    {tr('cancel')}
                                </Button>
                                <Button type="submit" disabled={busy || !limit}>
                                    {busy && stage && stage in publishStages ? tr(publishStages[stage]!) : replacesId ? t('community.update') : tr('publish')}
                                </Button>
                            </div>
                        </form>
                    ) : (
                        <div className="flex min-w-0 flex-wrap gap-2 max-[600px]:*:w-full">
                            {published && (
                                <>
                                    <Button variant="outline" nativeButton={false} render={<a data-published-share href={shareHref} />}>
                                        {tr('open')}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        nativeButton={false}
                                        render={<a href={endpoints.community + '/shares/' + published.id + '/download'} />}
                                    >
                                        {t('community.download')}
                                    </Button>
                                    <Button variant="outline" nativeButton={false} render={<a href={'/community?kind=' + published.kind} />}>
                                        {tr('viewCommunity')}
                                    </Button>
                                    <Input
                                        className="basis-full"
                                        readOnly
                                        aria-label={tr('open')}
                                        value={new URL(shareHref, location.origin).href}
                                        onFocus={event => event.currentTarget.select()}
                                    />
                                </>
                            )}
                        </div>
                    )}
                </>
            ) : (
                <>
                    {/* 种类和名字都是即时筛选，不另设「搜索」按钮；「刷新」重新读一遍本机作品。 */}
                    <form
                        className="my-4 flex min-w-0 flex-wrap items-center gap-2"
                        onSubmit={event => {
                            event.preventDefault();
                            load();
                        }}
                    >
                        <SelectField
                            className="w-48 max-[600px]:w-full"
                            label={tr('all')}
                            disabled={busy}
                            value={kind}
                            onValueChange={value => setKind(projectKinds.find(item => item === value) ?? '')}
                            items={[{value: '', label: tr('all')}, ...projectKinds.map(item => ({value: item, label: tr(item)}))]}
                        />
                        <SearchInput
                            className="min-w-48 flex-1"
                            label={tr('search')}
                            placeholder={tr('search')}
                            clearLabel={tr('clearSearch')}
                            disabled={busy}
                            value={query}
                            onValueChange={setQuery}
                        />
                        <Button type="submit" variant="outline" disabled={busy}>
                            <RefreshCw />
                            {tr('refresh')}
                        </Button>
                    </form>
                    {busy && !visible.length && (
                        <div aria-busy="true" className="grid gap-1">
                            <p role="status" className="sr-only">
                                {tr('loading')}
                            </p>
                            {[0, 1, 2].map(index => (
                                <Skeleton key={index} className="h-12" />
                            ))}
                        </div>
                    )}
                    {!busy && !visible.length && (
                        <Empty icon={<EmptyIllustration art={rows.length ? 'search' : 'works'} tone="neutral" />} className="my-4" title={tr('empty')} />
                    )}
                    {visible.length > 0 && (
                        <ul className="m-0 grid min-w-0 list-none gap-0.5 rounded-control border border-line bg-panel p-1">
                            {visible.map(row => {
                                const look = row.kind ? projectLook(row.kind) : null;
                                return (
                                    <li key={row.kind + ':' + row.id} className="min-w-0">
                                        <ListRow
                                            title={row.name}
                                            disabled={busy}
                                            onClick={() => choose(row)}
                                            className="min-h-12 pr-3"
                                            icon={look && <look.icon className={toneInk[look.tone]} />}
                                            trailing={<ChevronRight aria-hidden="true" className="size-4" />}
                                            secondary={[
                                                row.kind ? tr(row.kind) : '',
                                                row.project?.error ? tr('unreadable') : '',
                                                row.author,
                                                row.created ? new Date(row.created).toLocaleDateString(languageTag()) : '',
                                                row.description
                                            ]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        />
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </>
            )}
        </div>
    );
}

export function ProjectHub({options}: {options: Options}) {
    useSyncExternalStore(onLanguageChange, getLanguage);
    return <Library options={options} />;
}
