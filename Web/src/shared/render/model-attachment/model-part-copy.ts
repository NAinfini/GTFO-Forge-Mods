import {useQuery} from '@tanstack/react-query';
import {useCallback} from 'react';
import {
    listModelLibraryParts,
    loadNativeModelParts,
    modelLibrarySourcePart,
    type ModelLibraryEntry,
    type ModelLibraryPart
} from '../../../forge/model-parts-library.ts';
import type {NativeModelSource} from '../../../forge/composed-model.ts';
import {canonicalResourceJson} from '../../../forge/json.ts';
import {categories, reviewCategoryTranslationKey} from '../../../forge/review-catalog.ts';
import {loadLibraryCards} from '../../../forge/library-cards.ts';
import {readableName} from '../../../forge/library-names.ts';
import {t} from '../../i18n/i18n.ts';

let names: ReadonlyMap<string, string> | undefined;
let sourceNames: ReadonlyMap<string, string> | undefined;
let loading: Promise<ReadonlyMap<string, string>> | undefined;

/** Explicit, retryable loading; importing a name helper never fetches the catalogue. */
export function loadModelPartNames(signal?: AbortSignal): Promise<ReadonlyMap<string, string>> {
    if (names) return Promise.resolve(names);
    if (!loading)
        loading = Promise.all([loadLibraryCards(signal), loadNativeModelParts(signal)])
            .then(([catalog]) => {
                const next = new Map(catalog.map(entry => [entry.id, entry.label]));
                const sources = new Map<string, string>();
                for (const part of listModelLibraryParts()) {
                    const representative = modelLibrarySourcePart(part.source)!,
                        name = next.get(representative.id);
                    if (!name) throw Error('Missing native source in model library naming catalogue');
                    sources.set(canonicalResourceJson(part.source), name);
                }
                names = next;
                sourceNames = sources;
                return next;
            })
            .finally(() => {
                loading = undefined;
            });
    return loading;
}

export function useModelPartNames(enabled = true) {
    const query = useQuery({queryKey: ['model-part-names'], enabled, staleTime: Infinity, queryFn: ({signal}) => loadModelPartNames(signal)});
    const name = useCallback(
        (entry: Pick<ModelLibraryPart | ModelLibraryEntry, 'id' | 'name'>) => query.data?.get(entry.id) ?? readableName(entry.name),
        [query.data]
    );
    const status: 'loading' | 'ready' | 'error' = query.isError ? 'error' : query.data ? 'ready' : 'loading';
    return {...query, status, name, sourceName: modelPartSourceName};
}

export function modelPartCategory(category: string): string {
    const value = category.split('/').at(-1)!;
    return Object.hasOwn(categories, value) ? t(reviewCategoryTranslationKey(value as keyof typeof categories)) : t('modelWorkshop.allCategories');
}

export function modelPartSourceName(source: NativeModelSource): string {
    const fallback = source.selection?.childPath.at(-1) ?? source.locator.resourceName;
    // Before the names load the library projection may not be loaded either, and reading it would throw: show the locator name until `useModelPartNames` is ready.
    if (!sourceNames) return readableName(fallback);
    return sourceNames.get(canonicalResourceJson(source)) ?? readableName(modelLibrarySourcePart(source)?.name ?? fallback);
}
