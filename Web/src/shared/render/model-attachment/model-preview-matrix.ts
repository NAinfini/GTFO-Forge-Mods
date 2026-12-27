import {Matrix4} from 'three';

const reflection = new Matrix4().makeScale(-1, 1, 1);
/** Authored TRS is Unity left-handed metres; published GLBs use the reflected right-handed frame. */
export function modelMatrixToPreview(matrix: readonly number[]): number[] {
    return [...reflection.clone().multiply(new Matrix4().fromArray(matrix)).multiply(reflection).elements];
}
