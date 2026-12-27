import {isRecord} from './json.ts';
import {readPublicData} from './public-data.ts';
import {awaitData} from './lib/await-data.ts';
import {categories} from './review-catalog.ts';
import {t} from '../shared/i18n/i18n.ts';

/** List data has no geometry, actions, textures or room layout. Details remain unmodified. */
export interface LibraryCard {
    id: string;
    name: string;
    label: string;
    category: string;
    available: boolean;
    status: string;
    thumbnail?: string;
    levels: string[];
    openId?: string;
    ids: string[];
    search: string;
    areaCount?: number;
    /** A model family's representative variant (Low when it has one); rooms have none. */
    preview?: {id: string; revision: string; level: string};
}
const isPreview = (value: unknown) => isRecord(value) && ['id', 'revision', 'level'].every(key => typeof value[key] === 'string');
function parseLibraryCards(value: unknown): LibraryCard[] {
    if (
        !Array.isArray(value) ||
        !value.every(
            card =>
                isRecord(card) &&
                ['id', 'name', 'label', 'category', 'status', 'search'].every(key => typeof card[key] === 'string') &&
                typeof card.available === 'boolean' &&
                Object.hasOwn(categories, card.category as string) &&
                ['levels', 'ids'].every(key => Array.isArray(card[key]) && (card[key] as unknown[]).every(id => typeof id === 'string')) &&
                (card.openId === undefined || typeof card.openId === 'string') &&
                (card.thumbnail === undefined || typeof card.thumbnail === 'string') &&
                (card.preview === undefined || isPreview(card.preview)) &&
                (card.areaCount === undefined || (Number.isInteger(card.areaCount) && Number(card.areaCount) >= 0))
        ) ||
        new Set(value.map(card => card.id)).size !== value.length
    )
        throw Error(t('authoringMessages.englisherrors.cardReferenceData'));
    return value as LibraryCard[];
}
// Names and the gallery share the same public, published list and parsed rows.
// Cancelling one reader must not cancel another reader's request.
let cards: Promise<LibraryCard[]> | undefined;
export function loadLibraryCards(signal?: AbortSignal): Promise<LibraryCard[]> {
    signal?.throwIfAborted();
    cards ??= readPublicData<unknown>('data/catalogs/library-list.json')
        .then(parseLibraryCards)
        .catch(error => {
            cards = undefined;
            throw error;
        });
    return signal ? awaitData(cards, signal) : cards;
}
