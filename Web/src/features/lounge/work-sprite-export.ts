import {publishedGearRenderSource} from './gear.ts';
import type {LoungeEquipmentSelection} from '../../forge/api-contract.ts';

/** Build input for Tools/Pixel/build-work-sprites.ts. Uses the editor's checked assembly, including
 * colours, poses and attachments; an incomplete preview is never exported as a finished work. */
export async function exportWorkSpriteModel(selection: Extract<LoungeEquipmentSelection, {source: 'published'}>) {
    const [{request, project, catalog}, assembly, {modelLoader}, {createWebGLRenderer}] = await Promise.all([
        publishedGearRenderSource(selection),
        import('../workshop/workshop-model.ts'),
        import('../../shared/render/model-loader.ts'),
        import('../../shared/render/webgl-support.ts')
    ]);
    const renderer = createWebGLRenderer({antialias: false}, true),
        loader = modelLoader(renderer),
        abort = new AbortController();
    let result: Awaited<ReturnType<typeof assembly.assemble>> | undefined;
    try {
        result = await assembly.assemble(catalog, project, loader, abort.signal);
        if (!result.ready || result.failed.length || result.warnings.length || result.poseWarnings.length) throw Error('LOUNGE_DISPLAY_INVALID');
        result.group.userData.forgeLoungeWork = request.contentHash;
        const model = await assembly.exportAssembly(result.group);
        if (!(model instanceof ArrayBuffer)) throw Error('LOUNGE_DISPLAY_INVALID');
        return {request, model: Array.from(new Uint8Array(model))};
    } finally {
        abort.abort();
        if (result) assembly.disposeAssembly(result.group);
        loader.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
    }
}
