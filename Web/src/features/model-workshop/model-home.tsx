import * as React from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Link} from '@tanstack/react-router';
import {ArrowRight, Box, Copy, Trash2} from 'lucide-react';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {importGlbModel, importModelErrorText} from './model-import.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';
import {Button} from '../../shared/ui/button.tsx';
import {PublishedStart} from '../../shared/ui/published-project-picker.tsx';
import {deleteWork, removeWithConfirm, type WorkRemoval} from '../../shared/ui/recycle-bin.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {WorkPreviewImage, WorksHome} from '../../shared/ui/works-home.tsx';
import {useWorkCaptureFailures, useWorkCaptureImages} from '../../shared/ui/work-capture-images.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {isZipFile} from './model-workshop-import.ts';
import {backupErrorText, restoreBackupWithPrompts} from '../../shared/editor/backup-restore.ts';
import {backupFileAccept} from '../../shared/storage/project-file.ts';
import {recentPartIds, useModelLibrary} from './model-workshop-library.ts';
import {copyModelWork, createModelWork, modelRecycleBin, modelWorkKind, recycleModelWork, renameModelWork} from './model-workshop-works.ts';

const worksQuery = ['model-workshop-works'] as const;
const report = () => notify(t('modelWorkshop.saveInvalid'), {id: 'model-workshop-start'});

const STARTER_PARTS = 12;
/** 「新建」选择器空白页的另一种起点：带着一个零件新建。先列最近用过的，不够再补几件能进游戏的（每个类别一件），以及去模型库挑零件。 */
function RecentParts({busy, onPick}: {busy: boolean; onPick: (entry: ModelLibraryEntry) => void}) {
    const {library} = useModelLibrary(),
        naming = useModelPartNames();
    const recent = React.useMemo(() => {
        const byId = new Map(library.map(entry => [entry.id, entry]));
        const usable = (entry: ModelLibraryEntry | undefined): entry is ModelLibraryEntry => !!entry?.selectable && !!entry.source;
        const rows = recentPartIds()
                .map(id => byId.get(id))
                .filter(usable)
                .slice(0, STARTER_PARTS),
            taken = new Set(rows.map(entry => entry.id)),
            seen = new Set<string>();
        const fill = library.filter(
            entry => usable(entry) && entry.availability === 'game-ready' && !taken.has(entry.id) && !seen.has(entry.category) && !!seen.add(entry.category)
        );
        return [...rows, ...fill].slice(0, STARTER_PARTS);
    }, [library]);
    return (
        <div className="grid w-full max-w-2xl justify-items-center gap-3" data-model-recent-parts={recent.length}>
            {recent.length > 0 && (
                <>
                    <h3 className="m-0 text-ui-sm font-medium text-fg-3">{t('modelWorkshop.recentParts')}</h3>
                    <ul className="m-0 flex list-none flex-wrap justify-center gap-2 p-0">
                        {recent.map(entry => (
                            <li key={entry.id}>
                                <button
                                    type="button"
                                    disabled={busy}
                                    data-recent-part={entry.id}
                                    title={naming.name(entry)}
                                    onClick={() => onPick(entry)}
                                    className="grid w-24 justify-items-center gap-1 rounded-control border border-line bg-raised p-1.5 text-ui-sm text-fg-2 outline-none hover:border-accent hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-50"
                                >
                                    <img
                                        src={'/' + entry.preview.thumbnail}
                                        alt=""
                                        width={72}
                                        height={72}
                                        loading="lazy"
                                        decoding="async"
                                        className="size-18 rounded-key bg-stage-3d object-contain"
                                    />
                                    <span className="w-full truncate">{naming.name(entry)}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
            <Button variant="ghost" size="sm" nativeButton={false} role="link" render={<Link to="/models" />} data-model-go-library="">
                <ArrowRight />
                {t('modelWorkshop.pickInLibrary')}
            </Button>
        </div>
    );
}

/** 模型工坊首页：继续上次、我的模型（卡片图是作品自己的截图，写着修改时间）、新建（空白 / 社区）、导入作品文件、回收区。 */
export function ModelHome({onOpen, onShare}: {onOpen: (id: string) => void; onShare: (id: string) => void}) {
    const client = useQueryClient();
    const works = useQuery({queryKey: worksQuery, queryFn: listComposedModels, gcTime: 0});
    const captures = useWorkCaptureImages(modelWorkKind),
        failures = useWorkCaptureFailures(modelWorkKind);
    const [busy, setBusy] = React.useState(false);
    const file = React.useRef<HTMLInputElement>(null),
        modelFile = React.useRef<HTMLInputElement>(null);
    const refresh = React.useCallback(() => client.invalidateQueries({queryKey: worksQuery}), [client]);

    const run = (work: () => Promise<void>) => {
        if (busy) return;
        setBusy(true);
        void work()
            .catch(report)
            .finally(() => setBusy(false));
    };
    const create = (first?: ModelLibraryEntry, name = t('modelWorkshop.untitled')) =>
        run(async () => {
            const model = await createModelWork(name, first);
            onOpen(model.reference.id);
        });
    const importGlb = async (chosen: File) => {
        let model;
        try {
            model = await importGlbModel(chosen);
        } catch (error) {
            notify(importModelErrorText(error), {id: 'model-workshop-start'});
            return;
        }
        onOpen(model.reference.id);
    };
    const importFile = (chosen: File) =>
        run(async () => {
            if (/\.glb$/i.test(chosen.name)) {
                await importGlb(chosen);
                return;
            }
            // 备份走全站同一个恢复。
            if (!(await isZipFile(chosen))) {
                notify(t('modelWorkshop.importArchiveInvalid'), {id: 'model-workshop-start'});
                return;
            }
            try {
                if (await restoreBackupWithPrompts(chosen)) await refresh();
            } catch (error) {
                notify(backupErrorText(error), {id: 'model-workshop-start'});
            }
        });
    const removal = (id: string, name: string, unreadable = false): WorkRemoval => ({
        impact: async () => (unreadable ? [{code: 'unreadable', text: ''}] : []),
        run: async () => {
            const removed = await deleteWork({name, remove: () => recycleModelWork(id), source: modelRecycleBin, onRestored: () => void refresh()});
            if (removed) await refresh();
            return removed;
        }
    });
    const remove = (id: string, name: string, unreadable = false) =>
        run(async () => {
            await removeWithConfirm(name, t('common.action.delete'), removal(id, name, unreadable));
        });
    const copy = async (id: string) => {
        await copyModelWork(id);
        await refresh();
    };
    const rows = works.data?.models ?? [];
    const broken = works.data?.unreadable ?? [];

    return (
        <WorksHome
            id="model-start"
            kind="model"
            data={{'data-model-start': ''}}
            title={t('site.model-workshop')}
            busy={busy}
            loading={works.isPending}
            error={works.error ? t('modelWorkshop.worksUnavailable') : undefined}
            onNew={() => create()}
            onNewNamed={name => create(undefined, name)}
            onImport={() => file.current?.click()}
            onDropFile={importFile}
            headerExtra={
                <span className="inline-flex items-center gap-1">
                    <Button
                        id="model-start-import-model"
                        variant="outline"
                        size="lg"
                        disabled={busy || works.isPending}
                        data-action="import-model"
                        onClick={() => modelFile.current?.click()}
                    >
                        <Box />
                        {t('modelWorkshop.importModel')}
                    </Button>
                    <FieldHelp text={t('modelWorkshop.importModelHint')} />
                </span>
            }
            blankExtra={<RecentParts busy={busy} onPick={entry => create(entry)} />}
            community={
                <PublishedStart
                    kind="model"
                    preview={() => import('./model-project-preview.tsx').then(module => module.mountComposedModelPreview)}
                    onShare={onShare}
                />
            }
            recycleBin={{source: modelRecycleBin, onRestored: () => void refresh()}}
            worksData={{'data-model-works': ''}}
            worksEmpty={t('modelWorkshop.emptyWorks')}
            works={[
                ...rows.map(({model, updatedAt}) => ({
                    key: model.reference.id,
                    name: model.name,
                    sourcePublication: model.origin?.id,
                    updatedAt,
                    meta: t('modelWorkshop.cardMeta', {count: model.parts.length}),
                    media: <WorkPreviewImage capture={captures.get(model.reference.id)} failure={failures.get(model.reference.id)} placeholder={<Box />} />,
                    data: {'data-action': 'open-model', 'data-model': model.reference.id},
                    onOpen: () => onOpen(model.reference.id),
                    onRename: (name: string) =>
                        run(async () => {
                            await renameModelWork(model.reference.id, name);
                            await refresh();
                        }),
                    onDuplicate: () => copy(model.reference.id),
                    removal: removal(model.reference.id, model.name),
                    actions: [
                        {
                            id: 'copy',
                            label: t('site.worksCopy'),
                            icon: <Copy />,
                            data: {'data-action': 'copy-work'},
                            onSelect: () => run(() => copy(model.reference.id))
                        },
                        {
                            id: 'delete',
                            label: t('common.action.delete'),
                            icon: <Trash2 />,
                            danger: true,
                            data: {'data-action': 'delete-model'},
                            onSelect: () => remove(model.reference.id, model.name)
                        }
                    ]
                })),
                // 读不出来的作品照样一张卡：不读它的内容，只能删除（进回收区）。
                ...broken.map(({id, name, updatedAt, unreadable}) => ({
                    key: id,
                    name,
                    updatedAt,
                    unreadable,
                    meta: (
                        <span className="block text-danger-ink" data-model-unreadable="">
                            {unreadable}
                        </span>
                    ),
                    media: <WorkPreviewImage placeholder={<Box />} />,
                    data: {'data-model': id},
                    removal: removal(id, name, true),
                    actions: [
                        {
                            id: 'delete',
                            label: t('common.action.delete'),
                            icon: <Trash2 />,
                            danger: true,
                            data: {'data-action': 'delete-model'},
                            onSelect: () => remove(id, name, true)
                        }
                    ]
                }))
            ]}
            templates={[]}
        >
            <input
                ref={modelFile}
                type="file"
                accept=".glb,model/gltf-binary"
                hidden
                data-model-file="glb"
                onChange={event => {
                    const chosen = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (chosen) run(() => importGlb(chosen));
                }}
            />
            <input
                ref={file}
                type="file"
                accept={backupFileAccept}
                hidden
                data-model-file="document"
                onChange={event => {
                    const chosen = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (chosen) importFile(chosen);
                }}
            />
        </WorksHome>
    );
}
