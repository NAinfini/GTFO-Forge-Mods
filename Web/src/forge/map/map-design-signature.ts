import {sha256Bytes} from '../lib/hash.ts';
import type {MapRundown} from './map-document.ts';
import {persistMapProject} from './map-room-references.ts';

// The signature deliberately covers geometry too: changing a design must never
// silently export the previous compilation. Tags are editor-only metadata.
export async function nativeDesignSignature(project: object) {
    const bytes = new TextEncoder().encode(JSON.stringify(project));
    return sha256Bytes(bytes);
}

// Export compiler views may attach the archive to each level as well as the rundown.
// Hash the saved references and overrides, never those resolved room caches.
export async function rundownGenerationSignature(rundown: MapRundown) {
    const {roomLibrary, ...document} = rundown;
    return nativeDesignSignature({
        ...document,
        expeditions: document.expeditions.map(entry => ({...entry, project: persistMapProject(entry.project, entry.project.roomLibrary ?? roomLibrary)}))
    });
}

// Balance scenarios are analysis conditions, not generated game content. Editing
// them after a playtest must not invalidate the identity of the tested design.
export async function rundownAuthoringSignature(rundown: MapRundown) {
    // The stable-id ledger is written back by the export itself; it is identity bookkeeping, not authored design.
    const {contentIds: _contentIds, ...authored} = rundown;
    return nativeDesignSignature({
        ...authored,
        expeditions: rundown.expeditions.map(entry => {
            const {balance: _balance, ...project} = entry.project;
            return {...entry, project};
        })
    });
}
