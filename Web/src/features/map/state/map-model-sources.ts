import type {ModelAttachmentSource} from '../../../forge/model-assembly.ts';
import type {MapModelChoice} from '../../../forge/map/commands/map-command-context.ts';
import type {ComposedModel} from '../../../forge/composed-model.ts';

const workPrefix = 'work:';

async function modules() {
    const [
        {loadModelPartsLibrary},
        {listComposedModels, loadComposedModel},
        {modelEntryPlacementReason, modelSourcePlacementReason},
        {loadModelPartNames, modelPartSourceName},
        {composedAttachmentSource}
    ] = await Promise.all([
        import('../../../forge/model-parts-library.ts'),
        import('../../../shared/storage/composed-models.ts'),
        import('../../../shared/editor/model-source-availability.ts'),
        import('../../../shared/render/model-attachment/model-part-copy.ts'),
        import('../../../shared/editor/model-source-picker.tsx')
    ]);
    /** 自己做的模型：来源和此刻不能放的原因（空模型或零件放不了）。 */
    const work = (model: ComposedModel, library: Awaited<ReturnType<typeof loadModelPartsLibrary>>) => {
        const source = composedAttachmentSource(model);
        return {source, why: model.parts.length ? modelSourcePlacementReason(source, library) : 'empty'};
    };
    return {loadModelPartsLibrary, listComposedModels, loadComposedModel, modelEntryPlacementReason, loadModelPartNames, modelPartSourceName, work};
}
export async function mapModelChoices(signal?: AbortSignal): Promise<readonly MapModelChoice[]> {
    const m = await modules();
    const [library, works] = await Promise.all([m.loadModelPartsLibrary(signal), m.listComposedModels(), m.loadModelPartNames(signal)]);
    const choices: MapModelChoice[] = [];
    for (const {model} of works.models) {
        const {why} = m.work(model, library);
        choices.push({id: workPrefix + model.reference.id, name: model.name, kind: 'mine', canPlace: !why, ...(why ? {why} : {})});
    }
    for (const entry of library) {
        if (!entry.source) continue;
        const why = m.modelEntryPlacementReason(entry);
        choices.push({id: entry.id, name: m.modelPartSourceName(entry.source), kind: 'vanilla', canPlace: !why, ...(why ? {why} : {})});
    }
    return choices;
}
/** 一个模型编号对应的来源快照：按编号只查那一件；找不到或此刻不能放时抛带原因的错，绝不退回别的模型。 */
export async function mapModelSource(id: string, signal?: AbortSignal): Promise<ModelAttachmentSource> {
    const [m, {resolveModelSource}] = await Promise.all([modules(), import('../../../shared/editor/model-source-picker.tsx')]);
    // 读不出来的作品和不存在一样，不在候选里。
    return resolveModelSource(id, await m.loadModelPartsLibrary(signal), key => m.loadComposedModel(key).catch(() => undefined), 'read catalog/modelSources');
}
