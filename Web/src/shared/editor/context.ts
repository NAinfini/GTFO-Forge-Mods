import {createContext, type Context} from 'react';
import type {EditorContext} from './definition.ts';
import type {ShortcutSection} from '../ui/viewport-input/shortcuts.ts';
import type {SaveState} from './document.ts';
import type {ShellExports} from './export-run.ts';

/** Viewport state and shortcuts registered with the owning editor. */
export interface ViewportRegistration {
    view: {capture: () => unknown; restore: (view: unknown) => void} | null;
    shortcuts: ShortcutSection[];
}

/** Shell commands share the same document, history and save boundary as the viewport. */
export interface EditorShellInternals {
    undo: () => void;
    redo: () => void;
    save: () => void;
    /** 立刻落盘并等它结束，返回落盘后的保存状态（不是 `saved` 就是没存上，原因在 `message`）。 */
    persist: () => Promise<SaveState>;
    openShortcuts: () => void;
    /** 助手运行期间占住作品：只有带着这个编组的编辑能进来，作者自己的编辑、撤销与重做被拒绝并提示。传 null 放开。 */
    holdEdits: (group: string | null) => void;
    registerViewport: (entry: ViewportRegistration) => () => void;
    /** The measured tier's actual panel set has completed layout. */
    viewportLayoutReady: boolean;
    captureView?: () => unknown;
    restoreView?: (view: unknown) => void;
    /** The editor's export dialog as the page commands reach it (site_package, site_publish). */
    exports: ShellExports;
}

type EditorContexts = {
    editor: Context<EditorContext<unknown> | null>;
    internals: Context<EditorShellInternals | null>;
};

// A context object is part of the mounted tree's identity, not a document cache.
// Keep only the two context identities in Vite's module-local HMR data. No editor
// values, drafts, history or provider lifetime are retained after an actual unmount.
const contexts: EditorContexts = import.meta.hot?.data.editorContexts ?? {
    editor: createContext<EditorContext<unknown> | null>(null),
    internals: createContext<EditorShellInternals | null>(null)
};
export const EditorReactContext = contexts.editor;
export const InternalsContext = contexts.internals;

if (import.meta.hot) {
    import.meta.hot.data.editorContexts = contexts;
    // This module exports only the preserved identities; no component or hook code
    // can become stale by accepting its own update.
    import.meta.hot.accept();
}
