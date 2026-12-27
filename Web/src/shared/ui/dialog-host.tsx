import {useSyncExternalStore, type ReactNode} from 'react';
import {createListeners} from '../../forge/lib/listeners.ts';
import {Dialog, DialogContent, rememberDialogOpener, resolveDialogOpener, type DialogOpener, type DialogSize} from './dialog.tsx';
import {enterDialogView} from './dialog-navigation.ts';

type Options = {
    size: DialogSize;
    className?: string;
    closeButton?: boolean;
    label?: string;
    descriptionId?: string;
    role?: 'dialog' | 'alertdialog';
    canCancel?: () => boolean;
};
type Entry = Options & {id: number; node: ReactNode; cancel: () => void; trigger: DialogOpener | null};
let entries: readonly Entry[] = [],
    sequence = 0;
const {subscribe, emit} = createListeners();
const publish = (next: readonly Entry[]) => {
    entries = next;
    emit();
};

/** One host for awaited dialogs. Child pickers and confirmations enter the current window in place. */
export function openDialog<T>(
    signal: AbortSignal,
    render: (finish: (value: T | null) => void, signal: AbortSignal) => ReactNode,
    options: Options
): Promise<T | null> {
    if (signal.aborted) return Promise.resolve(null);
    const id = ++sequence,
        life = new AbortController(),
        trigger = rememberDialogOpener();
    return new Promise(resolve => {
        let closed = false,
            leave: (() => void) | null = null;
        const finish = (value: T | null) => {
            if (closed) return;
            closed = true;
            life.abort();
            if (leave) leave();
            else publish(entries.filter(entry => entry.id !== id));
            resolve(value);
        };
        const cancel = () => {
            if (options.canCancel?.() !== false) finish(null);
        };
        signal.addEventListener('abort', () => finish(null), {once: true, signal: life.signal});
        const node = render(finish, life.signal);
        if (closed) return; // render 里就已经结束了：不再打开一个没人关的窗
        leave = enterDialogView({node, cancel, dispose: () => finish(null), label: options.label, descriptionId: options.descriptionId, role: options.role});
        if (!leave) publish([...entries, {...options, id, node, cancel, trigger}]);
    });
}

/** Mounted once in the app shell; there is only one modal root. */
export function DialogHost() {
    const stack = useSyncExternalStore(
            subscribe,
            () => entries,
            () => entries
        ),
        entry = stack[0];
    if (!entry) return null;
    return (
        <Dialog
            key={entry.id}
            open
            disablePointerDismissal
            onOpenChange={open => {
                if (!open) entry.cancel();
            }}
        >
            <DialogContent
                size={entry.size}
                className={entry.className}
                role={entry.role}
                aria-label={entry.label}
                aria-describedby={entry.descriptionId}
                finalFocus={() => resolveDialogOpener(entry.trigger)}
                showCloseButton={entry.closeButton ?? false}
                data-dialog-host={entry.id}
            >
                {entry.node}
            </DialogContent>
        </Dialog>
    );
}
