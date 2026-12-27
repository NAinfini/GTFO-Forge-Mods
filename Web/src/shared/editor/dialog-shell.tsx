import * as React from 'react';
import {ArrowLeft, X} from 'lucide-react';
import {Dialog as DialogPrimitive} from '@base-ui/react/dialog';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Button, IconButton} from '../ui/button.tsx';
import {Tooltip, TooltipTrigger, TooltipContent} from '../ui/tooltip.tsx';
import {HelpPopover} from '../ui/help-popover.tsx';
import {Dialog, DialogContent, DialogDescription, DialogTitle, type DialogSize} from '../ui/dialog.tsx';
import {openDialog} from '../ui/dialog-host.tsx';

// 全站唯一的弹窗外壳（FORGE-FRAMEWORK §3.6、「侧栏、检查器与弹窗」）。宽度三档：md 560、lg 800、xl 1120（sm 360
// 只留给一句话的小确认）；窄于 640px 全屏。标题写「对象 · 内容」，右上角是图标动作（＋、↺）和 ✕。
// 编辑类弹窗没有底栏：改了就生效，✕ 或 Esc 结束，靠撤销反悔。只有选择器（「取消 · 选定」）、向导（「上一步 · 下一步」）
// 和新建一项有底栏：左边一句说明，右边「取消」或「返回」，最右是唯一的主按钮。
// 弹窗最多一层：弹窗里的子表、列表–详情的详情（窄屏）都在同一个弹窗里「进入」，标题栏左边出现返回，Esc 先退回
// 上一层；不再叠第二个弹窗（`useDialogNav`；子层要自己的主按钮时用 `useDialogPrimary`）。受控的用 `DialogShell`；代码里等结果的用 `openDialogShell`，两者
// 画的是同一个框。确认框只有站点那一种（shared/ui/alert-dialog 的 confirm）。

export interface DialogAction {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    disabledReason?: string;
    /** 测试与页面样式按它找这颗按钮，例如 `{'data-audio-apply':''}`。 */
    data?: Record<`data-${string}`, string>;
}

// ---- 弹窗里的进入与返回 ----

/** 弹窗里进入的一层：子表、窄屏的详情。`id` 由打开它的布局自己认，`title` 写在标题栏里。 */
interface DialogView {
    id: string;
    title: string;
}

interface DialogNav {
    /** 现在进入了哪几层，最后一个在最上面；空表就是弹窗本身。 */
    stack: readonly DialogView[];
    push: (view: DialogView) => void;
    /** 退一层；已经在最外层时返回 false。 */
    pop: () => boolean;
    /** 退到某一层为止（不含）；给 null 退回最外层。 */
    popTo: (id: string | null) => void;
}
const DialogNavContext = React.createContext<DialogNav | null>(null);

/** 弹窗里进入与返回的那一套。只能在 DialogShell / DialogShellBody 里面用。 */
export function useDialogNav(): DialogNav {
    const nav = React.useContext(DialogNavContext);
    if (!nav) throw Error('useDialogNav outside a DialogShell');
    return nav;
}

/** 子层自己的主按钮（例如选择浏览里的「选定」）：子层挂载期间顶替外壳底栏的主按钮，卸载后外壳原来的回来。 */
const DialogPrimaryContext = React.createContext<((action: DialogAction | null) => void) | null>(null);
export function useDialogPrimary(action: DialogAction) {
    const set = React.useContext(DialogPrimaryContext);
    if (!set) throw Error('useDialogPrimary outside a DialogShell');
    const latest = React.useRef(action);
    latest.current = action;
    React.useEffect(() => {
        set({...action, onClick: () => latest.current.onClick()});
    }, [set, action.label, action.disabled, action.disabledReason]); // eslint-disable-line react-hooks/exhaustive-deps
    React.useEffect(() => () => set(null), [set]);
}

function useNavState(): DialogNav {
    const [stack, setStack] = React.useState<readonly DialogView[]>([]);
    const stackRef = React.useRef(stack);
    stackRef.current = stack;
    return React.useMemo(
        () => ({
            stack,
            push: view => setStack(current => [...current.filter(entry => entry.id !== view.id), view]),
            pop: () => {
                if (!stackRef.current.length) return false;
                setStack(current => current.slice(0, -1));
                return true;
            },
            popTo: id =>
                setStack(current => {
                    if (id === null) return [];
                    const at = current.findIndex(entry => entry.id === id);
                    return at < 0 ? current : current.slice(0, at);
                })
        }),
        [stack]
    );
}

// ---- 外壳 ----

export interface DialogFrameProps {
    title: string;
    description?: string;
    /** 标题旁的「?」：这个弹窗要多一句话才说得清时用它，不在标题下常驻说明段落。 */
    help?: string;
    children: React.ReactNode;
    /** 标题栏 ✕ 左边的图标动作：「＋」追加、「↺」全部恢复原版、搜索。只放图标按钮。 */
    actions?: React.ReactNode;
    /** 右边唯一的主按钮；即改即存的编辑类弹窗不给。 */
    primary?: DialogAction;
    /** 给了就是左边的「返回」（向导的上一步）；不给时左边是「取消」。 */
    back?: () => void;
    /** 主按钮左边的一句话，例如为什么现在不能继续。 */
    note?: React.ReactNode;
    /** 主按钮左边的次要按钮（例如预览里的两种下载）；它们是这一页能做的另外几件事，不是第二个主按钮。 */
    secondary?: React.ReactNode;
    /** 没有主按钮也要底栏时（例如只有「取消」的选择弹窗）给 true。 */
    footer?: boolean;
    /** 正文不留边、不自己滚动：列表–详情、字段浏览和表格自己安排边距与滚动。 */
    flush?: boolean;
    bodyClassName?: string;
    /** 左边「取消」做什么；默认等于点 ✕。 */
    onCancel?: () => void;
    /** 不要左边的「取消」：已经做完、只剩主按钮的一页（导出向导的「完成」）。✕ 与 Esc 照旧能关。 */
    hideCancel?: boolean;
}

/** 弹窗里面的那一套：标题栏（返回、标题、说明、图标动作、✕）、正文、底栏。✕ 与 Esc 都走弹窗自己的关闭；
 *  进入了子层时 Esc 与标题栏的返回先退一层。 */
function DialogFrame({
    title,
    description,
    help,
    children,
    actions,
    primary,
    back,
    note,
    secondary,
    footer,
    flush = false,
    bodyClassName,
    onCancel,
    hideCancel = false
}: DialogFrameProps) {
    const nav = useNavState();
    const header = React.useRef<HTMLElement | null>(null);
    const top = nav.stack.at(-1);
    // Esc 先退一层：在窗口的捕获阶段拦下，弹窗自己的 Esc 关闭就收不到。下拉列表开着时让它先关。
    const navRef = React.useRef(nav);
    navRef.current = nav;
    React.useEffect(() => {
        if (!top) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || header.current?.closest('[hidden]')) return;
            if (document.querySelector('.ui-dropdown-popup[data-open]')) return;
            if (navRef.current.pop()) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        window.addEventListener('keydown', onKeyDown, {capture: true});
        return () => window.removeEventListener('keydown', onKeyDown, {capture: true});
    }, [top]);
    const [sub, setSub] = React.useState<DialogAction | null>(null);
    const shown = sub ?? primary;
    const withFooter = footer || shown != null || back != null || secondary != null;
    return (
        <DialogNavContext value={nav}>
            <DialogPrimaryContext value={setSub}>
                <header
                    ref={header}
                    data-slot="editor-dialog-header"
                    className="flex shrink-0 items-start gap-1.5 rounded-t-overlay border-b border-line bg-dialog-chrome py-2.5 pr-2.5 pl-5 max-sm:rounded-none"
                >
                    {top && (
                        <IconButton
                            size="icon-sm"
                            label={t('editorShell.back')}
                            icon={<ArrowLeft />}
                            data-slot="editor-dialog-back"
                            onClick={() => nav.pop()}
                            className="-ml-2 mt-0.5"
                        />
                    )}
                    <div className="min-w-0 flex-1 py-1">
                        {top && (
                            <div data-slot="editor-dialog-crumb" className="truncate text-ui-sm text-fg-3">
                                {[title, ...nav.stack.slice(0, -1).map(view => view.title)].join(' · ')}
                            </div>
                        )}
                        {help && !top ? (
                            <div className="flex min-w-0 items-center gap-1">
                                <DialogTitle className="truncate">{title}</DialogTitle>
                                <HelpPopover>{help}</HelpPopover>
                            </div>
                        ) : (
                            <DialogTitle className="truncate">{top?.title ?? title}</DialogTitle>
                        )}
                        {description && !top && <DialogDescription className="mt-1">{description}</DialogDescription>}
                    </div>
                    {/* 标题栏的图标动作属于最外一层（如「添加一行」）；进了子层就不显示。 */}
                    {actions != null && !top && (
                        <div data-slot="editor-dialog-actions" className="flex shrink-0 items-center gap-1 pt-0.5">
                            {actions}
                        </div>
                    )}
                    <DialogPrimitive.Close
                        data-slot="dialog-close"
                        render={<IconButton size="icon-sm" label={t('common.action.close')} icon={<X />} className="mt-0.5 shrink-0" />}
                    />
                </header>
                <div
                    data-slot="editor-dialog-body"
                    data-flush={flush || undefined}
                    className={cn('min-h-0 flex-1', flush ? 'flex flex-col overflow-hidden' : 'overflow-y-auto overscroll-contain px-5 py-4', bodyClassName)}
                >
                    {children}
                </div>
                {withFooter && (
                    <div
                        data-slot="editor-dialog-footer"
                        className="flex shrink-0 flex-wrap items-center gap-2 rounded-b-overlay border-t border-line bg-dialog-chrome px-5 py-3 max-sm:rounded-none max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
                    >
                        {/* 左边是一句说明；按钮都靠右：次要的、取消或返回，主按钮在最右。 */}
                        <span className="min-w-0 flex-1 text-ui-sm text-fg-3">{note}</span>
                        {secondary != null && !top && (
                            <div data-slot="editor-dialog-secondary" className="flex flex-wrap items-center gap-2">
                                {secondary}
                            </div>
                        )}
                        {back ? (
                            <Button variant="outline" onClick={back}>
                                <ArrowLeft />
                                {t('common.action.back')}
                            </Button>
                        ) : hideCancel ? null : onCancel ? (
                            <Button variant="outline" onClick={onCancel}>
                                {t('common.action.cancel')}
                            </Button>
                        ) : (
                            <DialogPrimitive.Close render={<Button variant="outline" />}>{t('common.action.cancel')}</DialogPrimitive.Close>
                        )}
                        {shown &&
                            (shown.disabled && shown.disabledReason ? (
                                <Tooltip>
                                    <TooltipTrigger render={<span className="inline-flex" tabIndex={0} />}>
                                        <Button {...shown.data} disabled>
                                            {shown.label}
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>{shown.disabledReason}</TooltipContent>
                                </Tooltip>
                            ) : (
                                <Button {...shown.data} onClick={shown.onClick} disabled={shown.disabled}>
                                    {shown.label}
                                </Button>
                            ))}
                    </div>
                )}
            </DialogPrimaryContext>
        </DialogNavContext>
    );
}

export interface DialogShellProps extends DialogFrameProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 必填：sm 400 确认、md 560 有步骤的小任务、lg 800 挑选、xl 1120 大量对照着挑（§5.1）。 */
    size: DialogSize;
    className?: string;
}

/** 一层受控弹窗；子选择与确认在同一个窗口内进入。 */
export function DialogShell({open, onOpenChange, size, className, ...frame}: DialogShellProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                size={size}
                showCloseButton={false}
                data-editor-dialog=""
                data-dialog-size={size}
                className={cn('flex flex-col gap-0 overflow-hidden p-0', className)}
            >
                <DialogFrame {...frame} />
            </DialogContent>
        </Dialog>
    );
}

/** 代码里等结果的弹窗：`const value = await openDialogShell(signal, (finish, signal) => ({title, children, …}))`。
 *  ✕、Esc 与「取消」都得到 null；框与 `DialogShell` 同一个。 */
export function openDialogShell<T>(
    signal: AbortSignal,
    render: (finish: (value: T | null) => void, signal: AbortSignal) => React.ReactNode,
    {size, className}: {size: DialogSize; className?: string}
): Promise<T | null> {
    return openDialog<T>(signal, render, {size, className: cn('flex w-full flex-col gap-0 overflow-hidden p-0', className)});
}

/** `openDialogShell` 的正文：同一个标题栏、正文与底栏。 */
export function DialogShellBody(props: DialogFrameProps) {
    return <DialogFrame {...props} />;
}
