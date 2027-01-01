/**
 * /enemy-editor：敌人工坊。没有 ?project= 时是作品页（我的敌人、原版敌人模板、回收区）；有就进编辑器。
 * ?share= 是社区作品：导入成这台设备上的副本后打开。
 */
import {workOriginOf} from '../../forge/published-project-identity.ts';
import * as React from 'react';
import {useQuery} from '@tanstack/react-query';
import {useRouter, useSearch} from '@tanstack/react-router';
import {Copy, MapPinned, RefreshCw, Skull, Trash2} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {PageLoading} from '../../shared/ui/loading-state.tsx';
import {confirmDeleteUnreadable, deleteWork, removeWithConfirm, type WorkRemoval} from '../../shared/ui/recycle-bin.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {PreviewImage, WorkPreviewImage, WorksHome} from '../../shared/ui/works-home.tsx';
import {showWhereUsed, usesImpact} from '../where-used/where-used-button.tsx';
import {useWorkCaptureFailures, useWorkCaptureImages} from '../../shared/ui/work-capture-images.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import {backupErrorText, restoreBackupWithPrompts} from '../../shared/editor/backup-restore.ts';
import {backupFileAccept} from '../../shared/storage/project-file.ts';
import {loadPublishedProject} from '../../shared/api/published-projects.ts';
import {PublishedStart} from '../../shared/ui/published-project-picker.tsx';
import {editedCount, prototypeById, prototypeChoices} from '../../forge/enemy/enemy-editor-model.ts';
import {variantVersionLabel, prototypeName} from './enemy-choice-labels.ts';
import {EnemyWorkspace, enemySourcesQuery, type EnemyStorageProblem, type EnemyWorkRow} from './enemy-workspace.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {enemyHomeDataResources, enemyEditorDataResources} from '../../forge/lib/data-resource-paths.ts';
import './enemy-editor.css';
import {errorMessage} from '../../forge/json.ts';

const loadEnemyEditor = async () => {
    await preloadDataResources(enemyEditorDataResources);
    return import('./enemy-editor.tsx');
};
const EnemyEditor = React.lazy(() => loadEnemyEditor().then(module => ({default: module.EnemyEditor})));
const enemyProjectParam = documentKeyId;

const report = (error: unknown) => notify(errorMessage(error), {id: 'enemy-editor-start'});

/** 地址里的作品认本机库 id，也认作品自己的 id（行为编辑器「回到」带回来的就是它）。 */
const findRow = (workspace: EnemyWorkspace, param: string) =>
    workspace.rows.find(row => enemyProjectParam(row.key) === param || row.draft.id === param) ?? null;

export function EnemyEditorPage() {
    const router = useRouter();
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const {project, share} = useSearch({strict: false}) as {project?: string; share?: string};
    const sources = useQuery({
        ...enemySourcesQuery,
        queryFn: async (context: {signal: AbortSignal}) => {
            await preloadDataResources(enemyHomeDataResources, context.signal);
            return enemySourcesQuery.queryFn(context);
        }
    });
    const [opened, setOpened] = React.useState<{workspace?: EnemyWorkspace; error?: unknown}>({});
    const [attempt, setAttempt] = React.useState(0);
    React.useEffect(() => {
        if (!sources.data) return;
        let closed = false,
            workspace: EnemyWorkspace | undefined;
        setOpened({});
        EnemyWorkspace.open(sources.data).then(
            value => {
                if (closed) {
                    value.close();
                    return;
                }
                workspace = value;
                setOpened({workspace: value});
            },
            error => {
                if (!closed) setOpened({error});
            }
        );
        return () => {
            closed = true;
            workspace?.close();
        };
    }, [sources.data, attempt]);
    const workspace = opened.workspace;
    React.useSyncExternalStore(workspace?.subscribe ?? noSubscribe, workspace?.snapshot ?? zero, workspace?.snapshot ?? zero);

    const go = React.useCallback(
        (param: string | undefined, replace = false) =>
            void router.navigate({
                to: '/enemy-editor',
                search: (previous: Record<string, unknown>) => ({...previous, project: param, share: undefined}),
                replace
            }),
        [router]
    );
    const openKey = React.useCallback((key: string) => go(enemyProjectParam(key)), [go]);
    const shareKey = React.useCallback(
        (id: string) =>
            void router.navigate({to: '/enemy-editor', search: (previous: Record<string, unknown>) => ({...previous, project: undefined, share: id})}),
        [router]
    );
    const [busy, setBusy] = React.useState(false);
    const create = React.useCallback(
        (prototypeId: string, variant?: string, name?: string) => {
            if (!workspace || busy) return;
            setBusy(true);
            void workspace
                .create(prototypeId, variant, name)
                .then(openKey, report)
                .finally(() => setBusy(false));
        },
        [workspace, busy, openKey]
    );

    // 社区作品：导入成副本再打开；不成就回到作品页并说原因。
    React.useEffect(() => {
        if (!workspace || !share) return;
        const controller = new AbortController();
        void (async () => {
            const published = await loadPublishedProject(share, 'enemy', controller.signal);
            const key = await workspace.import(published.item.project, workOriginOf(published.metadata));
            if (!controller.signal.aborted) go(enemyProjectParam(key), true);
        })().catch(error => {
            if (!controller.signal.aborted) {
                report(error);
                go(undefined, true);
            }
        });
        return () => controller.abort();
    }, [workspace, share, go]);

    const row = workspace && project ? findRow(workspace, project) : null;
    React.useEffect(() => {
        if (workspace && project && !share && !row) {
            report(Error(t('projects.invalid')));
            go(undefined, true);
        }
    }, [workspace, project, share, row, go]);

    const error = sources.error ?? opened.error;
    return (
        <div
            data-page-body="enemy-editor"
            lang={language}
            aria-busy={!workspace && !error}
            className="enemy-editor flex min-h-0 w-full flex-col bg-page text-fg-1"
        >
            {workspace && !share ? (
                row ? (
                    <React.Suspense fallback={<PageLoading editor label={t('enemy.loading')} />}>
                        <EnemyEditor
                            key={row.key}
                            workspace={workspace}
                            documentKey={row.key}
                            onOpen={openKey}
                            onBack={() => {
                                void workspace.refresh();
                                go(undefined);
                            }}
                        />
                    </React.Suspense>
                ) : project ? null : (
                    <EnemyStart workspace={workspace} busy={busy} onCreate={create} onOpen={openKey} onShare={shareKey} />
                )
            ) : error ? (
                <StatusPage
                    size="area"
                    kind="failed"
                    title={t('enemy.failed')}
                    body={errorMessage(error)}
                    actions={
                        <Button
                            onClick={() => {
                                if (sources.error) void sources.refetch();
                                else setAttempt(value => value + 1);
                            }}
                        >
                            <RefreshCw />
                            {t('enemy.retry')}
                        </Button>
                    }
                />
            ) : (
                <PageLoading editor={!!project} label={t('enemy.loading')} />
            )}
        </div>
    );
}

const noSubscribe = () => () => {};
const zero = () => 0;

/** 原版敌人的缩略图是方形的，画在这个底色的舞台上；放进 4:3 的卡片时两侧用同一底色补齐，不露出深色竖带。 */
function ThumbnailBackdrop({children}: {children: React.ReactNode}) {
    return <span className="block size-full bg-[#20292c]">{children}</span>;
}

/** 读不出来的作品：说清楚发生了什么，并给一个真的能把它清掉的动作（永久删除，先确认）。 */
const brokenRemoval = (workspace: EnemyWorkspace, {key, name, detail}: EnemyStorageProblem): WorkRemoval => ({
    impact: async () => [{code: 'unreadable', text: detail}],
    run: async () => {
        const removed = await deleteWork({
            name,
            remove: () => workspace.store.remove(key),
            source: workspace.store,
            onRestored: () => void workspace.refresh()
        });
        if (removed) await workspace.refresh();
        return removed;
    }
});
function StorageProblems({workspace}: {workspace: EnemyWorkspace}) {
    if (!workspace.problems.length) return null;
    const remove = async (problem: EnemyStorageProblem) => {
        if (await confirmDeleteUnreadable(problem.name, t('common.action.delete'))) await brokenRemoval(workspace, problem).run();
    };
    return (
        <InlineNotice
            tone="danger"
            title={t('enemy.storageProblem')}
            description={
                <>
                    <p className="m-0">{t('enemy.storageProblemHelp')}</p>
                    <ul className="m-0 mt-2 grid list-none gap-2 p-0">
                        {workspace.problems.map(problem => (
                            <li key={problem.key} className="grid gap-1.5">
                                <span className="break-words text-ui-sm">
                                    {problem.name}：{problem.detail}
                                </span>
                                <Button
                                    size="xs"
                                    variant="destructive"
                                    className="justify-self-start"
                                    data-action="delete-unreadable"
                                    onClick={() => void remove(problem).catch(report)}
                                >
                                    <Trash2 />
                                    {t('enemy.deleteUnreadable')}
                                </Button>
                            </li>
                        ))}
                    </ul>
                </>
            }
        />
    );
}

/** 点原版敌人模板立即创建并保留作品；删除进回收区，可撤销。 */
function EnemyStart({
    workspace,
    busy,
    onCreate,
    onOpen,
    onShare
}: {
    workspace: EnemyWorkspace;
    busy: boolean;
    onCreate: (prototypeId: string, variant?: string, name?: string) => void;
    onOpen: (key: string) => void;
    onShare: (id: string) => void;
}) {
    const [importing, setImporting] = React.useState(false);
    const importSession = React.useRef<{controller: AbortController; busy: boolean} | null>(null);
    React.useEffect(() => {
        const session = {controller: new AbortController(), busy: false};
        importSession.current = session;
        setImporting(false);
        return () => {
            session.controller.abort();
            if (importSession.current === session) importSession.current = null;
        };
    }, []);
    const file = React.useRef<HTMLInputElement>(null);
    const {profile, visualLibrary} = workspace.sources;
    const templates = prototypeChoices(profile);
    const captures = useWorkCaptureImages('enemy'),
        captureFailures = useWorkCaptureFailures('enemy');
    // 官方敌人的卡片图是模型库已经发布的缩略图，按原型的原版模型找。
    const thumbnail = (prototypeId: string) => {
        const actorId = prototypeById(profile, prototypeId)?.rig.actorId,
            path = visualLibrary.entries.find(entry => entry.actorId === actorId)?.thumbnail;
        return path ? '/' + path : null;
    };
    const templateName = (prototypeId: string) => {
        const based = prototypeById(profile, prototypeId);
        return based ? prototypeName(based) : null;
    };
    // 「版本 ▾」：一只敌人不止一个原版版本时（快速、巡逻、波次、Boss……），可以从其中任一个开始，数值取那个版本自己的原版块。
    const versions = (prototypeId: string) => {
        const prototype = prototypeById(profile, prototypeId);
        if (!prototype || prototype.variants.length < 2) return undefined;
        const variants = prototype.variants;
        return {
            label: t('enemy.versions') + ' · ' + prototypeName(prototype),
            items: [...variants]
                .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
                .map(variant => {
                    const name = variantVersionLabel(prototype, variant);
                    return {
                        id: variant.enemyIdText,
                        label: variant.isPrimary ? t('enemy.versionDefault', {name}) : name,
                        data: {'data-action': 'create-from-version', 'data-template-id': prototypeId, 'data-variant': variant.enemyIdText},
                        onSelect: () => onCreate(prototypeId, variant.enemyIdText)
                    };
                })
        };
    };
    const importFile = (chosen: File) => {
        const session = importSession.current;
        if (!session || session.busy) return;
        session.busy = true;
        const signal = session.controller.signal;
        setImporting(true);
        void (async () => {
            if (!(await restoreBackupWithPrompts(chosen))) return;
            signal.throwIfAborted();
            await workspace.refresh();
        })()
            .catch(error => {
                if (!signal.aborted) report(Error(backupErrorText(error), {cause: error}));
            })
            .finally(() => {
                session.busy = false;
                if (importSession.current === session && !signal.aborted) setImporting(false);
            });
    };
    // 删除先进回收区，可撤销；只有还挂在关卡上的才先问一次。回收区写不进去时作品不删。
    const removal = (row: EnemyWorkRow): WorkRemoval => ({
        impact: () => usesImpact({kind: 'enemy', draftId: row.draft.id}),
        run: async () => {
            const removed = await deleteWork({
                name: row.draft.name,
                remove: () => workspace.store.remove(row.key),
                source: workspace.store,
                onRestored: () => void workspace.refresh()
            });
            if (removed) await workspace.refresh();
            return removed;
        }
    });
    const remove = (row: EnemyWorkRow) => void removeWithConfirm(row.draft.name, t('enemy.delete'), removal(row)).catch(report);
    const duplicate = (row: EnemyWorkRow) => workspace.copy(row, t('site.worksCopyName', {name: row.draft.name})).then(() => undefined);
    return (
        <WorksHome
            id="enemy-start"
            kind="enemy"
            data={{'data-enemy-start': ''}}
            title={t('site.enemy-editor')}
            busy={busy || importing}
            commandStart={(key, name) => {
                if (!templates.some(choice => choice.id === key)) return false;
                onCreate(key, undefined, name?.trim() || undefined);
                return true;
            }}
            broken={workspace.problems.map(problem => ({key: problem.key, name: problem.name, removal: brokenRemoval(workspace, problem)}))}
            onImport={() => file.current?.click()}
            onDropFile={importFile}
            community={
                <PublishedStart
                    kind="enemy"
                    preview={() => import('./enemy-project-preview.ts').then(module => module.mountEnemyProjectPreview)}
                    onShare={onShare}
                />
            }
            recycleBin={{source: workspace.store, onRestored: () => void workspace.refresh()}}
            notice={<StorageProblems workspace={workspace} />}
            worksData={{'data-enemy-projects': ''}}
            works={workspace.rows.map(row => ({
                key: row.key,
                name: row.draft.name,
                sourcePublication: row.draft.origin?.id,
                meta: [
                    templateName(row.draft.prototypeId) ? t('common.basedOn.vanilla', {name: templateName(row.draft.prototypeId)!}) : null,
                    t('enemy.projectChangeCount', {count: editedCount(row.draft)})
                ]
                    .filter(Boolean)
                    .join(' · '),
                // 作品还没有自己的截图时，卡片用它所基于的原版敌人的图（与模板卡同一来源）。
                media: (
                    <ThumbnailBackdrop>
                        <WorkPreviewImage
                            capture={captures.get(documentKeyId(row.key))}
                            basedOn={thumbnail(row.draft.prototypeId)}
                            failure={captureFailures.get(documentKeyId(row.key))}
                            placeholder={<Skull />}
                        />
                    </ThumbnailBackdrop>
                ),
                data: {'data-action': 'open-project', 'data-project': enemyProjectParam(row.key)},
                onOpen: () => onOpen(row.key),
                onRename: (name: string) => void workspace.rename(row, name).catch(report),
                onDuplicate: () => duplicate(row),
                removal: removal(row),
                actions: [
                    {
                        id: 'references',
                        label: t('site.worksUsedWhereAction'),
                        icon: <MapPinned />,
                        data: {'data-action': 'work-references'},
                        onSelect: () => void showWhereUsed({kind: 'enemy', draftId: row.draft.id}, row.draft.name).catch(report)
                    },
                    {
                        id: 'copy',
                        label: t('site.worksCopy'),
                        icon: <Copy />,
                        data: {'data-action': 'copy-work'},
                        onSelect: () => void duplicate(row).catch(report)
                    },
                    {
                        id: 'delete',
                        label: t('common.action.delete'),
                        icon: <Trash2 />,
                        danger: true,
                        data: {'data-action': 'delete-project', 'data-project': enemyProjectParam(row.key)},
                        onSelect: () => remove(row)
                    }
                ]
            }))}
            templatesData={{'data-enemy-templates': ''}}
            templates={templates.map(choice => ({
                key: choice.id,
                title: prototypeName(choice),
                meta: `${t('enemy.health')} ${choice.healthMax ?? '—'}`,
                media: (
                    <ThumbnailBackdrop>
                        <PreviewImage src={thumbnail(choice.id)} fit="contain" placeholder={<Skull />} />
                    </ThumbnailBackdrop>
                ),
                data: {'data-action': 'create-from-template', 'data-template-id': choice.id},
                onUse: () => onCreate(choice.id),
                actions: versions(choice.id)
            }))}
        >
            <input
                ref={file}
                type="file"
                accept={backupFileAccept}
                hidden
                data-enemy-file="document"
                onChange={event => {
                    const chosen = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (chosen) importFile(chosen);
                }}
            />
        </WorksHome>
    );
}
