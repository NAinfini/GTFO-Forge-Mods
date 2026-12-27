import {getCurrentDataResourceLoader, loadDataResource} from './lib/data-resource.ts';

// The loader refuses a path outside the published data names (isDataResourcePath) before any request.
export async function readPublicData<T>(relative: string, signal?: AbortSignal): Promise<T> {
    return loadDataResource(relative, value => value as T, signal);
}
/** A document that may be absent: null when the published resource list does not pin the path. A pinned file that fails its check still throws. */
export async function readOptionalPublicData<T>(relative: string, signal?: AbortSignal): Promise<T | null> {
    return (await getCurrentDataResourceLoader().has(relative)) ? loadDataResource(relative, value => value as T, signal) : null;
}
