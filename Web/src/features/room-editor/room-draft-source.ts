import {createListeners} from '../../forge/lib/listeners.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import {makeRoomRecord, validateRoomDocument, type RoomDocument} from '../../forge/room/room-library-model.ts';
import {roomDraftCurrent, type RoomDraftBase, type RoomLibraryStore} from '../../forge/room/room-library-store.ts';
import type {EditorDocumentSource, SaveState} from '../../shared/editor/document.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {roomErrorText} from './room-editor-library.ts';

export interface RoomDraftSource extends EditorDocumentSource<RoomDocument> {
    /** 这次打开以后改过没有（离开时据此截卡片图）。 */
    touched(): boolean;
    latest(): RoomDocument;
    /** 库里的草稿是不是已经被别的标签页或地图改过：是就停在「已在别处改过」，不再自动保存（页面回到前台时调用）。 */
    check(): Promise<void>;
}

/** 自动保存一份房间草稿，原地覆盖；只覆盖这个页面打开或上次写下的那一份（`base`），别处后来写的不盖掉。 */
export function createRoomDraftSource(store: Pick<RoomLibraryStore, 'writeDraft' | 'draftState'>, initial: RoomDocument, base: RoomDraftBase): RoomDraftSource {
    let state: SaveState = {status: 'saved'},
        pending: RoomDocument | null = null,
        latest = initial,
        touched = false,
        timer: ReturnType<typeof setTimeout> | null = null,
        writing: Promise<void> | null = null;
    const {subscribe, emit} = createListeners();
    const set = (next: SaveState) => {
        if (next.status === state.status && next.message === state.message) return;
        state = next;
        emit();
    };
    async function flush(): Promise<void> {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        if (writing) await settled(writing); // 上一次写入的失败已写入保存状态；这里只等它结束再写下一份
        const document = pending;
        if (!document) return;
        pending = null;
        try {
            validateRoomDocument(document);
        } catch {
            set({status: 'invalid', message: t(document.name.trim() ? 'roomEditorPage.saveInvalid' : 'roomEditorPage.problemName')});
            return;
        }
        set({status: 'saving'});
        const work = makeRoomRecord(document).then(async record => {
            base = {updatedAt: await store.writeDraft(document, base), revision: record.reference.revision};
        });
        writing = work;
        try {
            await work;
            if (!pending) set({status: 'saved'});
        } catch (error) {
            pending ??= document;
            set({status: 'error', message: roomErrorText(error, 'roomEditorPage.saveFailed')});
            throw error;
        } finally {
            if (writing === work) writing = null;
        }
        if (pending) await flush();
    }
    return {
        load: async () => initial,
        write(document) {
            pending = latest = document;
            touched = true;
            set({status: 'pending'});
            if (timer) clearTimeout(timer);
            timer = setTimeout(
                () => void settled(flush()), // 失败已写入保存状态，由保存指示器呈现
                800
            );
        },
        save: flush,
        retry: flush,
        subscribe,
        saveState: () => state,
        touched: () => touched,
        latest: () => latest,
        async check() {
            if (writing || roomDraftCurrent(base, await store.draftState(initial.id))) return;
            set({status: 'error', message: t('documents.changedElsewhere')});
        }
    };
}
