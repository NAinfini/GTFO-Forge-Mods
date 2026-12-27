import {categories, categoryOf, modelFamilies, roomFamilies, type ReviewModel} from '../../forge/review-catalog.ts';
import {thumbnailFile, type ThumbnailAliases} from '../../forge/thumbnail-path.ts';

import {readableName, requireNativeSourceName, uniqueModelPartNames} from '../../forge/library-names.ts';
import type {LibraryCard} from '../../forge/library-cards.ts';
import {modelLibrarySourceName, modelLibrarySourcePart, type readModelPartsProjection} from '../../forge/model-parts-library.ts';

interface LibraryDetails {
    models: ReviewModel[];
    rooms: {templates: unknown[]};
}
export function projectLibrary(models: ReviewModel[], rooms: unknown, catalog: ReturnType<typeof readModelPartsProjection>, aliases: ThumbnailAliases) {
    const nativeParts = catalog.library;
    if (!nativeParts.length) throw Error('Native model parts are not loaded; cannot build model library projection.');
    const cards: LibraryCard[] = [],
        details: Record<string, LibraryDetails> = {};
    const bucket = (category: string) => (details[category] ??= {models: [], rooms: {templates: []}});
    for (const category of Object.keys(categories)) bucket(category);
    for (const family of modelFamilies(models)) {
        const category = categoryOf(family.model);
        bucket(category).models.push(...family.variants);
        cards.push({
            id: family.id,
            name: family.name,
            label: '',
            category,
            available: family.model.available,
            status: family.model.status,
            thumbnail: thumbnailFile(family.model, aliases),
            levels: Object.keys(family.levels),
            openId: family.levels.low?.id,
            ids: family.variants.map(model => model.id),
            search: [...new Set(family.variants.flatMap(model => [model.name, model.aliases || '', String(model.itemIds || '')]))]
                .filter(value => value && value !== family.name)
                .join(' ')
                .toLowerCase(),
            preview: {id: family.model.id, revision: family.model.revision, level: family.model.level}
        });
    }
    for (const family of roomFamilies(rooms)) {
        const model = family.model;
        bucket(model.category).rooms.templates.push(model.roomTemplate);
        cards.push({
            id: family.id,
            name: family.name,
            label: '',
            category: model.category,
            available: true,
            status: '',
            thumbnail: model.thumbnail,
            levels: [],
            openId: model.id,
            ids: [model.id],
            search: '',
            areaCount: model.roomTemplate.areas?.length ?? 0
        });
    }
    const labels = uniqueModelPartNames(
        cards
            .slice()
            .sort((a, b) => a.id.localeCompare(b.id, 'en'))
            .map(card => ({id: card.id, name: readableName(modelLibrarySourceName(card.id, card.name, catalog))}))
    );
    // Whole prefabs have no review model: the model library lists them from the native parts catalogue under their own names.
    for (const part of nativeParts) if (part.category !== 'prefabs') requireNativeSourceName(labels, modelLibrarySourcePart(part.source, catalog)!.id);
    for (const card of cards) card.label = labels.get(card.id)!;
    return {cards, details};
}
