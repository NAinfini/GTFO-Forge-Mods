import type {MapViewModel} from '../../../shared/render/map-view.ts';

/** An authored consumable keeps its own Item number (`blockId`) and looks like its original base
 * item, so the preview resolves that number to the base item's library model. */
export function withConsumableModels<Model extends MapViewModel>(models: readonly Model[], consumables: readonly {item: number; blockId: number}[]): Model[] {
    return models.map(model => {
        const items = consumables.filter(row => model.itemIds?.includes(row.item)).map(row => row.blockId);
        return items.length ? {...model, itemIds: [...model.itemIds!, ...items]} : model;
    });
}
