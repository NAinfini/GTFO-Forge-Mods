import {useEffect, useMemo, useState, type ReactNode} from 'react';
import {Link} from '@tanstack/react-router';
import {Button} from '../ui/button.tsx';
import {Boxes, Crosshair, Skull, type LucideIcon} from 'lucide-react';
import type {ModelAttachmentSource} from '../../forge/model-assembly.ts';
import type {ComposedModel} from '../../forge/composed-model.ts';
import {loadModelPartsLibrary, type ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {modelPartCategory, modelPartSourceName, useModelPartNames} from '../render/model-attachment/model-part-copy.ts';
import {useLanguage} from '../i18n/use-language.ts';
import {listComposedModels, type StoredComposedModel} from '../storage/composed-models.ts';
import {t} from '../i18n/i18n.ts';
import {categoryGroups, modelCategoryUse} from '../../forge/review-catalog.ts';
import {modelSubcategories, modelSubcategory, subcategoryLabelKey} from '../../forge/model-subcategory.ts';
import {AddPicker, pickerAll, type PickerCategory, type PickerItem} from '../ui/add-picker.tsx';
import {Switch} from '../ui/switch.tsx';
import {notify} from '../ui/toast.tsx';
import type {Tone} from '../visual/tone.ts';
import {modelEntryPlacementReason, modelSourcePlacementReason} from './model-source-availability.ts';
import {modelPartCapability} from '../../forge/model-part-capability.ts';
import {communityModelPage} from './community-model-panel.tsx';
import {addCategories, placeModelItem, searchableItems} from './add-taxonomy.ts';
import {CommandFailure} from '../../forge/lib/page-commands.ts';

const referenceKey = (value: {id: string; revision: string}) => value.id + '@' + value.revision;

export function modelAttachmentSourceName(source: ModelAttachmentSource): string {
    if (source.kind === 'composed') return source.snapshot.name;
    return modelPartSourceName(source);
}
export function composedAttachmentSource(model: ComposedModel): ModelAttachmentSource {
    return {kind: 'composed', reference: structuredClone(model.reference), snapshot: structuredClone(model)};
}

/** The assistant's model search shared by the enemy and equipment workshops: the library parts and the author's own models that
 *  match `query` (lower case), narrowed by `kind` ('vanilla' or 'mine'), each with whether it can be added and why not.
 *  `canKey` names that flag in the rows. */
export async function searchModelSources(
    library: readonly ModelLibraryEntry[],
    works: () => Promise<readonly ComposedModel[]>,
    {query, kind}: {query: string; kind: unknown},
    canKey: string
) {
    const matches = (...values: string[]) => !query || values.some(value => value.toLowerCase().includes(query));
    const row = (id: string, rowKind: string, name: string, why: string | undefined) => ({id, kind: rowKind, name, [canKey]: !why, ...(why ? {why} : {})});
    const vanilla =
        kind === 'mine'
            ? []
            : library
                  .filter(entry => entry.source)
                  .map(entry => ({entry, name: modelPartSourceName(entry.source!)}))
                  .filter(found => matches(found.name, found.entry.name, found.entry.id))
                  .map(({entry, name}) => row(entry.id, 'vanilla', name, modelEntryPlacementReason(entry)));
    const mine =
        kind === 'vanilla'
            ? []
            : (await works())
                  .filter(model => matches(model.name))
                  .map(model =>
                      row(
                          'work:' + model.reference.id,
                          'mine',
                          model.name,
                          model.parts.length ? modelSourcePlacementReason(composedAttachmentSource(model), library) : 'empty'
                      )
                  );
    return [...mine, ...vanilla];
}

/** The source of one model id, as every workshop's add-model command takes it: a library model id, or work:<id> for one of the author's saved models
 *  (work loads that one). A missing model or one that cannot go into the game fails with the reason; nothing else is put in its place. */
export async function resolveModelSource(
    id: string,
    library: readonly ModelLibraryEntry[],
    work: (id: string) => Promise<ComposedModel | undefined>,
    searchHint: string,
    path = 'source'
): Promise<ModelAttachmentSource> {
    let source: ModelAttachmentSource | undefined;
    if (id.startsWith('work:')) {
        const model = await work(id.slice(5));
        source = model && composedAttachmentSource(model);
    } else source = library.find(entry => entry.id === id)?.source ?? undefined;
    if (!source) throw new CommandFailure('NOT_FOUND', 'No such model; ' + searchHint, path);
    const reason = source.kind === 'composed' && !source.snapshot.parts.length ? 'empty' : modelSourcePlacementReason(source, library);
    if (reason) throw new CommandFailure('INVALID', reason, path);
    return structuredClone(source);
}
export const groupLook: Record<string, {icon: LucideIcon; tone: Tone}> = {
    charactersEnemies: {icon: Skull, tone: 'enemy'},
    equipmentItems: {icon: Crosshair, tone: 'weapon'}
};
export const worksCategory = 'works';
// Only categories a part may be added from: technical assets are never offered (modelCategoryUse).
export const pickerGroups = categoryGroups
    .map(group => ({id: group.label.split('.').at(-1)!, label: group.label, ids: group.ids.filter(id => modelCategoryUse(id) === 'free')}))
    .filter(group => group.ids.length);
export const pickerGroupOf = new Map(pickerGroups.flatMap(group => group.ids.map(id => [id, group.id] as const)));
/** 选择器里一个模型落在哪一层：过大的类别按子类再分一层（与模型库页同一份定义）。 */
export const pickerTier = (entry: {category: string; name: string}): string => {
    const sub = modelSubcategory(entry.category, entry.name);
    return sub ? entry.category + '/' + sub : entry.category;
};
/** 一个大类下实际有模型的层，按子类展开。 */
export const pickerTiers = (ids: readonly string[], library: readonly {category: string; name: string}[]): {id: string; label: string}[] => {
    const present = new Set(library.map(pickerTier));
    return ids.flatMap(id => {
        const subs = modelSubcategories(id);
        return subs.length
            ? subs
                  .map(sub => ({id: id + '/' + sub, label: modelPartCategory(id) + ' · ' + t(subcategoryLabelKey(id, sub))}))
                  .filter(tier => present.has(tier.id))
            : present.has(id)
              ? [{id, label: modelPartCategory(id)}]
              : [];
    });
};

/** The author's own models on this device: the one list every picker reads, imported models included. */
export function useMyModels(open: boolean): StoredComposedModel[] {
    const [works, setWorks] = useState<StoredComposedModel[]>([]);
    useEffect(() => {
        if (!open) return;
        let alive = true;
        void listComposedModels().then(
            local => {
                if (!alive) return;
                setWorks(local.models);
                if (local.unreadable.length) notify(t('modelWorkshop.unreadable', {count: local.unreadable.length}), {id: 'model-works-unreadable'});
            },
            () => {
                if (alive) notify(t('modelWorkshop.worksUnavailable'), {id: 'model-works-unavailable'});
            }
        );
        return () => {
            alive = false;
        };
    }, [open]);
    return works;
}

/** What an empty 我的模型 page offers: the way to the one place a model is imported. */
const importModelLink = (
    <Button variant="outline" nativeButton={false} role="link" render={<Link to="/model-workshop" />} data-picker-import-model="">
        {t('modelWorkshop.importModel')}
    </Button>
);

/** The picker's categories: the vanilla groups that have models, then the author's own models. Every model picker builds them here. */
export function pickerCategories(library: readonly {category: string; name: string}[], emptyMine: ReactNode = importModelLink): PickerCategory[] {
    const rows = pickerGroups
        .map(group => ({
            id: group.id,
            label: t(group.label),
            icon: groupLook[group.id]?.icon ?? Boxes,
            tone: groupLook[group.id]?.tone ?? ('neutral' as Tone),
            tiers: pickerTiers(group.ids, library)
        }))
        .filter(group => group.tiers.length);
    return [...rows, {id: worksCategory, label: t('modelWorkshop.myModels'), icon: Boxes, tone: 'model' as Tone, empty: emptyMine}];
}

/** A library part as a picker card: identity, group, name and thumbnail; each host adds its own badges and reasons. */
export const modelPartItem = (entry: ModelLibraryEntry, group: string, name: string): PickerItem => ({
    id: 'part:' + entry.id,
    category: group,
    tier: pickerTier(entry),
    name,
    detail: modelPartCategory(entry.category),
    thumbnail: '/' + entry.preview.thumbnail,
    keywords: entry.name + ' ' + entry.id
});

/** The rail every model picker shows: the kinds shared with 添加到房间 (add-taxonomy.ts), the library's character and equipment
 *  groups, the author's own models and the community page. Kinds and groups with no card are left out. */
export function modelPickerRail(items: readonly PickerItem[], groups: readonly PickerCategory[], community: PickerCategory): PickerCategory[] {
    return [...addCategories(items, groups), groups.find(group => group.id === worksCategory)!, community];
}

/** Every model a host can add, as picker categories and cards: the vanilla model library in the shared kinds (character and
 *  equipment models keep the library's own groups) and the local model workshop works. Map, room, enemy and equipment hosts all
 *  read this one list and receive the same `ModelAttachmentSource` (M15). Cards that cannot go into the game are greyed with the reason. */
export function useModelSources(open: boolean, gameOnly = false, importedAllowed = true) {
    const language = useLanguage();
    const naming = useModelPartNames(open);
    const [library, setLibrary] = useState<readonly ModelLibraryEntry[]>([]),
        works = useMyModels(open);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    useEffect(() => {
        if (!open) return;
        const controller = new AbortController();
        setStatus('loading');
        void loadModelPartsLibrary(controller.signal).then(
            parts => {
                if (controller.signal.aborted) return;
                setLibrary(parts);
                setStatus('ready');
            },
            () => {
                if (!controller.signal.aborted) setStatus('error');
            }
        );
        return () => controller.abort();
    }, [open]);

    const categories = useMemo(() => pickerCategories(library), [library, language]);
    const entries = useMemo(() => new Map(library.map(entry => [entry.id, entry])), [library]);
    const items = useMemo<PickerItem[]>(() => {
        const parts = library
            .filter(entry => pickerGroupOf.has(entry.category) && (!gameOnly || entry.availability === 'game-ready'))
            .map(entry => {
                const item: PickerItem = {
                    ...modelPartItem(entry, pickerGroupOf.get(entry.category)!, naming.name(entry)),
                    // Only what sets a card apart: one that cannot go into the game yet, and one with no collision.
                    badges: [
                        ...(entry.availability === 'game-ready'
                            ? []
                            : [
                                  {
                                      label: t(
                                          entry.availability === 'preview-only' ? 'workshop.modelAttachment.pending' : 'workshop.modelAttachment.unavailable'
                                      ),
                                      tone: 'warn' as Tone
                                  }
                              ]),
                        ...(modelPartCapability(entry.category, entry.name) === 'decoration'
                            ? [{label: t('modelWorkshop.decorationOnly'), hint: t('modelWorkshop.decorationOnlyHint'), tone: 'neutral' as Tone}]
                            : [])
                    ],
                    facts: entry.availability === 'game-ready' ? undefined : [{label: t('modelWorkshop.gameState'), value: modelEntryPlacementReason(entry)!}],
                    disabledReason: modelEntryPlacementReason(entry)
                };
                return placeModelItem(item, entry);
            });
        const mine = works
            .filter(() => !gameOnly)
            .map(row => ({
                id: 'work:' + referenceKey(row.model.reference),
                category: worksCategory,
                name: row.model.name,
                detail: t('workshop.modelAttachment.localSaved'),
                disabledReason: modelSourcePlacementReason(composedAttachmentSource(row.model), library, importedAllowed)
            }));
        return [...parts, ...mine];
    }, [library, works, gameOnly, importedAllowed, naming.name, language]);
    /** The source behind a card from `items`, or null (with the reason shown) when it cannot be added. */
    const sourceOf = (item: PickerItem): ModelAttachmentSource | null => {
        const source = item.id.startsWith('work:')
            ? (() => {
                  const row = works.find(candidate => 'work:' + referenceKey(candidate.model.reference) === item.id);
                  return row && composedAttachmentSource(row.model);
              })()
            : item.id.startsWith('part:')
              ? entries.get(item.id.slice('part:'.length))?.source
              : undefined;
        if (!source) return null;
        const reason = modelSourcePlacementReason(source, library, importedAllowed);
        if (reason) {
            notify(reason, {id: 'model-placement'});
            return null;
        }
        return structuredClone(source);
    };
    const loading = status === 'loading' || naming.status === 'loading';
    const error = status === 'error' ? t('modelWorkshop.libraryUnavailable') : naming.status === 'error' ? t('modelWorkshop.namesUnavailable') : undefined;
    return {categories, items, sourceOf, loading, error};
}

/** Shared single-choice model picker for host editors (the shared AddPicker) over `useModelSources`. A switch narrows the
 *  grid to what can go into the game. */
export function ModelSourcePicker({
    open,
    onOpenChange,
    onChoose,
    title,
    importedAllowed = true
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onChoose: (source: ModelAttachmentSource) => void;
    title: string;
    importedAllowed?: boolean;
}) {
    const [gameOnly, setGameOnly] = useState(false);
    const sources = useModelSources(open, gameOnly, importedAllowed);
    const items = useMemo(() => searchableItems(sources.items), [sources.items]);
    const choose = (item: PickerItem | null) => {
        const source = item && sources.sourceOf(item);
        if (source) onChoose(source);
    };
    return (
        <AddPicker
            mode="choose"
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            items={items}
            categories={modelPickerRail(
                items,
                sources.categories,
                communityModelPage(
                    model => {
                        onChoose(composedAttachmentSource(model));
                        onOpenChange(false);
                    },
                    importedAllowed ? undefined : t('workshop.modelAttachment.importedDecorOnly')
                )
            )}
            value={null}
            onChoose={choose}
            memoryKey="model-source"
            initialCategory={pickerAll}
            loading={sources.loading}
            error={sources.error}
            searchPlaceholder={t('roomEditorPage.componentPicker.search')}
            filters={
                <label className="flex shrink-0 items-center gap-2 text-ui-sm text-fg-2">
                    <Switch size="sm" checked={gameOnly} onCheckedChange={setGameOnly} />
                    {t('workshop.modelAttachment.filter.game-ready')}
                </label>
            }
        />
    );
}
