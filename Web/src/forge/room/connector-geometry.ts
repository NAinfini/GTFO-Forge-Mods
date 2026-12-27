import {isRecord, isFiniteNumber} from '../json.ts';
import {defineDataResource} from '../lib/data-resource.ts';

interface Assembly {
    placements: {assetId: string; matrix: number[]}[];
    gateAlign?: number[];
    bulkheadSourceRotation?: number[];
    partialGeometry?: boolean;
}
function decodeConnectorGeometry(value: unknown): {assemblies: Record<string, Assembly>} {
    if (!isRecord(value) || !Array.isArray(value.assets) || !value.assets.every(asset => typeof asset === 'string' && asset) || !isRecord(value.assemblies))
        throw Error('Invalid connector geometry projection');
    const assets = value.assets as string[],
        assemblies: Record<string, Assembly> = {};
    for (const [id, input] of Object.entries(value.assemblies)) {
        if (!isRecord(input) || !Array.isArray(input.placements)) throw Error('Invalid connector assembly: ' + id);
        const placements = input.placements.map(part => {
            if (
                !Array.isArray(part) ||
                part.length !== 2 ||
                !Number.isSafeInteger(part[0]) ||
                !assets[part[0]] ||
                !Array.isArray(part[1]) ||
                part[1].length !== 16 ||
                !part[1].every(item => isFiniteNumber(item))
            )
                throw Error('Invalid connector placement: ' + id);
            return {assetId: assets[part[0]]!, matrix: part[1] as number[]};
        });
        if (
            input.gateAlign !== undefined &&
            (!Array.isArray(input.gateAlign) || input.gateAlign.length !== 16 || !input.gateAlign.every(item => isFiniteNumber(item)))
        )
            throw Error('Invalid gate alignment: ' + id);
        if (
            input.bulkheadSourceRotation !== undefined &&
            (!Array.isArray(input.bulkheadSourceRotation) ||
                input.bulkheadSourceRotation.length !== 16 ||
                !input.bulkheadSourceRotation.every(item => isFiniteNumber(item)))
        )
            throw Error('Invalid bulkhead source rotation: ' + id);
        if (input.partialGeometry !== undefined && typeof input.partialGeometry !== 'boolean') throw Error('Invalid connector geometry coverage: ' + id);
        assemblies[id] = {
            placements,
            ...(input.gateAlign === undefined ? {} : {gateAlign: input.gateAlign as number[]}),
            ...(input.bulkheadSourceRotation === undefined ? {} : {bulkheadSourceRotation: input.bulkheadSourceRotation as number[]}),
            ...(input.partialGeometry === undefined ? {} : {partialGeometry: input.partialGeometry})
        };
    }
    return {assemblies};
}
const projectionPath = 'data/catalogs/plug-geometry-preview.json';
const projection = defineDataResource(projectionPath, decodeConnectorGeometry);
/** Scene builders await this before any synchronous boundary lookup. */
export function loadConnectorGeometry(signal?: AbortSignal): Promise<void> {
    return projection.load(signal).then(() => undefined);
}
export default {
    get assemblies() {
        return projection.get().assemblies;
    }
};
