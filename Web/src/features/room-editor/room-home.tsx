import {createBlankRoom, createPrefabRoom, createStartRoom} from './room-blank-new.ts';
import {roomPrefabs, type RoomPrefab} from '../../forge/room/room-prefabs.ts';
import * as React from 'react';
import {DoorOpen} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {showPublishedProjectPicker} from '../../shared/ui/published-project-picker.tsx';
import {listPublishedProjects} from '../../shared/api/published-projects.ts';
import {deleteWork, removeWithConfirm, type WorkRemoval} from '../../shared/ui/recycle-bin.tsx';
import {PreviewImage} from '../../shared/ui/works-home.tsx';
import {showWhereUsed, usesImpact} from '../where-used/where-used-button.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {useWorkCaptureImages} from '../../shared/ui/work-capture-images.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {createRoomDocument, emptyRoomArchive, roomIdentity, type RoomLibraryArchive} from '../../forge/room/room-library-model.ts';
import {portableRoomArchive, type NativeRoomEntry, type RoomSourceContext} from '../../forge/room/room-library-sources.ts';
import type {RoomLibraryStore} from '../../forge/room/room-library-store.ts';
import type {RoomLibraryEntry} from '../../forge/room/room-library-heads.ts';
import {roomInstances} from '../../forge/room/room-resolution.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import {filterRoomRows, roomErrorText, roomFilterOptions, roomRows, type RoomFilterInput, type RoomRow} from './room-editor-library.ts';
import {roomEnvironmentKey} from '../../forge/room/room-environment.ts';
import {RoomEditorLibraryView} from './room-editor-library-view.tsx';
import {RoomDimensionRows} from './room-dimensions.tsx';
import {templateTitle, templateSubtitle} from '../../forge/map/map-room-labels.ts';
import type {NativeRoomTemplate} from '../../forge/map/map-types.ts';
import type {RoomPreparation} from './room-preparation.ts';
import {backupFileAccept} from '../../shared/storage/project-file.ts';
import {blankStart} from '../../shared/editor/assistant/assistant-host.ts';
import {prefabStart, startRoomStart} from './room-assistant-catalog.ts';
import {restoreBackupWithPrompts} from '../../shared/editor/backup-restore.ts';

// 房间首页（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD、§4.5 W3）：我的房间、原版模板、回收区。「新建」建空白房间；
// 点一间原版模板先看预览，预览里「复制到我的房间」才新建。删除进回收区并给「撤销」。打开首页时顺手清掉不再被用到的旧版本。

// 房间卡片与地图选择器共用具体原版房间名称。
const roomTemplateTitle = (entry: NativeRoomEntry): string => templateTitle(entry as NativeRoomTemplate);

/** 本机全部 Rundown 引用的房间版本：版本清理必须留下它们。读不出任何一份就返回 null，这次不清理。 */
async function roomVersionsInUse(): Promise<ResourceReference[] | null> {
    const {readSavedRundowns} = await import('../../shared/storage/document-library.ts');
    try {
        const {saved, unreadable} = await readSavedRundowns();
        if (unreadable.length) return null;
        return saved.flatMap(({rundown}) => [
            ...roomInstances(rundown).flatMap(room => (room.reference ? [room.reference] : [])),
            ...(rundown.roomLibrary?.rooms ?? []).map(record => record.reference)
        ]);
    } catch {
        return null;
    }
}

/** 一间房的可分享档案：固定成版本，连同零件闭包。 */
async function roomFileArchive(
    store: RoomLibraryStore,
    sources: RoomSourceContext,
    id: string,
    signal: AbortSignal
): Promise<{name: string; archive: RoomLibraryArchive}> {
    const record = await store.freeze(id),
        stored = await store.archive();
    const archive = portableRoomArchive(stored, [record.reference], {packages: [], profiles: [], assets: [], resources: sources.resourceRecords});
    archive.heads = [structuredClone(record.reference)];
    signal.throwIfAborted();
    return {name: record.document.name, archive};
}

export function RoomHome({
    store,
    sources,
    work,
    signal,
    onOpen,
    onShare
}: {
    store: RoomLibraryStore;
    sources: RoomSourceContext | null;
    work: RoomPreparation;
    signal: AbortSignal;
    onOpen: (id: string) => void;
    onShare: (id: string) => void;
}) {
    const language = useLanguage();
    const [entries, setEntries] = React.useState<RoomLibraryEntry[]>([]),
        [archive, setArchive] = React.useState<RoomLibraryArchive>(emptyRoomArchive);
    const [loaded, setLoaded] = React.useState(false),
        [busy, setBusy] = React.useState(false),
        [error, setError] = React.useState<string | undefined>();
    const [query, setQuery] = React.useState(''),
        [filters, setFilters] = React.useState<Omit<RoomFilterInput, 'category' | 'query'>>({});
    const [preview, setPreview] = React.useState<NativeRoomEntry | null>(null),
        [communityEmpty, setCommunityEmpty] = React.useState(false);
    const file = React.useRef<HTMLInputElement>(null);
    const captures = useWorkCaptureImages('room');
    // With a retry the step that failed is the headline and the reason sits under it, so a shared reason (a resource that did not load) still says what did not happen.
    // Clicking the action closes its toast by id while the retry may already have failed again, so each retryable failure gets its own id.
    const attempt = React.useRef(0);
    const fail = React.useCallback(
        (value: unknown, fallbackKey: string, retry?: () => void) => {
            if (signal.aborted) return;
            const text = roomErrorText(value, fallbackKey),
                step = t(fallbackKey);
            notify(
                text,
                retry
                    ? {
                          id: 'room-editor-error-' + ++attempt.current,
                          title: text === step ? undefined : step,
                          action: {label: t('common.action.retry'), onClick: retry}
                      }
                    : {id: 'room-editor-error'}
            );
        },
        [signal]
    );
    const reload = React.useCallback(async () => {
        const next = await store.read();
        if (signal.aborted) return;
        setEntries(next.entries);
        setArchive(next.archive);
        setLoaded(true);
    }, [store, signal]);
    React.useEffect(() => {
        void reload().catch(value => {
            setError(roomErrorText(value, 'roomEditorPage.libraryFailed'));
            setLoaded(true);
        });
        // 版本清理在后台做：读不全本机的 Rundown 就这次不清理。
        void (async () => {
            const inUse = await roomVersionsInUse();
            if (inUse && !signal.aborted && (await store.prune(inUse))) await reload();
        })().catch(value => console.warn('Room version cleanup skipped', value));
    }, [reload, store, signal]);
    const run = (operation: () => Promise<unknown>, fallbackKey: string, retry?: () => void) => {
        if (busy) return;
        setBusy(true);
        void operation()
            .catch(error => fail(error, fallbackKey, retry))
            .finally(() => {
                if (!signal.aborted) setBusy(false);
            });
    };

    const rows = React.useMemo(() => {
        const stored = new Map(archive.rooms.map(room => [roomIdentity(room.reference), room]));
        const local = entries.map(entry => {
            // 卡片的图与区域数：作品自己截的图；作品不记来源原版房间。
            const record = entry.revision ? stored.get(roomIdentity({id: entry.id, revision: entry.revision})) : undefined;
            return {
                id: entry.id,
                name: entry.name,
                sourcePublication: entry.sourcePublication ?? record?.document.origin?.id,
                updatedAt: entry.updatedAt,
                thumbnail: captures.get(entry.id) ?? null,
                areas: record ? new Set(record.document.layout.areas.map(area => area.id)).size : null,
                unreadable: entry.unreadable
            };
        });
        const all = sources?.templates ?? [];
        const titles = new Map(all.map(row => [row.id, {name: roomTemplateTitle(row), subtitle: templateSubtitle(row as NativeRoomTemplate)}]));
        return roomRows({
            templates: all.filter(row => row.libraryCategory !== 'subroom'),
            subrooms: all.filter(row => row.libraryCategory === 'subroom'),
            local
        }).map(row => (row.category === 'native' ? {...row, ...titles.get(row.roomId)} : row));
    }, [entries, archive, captures, sources, language]);
    const options = React.useMemo(() => {
        const facet = (key: 'complex' | 'environment') => {
            const scoped: RoomFilterInput = {category: 'native', query};
            for (const name of ['complex', 'environment'] as const) if (name !== key && filters[name]) scoped[name] = filters[name];
            return roomFilterOptions(filterRoomRows(rows, scoped), 'native')[key];
        };
        return {complex: facet('complex'), environment: facet('environment')};
    }, [rows, query, filters]);
    const labelOption = (value: string) => {
        if (value === 'unknown') return t('roomEditorPage.unknownValue');
        const keys: Record<string, string> = {
            entry: 'roomEditorPage.kindEntry',
            module: 'mapNativeLibrary.kindModule',
            standalone: 'mapNativeLibrary.kindStandalone',
            subroom: 'roomEditorPage.kindSubroom'
        };
        const key = keys[value] ?? roomEnvironmentKey(value);
        return key ? t(key) : value;
    };

    // 读不出来的房间查不到用在哪：确认时照实说明，删除把它那几行原样放进回收区，不读它。
    const removal = (row: RoomRow): WorkRemoval => ({
        impact: async () => (row.unreadable !== null ? [{code: 'unreadable', text: row.unreadable}] : usesImpact({kind: 'room', referenceId: row.roomId})),
        run: async () => {
            const removed = await deleteWork({name: row.name, source: store, remove: () => store.remove(row.roomId), onRestored: () => void reload()});
            if (removed) await reload();
            return removed;
        }
    });
    const remove = (row: RoomRow) =>
        run(async () => {
            await removeWithConfirm(row.name, t('roomEditorPage.deleteRoom'), removal(row));
        }, 'roomEditorPage.libraryFailed');
    const copyNow = async (row: RoomRow) => {
        const record = await store.freeze(row.roomId),
            source = await store.archive(),
            copy = structuredClone(record.document);
        copy.id = createRoomDocument().id;
        copy.name = t('site.worksCopyName', {name: row.name});
        await store.adopt(source, copy);
        await reload();
    };
    const copyLocal = (row: RoomRow) => run(() => copyNow(row), 'roomEditorPage.copyFailed');
    const rename = (row: RoomRow, name: string) =>
        run(async () => {
            const document = await store.open(row.roomId);
            document.name = name;
            await store.writeDraft(document);
            await reload();
        }, 'roomEditorPage.saveFailed');
    const backup = async (row: RoomRow) => {
        if (!sources) throw Error(t('roomEditorPage.downloadFailed'));
        const {name, archive: portable} = await roomFileArchive(store, sources, row.roomId, signal);
        const {downloadWorkBackup} = await import('../../shared/storage/all-backup.ts');
        await downloadWorkBackup({kind: 'room', archive: portable}, name);
        await reload();
    };
    const download = (row: RoomRow) => run(() => backup(row), 'roomEditorPage.downloadFailed');
    // 和设置页恢复同一个读取器与合并恢复：本机已有的房间版本不重复写。
    const importFile = (chosen: File) =>
        run(async () => {
            if (!(await restoreBackupWithPrompts(chosen))) return;
            await reload();
        }, 'roomEditorPage.importFailed');
    // 社区里还没有房间作品时不开整宽的空弹窗，在按钮旁边说一句。
    const browseCommunity = () =>
        void (async () => {
            setCommunityEmpty(false);
            const first = await listPublishedProjects('room', '', undefined, signal);
            if (signal.aborted) return;
            if (!first.items.length) {
                setCommunityEmpty(true);
                return;
            }
            const selected = await showPublishedProjectPicker({
                kind: 'room',
                signal,
                preview: () => import('./room-project-preview.ts').then(module => module.mountRoomProjectPreview)
            });
            if (selected && !signal.aborted) onShare(selected.source.id);
        })().catch(error => fail(error, 'roomEditorPage.shareFailed'));
    const copy = (entry: NativeRoomEntry, name = roomTemplateTitle(entry)) =>
        run(
            async () => {
                const {id, loss} = await work.copy(entry.id, name);
                // Doorways off the 4 m grid and placement points outside every walkable area do not carry over; the author is told how many.
                // Only the kinds that lost something are named; the copy opens either way, so this warns rather than reports an error.
                const lost = [
                    loss.exits ? t('roomEditorPage.copyLossExits', {count: loss.exits}) : '',
                    loss.markers ? t('roomEditorPage.copyLossMarkers', {count: loss.markers}) : ''
                ].filter(Boolean);
                if (lost.length) notify(lost.join(' '), {type: 'warning', id: 'room-copy-loss'});
                setPreview(null);
                onOpen(id);
            },
            'roomEditorPage.copyFailed',
            () => copy(entry, name)
        );

    const commandStart = (key: string, name?: string) => {
        const named = name?.trim() || undefined;
        const creating =
            key === blankStart
                ? () => createBlankRoom(store, named)
                : key === startRoomStart
                  ? () => createStartRoom(store, named)
                  : key.startsWith(prefabStart)
                    ? () => createPrefabRoom(store, key.slice(prefabStart.length), named)
                    : null;
        if (creating) {
            run(async () => {
                onOpen(await creating());
            }, 'roomEditorPage.saveFailed');
            return true;
        }
        const row = rows.find(item => item.category === 'native' && item.key === key),
            entry = row && sources?.templates.find(candidate => candidate.id === row.roomId);
        if (entry) copy(entry, named);
        return !!entry;
    };

    return (
        <main className="flex size-full min-h-0 flex-col overflow-hidden" data-room-editor-page="true" data-room-mode="library">
            <RoomEditorLibraryView
                rows={rows}
                query={query}
                complex={filters.complex ?? ''}
                environment={filters.environment ?? ''}
                complexOptions={options.complex}
                environmentOptions={options.environment}
                busy={busy}
                loading={!sources || !loaded}
                error={error}
                labelOption={labelOption}
                onQueryChange={setQuery}
                onComplexChange={value => setFilters(current => ({...current, complex: value || undefined}))}
                onEnvironmentChange={value => setFilters(current => ({...current, environment: value || undefined}))}
                onOpen={row => onOpen(row.roomId)}
                commandStart={commandStart}
                onCreate={row => {
                    const entry = sources?.templates.find(candidate => candidate.id === row.roomId);
                    if (entry) copy(entry);
                }}
                onPreview={row => {
                    const entry = sources?.templates.find(candidate => candidate.id === row.roomId);
                    if (entry) setPreview(entry);
                }}
                onDelete={remove}
                removal={removal}
                onCopy={copyLocal}
                copyNow={copyNow}
                importFile={importFile}
                onRename={rename}
                onReferences={row =>
                    void showWhereUsed({kind: 'room', referenceId: row.roomId}, row.name).catch(error => fail(error, 'roomEditorPage.libraryFailed'))
                }
                onDownload={download}
                onBackup={backup}
                onImport={() => file.current?.click()}
                onBrowseCommunity={browseCommunity}
                communityEmpty={communityEmpty}
                recycleBin={{source: store, onRestored: () => void reload()}}
                blankStarts={
                    <BlankStarts
                        busy={busy}
                        onBlank={() =>
                            run(async () => {
                                onOpen(await createBlankRoom(store));
                            }, 'roomEditorPage.saveFailed')
                        }
                        onStart={() =>
                            run(async () => {
                                onOpen(await createStartRoom(store));
                            }, 'roomEditorPage.saveFailed')
                        }
                        onPrefab={id =>
                            run(async () => {
                                onOpen(await createPrefabRoom(store, id));
                            }, 'roomEditorPage.saveFailed')
                        }
                    />
                }
            />
            <TemplatePreview entry={preview} busy={busy} label={labelOption} onClose={() => setPreview(null)} onCopy={copy} />
            <input
                ref={file}
                hidden
                type="file"
                accept={backupFileAccept}
                onChange={event => {
                    const chosen = event.target.files?.[0];
                    event.target.value = '';
                    if (chosen) importFile(chosen);
                }}
            />
        </main>
    );
}

/** 选择器「空白」页：空房间、几种预制件和起始房间，每张卡一张平面小图；点一下就建好并打开。 */
function BlankStarts({busy, onBlank, onStart, onPrefab}: {busy: boolean; onBlank: () => void; onStart: () => void; onPrefab: (id: string) => void}) {
    const card =
        'group/card grid min-w-0 content-start overflow-hidden rounded-overlay border border-line bg-raised text-left outline-none transition-colors duration-(--ui-dur-fast) hover:border-accent hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-45';
    const caption = (name: string) => <span className="truncate border-t border-line px-3 py-2 text-ui font-medium text-fg-1">{name}</span>;
    const start: Plan = {width: 48, length: 48, segment: {side: 'south', size: '8x4'}};
    return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]" data-room-new-dialog="">
            <button type="button" disabled={busy} data-start-choice="" data-room-new="blank" onClick={onBlank} className={card}>
                <PlanThumb />
                {caption(t('roomEditorPage.newRoom.blankName'))}
            </button>
            {roomPrefabs.map(prefab => (
                <button
                    key={prefab.id}
                    type="button"
                    disabled={busy}
                    data-start-choice=""
                    data-room-new="prefab"
                    data-room-prefab={prefab.id}
                    onClick={() => onPrefab(prefab.id)}
                    className={card}
                >
                    <PlanThumb plan={prefab} />
                    {caption(t(prefab.width === prefab.length ? 'roomEditorPage.newRoom.square' : 'roomEditorPage.newRoom.rectangle', {size: prefab.label}))}
                </button>
            ))}
            <button type="button" disabled={busy} data-start-choice="" data-room-new="start" onClick={onStart} className={card}>
                <PlanThumb plan={start} start />
                {caption(t('common.startRoom'))}
            </button>
        </div>
    );
}

type Plan = {width: number; length: number; segment: {side: string; size: string}};
/** 新建卡的缩略图：房间的俯视平面。所有卡共用一个比例（64 米占 100 像素），所以大小能直接比；
 *  门画在它所在的那条边上。空房间只有原点；起始房间多画一个出生点。 */
function PlanThumb({plan: prefab, start = false}: {plan?: Plan | RoomPrefab; start?: boolean}) {
    const scale = 100 / 64;
    const door = prefab ? (prefab.segment.size === '8x4' ? 8 : 4) * scale : 0,
        w = (prefab?.width ?? 0) * scale,
        l = (prefab?.length ?? 0) * scale,
        x = 80 - w / 2,
        y = 60 - l / 2;
    const side = prefab?.segment.side;
    return (
        <span aria-hidden="true" className="block aspect-[4/3] bg-stage">
            <svg viewBox="0 0 160 120" className="size-full">
                {prefab ? (
                    <>
                        <rect x={x} y={y} width={w} height={l} className="fill-hue-room/15 stroke-hue-room" strokeWidth="1.5" />
                        {side === 'north' && <line x1={80 - door / 2} x2={80 + door / 2} y1={y} y2={y} className="stroke-accent" strokeWidth="3.5" />}
                        {side === 'south' && <line x1={80 - door / 2} x2={80 + door / 2} y1={y + l} y2={y + l} className="stroke-accent" strokeWidth="3.5" />}
                        {side === 'west' && <line y1={60 - door / 2} y2={60 + door / 2} x1={x} x2={x} className="stroke-accent" strokeWidth="3.5" />}
                        {side === 'east' && <line y1={60 - door / 2} y2={60 + door / 2} x1={x + w} x2={x + w} className="stroke-accent" strokeWidth="3.5" />}
                        {start && (
                            <>
                                <circle cx="80" cy="60" r="7" className="fill-accent/25 stroke-accent" strokeWidth="1.5" />
                                <circle cx="80" cy="60" r="2.5" className="fill-accent" />
                            </>
                        )}
                    </>
                ) : (
                    <>
                        <circle cx="80" cy="60" r="4" className="fill-accent" />
                    </>
                )}
            </svg>
        </span>
    );
}

/** 原版模板的预览：发布的真实俯视图与几条事实，确认后才复制。 */
function TemplatePreview({
    entry,
    busy,
    label,
    onClose,
    onCopy
}: {
    entry: NativeRoomEntry | null;
    busy: boolean;
    label: (value: string) => string;
    onClose: () => void;
    onCopy: (entry: NativeRoomEntry) => void;
}) {
    const size = entry?.room?.size,
        areas = Array.isArray(entry?.areas) ? new Set(entry.areas.map(area => area?.path).filter(Boolean)).size : null;
    const title = entry ? roomTemplateTitle(entry) : '';
    // 选定一间模板就是新建一项：底栏「取消 · 复制到我的房间」。
    return (
        <DialogShell
            open={!!entry}
            onOpenChange={open => {
                if (!open) onClose();
            }}
            title={title}
            size="md"
            primary={
                entry ? {label: busy ? t('roomEditorPage.copying') : t('roomEditorPage.useThisRoom'), disabled: busy, onClick: () => onCopy(entry)} : undefined
            }
        >
            {entry && (
                <div className="grid gap-3" data-room-template-preview={entry.id}>
                    <p className="m-0 text-ui-sm text-fg-3">{templateSubtitle(entry as NativeRoomTemplate)}</p>
                    <div className="aspect-[4/3] overflow-hidden rounded-control bg-stage">
                        <PreviewImage
                            src={typeof entry.thumbnail === 'string' && entry.thumbnail ? '/' + entry.thumbnail : null}
                            placeholder={<DoorOpen aria-hidden="true" />}
                        />
                    </div>
                    <div className="grid gap-0.5">
                        {Array.isArray(size) && size.length === 3 && <RoomDimensionRows size={size.map(Number)} />}
                        {!!areas && (
                            <PropertyRow label={t('roomEditorPage.areas')}>
                                <PropertyText>{areas}</PropertyText>
                            </PropertyRow>
                        )}
                        {typeof entry.complex === 'string' && entry.complex && (
                            <PropertyRow label={t('roomEditorPage.group')}>
                                <PropertyText>{label(entry.complex)}</PropertyText>
                            </PropertyRow>
                        )}
                    </div>
                </div>
            )}
        </DialogShell>
    );
}
