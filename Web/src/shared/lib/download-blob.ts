import {createListeners} from '../../forge/lib/listeners.ts';
import {saveForCommand} from './command-saves.ts';

const watchers = createListeners<[string]>();
/** Hears every file handed to the browser while it watches (the export wizard's receipt). Returns the unwatch. */
export const watchDownloads = watchers.subscribe;

/** Hands a blob to the browser as a file download; the object URL stays alive long enough for slow save dialogs. A page command in the local
 *  workshop saves it without a dialog instead (`command-saves.ts`). */
export function downloadBlob(blob: Blob, name: string): void {
    if (saveForCommand(blob, name)) return watchers.emit(name);
    const url = URL.createObjectURL(blob),
        link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    watchers.emit(name);
}
