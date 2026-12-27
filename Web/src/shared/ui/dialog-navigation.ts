import type {ReactNode} from 'react';

/** Awaited questions and pickers enter the existing window instead of opening another modal. */
export interface DialogView {
    node: ReactNode;
    cancel: () => void;
    dispose: () => void;
    label?: string;
    descriptionId?: string;
    role?: 'dialog' | 'alertdialog';
}
type DialogWindow = {element: HTMLElement; enter: (view: DialogView) => () => void};
const windows: DialogWindow[] = [];

export function registerDialogWindow(dialog: DialogWindow): () => void {
    windows.push(dialog);
    return () => {
        const index = windows.indexOf(dialog);
        if (index >= 0) windows.splice(index, 1);
    };
}

export function activeModal(): HTMLElement | null {
    return windows.at(-1)?.element ?? document.querySelector<HTMLElement>('[aria-modal="true"]:not([data-closed])');
}

export function enterDialogView(view: DialogView): (() => void) | null {
    return windows.at(-1)?.enter(view) ?? null;
}
