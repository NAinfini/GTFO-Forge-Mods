import {workOriginOf} from '../../forge/published-project-identity.ts';
import {behaviorTemplateName} from '../../forge/behavior-name.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {logicHomeDataResources, logicEditorDataResources} from '../../forge/lib/data-resource-paths.ts';
import {lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useLocation, useNavigate} from '@tanstack/react-router';
import {BookOpen, Copy, Eye, FileDown, MapPinned, RefreshCw, Trash2, Workflow} from 'lucide-react';
import {LogicLoading} from './logic-loading.tsx';
import {getLanguage, languageTag, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {createGraphDocument, readGraphDocument, type GraphDocument, type GraphPosition} from '../../forge/graph-document.ts';
import {forgeTemplatesByGroup, instantiateForgeTemplate, templateCopy} from '../../forge/template-library.ts';
import {documentKeyId, flushAndAssertDocumentSaved, type DocumentStore} from '../../shared/storage/document-store.ts';
import {localDocumentKey} from '../../shared/storage/equipment-heads.ts';
import {loadPublishedProject, publishedProjectMetadata} from '../../shared/api/published-projects.ts';
import {Button} from '../../shared/ui/button.tsx';
import {PublishedStart} from '../../shared/ui/published-project-picker.tsx';
import {deleteWork, removeWithConfirm, type WorkRemoval} from '../../shared/ui/recycle-bin.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {HoverCard, HoverCardContent, HoverCardTrigger} from '../../shared/ui/hover-card.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {WorksHome} from '../../shared/ui/works-home.tsx';
import {blankStart} from '../../shared/editor/assistant/assistant-host.ts';
import {tutorialStart} from './logic-assistant-catalog.ts';
import {showWhereUsed, usesImpact} from '../where-used/where-used-button.tsx';
import {logicText as text} from './logic-copy.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {logicErrorMessage, logicReadFailureMessage} from './logic-errors.ts';
import type {LogicSession} from './logic-editor.tsx';
import {templateGroupLook as groupLook} from './template-group-look.ts';
import {backupErrorText, restoreBackupWithPrompts} from '../../shared/editor/backup-restore.ts';
import {backupFileAccept} from '../../shared/storage/project-file.ts';
import {openGraphDocumentStore, readLogicWorkHeads, type LogicWorkHead} from './logic-store.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {forgeTemplates, pickableTemplates} from './template-catalog.ts';
import {FilterChips, ToneBadge} from '../../shared/visual/pieces.tsx';
import {FilterBar} from '../../shared/ui/filter-bar.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {LazyTutorialBrowser} from './tutorials/tutorial-browser-lazy.tsx';
import './logic-home.css';

const loadBehaviorEditor = async () => {
    await preloadDataResources(logicEditorDataResources);
    return import('./logic-page-editor.tsx');
};
const loadTemplatePicker = async () => {
    await preloadDataResources(logicEditorDataResources);
    return import('./template-picker.tsx');
};
const BehaviorEditor = lazy(() => loadBehaviorEditor().then(module => ({default: module.BehaviorEditor})));

// 行为编辑器页（FORGE-FRAMEWORK §4.5 W3）：`/logic` 是首页（我的作品、官方模板、回收区，与其它工坊同一个
// `WorksHome`），`?document=` 打开一份，`?share=` 把社区里的一份复制进本机再打开。打开后的编辑器是共享外壳（logic-editor.tsx）。

type Head = LogicWorkHead;
// 地址只带作品 id（与地图一致）；本机存储的复合键在这里还原。
const documentKey = (search: string) => {
    const id = new URLSearchParams(search).get('document');
    return id ? localDocumentKey(documentKeyId(id)) : null;
};

/** 同名的几份靠保存时间区分：一般到分钟，同一分钟里存过两份同名的才写到秒。 */
function savedTimes(rows: Head[]) {
    const options = {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'} as const;
    const toMinute = new Intl.DateTimeFormat(languageTag(), options),
        toSecond = new Intl.DateTimeFormat(languageTag(), {...options, second: '2-digit'});
    const minutes = rows.map(row => JSON.stringify([row.name, toMinute.format(row.updatedAt)]));
    const counts = new Map<string, number>();
    for (const minute of minutes) counts.set(minute, (counts.get(minute) ?? 0) + 1);
    return new Map(rows.map((row, index) => [row.key, (counts.get(minutes[index]!) === 1 ? toMinute : toSecond).format(row.updatedAt)]));
}

export function LogicEditorPage() {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    // 离开时地址已经是下一页的了，那个查询不属于这一页。
    const routerNavigate = useNavigate(),
        search = useLocation({select: value => (value.pathname === '/logic' ? value.searchStr : null)});
    const navigation = useRef({search, revision: 0});
    if (navigation.current.search !== search) navigation.current = {search, revision: navigation.current.revision + 1};
    // 本机库与这一页的寿命一起开关；热更新或重新挂载时换一份新的，旧的关掉。
    const [opened, setOpened] = useState<{store: DocumentStore<GraphDocument>; signal: AbortSignal} | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const upload = useRef<HTMLInputElement>(null);
    const importBusy = useRef(false),
        activeImport = useRef<AbortController | null>(null);
    // Back/Forward and opening another work invalidate this import even when the page stays mounted.
    useLayoutEffect(() => () => activeImport.current?.abort(), [search]);
    useEffect(() => {
        const lifetime = new AbortController();
        let documents: DocumentStore<GraphDocument> | null = null;
        preloadDataResources(logicHomeDataResources, lifetime.signal)
            .then(() => {
                lifetime.signal.throwIfAborted();
                return openGraphDocumentStore();
            })
            .then(
                value => {
                    if (lifetime.signal.aborted) {
                        value.close();
                        return;
                    }
                    documents = value;
                    setOpened({store: value, signal: lifetime.signal});
                },
                error => {
                    if (!lifetime.signal.aborted) setFailure(logicErrorMessage(error));
                }
            );
        return () => {
            lifetime.abort();
            setOpened(null);
            documents?.close();
        };
    }, []);
    const store = opened?.store ?? null,
        signal = opened?.signal;
    const fail = (error: unknown) => {
        if (!signal?.aborted) {
            console.warn('Behavior editor operation failed', error);
            notify(logicErrorMessage(error), {id: 'logic-error'});
        }
    };
    const key = search === null ? null : documentKey(search),
        share = search === null ? null : new URLSearchParams(search).get('share');
    const open = (next: string | null) => routerNavigate({to: '/logic', search: next ? {document: documentKeyId(next)} : {}} as never);
    async function create(document?: GraphDocument, tutorialId?: string, operationSignal?: AbortSignal) {
        if (!store) return;
        const origin = navigation.current.revision;
        const value = document ?? createGraphDocument(crypto.randomUUID(), 'logic');
        const created = await store.create(value);
        await flushAndAssertDocumentSaved(store, created);
        if (tutorialId) {
            // Creating a copy can wait for local storage. A newer navigation owns the screen; keep the successfully saved copy without dragging the author back.
            if (signal?.aborted || operationSignal?.aborted || navigation.current.revision !== origin) return;
            await routerNavigate({to: '/logic', search: {document: documentKeyId(created), tutorial: tutorialId, tutorialExample: tutorialId}} as never);
        } else await open(created);
    }
    const run = (operation: () => Promise<unknown>) => {
        void operation().catch(fail);
    };
    // 社区里的一份：它锁定的模块版本先进本机库，再复制成自己的一份打开。
    useEffect(() => {
        if (!opened || !share) return;
        const {store, signal} = opened;
        run(async () => {
            try {
                const metadata = await publishedProjectMetadata(share, signal);
                if (metadata.kind !== 'behavior' && metadata.kind !== 'behavior-module') throw new Error(t('projects.invalid'));
                const published = await loadPublishedProject(share, metadata.kind, signal),
                    project = readGraphDocument(published.item.project);
                const copy = structuredClone(project);
                copy.id = crypto.randomUUID();
                copy.origin = workOriginOf(published.metadata);
                const created = await store.create(copy);
                await flushAndAssertDocumentSaved(store, created);
                await routerNavigate({to: '/logic', search: {document: documentKeyId(created)}, replace: true} as never);
            } catch (error) {
                // The page waits on `share` while it copies; a copy that failed leaves for the library, the toast says why.
                if (!signal.aborted) await routerNavigate({to: '/logic', search: {}, replace: true} as never);
                throw error;
            }
        });
    }, [opened, share]);
    async function importFile(file: File) {
        if (!store || !signal || importBusy.current) return;
        importBusy.current = true;
        const operation = new AbortController();
        activeImport.current = operation;
        const abort = () => operation.abort();
        signal.addEventListener('abort', abort, {once: true});
        if (signal.aborted) abort();
        try {
            // 和设置页恢复同一个读取器与合并恢复；恰好多出一件行为时直接打开它。
            const before = new Set((await store.list()).map(row => row.key));
            if (!(await restoreBackupWithPrompts(file))) return;
            const added = (await store.list()).filter(row => !before.has(row.key));
            if (added.length === 1 && !operation.signal.aborted) await open(added[0]!.key);
        } catch (error) {
            if (!operation.signal.aborted) throw Error(backupErrorText(error), {cause: error});
        } finally {
            signal.removeEventListener('abort', abort);
            if (activeImport.current === operation) activeImport.current = null;
            importBusy.current = false;
        }
    }
    const files: LogicSession['files'] = {
        create: (document, tutorialId, operationSignal) => create(document, tutorialId, operationSignal).catch(fail),
        open: key => void open(key),
        tutorialId: search === null ? undefined : (new URLSearchParams(search).get('tutorial') ?? undefined),
        exampleTutorialId: search === null ? undefined : (new URLSearchParams(search).get('tutorialExample') ?? undefined),
        selectTutorial: id => {
            if (key)
                run(() =>
                    routerNavigate({
                        to: '/logic',
                        search: {
                            document: documentKeyId(key),
                            ...(id ? {tutorial: id} : {}),
                            ...(search && new URLSearchParams(search).get('tutorialExample')
                                ? {tutorialExample: new URLSearchParams(search).get('tutorialExample')}
                                : {})
                        },
                        replace: true
                    } as never)
                );
        },
        importFile: () => upload.current?.click(),
        template: (id?: string) =>
            run(async () => {
                if (!signal) return;
                const document = await (await loadTemplatePicker()).showTemplatePicker({signal, initialTemplateId: id});
                if (document) await create(document);
            })
    };
    const inputs = (
        <input
            ref={upload}
            type="file"
            accept={backupFileAccept}
            data-logic-file="document"
            hidden
            onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) run(() => importFile(file));
            }}
        />
    );
    if (failure)
        return (
            <main className="logic-editor logic-home flex min-h-0 flex-1 flex-col" data-page="logic" data-status="error">
                <StatusPage
                    size="area"
                    kind="failed"
                    title={t('site.worksLoadFailed')}
                    body={failure}
                    actions={
                        <Button onClick={() => window.location.reload()}>
                            <RefreshCw />
                            {t('status.client.reload')}
                        </Button>
                    }
                />
            </main>
        );
    if (!store || share)
        return (
            <main className="logic-editor logic-home flex min-h-0 flex-1 flex-col" data-page="logic" data-status="loading" aria-busy="true">
                <LogicLoading />
            </main>
        );
    if (key)
        return (
            <div className="logic-editor" data-page="logic" data-status="ready" data-view="editor">
                <Suspense fallback={<LogicLoading shape="editor" />}>
                    <BehaviorEditor key={key} store={store} documentKey={key} files={files} signal={opened!.signal} onBack={() => void open(null)} />
                </Suspense>
                {inputs}
            </div>
        );
    return (
        <LogicHome store={store} files={files} onOpen={key => void open(key)} onDropFile={file => run(() => importFile(file))}>
            {inputs}
        </LogicHome>
    );
}

// ---- 首页 ----

// 画布上一张卡片的大小，存下来的位置就按它算。
const previewCard = {width: 200, height: 64};
/** 作品卡与模板卡上的图：行为自己的布局按比例缩小，同样的卡片、同样的位置和连线，不画文档里没有的东西。 */
function RecentPreview({document}: {document: Pick<GraphDocument, 'graph' | 'layout'> | undefined}) {
    const at = document?.layout.nodes ?? {};
    const cards = (document?.graph.nodes ?? []).map(node => at[node.id]).filter((spot): spot is GraphPosition => !!spot);
    if (!cards.length)
        return (
            <span className="logic-recent-preview" data-empty="true" aria-hidden="true">
                <Workflow />
            </span>
        );
    const left = Math.min(...cards.map(spot => spot.x)),
        top = Math.min(...cards.map(spot => spot.y));
    const right = Math.max(...cards.map(spot => spot.x)) + previewCard.width,
        bottom = Math.max(...cards.map(spot => spot.y)) + previewCard.height;
    const pad = 40,
        box = [left - pad, top - pad, right - left + pad * 2, bottom - top + pad * 2].map(Math.round).join(' ');
    const wire = (from: GraphPosition, to: GraphPosition) => {
        const start = {x: from.x + previewCard.width, y: from.y + previewCard.height / 2},
            end = {x: to.x, y: to.y + previewCard.height / 2};
        const bend = Math.max(36, Math.abs(end.x - start.x) / 2);
        return `M${start.x} ${start.y}C${start.x + bend} ${start.y} ${end.x - bend} ${end.y} ${end.x} ${end.y}`;
    };
    return (
        <svg className="logic-recent-preview" viewBox={box} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            {(document?.graph.edges ?? []).map((edge, index) => {
                const from = at[edge.from.node],
                    to = at[edge.to.node];
                return from && to && <path key={index} className="logic-recent-wire" d={wire(from, to)} vectorEffect="non-scaling-stroke" />;
            })}
            {(document?.graph.nodes ?? []).map(node => {
                const spot = at[node.id];
                return (
                    spot && (
                        <g key={node.id}>
                            <rect
                                className="logic-recent-card-mark"
                                x={spot.x}
                                y={spot.y}
                                width={previewCard.width}
                                height={previewCard.height}
                                rx={10}
                                vectorEffect="non-scaling-stroke"
                            />
                            <rect className="logic-recent-card-tick" x={spot.x} y={spot.y + 6} width={6} height={previewCard.height - 12} rx={3} />
                        </g>
                    )
                );
            })}
        </svg>
    );
}

/** 首页：与地图、敌人、武器、房间工坊同一个 `WorksHome`——「我的作品」（改名、在哪用到、复制、下载、删除进回收区）
 *  与「官方模板」（点模板立即建成并保存；只查看或先调值走独立的「预览」入口）。 */
function LogicHome({
    store,
    files,
    onOpen,
    onDropFile,
    children
}: {
    store: DocumentStore<GraphDocument>;
    files: LogicSession['files'];
    onOpen: (key: string) => void;
    onDropFile: (file: File) => void;
    children: React.ReactNode;
}) {
    const [rows, setRows] = useState<Head[] | null>(null),
        [error, setError] = useState<string | undefined>();
    const [query, setQuery] = useState(''),
        [group, setGroup] = useState(''),
        [tutorials, setTutorials] = useState(false);
    const [lifetime] = useState(() => new AbortController());
    useEffect(() => () => lifetime.abort(), [lifetime]);
    const language = getLanguage();
    const navigate = useNavigate();
    async function list() {
        setRows(await readLogicWorkHeads(store));
        setError(undefined);
    }
    useEffect(() => {
        void list().catch(caught => {
            setRows([]);
            setError(logicErrorMessage(caught));
        });
        return store.subscribe(() => {
            void list().catch(caught => setError(logicErrorMessage(caught)));
        });
    }, [store]);
    // 卡片上的图用列表已经读回的布局；读不出来的只是没有图，打开时编辑器会说明原因。
    const all = useMemo(() => rows ?? [], [rows]),
        saved = useMemo(() => savedTimes(all), [all, language]);
    const run = (operation: () => Promise<unknown>) => void operation().catch(caught => notify(logicErrorMessage(caught), {id: 'logic-error'}));
    const documentOf = async (key: string) => {
        const value = await store.get(key);
        if (!value) throw Error(text('missingDocument'));
        return readGraphDocument(value);
    };
    const rename = (key: string, name: string) =>
        run(async () => {
            const document = await documentOf(key);
            if (document.name === name) return;
            store.edit(key, {...document, name});
            await store.flush(key);
        });
    // 删除不再问一遍：进回收区，给「撤销」；还挂在关卡上的先列出用在哪。读不出来的那份查不到用在哪，
    // 确认时照实说明，删除按存储键删设备上那一行，不读文档。
    const removal = (row: Head): WorkRemoval => ({
        impact: async () => {
            if (row.readError !== undefined) return [{code: 'unreadable', text: ''}];
            return usesImpact({kind: 'behavior', documentId: (await documentOf(row.key)).id});
        },
        run: async () => {
            const removed = await deleteWork({
                name: behaviorDisplayName(row),
                source: store,
                remove: () => store.remove(row.key),
                onRestored: () => void list()
            });
            if (removed) await list();
            return removed;
        }
    });
    const remove = (row: Head) => run(() => removeWithConfirm(behaviorDisplayName(row), shell('deleteBehavior'), removal(row)));
    const copyOf = async (row: Head) => {
        const copy = structuredClone(await documentOf(row.key));
        copy.id = crypto.randomUUID();
        const created = await store.create(copy);
        await store.flush(created);
    };
    const duplicate = (row: Head) => run(() => copyOf(row));
    const backup = async (row: Head) => {
        const document = await documentOf(row.key);
        const {downloadWorkBackup} = await import('../../shared/storage/all-backup.ts');
        await downloadWorkBackup({kind: 'behavior', id: documentKeyId(row.key), document}, behaviorDisplayName(document));
    };
    const download = (row: Head) => run(() => backup(row));
    const references = (row: Head) =>
        run(async () => {
            const document = await documentOf(row.key);
            await showWhereUsed({kind: 'behavior', documentId: document.id}, behaviorDisplayName(row));
        });
    const groups = useMemo(() => forgeTemplatesByGroup(pickableTemplates()), []);
    const templatePictures = useMemo(() => new Map(forgeTemplates().map(template => [template.id, template.document])), []);
    const needle = query.trim().normalize('NFKC').toLocaleLowerCase();
    const templates = groups
        .filter(row => !group || row.group === group)
        .flatMap(row => row.templates)
        .filter(
            template =>
                !needle ||
                [...Object.values(template.label), ...Object.values(template.description)].some(value =>
                    value.normalize('NFKC').toLocaleLowerCase().includes(needle)
                )
        );
    const filtered = !!needle || !!group;
    return (
        <main
            className="logic-editor logic-home flex min-h-0 flex-1 flex-col"
            data-page="logic"
            data-status={rows ? 'ready' : 'loading'}
            data-view="home"
            aria-busy={!rows}
        >
            <WorksHome
                id="logic"
                kind="behavior"
                title={shell('homeTitle')}
                loading={!rows}
                error={error}
                commandStart={(key, name) => {
                    // A tutorial's example opens with its tutorial beside it, as the guide's own button opens it.
                    if (key.startsWith(tutorialStart)) {
                        run(async () => {
                            const tutorial = (await import('./tutorials/tutorial-catalog.ts')).findBehaviorTutorial(key.slice(tutorialStart.length));
                            if (!tutorial) throw Error(text('missingDocument'));
                            const document = instantiateForgeTemplate(tutorial.example, crypto.randomUUID());
                            if (name?.trim()) document.name = name.trim();
                            await files.create(document, tutorial.id);
                        });
                        return true;
                    }
                    const template = forgeTemplates().find(row => row.id === key);
                    if (!template && key !== blankStart) return false;
                    const document = template ? instantiateForgeTemplate(template, crypto.randomUUID()) : createGraphDocument(crypto.randomUUID(), 'logic');
                    if (name?.trim()) document.name = name.trim();
                    files.create(document);
                    return true;
                }}
                onNew={() => files.create()}
                onImport={() => files.importFile()}
                onDropFile={onDropFile}
                community={
                    <PublishedStart
                        kind="behavior"
                        preview={() => import('./behavior-preview.tsx').then(module => module.mountBehaviorPreview)}
                        onShare={id => void navigate({to: '/logic', search: {share: id}} as never)}
                    />
                }
                recycleBin={{source: store, onRestored: () => void list()}}
                worksEmpty={shell('worksEmpty')}
                worksData={{'data-logic-works': ''}}
                works={all.map(row => {
                    const preview = row.graph && row.layout ? {graph: row.graph, layout: row.layout} : undefined,
                        cards = preview?.graph.nodes.length;
                    return {
                        key: row.key,
                        name: behaviorDisplayName(row),
                        sourcePublication: row.origin?.id,
                        metaMultiline: true,
                        meta: (
                            <>
                                {behaviorTemplateName(row, forgeTemplates()) && (
                                    <span className="block" data-based-on="">
                                        {t('common.basedOn.template', {name: behaviorTemplateName(row, forgeTemplates())!})}
                                    </span>
                                )}
                                {[cards === undefined ? '' : shell('behaviorCards', {count: String(cards)}), saved.get(row.key)].filter(Boolean).join(' · ')}
                                {row.readError !== undefined && (
                                    <span className="block text-danger-ink" data-logic-read-error="">
                                        {logicReadFailureMessage(row.readError, behaviorDisplayName(row))}
                                    </span>
                                )}
                            </>
                        ),
                        media: <RecentPreview document={preview} />,
                        data: {'data-logic-open-document': row.key},
                        onOpen: () => onOpen(row.key),
                        unreadable: row.readError === undefined ? undefined : logicReadFailureMessage(row.readError, behaviorDisplayName(row)),
                        onRename: row.readError === undefined ? (name: string) => rename(row.key, name) : undefined,
                        onBackup: row.readError === undefined ? () => backup(row) : undefined,
                        onDuplicate: row.readError === undefined ? () => copyOf(row) : undefined,
                        removal: removal(row),
                        actions: [
                            // 读不出来的那份只能删除：用在哪、复制、下载都要先读出文档。
                            {
                                id: 'references',
                                label: t('site.worksUsedWhereAction'),
                                icon: <MapPinned />,
                                disabled: row.readError !== undefined,
                                onSelect: () => references(row)
                            },
                            {id: 'copy', label: t('site.worksCopy'), icon: <Copy />, disabled: row.readError !== undefined, onSelect: () => duplicate(row)},
                            {
                                id: 'download',
                                label: shell('downloadBehavior'),
                                icon: <FileDown />,
                                disabled: row.readError !== undefined,
                                onSelect: () => download(row)
                            },
                            {
                                id: 'delete',
                                label: shell('deleteBehavior'),
                                icon: <Trash2 />,
                                danger: true,
                                data: {'data-logic-delete-document': row.key},
                                onSelect: () => remove(row)
                            }
                        ]
                    };
                })}
                templatesAside={
                    <div className="flex items-center gap-2">
                        <span className="font-mono text-label tabular-nums text-fg-3">
                            {shell('templatesShown', {shown: String(templates.length), total: String(pickableTemplates().length)})}
                        </span>
                        <Button size="xs" variant="outline" onClick={() => setTutorials(true)} data-logic-tutorials="">
                            <BookOpen />
                            {shell('panelGuide')}
                        </Button>
                        <Button size="xs" variant="outline" onClick={() => files.template()} data-logic-template-preview="">
                            <Eye />
                            {t('logic.templatePreview')}
                        </Button>
                    </div>
                }
                templatesToolbar={
                    <FilterBar
                        search={
                            <SearchInput
                                value={query}
                                onValueChange={setQuery}
                                label={text('templateSearch')}
                                clearLabel={shell('clearSearch')}
                                shortcutKey="/"
                                placeholder={text('templateSearch')}
                                className="w-full"
                            />
                        }
                        controls={
                            <FilterChips
                                label={shell('templateGroupLabel')}
                                value={group || null}
                                onChange={next => setGroup(next ?? '')}
                                items={groups.map(row => ({
                                    value: row.group,
                                    label: text(`templateGroup.${row.group}` as Parameters<typeof text>[0]),
                                    count: row.templates.length,
                                    ...groupLook(row.group)
                                }))}
                            />
                        }
                        tags={group ? [{key: 'group', label: text(`templateGroup.${group}` as Parameters<typeof text>[0]), onRemove: () => setGroup('')}] : []}
                    />
                }
                templates={templates.map(template => ({
                    key: template.id,
                    title: templateCopy(template.label, language),
                    // One line on the card; what the template does opens on hover (and is read with the card by screen readers).
                    meta: (
                        <HoverCard>
                            <HoverCardTrigger delay={250} render={<span className="flex min-w-0 items-center gap-2" data-logic-template-meta="" />}>
                                <ToneBadge {...groupLook(template.group)}>{text(`templateGroup.${template.group}` as Parameters<typeof text>[0])}</ToneBadge>
                                <span className="truncate">{shell('behaviorCards', {count: String(template.document.graph.nodes.length)})}</span>
                                <span className="sr-only">{templateCopy(template.description, language)}</span>
                            </HoverCardTrigger>
                            <HoverCardContent
                                side="bottom"
                                align="start"
                                className="w-72 text-ui-sm leading-relaxed text-fg-2"
                                data-logic-template-description=""
                            >
                                {templateCopy(template.description, language)}
                            </HoverCardContent>
                        </HoverCard>
                    ),
                    media: <RecentPreview document={templatePictures.get(template.id)} />,
                    data: {'data-logic-template': template.id},
                    onUse: () => files.create(instantiateForgeTemplate(template, crypto.randomUUID()))
                }))}
                templatesEmpty={
                    <Empty
                        icon={<EmptyIllustration compact art="search" tone="behavior" />}
                        title={text('templateNoResults')}
                        description={filtered ? shell('templatesClearHint') : undefined}
                    />
                }
            >
                {children}
            </WorksHome>
            <DialogShell open={tutorials} onOpenChange={setTutorials} size="lg" title={shell('panelGuide')}>
                <LazyTutorialBrowser
                    signal={lifetime.signal}
                    onError={error => notify(logicErrorMessage(error), {id: 'logic-error'})}
                    onCreate={async (document, tutorialId, signal) => {
                        await files.create(document, tutorialId, signal);
                        setTutorials(false);
                    }}
                />
            </DialogShell>
        </main>
    );
}
