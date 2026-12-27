import {useContext} from 'react';
import type {EditorContext} from './definition.ts';
import {EditorReactContext, InternalsContext, type EditorShellInternals} from './context.ts';

/** Read the document, selection and commands from the nearest editor shell. */
export function useEditor<D>(): EditorContext<D> {
    const value = useContext(EditorReactContext);
    if (!value) throw new Error('useEditor must be used inside an EditorShell');
    return value as EditorContext<D>;
}

export function useEditorShellInternals(): EditorShellInternals {
    const value = useContext(InternalsContext);
    if (!value) throw new Error('useEditorViewport must be used inside an EditorShell');
    return value;
}
