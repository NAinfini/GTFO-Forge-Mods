import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {useBlocker, type ShouldBlockFn} from '@tanstack/react-router';
import {Download, RotateCcw, Trash2} from 'lucide-react';
import {getLanguage, t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Button} from '../ui/button.tsx';
import {InlineNotice} from '../ui/inline-notice.tsx';
import {Lamp} from '../ui/status-badge.tsx';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../ui/popover.tsx';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle
} from '../ui/alert-dialog.tsx';
import type {EditorDocumentSource, SaveState} from './document.ts';
import {downloadBlob} from '../lib/download-blob.ts';
import {errorMessage} from '../../forge/json.ts';
import {leaveRefusals} from './leave-refusals.ts';

// 全站编辑器同一套保存状态（FORGE-FRAMEWORK §3.6「草稿、历史与导出」）：顶栏一颗状态按钮、底栏一行字、离开时一个确认，
// 五个编辑器都从这里拿，不各写一套。四种状态：已保存 / 有改动还没存（等落盘或存不进作品）/ 正在保存 / 保存失败。
// 有改动存不进作品或保存失败时，改动已经作为本机草稿留着；状态按钮里写原因，给重试和下载备份。

/** 底栏与读屏用的一句话。`pending` 带原因时是「有输入还没应用」，原因就是这句话。 */
function saveStateText(state: SaveState): string {
    if (state.status === 'pending' && state.message) return t('editorShell.saveState.unapplied');
    return t('editorShell.saveState.' + state.status);
}

const timeText = (at: number) => new Intl.DateTimeFormat(getLanguage(), {hour: '2-digit', minute: '2-digit', second: '2-digit'}).format(at);
const fileName = (name: string) => name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').trim() || 'draft';

/** 保存状态灯：已存绿圆、保存中蓝圆（呼吸）、有输入没存进去黄菱形、失败红方块。 */
function StateIcon({state}: {state: SaveState}) {
    if (state.status === 'saved') return <Lamp tone={state.setAside ? 'warn' : 'ok'} />;
    if (state.status === 'error') return <Lamp tone="danger" />;
    if (state.status === 'invalid' || (state.status === 'pending' && state.message)) return <Lamp tone="warn" />;
    return <Lamp tone="info" pulse />;
}
/** 这次保存是什么情况：一两句话，读者的话。 */
function stateDetail(state: SaveState): string {
    switch (state.status) {
        case 'saved':
            return state.savedAt ? t('editorShell.saveDetail.savedAt', {time: timeText(state.savedAt)}) : t('editorShell.saveDetail.savedOpen');
        case 'pending':
            return state.message ?? t('editorShell.saveDetail.pending');
        case 'saving':
            return t('editorShell.saveDetail.saving');
        case 'invalid':
            return t('editorShell.saveDetail.invalid');
        case 'error':
            return t('editorShell.saveDetail.error');
    }
}

export interface SaveIndicatorProps {
    state: SaveState;
    /** 窄的时候只留图标；文字还在读屏里。 */
    compact: boolean;
    onRetry: () => void;
    /** 下载这件作品现在的样子（作品文件）；编辑器没有作品文件去处时不给。 */
    onBackup?: () => Promise<void>;
    /** 丢掉放到一边的草稿（进回收区，可撤销）。 */
    onDiscardSetAside?: () => void | Promise<void>;
}

/** 顶栏的保存状态：一颗按钮，点开写清楚存在哪、存到哪一步、为什么没存上，以及能做什么。 */
export function SaveIndicator({state, compact, onRetry, onBackup, onDiscardSetAside}: SaveIndicatorProps) {
    const text = saveStateText(state);
    const [backup, setBackup] = React.useState<{busy: boolean; failure?: string}>({busy: false});
    const runBackup = () => {
        if (!onBackup) return;
        setBackup({busy: true});
        void onBackup().then(
            () => setBackup({busy: false}),
            error => setBackup({busy: false, failure: errorMessage(error)})
        );
    };
    const reason = state.status === 'invalid' || state.status === 'error' ? state.message : undefined;
    return (
        <span
            data-slot="editor-save-state"
            data-status={state.status}
            data-set-aside={state.setAside ? '' : undefined}
            className="flex shrink-0 items-center gap-1"
        >
            <Popover>
                <PopoverTrigger
                    render={
                        <button
                            type="button"
                            aria-label={compact ? text : undefined}
                            className="flex h-control-sm items-center gap-1.5 rounded-control px-1.5 text-ui-sm text-fg-3 outline-none hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-focus"
                        />
                    }
                >
                    <span aria-hidden="true" className="flex size-4 items-center justify-center">
                        <StateIcon state={state} />
                    </span>
                    <span role="status" className={cn(compact && 'sr-only', state.status === 'error' && 'text-danger-ink')}>
                        {text}
                    </span>
                </PopoverTrigger>
                <PopoverContent align="end" className="grid w-[min(22rem,calc(100vw-2rem))] gap-3" data-save-details="">
                    <PopoverTitle className="flex items-center gap-2 text-ui font-semibold text-fg-1">
                        <StateIcon state={state} />
                        {text}
                    </PopoverTitle>
                    <p className="m-0 text-ui-sm text-fg-2">{stateDetail(state)}</p>
                    {reason && (
                        <p className="m-0 wrap-anywhere text-ui-sm text-danger-ink" data-save-reason="">
                            {reason}
                        </p>
                    )}
                    {state.setAside &&
                        (state.setAside.cause === 'stale' ? (
                            <InlineNotice
                                tone="warn"
                                title={t('editorShell.saveDetail.staleDraftTitle')}
                                description={t('editorShell.saveDetail.staleDraftBody')}
                            />
                        ) : state.setAside.cause === 'other' ? (
                            <InlineNotice
                                tone="warn"
                                title={t('editorShell.saveDetail.otherDraftTitle')}
                                description={t('editorShell.saveDetail.otherDraftBody')}
                            />
                        ) : (
                            <InlineNotice
                                tone="warn"
                                title={t('editorShell.saveDetail.setAsideTitle')}
                                description={
                                    state.setAside.reason
                                        ? t('editorShell.saveDetail.setAsideReason', {reason: state.setAside.reason})
                                        : t('editorShell.saveDetail.setAsideBody')
                                }
                            />
                        ))}
                    <p className="m-0 text-ui-sm text-fg-3">{t('editorShell.saveDetail.where')}</p>
                    {backup.failure && (
                        <p role="alert" className="m-0 wrap-anywhere text-ui-sm text-danger-ink">
                            {backup.failure}
                        </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {state.status === 'error' && (
                            <Button size="sm" onClick={onRetry}>
                                <RotateCcw />
                                {t('documents.retry')}
                            </Button>
                        )}
                        {onBackup && (
                            <Button size="sm" variant="outline" disabled={backup.busy} data-save-backup="" onClick={runBackup}>
                                <Download />
                                {t('editorShell.saveAction.backup')}
                            </Button>
                        )}
                        {state.setAside && (
                            <Button
                                size="sm"
                                variant="outline"
                                data-save-draft-download=""
                                onClick={() => {
                                    const aside = state.setAside!;
                                    downloadBlob(
                                        new Blob([aside.json], {type: 'application/json'}),
                                        fileName(aside.name) + '-' + t('editorShell.saveAction.draftSuffix') + '.forge'
                                    );
                                }}
                            >
                                <Download />
                                {t('editorShell.saveAction.downloadDraft')}
                            </Button>
                        )}
                        {state.setAside && onDiscardSetAside && (
                            <Button size="sm" variant="destructive-ghost" data-save-draft-discard="" onClick={() => void onDiscardSetAside()}>
                                <Trash2 />
                                {t('editorShell.saveAction.discardDraft')}
                            </Button>
                        )}
                    </div>
                </PopoverContent>
            </Popover>
            {state.status === 'error' && (
                <Button size="xs" variant="outline" onClick={onRetry}>
                    {t('common.action.retry')}
                </Button>
            )}
        </span>
    );
}

// ---- 离开 ----

/** The existing confirmation is the only authority to abandon unapplied input. Cancellation/rejection is inert. */
async function confirmPendingInputDeparture(
    source: Pick<EditorDocumentSource<unknown>, 'discardPendingInputs'>,
    confirmation: Promise<boolean>
): Promise<boolean> {
    const leave = await confirmation;
    if (leave) source.discardPendingInputs?.();
    return leave;
}

/** 离开拦截：换地址前先把最后一笔存进本机；真的存不上才问。浏览器刷新或关标签页只在确实没存上时拦。 */
export function useEditorLeaveGuard<D>(
    source: EditorDocumentSource<D>,
    backup?: () => Promise<void>,
    input?: {prepare: () => SaveState | undefined; current: () => SaveState | undefined}
) {
    const backupRef = React.useRef(backup);
    backupRef.current = backup;
    const shouldBlockFn = React.useCallback<ShouldBlockFn>(
        async ({current, next}) => {
            if (current.pathname === next.pathname && JSON.stringify(current.search) === JSON.stringify(next.search)) return false;
            // 存不上的原因记在保存状态里，这里只看结果。
            const pending = input?.prepare();
            if (!pending)
                try {
                    await source.save();
                } catch {
                    /* 见 saveState */
                }
            const state = pending ?? source.saveState();
            if (state.status === 'saved') {
                await source.leaving?.();
                return false;
            }
            const leave = await confirmPendingInputDeparture(source, askLeave(state, backupRef.current));
            if (!leave) leaveRefusals.emit();
            return !leave;
        },
        [source, input]
    );
    useBlocker({shouldBlockFn, enableBeforeUnload: () => input?.current() != null || source.saveState().status !== 'saved'});
}

function LeaveBody({state, backup, finish}: {state: SaveState; backup?: () => Promise<void>; finish: (leave: boolean) => void}) {
    const [busy, setBusy] = React.useState(false),
        [result, setResult] = React.useState<{done: boolean; failure?: string} | null>(null);
    const reason = state.message;
    return (
        <AlertDialog
            open
            onOpenChange={open => {
                if (!open && !busy) finish(false);
            }}
        >
            <AlertDialogContent data-leave-unsaved={state.status}>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('editorShell.leave.title')}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t(state.status === 'pending' && state.message ? 'editorShell.leave.unapplied' : 'editorShell.leave.body')}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {reason && (
                    <p className="m-0 wrap-anywhere text-ui-sm text-danger-ink" data-leave-reason="">
                        {reason}
                    </p>
                )}
                {result?.done && <InlineNotice tone="ok" title={t('editorShell.leave.backupDone')} />}
                {result?.failure && <InlineNotice tone="danger" title={result.failure} />}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy} onClick={() => finish(false)}>
                        {t('editorShell.leave.stay')}
                    </AlertDialogCancel>
                    {backup && (
                        <Button
                            type="button"
                            variant="secondary"
                            disabled={busy}
                            data-leave-backup=""
                            onClick={() => {
                                setBusy(true);
                                void backup()
                                    .then(
                                        () => setResult({done: true}),
                                        error => setResult({done: false, failure: errorMessage(error)})
                                    )
                                    .finally(() => setBusy(false));
                            }}
                        >
                            <Download />
                            {t('editorShell.saveAction.backup')}
                        </Button>
                    )}
                    <AlertDialogAction variant="destructive" disabled={busy} data-leave-anyway="" onClick={() => finish(true)}>
                        {t('editorShell.leave.go')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** 和站点确认框同一种外观；路由拦截在 React 树外等答案，所以自己挂一个根。 */
function askLeave(state: SaveState, backup?: () => Promise<void>): Promise<boolean> {
    const container = document.createElement('div');
    container.dataset.slot = 'alert-dialog-host';
    document.body.append(container);
    const root = createRoot(container);
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return new Promise<boolean>(resolve => {
        let settled = false;
        const finish = (leave: boolean) => {
            if (settled) return;
            settled = true;
            queueMicrotask(() => {
                root.unmount();
                container.remove();
                if (trigger?.isConnected) trigger.focus();
            });
            resolve(leave);
        };
        root.render(<LeaveBody state={state} backup={backup} finish={finish} />);
    });
}
