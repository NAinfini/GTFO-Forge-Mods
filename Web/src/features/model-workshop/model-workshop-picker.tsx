import * as React from 'react';
import {modelPartCapability} from '../../forge/model-part-capability.ts';
import type {ComposedModel} from '../../forge/composed-model.ts';
import {nestingRefusal} from './model-workshop-editing.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {AddPicker, pickerAll, type PickerItem} from '../../shared/ui/add-picker.tsx';
import {useWorkCaptureImages} from '../../shared/ui/work-capture-images.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {pickerGroupOf, modelPartItem, modelPickerRail, pickerCategories, useMyModels, worksCategory} from '../../shared/editor/model-source-picker.tsx';
import {communityModelPage} from '../../shared/editor/community-model-panel.tsx';
import {placeModelItem, searchableItems} from '../../shared/editor/add-taxonomy.ts';
import {modelWorkKind} from './model-workshop-works.ts';

// 添加零件（§4.8）：全站共用的添加选择器，分类与房间工坊「添加到房间」同一套（model-editor/add-taxonomy.ts），最后是自己的组合模型和社区。
// 零件库约两千多件，选择器自己做虚拟滚动；这里只把目录换成选择器要的数据。

/** What the part does in the game, in the reader's words. */
export function modelPartState(entry: Pick<ModelLibraryEntry, 'availability' | 'selectable'>): string {
    return entry.availability === 'game-ready'
        ? t('modelWorkshop.runtimeReady')
        : entry.selectable
          ? t('modelWorkshop.runtimePending')
          : t('modelWorkshop.sourceMissing');
}

export interface ModelPartPickerProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    library: readonly ModelLibraryEntry[];
    libraryStatus: 'loading' | 'ready' | 'error';
    /** The work being edited cannot be added to itself. */
    currentId: string;
    /** Adds a vanilla part; false when it could not be added. */
    onAddPart: (entry: ModelLibraryEntry) => boolean;
    /** Adds a saved work as one part; false when it could not be added. */
    onAddWork: (model: ComposedModel) => boolean;
}

export function ModelPartPicker({open, onOpenChange, library, libraryStatus, currentId, onAddPart, onAddWork}: ModelPartPickerProps) {
    const language = useLanguage();
    const naming = useModelPartNames(open);
    const pictures = useWorkCaptureImages(modelWorkKind);
    const stored = useMyModels(open),
        works = React.useMemo(() => stored.map(row => row.model), [stored]);

    const entries = React.useMemo(() => new Map(library.map(entry => [entry.id, entry])), [library]);
    const items = React.useMemo<PickerItem[]>(() => {
        const parts = library
            .filter(entry => pickerGroupOf.has(entry.category))
            .map(entry => {
                const item: PickerItem = {
                    ...modelPartItem(entry, pickerGroupOf.get(entry.category)!, naming.name(entry)),
                    facts: [{label: t('modelWorkshop.gameState'), value: modelPartState(entry)}],
                    badges:
                        modelPartCapability(entry.category, entry.name) === 'decoration'
                            ? [{label: t('modelWorkshop.decorationOnly'), hint: t('modelWorkshop.decorationOnlyHint'), tone: 'neutral' as const}]
                            : undefined,
                    disabledReason: entry.selectable
                        ? undefined
                        : t(entry.availability === 'unavailable' ? 'modelWorkshop.partNoPreview' : 'modelWorkshop.partNoGameSource')
                };
                return placeModelItem(item, entry);
            });
        const mine = works
            .filter(model => model.reference.id !== currentId)
            .map(model => ({
                id: 'work:' + model.reference.id,
                category: worksCategory,
                name: model.name,
                detail: t('modelWorkshop.partCount', {count: model.parts.length}),
                thumbnail: pictures.get(model.reference.id) ?? null,
                disabledReason: model.parts.length ? nestingRefusal(model, currentId) : t('modelWorkshop.emptyWork')
            }));
        return [...searchableItems(parts), ...mine];
    }, [library, works, currentId, pictures, naming.name, language]);
    // 分类与「添加到房间」同一套：各类，再加角色与敌人、装备与物品，最后是我的模型与社区。
    const categories = React.useMemo(
        () => modelPickerRail(items, pickerCategories(library), communityModelPage(onAddWork)),
        [items, library, language, onAddWork]
    );

    const add = (item: PickerItem): boolean => {
        if (item.id.startsWith('work:')) {
            const model = works.find(row => 'work:' + row.reference.id === item.id);
            return model ? onAddWork(model) : false;
        }
        const entry = entries.get(item.id.slice('part:'.length));
        return entry ? onAddPart(entry) : false;
    };
    return (
        <AddPicker
            open={open}
            onOpenChange={onOpenChange}
            title={t('modelWorkshop.addPartTitle')}
            categories={categories}
            items={items}
            memoryKey="model-parts"
            initialCategory={pickerAll}
            loading={libraryStatus === 'loading' || naming.status === 'loading'}
            error={
                libraryStatus === 'error' ? t('modelWorkshop.libraryUnavailable') : naming.status === 'error' ? t('modelWorkshop.namesUnavailable') : undefined
            }
            searchPlaceholder={t('roomEditorPage.componentPicker.search')}
            onAdd={add}
        />
    );
}
