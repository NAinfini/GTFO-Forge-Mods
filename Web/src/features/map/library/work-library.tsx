import {useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type FormEvent} from 'react';
import {Copy, Download, MapPinned, Trash2} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import {lastLevel} from '../../../shared/storage/recent-work-location.ts';
import {backupFileAccept} from '../../../shared/storage/project-file.ts';
import {recycleUnreadableRundown, rundownRecycleSource} from '../../../shared/storage/unreadable-rundown.ts';
import {Input} from '../../../shared/ui/input.tsx';
import {deleteWork, removeWithConfirm, type RecycleBinSource, type WorkRemoval} from '../../../shared/ui/recycle-bin.tsx';
import {PreviewImage, WorksHome} from '../../../shared/ui/works-home.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {onWorkCapturesChanged, workCaptures} from '../../../forge/storage/work-captures.ts';
import {corruptLocalRundown, type StoredProjectRecord} from '../../../forge/map/map-document.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {sortProjectRecords} from './project-list.tsx';
import {createRundownWork} from './menu-slot-grid.tsx';
import {errorMessage} from '../../../forge/json.ts';

/** 作品库：本机的全部 Rundown（新建、导入、打开、复制、删除进回收区）。`/map` 整页是它；卡片的图是这份
 *  Rundown 最近在 3D 里看过的那一关（`map-view-stage` 截的），还没看过 3D 的显示地图图标。 */

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);

function useLibraryLanguage(state: MapState) {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const previous = useRef(language);
    useEffect(() => {
        if (previous.current === language) return;
        previous.current = language;
        if (state.doc.projectStore) void state.doc.refreshWorkshop().catch(error => console.error('Cannot refresh Rundown library:', error));
    }, [language, state]);
}

/** A Rundown's deletion: the card's delete item and the page commands' site_delete. Only an unreadable one asks first. */
function rundownRemoval(state: MapState, record: StoredProjectRecord, source: RecycleBinSource): WorkRemoval {
    return {
        impact: async () => (corruptLocalRundown(record) ? [{code: 'unreadable', text: corruptLocalRundown(record)!}] : []),
        run: async () => {
            if (!corruptLocalRundown(record)) return state.removeRundown(record.key);
            const removed = await deleteWork({
                name: record.name,
                source,
                remove: () => recycleUnreadableRundown(record.id, record.name),
                onRestored: () => void state.doc.refreshWorkshop()
            });
            if (removed) await state.doc.refreshWorkshop();
            return removed;
        }
    };
}

/** 新建 Rundown：名字必填；提交期间整张表单禁用，失败留在弹窗里提示。 */
export function NewRundownDialog({state}: {state: MapState}) {
    const [open] = useMapStore(state, s => [s.view.creatingRundown] as const),
        onOpenChange = state.view.setCreatingRundown;
    useEffect(() => {
        if (open)
            void state.prepareDocument().catch(error => {
                if (!state.closed) state.report(error);
            });
    }, [open, state]);
    const [name, setName] = useState(''),
        [busy, setBusy] = useState(false);
    const submit = async (event?: FormEvent) => {
        event?.preventDefault();
        const value = name.trim();
        if (!value || busy) return;
        setBusy(true);
        try {
            await createRundownWork(state, value);
            setName('');
            onOpenChange(false);
        } catch (error) {
            notify(errorMessage(error), {id: 'map-rundown-create-error'});
        } finally {
            setBusy(false);
        }
    };
    return (
        <DialogShell
            open={open}
            onOpenChange={next => {
                if (!busy) onOpenChange(next);
            }}
            title={tr('newRundown')}
            help={tr('newRundownHelp')}
            size="sm"
            className="map-create-rundown"
            primary={{label: tr('create'), onClick: () => void submit(), disabled: busy || !name.trim()}}
        >
            <form className="grid gap-1.5" onSubmit={event => void submit(event)}>
                <label htmlFor="new-rundown-name" className="text-ui-sm text-fg-2">
                    {tr('rundownName')}
                </label>
                <Input
                    id="new-rundown-name"
                    required
                    autoComplete="off"
                    autoFocus
                    disabled={busy}
                    value={name}
                    onChange={event => setName(event.target.value)}
                />
                <button type="submit" hidden />
            </form>
        </DialogShell>
    );
}

/** `/map`：只有作品库。 */
export function WorkLibraryPage({state}: {state: MapState}) {
    useMapStore(state, s => [s.doc.savedProjects, s.doc.projectsLoaded, s.doc.projectStore] as const);
    useLibraryLanguage(state);
    const file = useRef<HTMLInputElement>(null);
    const [previews, setPreviews] = useState<Map<string, string>>(new Map());
    useEffect(() => {
        let active = true,
            urls: string[] = [];
        const load = async () => {
            try {
                const captures = await workCaptures.list('rundown');
                const next = new Map([...captures].map(([id, blob]) => [id, URL.createObjectURL(blob)]));
                if (!active) {
                    for (const url of next.values()) URL.revokeObjectURL(url);
                    return;
                }
                const previous = urls;
                urls = [...next.values()];
                setPreviews(next);
                for (const url of previous) URL.revokeObjectURL(url);
            } catch (error) {
                console.error('Cannot load Rundown previews:', error);
            }
        };
        const unsubscribe = onWorkCapturesChanged(kind => {
            if (kind === 'rundown') void load();
        });
        void load();
        return () => {
            active = false;
            unsubscribe();
            for (const url of urls) URL.revokeObjectURL(url);
        };
    }, []);
    const store = state.doc.projectStore,
        source = store ? rundownRecycleSource(store) : null;
    const rows = sortProjectRecords(state.doc.savedProjects);
    const openFile = (event: ChangeEvent<HTMLInputElement>) => {
        const picked = event.target.files?.[0];
        event.target.value = '';
        if (picked) void state.importProjectFile(picked);
    };
    return (
        <WorksHome
            id="rundown"
            kind="rundown"
            data={{'data-map-library': ''}}
            title={tr('myRundowns')}
            loading={!state.doc.projectsLoaded}
            worksEmpty={tr('noSavedProjects')}
            newLabel={tr('newRundown')}
            onImport={() => file.current?.click()}
            onDropFile={picked => void state.importProjectFile(picked)}
            onNew={() => state.view.setCreatingRundown(true)}
            onNewNamed={name => void createRundownWork(state, name ?? t('site.worksStart.blankTitle')).catch(state.report)}
            recycleBin={source ? {source, onRestored: () => void state.doc.refreshWorkshop()} : undefined}
            worksData={{'data-map-works': ''}}
            works={rows.map(record => {
                const unreadable = corruptLocalRundown(record);
                const levelCount = typeof record.levels === 'number' ? tr('levelCount', {count: record.levels}) : null;
                return {
                    key: record.key,
                    name: record.name,
                    sourcePublication: record.community?.publicationId,
                    media: <PreviewImage src={previews.get(record.id)} placeholder={<MapPinned aria-hidden="true" />} />,
                    metaMultiline: true,
                    meta: (
                        <>
                            {levelCount && <span className="block tabular-nums">{levelCount}</span>}
                            {unreadable && <span className="block text-danger-ink">{unreadable}</span>}
                        </>
                    ),
                    updatedAt: record.updatedAt > 0 ? record.updatedAt : undefined,
                    data: {'data-map-work': '', 'data-corrupt': unreadable ? 'true' : undefined},
                    unreadable,
                    onOpen: () => state.openRundown(record.key),
                    onContinue: () => {
                        const level = lastLevel(record.id);
                        if (level) state.openExpedition(level, record.key);
                        else state.openRundown(record.key);
                    },
                    onRename: unreadable ? undefined : (name: string) => void state.renameRundown(record.key, name),
                    onBackup: () => state.storedBackup(record.key),
                    onDuplicate: unreadable ? undefined : () => state.duplicateRundown(record.key),
                    removal: source ? rundownRemoval(state, record, source) : undefined,
                    actions: [
                        ...(unreadable
                            ? []
                            : [{id: 'duplicate', label: tr('duplicateRundown'), icon: <Copy />, onSelect: () => void state.duplicateRundown(record.key)}]),
                        {id: 'backup', label: tr('backupRundown'), icon: <Download />, onSelect: () => void state.backupStoredRundown(record.key)},
                        {
                            id: 'delete',
                            label: tr('deleteRundown'),
                            icon: <Trash2 />,
                            danger: true,
                            onSelect: () => {
                                if (source) void removeWithConfirm(record.name, tr('deleteRundown'), rundownRemoval(state, record, source));
                            }
                        }
                    ]
                };
            })}
            templates={[]}
        >
            {/* 单份 `.rundown.forge` 与全站备份是同一种文件，都从这里恢复。 */}
            <input id="project-file" ref={file} type="file" accept={backupFileAccept} hidden onChange={openFile} />
        </WorksHome>
    );
}
