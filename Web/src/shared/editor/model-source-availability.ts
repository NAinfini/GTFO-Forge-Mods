import {flattenComposedModel} from '../../forge/composed-model.ts';
import type {ModelAttachmentSource} from '../../forge/model-assembly.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {canonicalResourceJson} from '../../forge/json.ts';
import {modelCategoryUse} from '../../forge/review-catalog.ts';
import {t} from '../i18n/i18n.ts';

/** The one placement judgement every model picker shares: placeable unless a technical asset, without a spawn entry in the game, or with a spawn entry known not to load (a dangling reference or a recorded in-game failure). */
export function modelEntryPlacementReason(entry: ModelLibraryEntry): string | undefined {
    if (modelCategoryUse(entry.category) !== 'free') return t('workshop.modelAttachment.placementUnavailable');
    if (entry.availability === 'unavailable') return t('workshop.modelAttachment.modelUnavailable');
    if (!entry.source) return t('workshop.modelAttachment.placementUnavailable');
    if (entry.availability !== 'game-ready') return t('workshop.modelAttachment.previewOnlyPlacementHelp');
    return;
}

/** Check the exact sources in nested works too, so a saved composition cannot bypass placement admission. */
export function modelSourcePlacementReason(source: ModelAttachmentSource, library: readonly ModelLibraryEntry[], importedAllowed = true): string | undefined {
    const flat = source.kind === 'native' ? null : flattenComposedModel(source.snapshot);
    if (!importedAllowed && flat?.importedParts.length) return t('workshop.modelAttachment.importedDecorOnly');
    const sources = flat
        ? flat.parts.map(part => ({kind: 'native' as const, resource: part.resource, locator: part.locator, selection: part.selection}))
        : [source];
    // Parts taken from vanilla rooms can be placed (the editors draw them); the game gate for them is the export check.
    if (!sources.length && !flat?.roomParts.length && !flat?.importedParts.length) return t('workshop.modelAttachment.placementUnavailable');
    for (const native of sources) {
        const key = canonicalResourceJson(native),
            matches = library.filter(row => row.source && canonicalResourceJson(row.source) === key),
            entry = matches.find(row => !modelEntryPlacementReason(row)) ?? matches[0];
        const reason = entry ? modelEntryPlacementReason(entry) : t('workshop.modelAttachment.placementUnavailable');
        if (reason) return reason;
    }
    return;
}
