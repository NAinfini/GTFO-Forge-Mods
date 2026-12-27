import {useSyncExternalStore} from 'react';
import {CircleCheck, Info, OctagonX, TriangleAlert, X} from 'lucide-react';
import {Toaster as SonnerToaster, toast as sonner, type ExternalToast, type ToastClassnames} from 'sonner';
import {t} from '../i18n/i18n.ts';
import {recordError} from '../lib/recent-errors.ts';

// The one toast surface of the site, and the one way to post to it (FORGE-FRAMEWORK §3.6): sonner, bottom
// right (bottom centre while a dialog is open, top centre on a phone dialog), at most three visible, styled only from the design tokens. sonner's own look is switched off
// (`unstyled`) because it injects unlayered CSS, which beats every Tailwind utility regardless of
// specificity; each part is therefore styled here. Deleting answers with an undo toast, not a
// confirmation dialog (§1), and a failure that belongs to a place on screen is an InlineNotice or a
// FieldError there — a toast is for what happened away from where the reader is looking (§12).

type ToastType = 'success' | 'info' | 'warning' | 'error';
type ToastAction = {label: string; onClick: () => void};

export interface NotifyOptions {
    /** What kind of outcome this is; it picks the icon, the colour and how long the toast stays. */
    type?: ToastType;
    /** Posting twice with the same id replaces the toast instead of stacking a second one. */
    id?: string;
    /** Milliseconds on screen; without one the kind decides. */
    timeout?: number;
    /** The headline. Without one it is the generic word for the kind ("错误", "完成"). */
    title?: string;
    /** One thing the reader can do about it, e.g. "看详情". */
    action?: ToastAction;
    /** Technical detail (codes, file paths) folded behind a "details" row under the message. */
    details?: string;
}

export type UndoToastRequest = {message: string; undoLabel: string; onUndo: () => void; duration?: number};

// Errors and warnings stay on screen longer: they are the ones a reader has to act on.
const durationByType: Record<ToastType, number> = {success: 4000, info: 4000, warning: 5000, error: 8000};
const undoDuration = 5000;

// 和状态页同一套语言：左上、右下两角状态色的图纸角标，图标坐在同色的浅底格里；琥珀只留给通知里的那个动作。
const toastClassNames: ToastClassnames = {
    toast:
        'forge-toast relative flex w-(--width) max-w-[calc(100vw-32px)] items-center gap-3 overflow-hidden rounded-overlay border border-line-strong bg-popover py-3 pr-11 pl-4 text-ui text-fg-1 shadow-e3 pointer-coarse:pr-14 [&[data-expanded=false][data-front=false]>*]:opacity-0 data-[expanded=false]:data-[front=false]:before:opacity-0 data-[expanded=false]:data-[front=false]:after:opacity-0 ' +
        'before:absolute before:top-0 before:left-0 before:size-2 before:border-t-2 before:border-l-2 before:border-line-strong after:absolute after:right-0 after:bottom-0 after:size-2 after:border-r-2 after:border-b-2 after:border-line-strong ' +
        'data-[type=error]:before:border-danger data-[type=error]:after:border-danger data-[type=warning]:before:border-warn data-[type=warning]:after:border-warn data-[type=success]:before:border-ok data-[type=success]:after:border-ok data-[type=info]:before:border-info data-[type=info]:after:border-info',
    content: 'flex min-w-0 flex-1 flex-col gap-0.5',
    title: 'forge-toast-title text-ui font-medium text-fg-1',
    description: 'forge-toast-description max-h-45 overflow-auto text-ui-sm whitespace-pre-line text-fg-2 wrap-anywhere',
    icon: 'flex size-7 shrink-0 items-center justify-center rounded-key border border-line bg-raised in-data-[type=error]:border-danger/40 in-data-[type=error]:bg-danger-soft in-data-[type=warning]:border-warn/40 in-data-[type=warning]:bg-warn-soft in-data-[type=success]:border-ok/40 in-data-[type=success]:bg-ok-soft in-data-[type=info]:border-info/40 in-data-[type=info]:bg-info-soft',
    actionButton:
        'inline-flex h-control-sm shrink-0 items-center gap-1 rounded-control border border-transparent bg-accent px-2.5 text-ui-sm font-medium text-accent-contrast transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
    closeButton:
        'forge-toast-close absolute m-0 border-0 bg-transparent p-0 top-1/2 right-2 flex size-control-sm -translate-y-1/2 items-center justify-center rounded-control text-fg-3 transition-colors duration-(--ui-dur-fast) hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:size-touch'
};

const toastIcons = {
    success: <CircleCheck className="size-4 text-ok" />,
    info: <Info className="size-4 text-info" />,
    warning: <TriangleAlert className="size-4 text-warn" />,
    error: <OctagonX className="size-4 text-danger-ink" />,
    close: <X className="size-4" />
};

const post: {[type in ToastType]: (message: string, options: ExternalToast) => string | number} = {
    success: sonner.success,
    info: sonner.info,
    warning: sonner.warning,
    error: sonner.error
};

const MODAL_SELECTOR = '[data-slot=dialog-content],[data-slot=alert-dialog-content]';
type ToastPlace = 'bottom-right' | 'bottom-center' | 'top-center';
/** No dialog: bottom right. A dialog has its title at the top and its buttons at the bottom right (the first footer item at the bottom
 *  left), so toasts take the bottom centre; a phone dialog fills the screen with its buttons across the bottom, so there they take the top. */
const toastPlace = (): ToastPlace =>
    typeof document === 'undefined' || document.querySelector(MODAL_SELECTOR) == null ? 'bottom-right' : innerWidth < 640 ? 'top-center' : 'bottom-center';
function subscribeModal(listener: () => void): () => void {
    // Dialogs portal into body; one observer per mounted toaster (there is one per surface).
    const observer = new MutationObserver(listener);
    observer.observe(document.body, {childList: true, subtree: true});
    return () => observer.disconnect();
}

/** Mount once per surface. Both labels are the caller's copy: the close button and the toast region.
 *  While a dialog is open the region moves (`toastPlace`) so it covers neither the dialog's title nor its buttons. */
function Toaster({closeLabel, containerLabel}: {closeLabel: string; containerLabel: string}) {
    const place = useSyncExternalStore(subscribeModal, toastPlace, () => 'bottom-right' as const);
    return (
        <SonnerToaster
            position={place}
            gap={12}
            visibleToasts={3}
            closeButton
            icons={toastIcons}
            containerAriaLabel={containerLabel}
            customAriaLabel={containerLabel}
            toastOptions={{unstyled: true, closeButtonAriaLabel: closeLabel, classNames: toastClassNames}}
        />
    );
}

// sonner stops its own timer while the pointer is over the stack, and a toast that opens where the pointer already rests
// (the dialog's confirm button is bottom right, where the stack lands once the dialog closes) then never leaves. A toast always goes
// after its own duration; the pause on hover only holds the countdown inside that time.
const closers = new Map<string | number, ReturnType<typeof setTimeout>>();
function closeAfter(id: string | number, duration: number) {
    clearTimeout(closers.get(id));
    closers.set(
        id,
        setTimeout(() => {
            closers.delete(id);
            sonner.dismiss(id);
        }, duration + 400)
    );
}

/**
 * Post a toast. `message` is what happened, in the reader's words; the headline above it is the generic
 * word for the kind unless the caller gives a `title` of its own. An empty message posts nothing, so a
 * caller can hand over whatever an error produced without checking it first.
 */
export function notify(message: string, {type = 'error', id = type, timeout, title, action, details}: NotifyOptions = {}): string | number | undefined {
    if (!message) return undefined;
    // A problem report carries the page's recent errors and warnings (shared/lib/recent-errors.ts); this is where they all pass.
    if (type === 'error' || type === 'warning')
        recordError(type === 'error' ? 'toast-error' : 'toast-warning', title ? title + '\n' + message : message, details);
    const duration = timeout && timeout > 0 ? timeout : durationByType[type];
    // Without a caller title the message's own first line or sentence is the headline (「恢复组合模型时，检查内容失败」),
    // never one generic word for every failure; the rest stays underneath.
    const [headline, rest] = title != null ? [title, message] : splitHeadline(message);
    const shown = post[type](headline, {
        id,
        description: details ? (
            <>
                {rest}
                <details className="mt-1">
                    <summary className="cursor-pointer text-fg-3">{t('status.detail')}</summary>
                    <div className="mt-1 text-fg-3">{details}</div>
                </details>
            </>
        ) : (
            rest || undefined
        ),
        duration,
        action: action && {label: action.label, onClick: action.onClick}
    });
    closeAfter(shown, duration);
    return shown;
}

/** The first line, or else the first sentence when the message is long, and what follows it. */
function splitHeadline(message: string): [string, string] {
    const text = message.trim(),
        line = text.indexOf('\n');
    if (line > 0) return [text.slice(0, line).trim(), text.slice(line + 1).trim()];
    const sentence = /^(.{6,80}?[。！？；]|.{6,80}?[.!?;](?=\s))\s*(.+)$/su.exec(text);
    return sentence ? [sentence[1]!.replace(/[。；;]$/u, ''), sentence[2]!] : [text, ''];
}

/** The undo affordance after a delete (§1); sonner closes the toast once the action has run. */
export function showUndoToast({message, undoLabel, onUndo, duration = undoDuration}: UndoToastRequest): string | number {
    const shown = post.info(message, {duration, action: {label: undoLabel, onClick: onUndo}});
    closeAfter(shown, duration);
    return shown;
}

/** Takes a toast off the screen early, by the id it was posted with. */
export function dismiss(id: string | number): void {
    sonner.dismiss(id);
}

export {Toaster};
