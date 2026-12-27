/**
 * 行为面板「+」里的两个弹窗，三个编辑器共用：
 *  - 从官方模板新建：模板复制成一份普通行为，锁在这个对象上（`lockToHost`）；
 *  - 挂上已有的行为：本关已有的（只有地图有）、行为工坊里我的行为、社区公开的。
 * 能不能挂只问一条判定（`behaviorHostMisfit`）：挂不上的照样列出来，灰掉并写明原因，不藏起来让作者猜。
 */
import type * as React from 'react';
import {useEffect, useState} from 'react';
import {Link} from '@tanstack/react-router';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '../../shared/ui/collapsible.tsx';
import {Globe, Plus, Trash2, Workflow} from 'lucide-react';
import {readGraphDocument, type GraphDocument} from '../../forge/graph-document.ts';
import {workOriginOf} from '../../forge/published-project-identity.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {DialogShellBody, openDialogShell, useDialogNav, useDialogPrimary} from '../../shared/editor/dialog-shell.tsx';
import {DialogNavOutlet} from '../../shared/editor/dialog-layouts.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {usePublishedProjectBrowser} from '../../shared/ui/published-project-picker.tsx';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {
    behaviorHostNameKey,
    behaviorTargetMisfit,
    behaviorTargetProblem,
    readBehaviorHostName,
    useBehaviorHostNames,
    type BehaviorTarget
} from '../logic/behavior-fit.ts';
import {documentSentence} from '../../forge/behavior-summary.ts';
import {errorMessage} from '../../forge/json.ts';

export {showTemplatePicker} from '../logic/template-picker.tsx';

const report = (error: unknown) => notify(errorMessage(error), {id: 'behavior-picker-error'});

// ---- 挂上已有的行为 ----

type BehaviorPick = {kind: 'project'; id: string} | {kind: 'document'; document: GraphDocument};
/** 本关行为库里已有的一份（只有地图有）：没挂在任何地方的可以顺手从本关删掉。 */
/** `detail`：来源与已挂在哪，例如「模板「错误警报门」 · 挂在 门 2、门 3」。 */
interface ProjectBehaviorRow {
    id: string;
    name: string;
    document: GraphDocument | null;
    unused: boolean;
    detail?: string;
}
interface PickerOptions {
    target: BehaviorTarget;
    signal: AbortSignal;
    /** 已经挂在这个对象上的行为文档 id，不再列出。 */
    attached: ReadonlySet<string>;
    project?: {rows: readonly ProjectBehaviorRow[]; remove: (id: string) => void};
}
export interface SavedRow {
    key: string;
    name: string;
    document: GraphDocument | null;
}
/** 行为库读出的文档已按行为文档校验过（`openGraphDocumentStore`），这里不再校验，也不强制重读（重读会丢掉没存完的草稿）。 */
export async function savedBehaviors(signal: AbortSignal): Promise<SavedRow[]> {
    const {openGraphDocumentStore} = await import('../logic/logic-store.ts');
    const documents = await openGraphDocumentStore();
    try {
        const rows = await Promise.all(
            (await documents.list()).map(async (row): Promise<SavedRow | null> => {
                let document: GraphDocument | null = null;
                try {
                    document = await documents.get(row.key);
                    if (!document) return null;
                } catch {
                    /* 读不出的照样列出，标「读不出」 */
                }
                return {key: row.key, name: document?.name ?? row.name, document};
            })
        );
        signal.throwIfAborted();
        return rows.filter(row => row !== null);
    } finally {
        documents.close();
    }
}

/** 给一个对象挑一份已有的行为：选中就返回，由调用方写进自己的行为库并挂上（一步撤销）。 */
export function showBehaviorPicker(options: PickerOptions): Promise<BehaviorPick | null> {
    // 高度随内容：空的时候只有一块空状态，列表长了才长到 lg 的上限；社区那层自己撑开高度。
    return openDialogShell<BehaviorPick>(options.signal, (finish, signal) => <BehaviorPicker {...options} signal={signal} finish={finish} />, {
        size: 'lg',
        className: 'sm:h-auto sm:max-h-[min(80dvh,680px)]'
    });
}
function BehaviorPicker({target, attached, project, signal, finish}: PickerOptions & {finish: (value: BehaviorPick | null) => void}) {
    const [saved, setSaved] = useState<SavedRow[] | null>(null),
        [removed, setRemoved] = useState<ReadonlySet<string>>(new Set()),
        [busy, setBusy] = useState(false);
    useEffect(() => {
        savedBehaviors(signal).then(
            rows => {
                if (!signal.aborted) setSaved(rows);
            },
            error => {
                if (!signal.aborted) {
                    setSaved([]);
                    report(error);
                }
            }
        );
    }, [signal]);
    const run = async (operation: () => Promise<void>) => {
        if (busy) return;
        setBusy(true);
        try {
            await operation();
        } catch (error) {
            if (!signal.aborted) report(error);
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    };
    const inProject = new Set((project?.rows ?? []).flatMap(row => (row.document ? [row.document.id] : [])));
    const projectRows = (project?.rows ?? []).filter(row => !removed.has(row.id) && !(row.document && attached.has(row.document.id)));
    const savedRows = saved?.filter(row => !row.document || (!attached.has(row.document.id) && !inProject.has(row.document.id))) ?? null;
    const hostNames = useBehaviorHostNames(
        [...projectRows, ...(savedRows ?? [])].flatMap(row => (row.document?.layout.host ? [row.document.layout.host] : []))
    );
    const misfit = (document: GraphDocument | null) =>
        document
            ? behaviorTargetMisfit(document, target, document.layout.host ? hostNames.get(behaviorHostNameKey(document.layout.host)) : null)
            : {text: t('glance.behavior.pickerInvalid'), short: t('glance.behavior.pickerInvalid')};
    const pickDocument = async (document: GraphDocument, current: AbortSignal = signal) => {
        const name = document.layout.host ? await readBehaviorHostName(document.layout.host) : null;
        current.throwIfAborted();
        const reason = behaviorTargetProblem(document, target, name);
        if (reason) throw Error(reason);
        finish({kind: 'document', document});
    };
    // 社区是同一个弹窗里进入的一层：标题栏出现返回，Esc 先退回本机列表；社区那层的「选定」顶替底栏主按钮。
    const subview = (id: string) => (id === 'community' ? <CommunityView target={target} signal={signal} pick={pickDocument} /> : undefined);
    // 挂得上的一行：名字、一句话概要、「挂上」。挂不上的收进各组末尾默认折起的一组，只写几个字的原因（悬停看整句），没有「挂上」。
    const row = (
        key: string,
        name: string,
        document: GraphDocument | null,
        extra?: {note?: string; detail?: string; remove?: () => void; pick: () => void}
    ) => {
        const reason = misfit(document);
        return (
            <li key={key} data-picker-row={key} data-fits={reason ? undefined : ''} className="grid gap-0.5 rounded-control px-2 py-1.5 hover:bg-hover">
                <div className="flex min-w-0 items-center gap-2">
                    <span className={'min-w-0 flex-1 text-ui [overflow-wrap:anywhere] ' + (reason ? 'text-fg-2' : 'text-fg-1')}>
                        {behaviorDisplayName(document ?? name)}
                        {reason && (
                            <SimpleTooltip label={reason.text}>
                                <span className="text-ui-sm text-fg-3" tabIndex={0} data-picker-misfit="">
                                    {' '}
                                    · {reason.short}
                                </span>
                            </SimpleTooltip>
                        )}
                    </span>
                    {extra?.note && <span className="shrink-0 text-ui-sm text-fg-3">{extra.note}</span>}
                    {extra?.remove && (
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            label={t('glance.behavior.pickerRemoveUnused', {name: behaviorDisplayName(document ?? name)})}
                            icon={<Trash2 />}
                            disabled={busy}
                            onClick={extra.remove}
                        />
                    )}
                    {!reason && (
                        <Button size="xs" variant="outline" className="shrink-0" disabled={busy} data-picker-attach={key} onClick={extra?.pick}>
                            <Plus />
                            {t('glance.behavior.attach')}
                        </Button>
                    )}
                </div>
                {extra?.detail && (
                    <p className="m-0 text-ui-sm text-fg-2 [overflow-wrap:anywhere]" data-picker-detail="">
                        {extra.detail}
                    </p>
                )}
                {document && <p className="m-0 line-clamp-1 text-ui-sm text-fg-3">{documentSentence(document)}</p>}
            </li>
        );
    };
    /** 一组行：挂得上的在前；挂不上的折进「挂不到「X」上（N）」。 */
    const rowList = <T,>(rows: readonly T[], documentOf: (row: T) => GraphDocument | null, render: (row: T) => React.ReactNode, id: string) => {
        const fits = rows.filter(entry => !misfit(documentOf(entry))),
            blocked = rows.filter(entry => misfit(documentOf(entry)));
        return (
            <>
                {fits.length > 0 && <ul className="m-0 -mx-2 grid list-none gap-0.5 p-0">{fits.map(render)}</ul>}
                {blocked.length > 0 && (
                    <Collapsible data-picker-blocked={id}>
                        <CollapsibleTrigger className="px-0 text-ui-sm text-fg-3">
                            {t('glance.behavior.pickerBlocked', {name: target.name, count: blocked.length})}
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                            <ul className="m-0 -mx-2 grid list-none gap-0.5 p-0 pt-1">{blocked.map(render)}</ul>
                        </CollapsibleContent>
                    </Collapsible>
                )}
            </>
        );
    };
    const empty = savedRows !== null && !projectRows.length && !savedRows.length;
    const section = (title: string, body: React.ReactNode, id: string) => (
        <section className="grid gap-1.5" data-picker-section={id}>
            <h3 className="m-0 text-label font-semibold text-fg-3">{title}</h3>
            {body}
        </section>
    );
    return (
        <DialogShellBody
            title={t('glance.behavior.pickerTitle', {name: target.name})}
            footer
            flush
            note={empty ? undefined : <PickerSources busy={busy} leave={() => finish(null)} />}
        >
            <DialogNavOutlet subview={subview}>
                {empty ? (
                    <Empty
                        className="min-h-0 flex-1 px-5 py-10"
                        icon={<Workflow />}
                        title={t('glance.behavior.pickerEmpty')}
                        actions={<PickerSources busy={busy} leave={() => finish(null)} primary />}
                    />
                ) : (
                    <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 py-4" data-behavior-picker="">
                        {projectRows.length > 0 &&
                            section(
                                t('glance.behavior.pickerInProject'),
                                rowList(
                                    projectRows,
                                    entry => entry.document,
                                    entry =>
                                        row('project:' + entry.id, entry.name, entry.document, {
                                            note: entry.unused ? t('glance.behavior.pickerUnused') : undefined,
                                            detail: entry.detail,
                                            remove: entry.unused
                                                ? () => {
                                                      project!.remove(entry.id);
                                                      setRemoved(previous => new Set([...previous, entry.id]));
                                                  }
                                                : undefined,
                                            pick: () => finish({kind: 'project', id: entry.id})
                                        }),
                                    'project'
                                ),
                                'project'
                            )}
                        {savedRows === null ? (
                            <LoadingRows label={t('glance.behavior.pickerLoading')} count={2} />
                        ) : (
                            savedRows.length > 0 &&
                            section(
                                t('glance.behavior.pickerMine'),
                                rowList(
                                    savedRows,
                                    entry => entry.document,
                                    entry =>
                                        row('saved:' + entry.key, entry.name, entry.document, {
                                            pick: () =>
                                                void run(async () => {
                                                    if (entry.document) await pickDocument(entry.document, signal);
                                                })
                                        }),
                                    'saved'
                                ),
                                'saved'
                            )
                        )}
                    </div>
                )}
            </DialogNavOutlet>
        </DialogShellBody>
    );
}

/** 两个去处：社区作品在同一个弹窗里进入一层；行为工坊是另一页，先关掉弹窗再走。进了社区那层就不再显示。 */
function PickerSources({busy, leave, primary = false}: {busy: boolean; leave: () => void; primary?: boolean}) {
    const nav = useDialogNav();
    if (nav.stack.length) return null;
    return (
        <span className={'flex flex-wrap items-center gap-2' + (primary ? ' justify-center' : '')}>
            <Button
                variant={primary ? 'default' : 'outline'}
                size="sm"
                nativeButton={false}
                role="link"
                data-picker-workshop=""
                render={<Link to="/logic" onClick={leave} />}
            >
                <Workflow />
                {t('glance.behavior.pickerWorkshop')}
            </Button>
            <Button
                variant="outline"
                size="sm"
                data-browse-published="behavior"
                disabled={busy}
                onClick={() => nav.push({id: 'community', title: t('publishedProjects.title')})}
            >
                <Globe />
                {t('publishedProjects.browse')}
            </Button>
        </span>
    );
}

/** 进入的一层：社区公开的行为。选中后复制一份带上署名，与本机的一样按同一条判定挂上；标题栏的返回回到本机列表。 */
function CommunityView({
    target,
    signal,
    pick
}: {
    target: BehaviorTarget;
    signal: AbortSignal;
    pick: (document: GraphDocument, signal: AbortSignal) => void | Promise<void>;
}) {
    const browser = usePublishedProjectBrowser(
        {
            kind: 'behavior',
            signal,
            preview: () => import('../logic/behavior-preview.tsx').then(module => module.mountBehaviorPreview),
            accept: ({item}) => {
                const reason = behaviorTargetProblem(readGraphDocument(item.project), target);
                if (reason) throw Error(reason);
            }
        },
        (selected, next) => pick({...readGraphDocument(selected.item.project), origin: workOriginOf(selected.metadata)}, next)
    );
    useDialogPrimary(browser.primary);
    return <div className="flex min-h-[min(60dvh,520px)] flex-col">{browser.body}</div>;
}
