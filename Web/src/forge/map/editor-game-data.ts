import {loadVerifiedDataResource} from '../lib/data-resource.ts';
import {editorGameFilePath} from '../lib/data-resource-paths.ts';
import {readPublicData} from '../public-data.ts';
import {assetPaths} from '../asset-paths.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {validateNativeDataFile, validateNativeGameCatalog, validateNativeGameData} from './map-native-document.ts';
import {markTextProjection} from './map-native-text.ts';
import {vanillaPlayerBlock} from './rundown-player.ts';
import type {NativeDataFile, NativeGameCatalog, NativeGameData} from './map-native-types.ts';

/** The catalog of the build-locked vanilla game tables (which file, hash and block count each table has). */
export async function loadGameCatalog(signal?: AbortSignal): Promise<NativeGameCatalog> {
    const catalog: unknown = await readPublicData(`${assetPaths.maps}/game/catalog.json`, signal);
    validateNativeGameCatalog(catalog);
    return catalog;
}

/** What went wrong with one table: absent from the catalog, not loadable, a different hash than the catalog names, not a data file, or a different block count. */
type NativeTableProblem = 'missing' | 'unavailable' | 'hash' | 'invalid' | 'count';
/** One vanilla table, read through the verified-resource cache and checked against its catalog entry (hash, shape, block count).
 *  `fail` words a problem for the caller's own page; the default is the editors' wording. `path` and `projection` read a derived
 *  file (the text projection) whose hash the resource manifest pins instead of the catalog. */
export async function loadNativeTable(
    catalog: NativeGameCatalog,
    type: string,
    {
        signal,
        path,
        projection = false,
        fail = defaultFailure(type)
    }: {signal?: AbortSignal; path?: string; projection?: boolean; fail?: (problem: NativeTableProblem, cause?: unknown) => Error} = {}
): Promise<NativeDataFile> {
    const entry = catalog.files[type];
    if (!entry) throw fail('missing');
    const document = await loadVerifiedDataResource(path ?? `${assetPaths.maps}/game/${entry.file}`, signal).catch((error: unknown) => {
        throw fail('unavailable', error);
    });
    if (!projection && document.sha256 !== entry.sha256) throw fail('hash');
    const parsed: unknown = document.value;
    try {
        validateNativeDataFile(parsed, 'native ' + type);
    } catch (error) {
        throw fail('invalid', error);
    }
    if (parsed.Blocks.length !== entry.blocks) throw fail('count');
    return parsed;
}
const defaultFailure = (type: string) => (problem: NativeTableProblem, cause?: unknown) =>
    problem === 'hash'
        ? Error(t('mapGameUi.dataHashMismatch', {file: type}))
        : problem === 'count' || problem === 'missing'
          ? Error(t('mapGameUi.gameDataIncomplete'))
          : cause instanceof Error
            ? cause
            : Error(String(cause));

/** Several vanilla tables read together and verified against the catalog, keyed by table name. */
export async function loadNativeTables(types: readonly string[], signal?: AbortSignal): Promise<Record<string, NativeDataFile>> {
    const catalog = await loadGameCatalog(signal);
    return Object.fromEntries(await Promise.all(types.map(async type => [type, await loadNativeTable(catalog, type, {signal})] as const)));
}

/** The vanilla player block (the game reads persistentID 1), from the verified Player table. */
export async function loadVanillaPlayerBlock(signal?: AbortSignal): Promise<Record<string, unknown> | null> {
    return vanillaPlayerBlock(await loadNativeTables(['Player'], signal));
}

/** The build-locked vanilla game data as the editors read it: the game text table in its interface-language projection, every other
 *  table as published. Exports read the catalog's own files, the whole text table included. */
export async function loadEditorGameData(signal?: AbortSignal): Promise<{catalog: NativeGameCatalog; data: NativeGameData}> {
    const catalog = await loadGameCatalog(signal);
    const rows = await Promise.all(
        Object.entries(catalog.files).map(
            async ([type, entry]): Promise<readonly [string, NativeDataFile]> => [
                type,
                // The projection is pinned by the resource manifest; the catalog's hash names the whole table.
                await loadNativeTable(catalog, type, {signal, path: editorGameFilePath(type, entry.file), projection: type === 'Text'})
            ]
        )
    );
    const data: unknown = Object.fromEntries(rows);
    validateNativeGameData(data);
    markTextProjection(data.Text!);
    return {catalog, data};
}
