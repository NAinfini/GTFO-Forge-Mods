import * as React from 'react';
import {Dialog as DialogPrimitive} from '@base-ui/react/dialog';
import {XIcon} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {Button, IconButton} from './button.tsx';
import {getLanguage, onLanguageChange, t} from '../i18n/i18n.ts';
import {registerDialogWindow, type DialogView} from './dialog-navigation.ts';
import {closeFloatingLayers} from './floating-layers.ts';

// The one dialog of the site (FORGE-FRAMEWORK §3.6): its own surface steps (ui.css --ui-dialog-*: chrome for
// the title bar and footer, body, rail, card) a step above the page, a blurred dark backdrop, amber only on
// the primary action. Stacking comes from ui.css ([data-slot=dialog-overlay]/[data-slot=dialog-content]),
// so no z-index utility is written here; page stylesheets still override through the same data-slots.

/** 全站唯一的尺寸表（§5.1），size 必填、没有默认值，也没有整屏档：
 *  sm 400 确认框（手机上仍是居中小卡）；md 560 有步骤的小任务，随内容、最高 min(85dvh,760px)；
 *  lg 800 挑选，固定 min(80dvh,680px)，翻页和搜索时弹窗不跳；xl 1120 大量对照着挑，固定 min(85dvh,760px)。
 *  手机（<600）上 md / lg / xl 变成整屏页面，不从底部滑出。 */
export const dialogSize = {
    sm: 'sm:max-w-[400px] max-sm:max-w-[calc(100%-2rem)]',
    md: 'sm:max-w-[560px] sm:max-h-[min(85dvh,760px)]',
    lg: 'sm:max-w-[800px] sm:h-[min(80dvh,680px)]',
    xl: 'sm:max-w-[min(1120px,calc(100vw-2rem))] sm:h-[min(85dvh,760px)]'
} as const;
export type DialogSize = keyof typeof dialogSize;
/** 手机上整屏的几档。 */
const phonePage =
    'max-sm:inset-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 max-sm:data-open:zoom-in-100 max-sm:data-closed:zoom-out-100';

/** 所有弹窗共用的框：不高过窗口；内容太长在框里滚，页脚永远在底边。 */
export const dialogFrameClass =
    'fixed top-1/2 left-1/2 w-full max-w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-overlay border border-dialog-edge bg-dialog-body text-ui text-fg-2 shadow-(--ui-dialog-shadow) outline-none ' +
    'ease-standard duration-(--ui-dur-dialog) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[.98] data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-[.98]';
export const dialogSizeClass = (size: DialogSize) => cn(dialogSize[size], size !== 'sm' && phonePage);

/** The control a dialog was opened from; closing returns focus there (Base UI focuses it with preventScroll,
 *  so the page keeps its scroll position). A menu item vanishes with its menu, so a dialog opened from a
 *  menu remembers the menu's trigger. An opener that was re-rendered while the dialog was open is found
 *  again by its id or its identifying attributes, so focus does not fall to the page. */
export interface DialogOpener {
    element: HTMLElement;
    selector: string | null;
}
const OPENER_KEYS = ['data-action', 'data-slot', 'data-rail-page', 'data-editor-field', 'aria-label', 'name'];
function openerSelector(element: HTMLElement): string | null {
    if (element.id) return '#' + CSS.escape(element.id);
    const parts = OPENER_KEYS.filter(key => element.hasAttribute(key)).map(key => `[${key}="${CSS.escape(element.getAttribute(key)!)}"]`);
    return parts.length ? element.tagName.toLowerCase() + parts.join('') : null;
}
export function rememberDialogOpener(): DialogOpener | null {
    let element = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    if (element?.closest('[role=menu]')) element = document.querySelector<HTMLElement>('[aria-haspopup=menu][aria-expanded=true]') ?? element;
    return element ? {element, selector: openerSelector(element)} : null;
}
export function resolveDialogOpener(opener: DialogOpener | null): HTMLElement | true {
    if (!opener) return true;
    if (opener.element.isConnected) return opener.element;
    const found = opener.selector ? document.querySelectorAll<HTMLElement>(opener.selector) : [];
    return found.length === 1 ? found[0]! : true;
}

/** The close control's accessible name: the caller's text, or the glossary's common.action.close. */
function useDialogCloseLabel(closeLabel?: string): string {
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    return closeLabel ?? t('common.action.close', {}, language);
}

const DialogContext = React.createContext<{
    views: readonly DialogView[];
    setViews: React.Dispatch<React.SetStateAction<readonly DialogView[]>>;
    trigger: React.RefObject<DialogOpener | null>;
} | null>(null);
function Dialog({open, onOpenChange, ...props}: React.ComponentProps<typeof DialogPrimitive.Root>) {
    const [views, setViews] = React.useState<readonly DialogView[]>([]);
    const trigger = React.useRef<DialogOpener | null>(null),
        wasOpen = React.useRef(false);
    if (open && !wasOpen.current && typeof document !== 'undefined') trigger.current = rememberDialogOpener();
    wasOpen.current = !!open;
    const top = views.at(-1);
    // A dialog that opens closes every open menu (floating-layers.ts): menus sit above dialogs, so one left open
    // would float over the dialog and take the first Esc. The opener is remembered above, before the menu goes.
    React.useLayoutEffect(() => {
        if (open) closeFloatingLayers();
    }, [open]);
    return (
        <DialogContext value={{views, setViews, trigger}}>
            <DialogPrimitive.Root
                data-slot="dialog"
                open={open}
                {...props}
                onOpenChange={(next, event) => {
                    if (!next && top) {
                        event.cancel();
                        top.cancel();
                        return;
                    }
                    if (next) closeFloatingLayers();
                    onOpenChange?.(next, event);
                }}
            />
        </DialogContext>
    );
}

function DialogTrigger({...props}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
    return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({...props}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
    return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({...props}: React.ComponentProps<typeof DialogPrimitive.Close>) {
    return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({className, ...props}: React.ComponentProps<typeof DialogPrimitive.Backdrop>) {
    return (
        <DialogPrimitive.Backdrop
            data-slot="dialog-overlay"
            className={cn(
                'fixed inset-0 isolate bg-backdrop ease-standard duration-(--ui-dur-dialog) data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
                className
            )}
            {...props}
        />
    );
}

function DialogContent({
    className,
    children,
    closeLabel,
    size,
    showCloseButton = true,
    role,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Popup> & {showCloseButton?: boolean; closeLabel?: string; size: DialogSize}) {
    const label = useDialogCloseLabel(closeLabel);
    const context = React.useContext(DialogContext)!;
    const [popup, setPopup] = React.useState<HTMLDivElement | null>(null);
    const top = context.views.at(-1);
    const returnFocus = React.useRef<HTMLElement | null>(null);
    const previousTop = React.useRef<DialogView | undefined>(undefined);
    const views = React.useRef(context.views);
    views.current = context.views;
    const [labelIds, setLabelIds] = React.useState<{title?: string; description?: string}>({});
    React.useLayoutEffect(() => {
        const element = popup;
        if (!element) return;
        const unregister = registerDialogWindow({
            element,
            enter: view => {
                const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                context.setViews(current => [...current, view]);
                return () => {
                    returnFocus.current = trigger;
                    context.setViews(current => current.filter(entry => entry !== view));
                };
            }
        });
        return () => {
            unregister();
            for (const view of [...views.current].reverse()) view.dispose();
        };
    }, [popup, context.setViews]);
    React.useLayoutEffect(() => {
        const body = popup?.querySelector<HTMLElement>(top ? '[data-dialog-view]:last-of-type' : '[data-dialog-base]');
        const title = body?.querySelector('[data-slot=dialog-title]')?.id,
            description = body?.querySelector('[data-slot=dialog-description]')?.id;
        setLabelIds(current => (current.title === title && current.description === description ? current : {title, description}));
        if (returnFocus.current?.isConnected) {
            returnFocus.current.focus();
            returnFocus.current = null;
        } else if (top && top !== previousTop.current) body?.querySelector<HTMLElement>('button:not([disabled]),input:not([disabled])')?.focus();
        previousTop.current = top;
    }, [top, popup, children]);
    return (
        <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Popup
                ref={setPopup}
                data-slot="dialog-content"
                data-size={size}
                // A footer sits flush on the frame's bottom edge, so the frame has no bottom padding under it.
                className={cn(
                    dialogFrameClass,
                    'flex flex-col gap-5 overflow-y-auto overscroll-contain p-5 [&:has([data-slot=dialog-footer])]:pb-0',
                    dialogSizeClass(size),
                    className
                )}
                finalFocus={() => resolveDialogOpener(context.trigger.current)}
                {...props}
                // The top view's role wins; an absent role must not erase the popup's own dialog role.
                role={(top ? top.role : role) ?? 'dialog'}
                aria-labelledby={top?.label || props['aria-label'] ? undefined : (props['aria-labelledby'] ?? labelIds.title)}
                aria-describedby={top?.descriptionId ?? props['aria-describedby'] ?? labelIds.description}
                {...(top ? {'aria-label': top.label} : {})}
            >
                <div data-dialog-base="" className={top ? 'hidden' : 'contents'} hidden={!!top}>
                    {children}
                </div>
                {context.views.map((view, index) => (
                    <div key={index} data-dialog-view="" className={view === top ? 'contents' : 'hidden'} hidden={view !== top}>
                        {view.node}
                    </div>
                ))}
                {/* The ✕ rides at the top right even when the body scrolls: a zero-height sticky row shown ahead of
                the content (`order-first`), so it takes no room in the layout and stays last in the tab order. */}
                {showCloseButton && !top && (
                    <div data-slot="dialog-close-row" className="sticky top-3 z-10 order-first -mt-2 -mb-3 flex h-0 justify-end">
                        <DialogPrimitive.Close
                            data-slot="dialog-close"
                            render={<IconButton size="icon-sm" label={label} icon={<XIcon />} className="-mr-2 bg-dialog-body" />}
                        />
                    </div>
                )}
            </DialogPrimitive.Popup>
        </DialogPortal>
    );
}

function DialogHeader({className, ...props}: React.ComponentProps<'div'>) {
    return <div data-slot="dialog-header" className={cn('flex flex-col gap-2 pr-7', className)} {...props} />;
}

function DialogFooter({
    className,
    children,
    closeLabel,
    showCloseButton = false,
    ...props
}: React.ComponentProps<'div'> & {showCloseButton?: boolean; closeLabel?: string}) {
    const label = useDialogCloseLabel(closeLabel);
    return (
        <div
            data-slot="dialog-footer"
            // The site's one footer order (§3.6): the way back (取消 / 返回) first, on the left; the answer that
            // goes ahead last, on the right. It stays pinned to the bottom of the frame while the body scrolls;
            // the frame drops its bottom padding when it holds a footer (DialogContent), because a sticky box
            // stops at the scroll container's padding edge and would otherwise float above the frame's bottom.
            className={cn(
                'sticky bottom-0 z-10 -mx-5 mt-auto flex flex-wrap items-center justify-end gap-2 rounded-b-overlay border-t border-line bg-dialog-chrome px-5 py-3 max-sm:rounded-none max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] [&>:first-child:not(:only-child)]:mr-auto',
                className
            )}
            {...props}
        >
            {showCloseButton && <DialogPrimitive.Close render={<Button variant="outline" />}>{label}</DialogPrimitive.Close>}
            {children}
        </div>
    );
}

function DialogTitle({className, ...props}: React.ComponentProps<typeof DialogPrimitive.Title>) {
    return <DialogPrimitive.Title data-slot="dialog-title" className={cn('text-section text-fg-1', className)} {...props} />;
}

function DialogDescription({className, ...props}: React.ComponentProps<typeof DialogPrimitive.Description>) {
    return (
        <DialogPrimitive.Description
            data-slot="dialog-description"
            className={cn('text-ui text-fg-2 *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-fg-1', className)}
            {...props}
        />
    );
}

export {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger};
