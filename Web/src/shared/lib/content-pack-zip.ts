import {contentPackTransportFiles} from '../../forge/content-pack-transport.ts';
import type {ContentPackOutput} from '../../forge/content-pack.ts';
import {storedZipLimits} from '../../forge/lib/zip-codec.ts';
import {zipBytes} from '../../forge/lib/zip.ts';

/** Serialize only the validated single-owner manager projection, keeping generic ZIP behavior unchanged. */
export async function contentPackZipBytes(pack: Pick<ContentPackOutput, 'pack' | 'version' | 'files'>): Promise<Uint8Array<ArrayBuffer>> {
    const archive = await zipBytes(contentPackTransportFiles(pack));
    if (archive.byteLength > storedZipLimits.maxArchiveBytes) throw Error('content-pack-transport: budget');
    return archive;
}
