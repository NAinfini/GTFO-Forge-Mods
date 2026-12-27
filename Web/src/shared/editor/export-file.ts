import {exportTarget} from '../host-ports.ts';

/** A mod package export is one ZIP handed to the export target (on the website a download). Every workshop's export hands its file over here. */
export function downloadPackZip(archive: Uint8Array<ArrayBuffer>, filename: string): Promise<void> {
    return exportTarget(archive, filename);
}
