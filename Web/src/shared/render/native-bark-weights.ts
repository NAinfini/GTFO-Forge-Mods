import {sha256Bytes} from '../../forge/lib/hash.ts';

/** A vertex channel read like three.js BufferAttribute (getX/getY return normalized values for normalized storage). */
export interface WeightChannel {
    count: number;
    getX(index: number): number;
    getY(index: number): number;
}

/** Native Bark's two layer weights per vertex: the first two components of its Unity vertex colour, times the binding's scale. */
export function nativeBarkWeights(channel: WeightChannel, scale: number): Float32Array {
    const weights = new Float32Array(channel.count * 2);
    for (let index = 0; index < channel.count; index++) {
        weights[index * 2] = channel.getX(index) * scale;
        weights[index * 2 + 1] = channel.getY(index) * scale;
    }
    return weights;
}

/** The weights as the bytes a binding is verified by: each rounded to 1/255. */
export const nativeBarkWeightBytes = (weights: Float32Array) => Uint8Array.from(weights, value => Math.round(value * 255));

/** The digest a Bark binding names (`weightsSha256`): the website loader and Tools/Models/build-native-bark-materials.ts both use it. */
export const nativeBarkWeightsSha256 = (weights: Float32Array) => sha256Bytes(nativeBarkWeightBytes(weights));
