import {useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {Button} from './button.tsx';
import {Empty} from './empty.tsx';
import {InlineNotice} from './inline-notice.tsx';
import {ListRow} from './list-row.tsx';
import {LoadingRows} from './loading-state.tsx';
import {SearchInput} from './search-input.tsx';
import {t, getLanguage, onLanguageChange} from '../i18n/i18n.ts';
import {
    listPublishedProjects,
    loadPublishedProject,
    loadPublishedWeapon,
    assertPublishedSelection,
    type PublishedProjectPickerKind,
    type PublishedProjectSelection,
    type PublishedProjectSummary
} from '../api/published-projects.ts';
import type {ProjectPreview} from '../storage/project-library.ts';
import {notify} from './toast.tsx';
import {DialogShellBody, openDialogShell, type DialogAction} from '../editor/dialog-shell.tsx';
import {errorMessage} from '../../forge/json.ts';

/** 预览与导入前准备归条目所属的功能：调用方按自己的条目类型传入。
 *  `prepare` 在校验（accept）之前跑，例如行为条目先把它锁定的模块版本导入本地库，否则空库里展开不出来。
 *  The owning feature supplies the preview and any preparation a selection needs before it is accepted. */
export type PublishedProjectBrowserOptions = {
    kind: PublishedProjectPickerKind;
    signal: AbortSignal;
    preview: () => Promise<ProjectPreview>;
    prepare?: (selection: PublishedProjectSelection, signal: AbortSignal) => Promise<unknown>;
    accept?: (selection: PublishedProjectSelection) => void | Promise<void>;
};
const copy = (key: string, params?: Record<string, string | number>) => t('publishedProjects.' + key, params);
const day = (created: number) => new Date(created).toLocaleDateString(getLanguage());

/** 选一件社区作品：列表与详情只给标题、作者、日期和预览；版本身份与下载地址留在选中结果里，不上界面。
 *  框是共享弹窗外壳（标题栏 ✕，底栏左「取消」右一个主按钮）。 */
export function showPublishedProjectPicker(options: PublishedProjectBrowserOptions): Promise<PublishedProjectSelection | null> {
    return openDialogShell<PublishedProjectSelection>(options.signal, (finish, signal) => <Picker {...options} signal={signal} finish={finish} />, {
        size: 'xl'
    });
}
function Picker({finish, ...options}: PublishedProjectBrowserOptions & {finish: (value: PublishedProjectSelection | null) => void}) {
    const browser = usePublishedProjectBrowser(options, finish);
    return (
        <DialogShellBody title={copy('title')} description={copy('hint')} primary={browser.primary} footer bodyClassName="flex min-h-0 flex-col">
            {browser.body}
        </DialogShellBody>
    );
}

/** 工坊起点选择器「社区」页：可复制的社区作品列表，选中后交给工坊按 ?share= 复制成本机副本打开。 */
export function PublishedStart({
    kind,
    preview,
    onShare
}: {
    kind: PublishedProjectPickerKind;
    preview: PublishedProjectBrowserOptions['preview'];
    onShare: (id: string) => void;
}) {
    const [lifetime, setLifetime] = useState(() => new AbortController());
    useEffect(() => {
        // 卸载后又挂回同一份状态（开发时的快速刷新）：换一个没取消的，列表才读得出来。
        if (lifetime.signal.aborted) setLifetime(new AbortController());
        return () => lifetime.abort();
    }, [lifetime]);
    const browser = usePublishedProjectBrowser({kind, signal: lifetime.signal, preview}, selection => onShare(selection.source.id));
    return (
        <div className="flex h-full min-h-[22rem] flex-col gap-3" data-community-start={kind}>
            {browser.body}
            <Button className="self-end" disabled={browser.primary.disabled} onClick={browser.primary.onClick}>
                {browser.primary.label}
            </Button>
        </div>
    );
}
/** 同一个社区作品列表，既能单独开成弹窗，也能作为另一个弹窗里的一页（弹窗只开一层）。
 *  返回正文与底栏主按钮；主按钮核对通过后把选中的作品交给 `onChoose`。 */
export function usePublishedProjectBrowser(
    {kind, signal, accept, prepare, preview: loadPreview}: PublishedProjectBrowserOptions,
    onChoose: (selection: PublishedProjectSelection, signal: AbortSignal) => void | Promise<void>
): {body: ReactNode; primary: DialogAction} {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [query, setQuery] = useState(''),
        [rows, setRows] = useState<PublishedProjectSummary[]>([]),
        [next, setNext] = useState<string | null>(null),
        [selected, setSelected] = useState<PublishedProjectSelection | null>(null),
        [loading, setLoading] = useState(true),
        [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const search = useRef(''),
        request = useRef<AbortController | null>(null),
        operation = useRef(false),
        lifetime = useRef<AbortController | null>(null);
    const fail = (error: unknown, current: AbortSignal) => {
        if (!current.aborted) {
            const message = errorMessage(error);
            setError(message);
            notify(message, {id: 'published-project-error'});
        }
    };
    async function list(more = false) {
        const view = lifetime.current;
        if (!view || view.signal.aborted || signal.aborted || operation.current) return;
        request.current?.abort();
        const round = new AbortController();
        request.current = round;
        const current = AbortSignal.any([signal, view.signal, round.signal]);
        setLoading(true);
        setError('');
        if (!more) {
            search.current = query;
            setRows([]);
            setNext(null);
            setSelected(null);
        }
        try {
            const result = await listPublishedProjects(kind, search.current, more ? (next ?? undefined) : undefined, current);
            if (current.aborted) return;
            setRows(previous => (more ? [...new Map([...previous, ...result.items].map(row => [row.id, row])).values()] : result.items));
            setNext(result.next);
        } catch (error) {
            fail(error, current);
        } finally {
            if (!current.aborted) setLoading(false);
        }
    }
    useLayoutEffect(() => {
        // Back/Escape can remove this page while the enclosing picker remains open.
        const view = new AbortController();
        lifetime.current = view;
        operation.current = false;
        setBusy(false);
        void list();
        return () => {
            view.abort();
            request.current?.abort();
        };
    }, [kind, signal]);
    async function choose(row: PublishedProjectSummary) {
        const view = lifetime.current;
        if (!view || view.signal.aborted || signal.aborted || operation.current) return;
        const current = AbortSignal.any([signal, view.signal]);
        operation.current = true;
        setBusy(true);
        setSelected(null);
        setError('');
        try {
            const selection = await (kind === 'weapon' ? loadPublishedWeapon(row.id, current) : loadPublishedProject(row.id, kind, current));
            current.throwIfAborted();
            await prepare?.(selection, current);
            current.throwIfAborted();
            await accept?.(selection);
            current.throwIfAborted();
            setSelected(selection);
        } catch (error) {
            fail(error, current);
        } finally {
            if (!current.aborted) {
                operation.current = false;
                setBusy(false);
            }
        }
    }
    async function applySelection() {
        const view = lifetime.current;
        if (!selected || !view || view.signal.aborted || signal.aborted || operation.current) return;
        const current = AbortSignal.any([signal, view.signal]);
        operation.current = true;
        setBusy(true);
        setError('');
        try {
            await assertPublishedSelection(kind, selected, current);
            current.throwIfAborted();
            await accept?.(selected);
            current.throwIfAborted();
            await onChoose(structuredClone(selected), current);
        } catch (error) {
            if (!current.aborted) {
                setSelected(null);
                fail(error, current);
            }
        } finally {
            if (!current.aborted) {
                operation.current = false;
                setBusy(false);
            }
        }
    }
    const body = (
        <div
            className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-4 overflow-hidden max-[760px]:grid-cols-1 max-[760px]:overflow-y-auto"
            data-published-picker={kind}
        >
            <section className="flex min-h-0 flex-col gap-3" aria-busy={loading || busy}>
                <form
                    className="flex gap-2"
                    onSubmit={event => {
                        event.preventDefault();
                        void list();
                    }}
                >
                    <SearchInput
                        className="flex-1"
                        label={copy('search')}
                        clearLabel={copy('clearSearch')}
                        value={query}
                        disabled={busy}
                        onValueChange={setQuery}
                        autoFocus
                    />
                    <Button type="submit" variant="outline" disabled={busy || loading}>
                        {copy('searchAction')}
                    </Button>
                </form>
                {error && <InlineNotice tone="danger" title={error} />}
                <ul className="m-0 grid min-h-0 list-none content-start gap-0.5 overflow-y-auto p-0 max-[760px]:max-h-[30dvh]">
                    {rows.map(row => (
                        <li key={row.id} className="min-w-0">
                            <ListRow
                                data-published-id={row.id}
                                title={row.title}
                                secondary={[row.author, day(row.created)].filter(Boolean).join(' · ')}
                                selected={selected?.source.id === row.id}
                                aria-pressed={selected?.source.id === row.id}
                                disabled={busy || loading}
                                onClick={() => void choose(row)}
                            />
                        </li>
                    ))}
                </ul>
                {!rows.length && !loading && !error && <Empty variant="inline" title={copy('empty')} />}
                {loading && <LoadingRows label={copy('loading')} count={rows.length ? 1 : 4} />}
                {next && (
                    <Button variant="outline" size="sm" disabled={busy || loading} onClick={() => void list(true)}>
                        {copy('more')}
                    </Button>
                )}
            </section>
            <section className="flex min-h-0 flex-col gap-2 overflow-y-auto">
                {selected ? (
                    <>
                        <h3 className="m-0 text-section text-fg-1 wrap-anywhere">{selected.metadata.title}</h3>
                        <p className="m-0 text-ui-sm text-fg-3">{[selected.metadata.author, day(selected.metadata.created)].filter(Boolean).join(' · ')}</p>
                        <Preview selection={selected} load={loadPreview} />
                    </>
                ) : (
                    <Empty variant="inline" title={copy('pick')} />
                )}
            </section>
        </div>
    );
    return {body, primary: {label: busy ? copy('loading') : copy('choose'), disabled: busy || loading || !selected, onClick: () => void applySelection()}};
}
function Preview({selection, load}: {selection: PublishedProjectSelection; load: PublishedProjectBrowserOptions['preview']}) {
    const host = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const node = host.current;
        if (!node) return;
        let closed = false,
            dispose = () => {};
        void load()
            .then(mount => {
                if (!closed) dispose = mount(node, selection.item);
            })
            .catch(error => {
                if (!closed) {
                    node.replaceChildren();
                    notify(errorMessage(error), {id: 'published-preview-error'});
                }
            });
        return () => {
            closed = true;
            dispose();
        };
    }, [selection, load]);
    return (
        <div
            className="h-[clamp(220px,40vh,440px)] min-w-0 shrink-0 overflow-hidden rounded-control border border-line bg-panel [&_.authoring-project-preview]:h-full [&_canvas]:max-w-full"
            ref={host}
        />
    );
}
