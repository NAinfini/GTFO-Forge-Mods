import {createPackDraft} from '../../shared/editor/content-pack-draft.ts';
import {hostedPackIdentityKey} from '../../shared/storage/content-pack-identities.ts';
import {exportBehaviorContentPack, type BehaviorContentPackRequest} from './behavior-content-pack.ts';

/** The owner is the saved work + level, not a title, host address, mount or problem locator.
 * One owned definition has one export identity even when it is mounted more than once. */
export const createHostedBehaviorPackDraft = (ownerKey: string, documentId: string) => createPackDraft(hostedPackIdentityKey(ownerKey, documentId));

/** The definition being edited, without a mount or its overrides; its modules are in the document itself. */
export async function exportHostedBehaviorContentPack(request: BehaviorContentPackRequest, signal: AbortSignal) {
    const snapshot = {...request, document: structuredClone(request.document), icon: new Uint8Array(request.icon)};
    signal.throwIfAborted();
    const output = await exportBehaviorContentPack(snapshot);
    signal.throwIfAborted();
    return output;
}
