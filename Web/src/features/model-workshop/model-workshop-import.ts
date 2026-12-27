import type {ComposedModel} from '../../forge/composed-model.ts';

export function copyModelWorkshopAsLocal(model: ComposedModel): ComposedModel {
    return {...structuredClone(model), reference: {id: 'model:' + crypto.randomUUID(), revision: '0'.repeat(64)}};
}
/** A `.model.forge` backup is a zip and goes through the site's one backup restore. */
export const isZipFile = async (input: Blob) => {
    const head = new Uint8Array(await input.slice(0, 2).arrayBuffer());
    return head[0] === 0x50 && head[1] === 0x4b;
};
