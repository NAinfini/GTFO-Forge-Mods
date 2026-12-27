import {readComposedModel, type ComposedModel} from '../../forge/composed-model.ts';
import {canonicalResourceJson} from '../../forge/json.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {reportWorkCaptureFailure, workCaptures} from '../../forge/storage/work-captures.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {EditorDocumentSource, SaveState} from '../../shared/editor/document.ts';
import {loadComposedModel, saveComposedModel} from '../../shared/storage/composed-models.ts';
import {modelWorkKind} from './model-workshop-works.ts';

/** Edits are written to this device a moment after the last change; Ctrl+S and leaving write at once. */
const modelAutosaveDelay = 1000;

interface ModelWorkStore {
    load(id: string): Promise<ComposedModel | undefined>;
    /** Compare-and-set on the stored revision; resolves with the sealed work. */
    save(model: ComposedModel): Promise<ComposedModel>;
}
interface ModelPictureStore {
    put(id: string, image: Blob): Promise<void>;
    remove(id: string): Promise<void>;
    has(id: string): Promise<boolean>;
}

const deviceStore: ModelWorkStore = {load: loadComposedModel, save: saveComposedModel};
const devicePictures: ModelPictureStore = {
    put: (id, image) => workCaptures.put(modelWorkKind, id, image),
    remove: id => workCaptures.remove(modelWorkKind, id),
    has: async id => (await workCaptures.list(modelWorkKind)).has(id)
};

export interface ModelWorkSource extends EditorDocumentSource<ComposedModel> {
    /** Takes the card picture when this work has none yet (works saved before pictures existed). */
    pictureIfMissing(): void;
    /** The editor is on screen: pictures can be taken. Detach when it goes away. */
    attach(): () => void;
    /** The last copy written to this device, sealed; null before the work is opened. */
    stored(): ComposedModel | null;
}
export interface ModelWorkSourceOptions {
    store?: ModelWorkStore;
    pictures?: ModelPictureStore;
    delay?: number;
    /** A picture of the whole assembly, or null when it is empty. Fails when the picture cannot be made. */
    capture(): Promise<Blob | null>;
}

/**
 * One work on this device as an editor document. The editor hands over every new state; this source keeps the
 * last stored copy, writes the newest state after a pause, and says honestly where it stands. The revision of the
 * stored copy is what a write is compared against, so a work changed in another window is refused, never overwritten.
 */
export function createModelWorkSource(
    id: string,
    {store = deviceStore, pictures = devicePictures, delay = modelAutosaveDelay, capture}: ModelWorkSourceOptions
): ModelWorkSource {
    let base: ComposedModel | null = null,
        latest: ComposedModel | null = null,
        state: SaveState = {status: 'saved'},
        timer: ReturnType<typeof setTimeout> | null = null,
        running: Promise<void> | null = null,
        closed = true;
    const {subscribe, emit} = createListeners();
    const set = (next: SaveState) => {
        if (state.status === next.status && state.message === next.message && state.savedAt === next.savedAt) return;
        state = next;
        emit();
    };
    const stamp = () => (state.savedAt === undefined ? {} : {savedAt: state.savedAt});
    const onBase = (model: ComposedModel) => ({...model, reference: base!.reference});
    const dirty = () => latest !== null && base !== null && canonicalResourceJson(onBase(latest)) !== canonicalResourceJson(base);
    const problem = (model: ComposedModel): string | null => {
        if (!model.name.trim()) return t('modelWorkshop.nameMissing');
        try {
            readComposedModel(model);
            return null;
        } catch {
            return t('modelWorkshop.saveInvalid');
        }
    };
    const cancelTimer = () => {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    };

    let taking = false,
        again = false;
    async function takePicture() {
        if (closed) return;
        if (taking) {
            again = true;
            return;
        }
        taking = true;
        try {
            do {
                again = false;
                const image = await capture();
                if (closed) return;
                if (image) await pictures.put(id, image);
                else await pictures.remove(id);
            } while (again);
        } catch (error) {
            reportWorkCaptureFailure(modelWorkKind, id, error);
        } finally {
            taking = false;
        }
    }

    async function flush(): Promise<void> {
        for (;;) {
            if (!latest || !base || !dirty()) break;
            const invalid = problem(latest);
            if (invalid) {
                set({status: 'invalid', message: invalid, ...stamp()});
                return;
            }
            const snapshot = latest;
            set({status: 'saving', ...stamp()});
            try {
                base = await store.save(onBase(snapshot));
            } catch (error) {
                const message =
                    error instanceof Error && error.message === t('modelWorkshop.changedElsewhere') ? error.message : t('modelWorkshop.saveInvalid');
                set({status: 'error', message, ...stamp()});
                throw Error(message, {cause: error});
            }
        }
        set({status: 'saved', savedAt: Date.now()});
        void takePicture();
    }
    const save = (): Promise<void> => {
        cancelTimer();
        running ??= flush().finally(() => {
            running = null;
        });
        return running;
    };
    const schedule = () => {
        cancelTimer();
        timer = setTimeout(() => {
            timer = null;
            void settled(save()); // 失败已写入保存状态，由保存指示器呈现
        }, delay);
    };

    return {
        async load(signal) {
            let model: ComposedModel | undefined;
            try {
                model = await store.load(id);
            } catch {
                throw Error(t('modelWorkshop.workUnreadable'));
            }
            signal.throwIfAborted();
            if (!model) throw Error(t('modelWorkshop.workMissing'));
            base = model;
            latest = model;
            set({status: 'saved'});
            return structuredClone(model);
        },
        write(model) {
            latest = model;
            if (!base) return;
            if (!dirty()) {
                cancelTimer();
                if (!running) set({status: 'saved', ...stamp()});
                return;
            }
            const invalid = problem(model);
            if (invalid) {
                cancelTimer();
                set({status: 'invalid', message: invalid, ...stamp()});
                return;
            }
            if (!running) set({status: 'pending', ...stamp()});
            schedule();
        },
        save,
        retry: save,
        subscribe,
        saveState: () => state,
        stored: () => base,
        pictureIfMissing() {
            void pictures.has(id).then(
                has => {
                    if (!has) return takePicture();
                },
                () => {}
            );
        },
        // A change still waiting for its turn is written even after the editor is gone; only the picture needs the viewport.
        attach() {
            closed = false;
            return () => {
                closed = true;
            };
        }
    };
}
