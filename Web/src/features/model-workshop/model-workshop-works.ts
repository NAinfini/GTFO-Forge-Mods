import {type ComposedModel, type ComposedModelPart} from '../../forge/composed-model.ts';
import {discardKept, keepInRecycleBin, openRecycleBin} from '../../forge/storage/recycle-bin.ts';
import {workCaptures} from '../../forge/storage/work-captures.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord} from '../../forge/json.ts';
import {
    loadComposedModel,
    newComposedModel,
    readStoredModelRow,
    removeComposedModel,
    restoreStoredModelRow,
    saveComposedModel
} from '../../shared/storage/composed-models.ts';
import type {RecycleBinSource} from '../../shared/ui/recycle-bin.tsx';
import {copyModelWorkshopAsLocal} from './model-workshop-import.ts';

/** The work kind of every model: the recycle bin section and the preview-picture library use it. */
export const modelWorkKind = 'model';

export const identityPose: ComposedModelPart['transform'] = {position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]};

/** A new part standing at the origin. The caller checks that the entry has an exact native source. */
export function newNativePart(entry: ModelLibraryEntry): ComposedModelPart {
    return {id: 'part:' + crypto.randomUUID(), source: structuredClone(entry.source!), transform: structuredClone(identityPose)};
}

/** A new, saved work. It exists on this device from the first moment, so it has a card and survives a reload. */
export async function createModelWork(name: string, first?: ModelLibraryEntry): Promise<ComposedModel> {
    const model = newComposedModel(name);
    if (first) model.parts.push(newNativePart(first));
    return saveComposedModel(model);
}

/** A copy is a new work with its own identity; the picture of the original is carried over. */
export async function copyModelWork(id: string): Promise<ComposedModel> {
    const model = await loadComposedModel(id);
    if (!model) throw Error(t('modelWorkshop.workMissing'));
    const copy = copyModelWorkshopAsLocal(model);
    copy.name = t('site.worksCopyName', {name: model.name});
    const saved = await saveComposedModel(copy);
    try {
        const image = (await workCaptures.list(modelWorkKind)).get(id);
        if (image) await workCaptures.put(modelWorkKind, saved.reference.id, image);
    } catch {
        /* the copy takes its own picture when it is opened */
    }
    return saved;
}

export async function renameModelWork(id: string, name: string): Promise<void> {
    const model = await loadComposedModel(id);
    if (!model) throw Error(t('modelWorkshop.workMissing'));
    await saveComposedModel({...model, name});
}

/** The recycle bin keeps an unreadable work's stored row byte for byte; it is never parsed or converted. */
const UNREADABLE_PAYLOAD = 'unreadableStoredModel';

/** The one delete flow: the work goes into the recycle bin first, then leaves the device library. An unreadable work is kept as its raw stored row. */
export async function recycleModelWork(id: string): Promise<string | null> {
    let model: ComposedModel | undefined,
        unreadable = false;
    try {
        model = await loadComposedModel(id);
    } catch {
        unreadable = true;
    }
    const raw = unreadable ? await readStoredModelRow(id) : undefined;
    if (!model && !raw) return null;
    const bin = await openRecycleBin();
    try {
        const trashId = await keepInRecycleBin(() => Promise.resolve(bin), {
            kind: modelWorkKind,
            workId: id,
            name: model ? model.name : isRecord(raw!.data) && typeof raw!.data.name === 'string' && raw!.data.name.trim() ? raw!.data.name : id,
            payload: model ?? {[UNREADABLE_PAYLOAD]: raw}
        });
        try {
            await removeComposedModel(id);
        } catch (error) {
            await discardKept(bin, trashId);
            throw error;
        }
        try {
            await workCaptures.remove(modelWorkKind, id);
        } catch {
            /* a leftover picture is harmless and goes with the next capture */
        }
        return trashId;
    } finally {
        bin.close();
    }
}

export const modelRecycleBin: RecycleBinSource = {
    async listTrash() {
        const bin = await openRecycleBin();
        try {
            return (await bin.list(modelWorkKind)).map(row => ({trashId: row.trashId, id: row.workId, name: row.name, deletedAt: row.deletedAt}));
        } finally {
            bin.close();
        }
    },
    async restoreTrash(trashId) {
        const bin = await openRecycleBin();
        try {
            const row = await bin.get(trashId);
            if (!row || row.kind !== modelWorkKind) throw Error(t('modelWorkshop.workMissing'));
            if (isRecord(row.payload) && UNREADABLE_PAYLOAD in row.payload) {
                const stored = row.payload[UNREADABLE_PAYLOAD] as Parameters<typeof restoreStoredModelRow>[0];
                await restoreStoredModelRow(stored);
                await bin.remove(trashId);
                return stored.id;
            }
            const restored = await saveComposedModel(row.payload as ComposedModel);
            await bin.remove(trashId);
            return restored.reference.id;
        } finally {
            bin.close();
        }
    },
    async purgeTrash(trashId) {
        const bin = await openRecycleBin();
        try {
            const row = await bin.get(trashId);
            if (row?.kind === modelWorkKind) await bin.remove(trashId);
        } finally {
            bin.close();
        }
    }
};
