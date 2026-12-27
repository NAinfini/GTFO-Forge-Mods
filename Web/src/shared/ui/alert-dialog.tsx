import * as React from 'react';
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogClose} from './dialog.tsx';
import {openDialog} from './dialog-host.tsx';
import {t} from '../i18n/i18n.ts';
import {Button} from './button.tsx';
import {InlineNotice} from './inline-notice.tsx';
import {errorMessage} from '../../forge/json.ts';
import {SelectField} from './select.tsx';
import {Checkbox} from './checkbox.tsx';

// Confirmations share the site's dialog primitive, host, focus and single-window navigation.
function AlertDialog(props: React.ComponentProps<typeof Dialog>) {
    return <Dialog disablePointerDismissal {...props} />;
}
function AlertDialogContent(props: Omit<React.ComponentProps<typeof DialogContent>, 'size'>) {
    return <DialogContent size="sm" showCloseButton={false} role="alertdialog" {...props} />;
}
function AlertDialogAction(props: React.ComponentProps<typeof Button>) {
    return <Button data-slot="alert-dialog-action" {...props} />;
}
function AlertDialogCancel({variant = 'outline', ...props}: React.ComponentProps<typeof DialogClose> & Pick<React.ComponentProps<typeof Button>, 'variant'>) {
    return <DialogClose render={<Button variant={variant} />} {...props} />;
}

/** 确认窗里作者顺手做的选择：`choice` 是下拉框选中的值（`''` 是第一项「不选」），`option` 是勾选框。 */
export interface ConfirmState {
    choice: string;
    option: boolean;
}
export interface ConfirmOptions {
    title: string;
    /** 随选择变化的说明（例如删除清单随「换成另一个对象」改写）。 */
    message: string | ((state: ConfirmState) => string);
    confirmLabel: string;
    cancelLabel?: string;
    onConfirm?: (state: ConfirmState) => unknown | Promise<unknown>;
    danger?: boolean;
    /** 一个下拉选择：第一项是 `none`（值 `''`），其后是 `items`。 */
    choice?: {label: string; none: string; items: {value: string; label: string}[]};
    /** 一个勾选框，默认不勾。 */
    option?: {label: string};
}
function ConfirmBody({
    title,
    message,
    confirmLabel,
    cancelLabel,
    onConfirm,
    danger,
    choice,
    option,
    finish,
    busy,
    descriptionId
}: ConfirmOptions & {finish: (state: ConfirmState | null) => void; busy: {current: boolean}; descriptionId: string}) {
    const [working, setWorking] = React.useState(false),
        [failure, setFailure] = React.useState<string | null>(null),
        [state, setState] = React.useState<ConfirmState>({choice: '', option: false}),
        optionId = React.useId();
    async function accept() {
        if (busy.current) return;
        busy.current = true;
        setWorking(true);
        setFailure(null);
        try {
            await onConfirm?.(state);
            finish(state);
        } catch (error) {
            setFailure(errorMessage(error));
            busy.current = false;
            setWorking(false);
        }
    }
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-4 p-5" data-confirmation="" aria-busy={working}>
            <h2 className="text-section text-fg-1">{title}</h2>
            <p id={descriptionId} className="text-ui text-fg-2 min-h-0 overflow-y-auto whitespace-pre-line">
                {typeof message === 'function' ? message(state) : message}
            </p>
            {choice && (
                <div className="flex flex-col gap-1.5">
                    <span className="text-ui text-fg-1">{choice.label}</span>
                    <SelectField
                        label={choice.label}
                        items={[{value: '', label: choice.none}, ...choice.items]}
                        value={state.choice}
                        disabled={working}
                        onValueChange={value => setState(current => ({...current, choice: value}))}
                    />
                </div>
            )}
            {option && (
                <label htmlFor={optionId} className="text-ui text-fg-1 flex items-center gap-2">
                    <Checkbox
                        id={optionId}
                        checked={state.option}
                        disabled={working}
                        onCheckedChange={checked => setState(current => ({...current, option: checked}))}
                    />
                    {option.label}
                </label>
            )}
            {failure != null && <InlineNotice tone="danger" title={t('dialog.failed') + failure} />}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                <Button variant="outline" disabled={working} onClick={() => finish(null)}>
                    {cancelLabel ?? t('common.action.cancel')}
                </Button>
                <Button variant={danger ? 'destructive' : 'default'} disabled={working} onClick={() => void accept()}>
                    {working ? t('dialog.working') : confirmLabel}
                </Button>
            </div>
        </div>
    );
}

/** Existing windows enter this question in place; otherwise the application host opens one window. Resolves with the
 *  choices made in it, or `null` when cancelled. */
export async function confirmWith(options: ConfirmOptions): Promise<ConfirmState | null> {
    const busy = {current: false},
        descriptionId = `confirm-${crypto.randomUUID()}`;
    const result = await openDialog<ConfirmState | null>(
        new AbortController().signal,
        finish => <ConfirmBody {...options} busy={busy} finish={finish} descriptionId={descriptionId} />,
        {size: 'sm', className: 'gap-0 p-0', label: options.title, descriptionId, role: 'alertdialog', canCancel: () => !busy.current}
    );
    return result ?? null;
}
export const confirm = async (options: ConfirmOptions): Promise<boolean> => (await confirmWith(options)) !== null;

export {
    AlertDialog,
    AlertDialogContent,
    AlertDialogAction,
    AlertDialogCancel,
    DialogHeader as AlertDialogHeader,
    DialogFooter as AlertDialogFooter,
    DialogTitle as AlertDialogTitle,
    DialogDescription as AlertDialogDescription,
    DialogTrigger as AlertDialogTrigger
};
