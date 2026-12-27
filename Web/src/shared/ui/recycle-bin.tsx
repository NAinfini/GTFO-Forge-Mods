import * as React from 'react';
import {RotateCcw, Trash2, X} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {Button, IconButton} from './button.tsx';
import {DialogShell} from '../editor/dialog-shell.tsx';
import {confirm} from './alert-dialog.tsx';
import {Empty} from './empty.tsx';
import {InlineNotice} from './inline-notice.tsx';
import {ListRow} from './list-row.tsx';

import {notify, showUndoToast} from './toast.tsx';
import {RecycleBinUnavailableError} from '../../forge/storage/recycle-bin.ts';
import {errorMessage} from '../../forge/json.ts';

// 本机作品的回收区（FORGE-FRAMEWORK §3.6、§4.5 W1）：地图、敌人、工坊、房间、行为都按同一套接口接入——
// 一个能列出、能恢复、能永久清除的存储，界面只写这一份。删除本身不弹确认框：它先进回收区，随后一条
// 「已移到回收区 · 撤销」提示；回收区写不进去就取消删除，提示作品没有删除并给「下载备份」。只有永久
// 清除才要第二次确认。

/** 回收区一行；`id` 是它在原本存储里的身份，恢复优先用回这个 id。 */
interface RecycleBinRow {
    trashId: string;
    id: string;
    name: string;
    deletedAt: number;
}

/** 每类作品各自的存储只要满足这三个方法就能接进回收区；`document-store.ts` 与
 *  `room-library-store.ts` 的实现都原样满足这个形状。 */
export interface RecycleBinSource {
    listTrash(): Promise<RecycleBinRow[]>;
    restoreTrash(trashId: string): Promise<unknown>;
    purgeTrash(trashId: string): Promise<void>;
}

/** 删除已经进了回收区：「已移到回收区 · 撤销」，点「撤销」把作品放回来。`onRestored` 用放回后的
 *  key/id 刷新调用方自己的列表。`trashId` 为 null 表示本来就没有这件作品，什么也不提示。 */
export function notifyWorkDeleted(source: Pick<RecycleBinSource, 'restoreTrash'>, name: string, trashId: string | null, onRestored?: (id: string) => void) {
    if (!trashId) return;
    showUndoToast({
        message: t('editorShell.movedToRecycleBin', {name}),
        undoLabel: t('common.action.undo'),
        onUndo: () => {
            void (async () => {
                try {
                    const id = await source.restoreTrash(trashId);
                    onRestored?.(String(id));
                    notify(t('site.recycleBinRestored', {name}), {type: 'success', id: 'recycle-bin-restored'});
                } catch (error) {
                    notify(errorMessage(error), {id: 'recycle-bin-error'});
                }
            })();
        }
    });
}

export interface DeleteWorkRequest {
    name: string;
    /** 真正的删除：先写回收区再删原件，返回回收区那一行的 id；回收区写不进去时抛 RecycleBinUnavailableError。 */
    remove: () => Promise<string | null>;
    source: Pick<RecycleBinSource, 'restoreTrash'>;
    /** 回收区不可用时提示里的「下载备份」。 */
    backup?: () => void;
    onRestored?: (id: string) => void;
}

/**
 * 删除一件作品的唯一流程：不问确认，删完给「已移到回收区 · 撤销」。回收区写不进去时作品没有被删，
 * 提示「回收区暂时不可用，作品没有删除；可以先下载备份」并给「下载备份」。返回作品是否真的删掉了。
 */
export async function deleteWork({name, remove, source, backup, onRestored}: DeleteWorkRequest): Promise<boolean> {
    let trashId: string | null;
    try {
        trashId = await remove();
    } catch (error) {
        if (error instanceof RecycleBinUnavailableError) {
            notify(error.message, {
                type: 'warning',
                id: 'recycle-bin-unavailable',
                action: backup ? {label: t('editorShell.downloadBackup'), onClick: backup} : undefined
            });
            return false;
        }
        notify(errorMessage(error), {id: 'work-delete-failed'});
        return false;
    }
    notifyWorkDeleted(source, name, trashId, onRestored);
    return trashId != null;
}

/** 删一件读不出来的作品前的确认，全站同一句：读不出来就查不到谁引用它；删后进回收区，恢复后仍然打不开。 */
export const confirmDeleteUnreadable = (name: string, confirmLabel: string) =>
    confirm({title: t('site.worksDeleteUnreadableTitle', {name}), message: t('site.worksDeleteUnreadable'), confirmLabel, danger: true});

/** One thing the author must agree to before a work is deleted: the work cannot be read (so nothing can say who uses it), or levels still use it. */
export interface RemovalImpact {
    code: 'unreadable' | 'in-use';
    text: string;
}
/** A work's deletion as the works list offers it: the card's delete item and the page commands' site_delete both run this, never their own copy. */
export interface WorkRemoval {
    /** What the author must agree to first; empty when nothing stands in the way. */
    impact: () => Promise<readonly RemovalImpact[]>;
    /** The delete itself, to the recycle bin with the undo notice (`deleteWork`); false when the work was not removed (the notice says why). */
    run: () => Promise<boolean>;
}
/** The card's delete item: asks for what `impact` found (the unreadable sentence, or the places that use it), then deletes. */
export async function removeWithConfirm(name: string, label: string, removal: WorkRemoval): Promise<boolean> {
    const impact = await removal.impact();
    if (impact.some(row => row.code === 'unreadable')) {
        if (!(await confirmDeleteUnreadable(name, label))) return false;
    } else {
        const used = impact.find(row => row.code === 'in-use');
        if (used && !(await confirm({title: label, message: t('site.worksDeleteReferences', {locations: used.text}), confirmLabel: label, danger: true})))
            return false;
    }
    return removal.run();
}

function RecycleBinRowItem({row, busy, onRestore, onPurge}: {row: RecycleBinRow; busy: boolean; onRestore: () => void; onPurge: () => void}) {
    return (
        <li className="flex min-w-0 items-center gap-1 rounded-control pr-1 hover:bg-hover">
            <ListRow
                className="min-w-0 flex-1 hover:bg-transparent"
                disabled
                title={row.name}
                secondary={t('site.recycleBinDeletedAt', {when: new Date(row.deletedAt).toLocaleString()})}
            />
            <Button variant="outline" size="sm" disabled={busy} onClick={onRestore}>
                <RotateCcw />
                {t('site.recycleBinRestore')}
            </Button>
            <IconButton size="icon-sm" variant="destructive-ghost" label={t('site.recycleBinPurge')} icon={<X />} disabled={busy} onClick={onPurge} />
        </li>
    );
}

export interface RecycleBinButtonProps {
    /** 元素 id 前缀。 */
    id: string;
    source: RecycleBinSource;
    /** 恢复成功后，调用方据此把作品加回自己的列表（重新读一次 list，或直接插入一行）。 */
    onRestored?: (id: string) => void;
}

/** 头部的「回收区」按钮，点开是一个列出全部已删除作品的对话框，恢复即时生效，永久清除二次确认。 */
export function RecycleBinButton({id, source, onRestored}: RecycleBinButtonProps) {
    const [open, setOpen] = React.useState(false);
    return (
        <>
            <Button id={`${id}-recycle-bin`} variant="outline" onClick={() => setOpen(true)}>
                <Trash2 />
                {t('site.recycleBin')}
            </Button>
            <RecycleBinDialog open={open} onOpenChange={setOpen} source={source} onRestored={onRestored} />
        </>
    );
}

/** 回收区对话框本身，受控：放在「⋯」菜单后面时，菜单项（`recycleBinMenuAction`）把 `open` 设成 true。 */
export function RecycleBinDialog({
    open,
    onOpenChange,
    source,
    onRestored
}: {open: boolean; onOpenChange: (open: boolean) => void} & Pick<RecycleBinButtonProps, 'source' | 'onRestored'>) {
    const [rows, setRows] = React.useState<RecycleBinRow[] | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const ticket = React.useRef(0);
    async function refresh() {
        const mine = ++ticket.current;
        setError('');
        try {
            const next = await source.listTrash();
            if (mine === ticket.current) setRows(next);
        } catch (error) {
            if (mine === ticket.current) {
                setError(error instanceof Error ? error.message : String(error || t('site.recycleBinLoadFailed')));
                setRows([]);
            }
        }
    }
    React.useEffect(() => {
        if (open) void refresh();
        else {
            ticket.current++; // 关掉后晚到的列表结果作废
            setRows(null);
        }
    }, [open]);
    async function restore(row: RecycleBinRow) {
        setBusy(true);
        try {
            const id = await source.restoreTrash(row.trashId);
            setRows(current => current?.filter(item => item.trashId !== row.trashId) ?? null);
            onRestored?.(String(id));
            notify(t('site.recycleBinRestored', {name: row.name}), {type: 'success', id: 'recycle-bin-restored'});
        } catch (error) {
            notify(errorMessage(error), {id: 'recycle-bin-error'});
        } finally {
            setBusy(false);
        }
    }
    async function purge(row: RecycleBinRow) {
        await confirm({
            title: t('site.recycleBinPurgeTitle', {name: row.name}),
            message: t('site.recycleBinPurgeWarning'),
            confirmLabel: t('site.recycleBinPurge'),
            danger: true,
            onConfirm: async () => {
                await source.purgeTrash(row.trashId);
                setRows(current => current?.filter(item => item.trashId !== row.trashId) ?? null);
            }
        });
    }
    return (
        <>
            <DialogShell size="lg" open={open} onOpenChange={onOpenChange} title={t('site.recycleBin')} description={t('site.recycleBinHelp')}>
                {error && <InlineNotice tone="danger" title={error} />}
                {rows === null ? (
                    <p role="status" className="my-2 text-ui-sm text-fg-3">
                        {t('dialog.working')}
                    </p>
                ) : rows.length ? (
                    <ul className="m-0 grid list-none gap-0.5 p-0">
                        {rows.map(row => (
                            <RecycleBinRowItem key={row.trashId} row={row} busy={busy} onRestore={() => void restore(row)} onPurge={() => void purge(row)} />
                        ))}
                    </ul>
                ) : (
                    <Empty variant="inline" title={t('site.recycleBinEmpty')} />
                )}
            </DialogShell>
        </>
    );
}
