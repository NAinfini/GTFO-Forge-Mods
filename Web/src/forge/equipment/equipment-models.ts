import {modelFile} from '../asset-paths.ts';
import type {ReviewModel} from '../review-catalog.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** Published equipment models are identified by ItemDataBlock IDs, never names or thumbnail paths. */
export function itemPreviewModel(models: readonly ReviewModel[], item: number) {
    const matches = models.filter(model => model.available && model.level === 'low' && Array.isArray(model.itemIds) && model.itemIds.includes(item));
    if (matches.length > 1) throw Error(t('workshop.consumable.modelAmbiguous'));
    const model = matches[0];
    return model ? {file: modelFile(model.id), revision: model.revision, textures: model.textures ?? []} : undefined;
}
