import * as React from 'react';
import {loadModelPartsLibrary, type ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';

export interface RoomModelLibraryState {
    library: readonly ModelLibraryEntry[];
    status: 'idle' | 'loading' | 'ready' | 'error';
    error: unknown | null;
}
type RoomModelLibraryUpdate = (update: (current: RoomModelLibraryState) => RoomModelLibraryState) => void;
type RoomModelLibraryLoader = (signal: AbortSignal) => Promise<readonly ModelLibraryEntry[]>;
const aborted = (error: unknown) => typeof error === 'object' && error !== null && Reflect.get(error, 'name') === 'AbortError';

/** One explicit request boundary: a failed catalog is never published as a successful empty library. */
export async function requestRoomModelLibrary(
    signal: AbortSignal,
    update: RoomModelLibraryUpdate,
    load: RoomModelLibraryLoader = loadModelPartsLibrary
): Promise<'ready' | 'error' | 'aborted'> {
    update(current => ({...current, status: 'loading', error: null}));
    try {
        const library = await load(signal);
        if (signal.aborted) return 'aborted';
        update(() => ({library, status: 'ready', error: null}));
        return 'ready';
    } catch (error) {
        if (signal.aborted || aborted(error)) return 'aborted';
        update(current => ({...current, status: 'error', error}));
        return 'error';
    }
}

export interface RoomModelLibraryResult extends RoomModelLibraryState {
    retry: () => void;
}
/** The model library is retained while its picker is closed; only the retry action starts a failed request again. */
export function useRoomModelLibrary(enabled: boolean): RoomModelLibraryResult {
    const [state, setState] = React.useState<RoomModelLibraryState>({library: [], status: 'idle', error: null});
    const [attempt, setAttempt] = React.useState(0),
        finished = React.useRef<number | null>(null);
    React.useEffect(() => {
        if (!enabled || finished.current === attempt) return;
        const controller = new AbortController();
        void requestRoomModelLibrary(controller.signal, setState).then(result => {
            if (result !== 'aborted' && !controller.signal.aborted) finished.current = attempt;
        });
        return () => controller.abort();
    }, [attempt, enabled]);
    const retry = React.useCallback(() => {
        finished.current = null;
        setAttempt(value => value + 1);
    }, []);
    return {...state, retry};
}

export function RoomModelLibraryNotice({model}: {model: RoomModelLibraryResult}) {
    if (model.status === 'loading')
        return (
            <p role="status" className="m-0 text-ui-sm text-fg-3">
                {t('roomEditorPage.componentPicker.previewLoading')}
            </p>
        );
    if (model.status === 'error')
        return (
            <InlineNotice
                className="min-w-0 flex-1"
                tone="danger"
                title={t('roomEditorPage.componentPicker.previewLoadFailed')}
                action={
                    <Button variant="outline" size="sm" onClick={model.retry}>
                        {t('common.action.retry')}
                    </Button>
                }
            />
        );
    return null;
}
