import {formatVersion} from '../forge-version.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import {getCurrentDataResourceLoader, loadDataResource, type DataResourceLoader} from '../lib/data-resource.ts';
import {unityLocalMatrixToPublished} from '../map/room-pose.ts';
import type {BlankRoomPiece} from './blank-room-design.ts';
import type {RoomComponentDraw, RoomComponentEntry} from './room-component-catalog.ts';

/** A prefab component's drawn meshes live beside the catalog, one resource per prefab: a building lists hundreds of them,
 *  so they are read only when its card is drawn or it is placed. */
export const roomComponentDrawsDirectory = 'data/catalogs/room-component-draws';
export const roomComponentDrawsFormat = 'forge-room-component-draws';
export const roomComponentDrawsPath = (prefabRoot: string) => roomComponentDrawsDirectory + '/' + prefabRoot.replace(/[^A-Za-z0-9_.-]/g, '-') + '.json';

const invalid = (at: string) => Error('Invalid room component draws: ' + at);
/** Reads `{format, formatVersion, prefabRoot, assets, draws}`; a draw row is `[assets index, 12 matrix numbers]` in hierarchy order. */
function readDraws(value: unknown, prefabRoot: string, count: number): readonly RoomComponentDraw[] {
    if (
        !isRecord(value) ||
        value.format !== roomComponentDrawsFormat ||
        value.formatVersion !== formatVersion ||
        value.prefabRoot !== prefabRoot ||
        !Array.isArray(value.assets) ||
        !Array.isArray(value.draws)
    )
        throw invalid(prefabRoot);
    const assets = value.assets;
    if (!assets.every(asset => typeof asset === 'string' && asset.length > 0) || value.draws.length !== count) throw invalid(prefabRoot + '.assets');
    return value.draws.map((row, index): RoomComponentDraw => {
        if (!Array.isArray(row) || row.length !== 13 || !row.every(item => isFiniteNumber(item)) || assets[row[0]] === undefined)
            throw invalid(`${prefabRoot}.draws[${index}]`);
        return {assetId: assets[row[0]] as string, geometry: row.slice(1)};
    });
}

const loaded = new WeakMap<DataResourceLoader, Map<string, readonly RoomComponentDraw[]>>();
const cache = () => {
    const loader = getCurrentDataResourceLoader();
    let rows = loaded.get(loader);
    if (!rows) {
        rows = new Map();
        loaded.set(loader, rows);
    }
    return rows;
};

/** The drawn meshes of a component's spawned prefab once loadRoomComponentDraws has read them; undefined before, and for an entry that lists none. */
export function roomComponentDraws(entry: RoomComponentEntry): readonly RoomComponentDraw[] | undefined {
    return entry.drawCount && entry.binding ? cache().get(entry.binding.prefabRoot) : undefined;
}
/** Whether every listed entry that draws meshes has them loaded. */
export const roomComponentDrawsReady = (entries: readonly (RoomComponentEntry | undefined)[]) =>
    entries.every(entry => !entry?.drawCount || !!roomComponentDraws(entry));

/** Reads the drawn meshes of these entries' prefabs (each once per resource context). */
export async function loadRoomComponentDraws(entries: readonly (RoomComponentEntry | undefined)[], signal?: AbortSignal): Promise<void> {
    const rows = cache();
    await Promise.all(
        [
            ...new Map(
                entries.flatMap(entry =>
                    entry?.drawCount && entry.binding && !rows.has(entry.binding.prefabRoot) ? [[entry.binding.prefabRoot, entry.drawCount] as const] : []
                )
            ).entries()
        ].map(async ([prefabRoot, count]) => {
            rows.set(prefabRoot, await loadDataResource(roomComponentDrawsPath(prefabRoot), value => readDraws(value, prefabRoot, count), signal));
        })
    );
}

/** The model library stores a component's mesh as the renderer's raw vertices; this is the column-major residual, below the piece's own
 *  transform, that takes them to where the prefab puts them (its hierarchy's scale and turn, in the X-mirrored published frame), from the
 *  row-major 3x4 `geometry` the catalog gives. */
function residualOf(geometry: readonly number[]): number[] {
    const published = unityLocalMatrixToPublished([...geometry, 0, 0, 0, 1], [0, 0, 0]);
    return Array.from({length: 16}, (_, index) => published[(index & 3) * 4 + (index >> 2)]!);
}
/** A native component's residual (see residualOf). A part whose vanilla node is the mesh itself carries its own (`piece.geometry`). */
export function blankRoomGeometryTransform(entry: RoomComponentEntry | undefined, piece?: Pick<BlankRoomPiece, 'geometry'>): number[] | null {
    const geometry = entry && (piece?.geometry ?? entry.geometry);
    return geometry ? residualOf(geometry) : null;
}
/** The library meshes that draw a piece, each with its residual: what the game spawns for it. A piece without a vanilla `node` clones its
 *  component's spawner, so it draws every renderer the game draws in that prefab (its loaded draws; a mesh used twice is listed twice); a
 *  piece cloning a vanilla node draws that node's own mesh and its `moreMeshes`. Meshes the library does not have available are left out.
 *  The room workshop canvas, its thumbnails, its model export and the map view all draw blank-room pieces through this. */
export function blankRoomPieceDraws<M extends {available?: boolean}>(
    piece: Pick<BlankRoomPiece, 'node' | 'geometry' | 'moreMeshes'>,
    entry: RoomComponentEntry | undefined,
    byAsset: ReadonlyMap<string, M>
): {model: M; assetId: string; geometryTransform: number[] | null}[] {
    if (!entry) return [];
    if (entry.source.kind === 'native' && (piece.node || !entry.drawCount)) {
        const assetId = entry.source.assetId,
            model = byAsset.get(assetId),
            more = (piece.moreMeshes ?? []).flatMap(mesh => {
                const other = byAsset.get(mesh.assetId);
                return other?.available ? [{model: other, assetId: mesh.assetId, geometryTransform: residualOf(mesh.geometry)}] : [];
            });
        return [...(model?.available ? [{model, assetId, geometryTransform: blankRoomGeometryTransform(entry, piece)}] : []), ...more];
    }
    return (roomComponentDraws(entry) ?? []).flatMap(draw => {
        const model = byAsset.get(draw.assetId);
        return model?.available ? [{model, assetId: draw.assetId, geometryTransform: residualOf(draw.geometry)}] : [];
    });
}
