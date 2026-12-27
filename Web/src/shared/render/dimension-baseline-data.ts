import {dimensionBaselineLibrary} from '../../forge/map/dimension-baselines.ts';
import {readPublicData} from '../../forge/public-data.ts';

async function read(url: string, signal: AbortSignal): Promise<unknown> {
    return readPublicData(url.slice(1), signal);
}
export async function fetchDimensionBaselines(signal: AbortSignal) {
    return dimensionBaselineLibrary.parse(await read('/data/level-guides/dimension-baselines.json', signal));
}
