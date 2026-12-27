import {isConsumableProject, type EquipmentProject, type WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import {isSentryTool} from '../../forge/map/map-sentry-equipment.ts';
import type {DocumentStore} from '../../shared/storage/document-store.ts';
import {flushAndAssertDocumentSaved} from '../../shared/storage/document-store.ts';
import type {EditorDocumentSource} from '../../shared/editor/document.ts';
import {UseInLevelButton, useLevelText, type LevelPurposeOption} from '../../shared/editor/use-in-level.tsx';
import {savedLevelWork} from '../../shared/editor/use-in-level-intent.ts';

export function GearUseInLevelButton<D extends EquipmentProject>({
    catalog,
    document,
    source,
    store,
    documentKey
}: {
    catalog: WorkshopCatalog;
    document: D;
    source: EditorDocumentSource<D>;
    store: DocumentStore<EquipmentProject>;
    documentKey: string;
}) {
    const consumable = isConsumableProject(document);
    const purposes: LevelPurposeOption[] = [
        {value: 'equipment', reason: consumable ? useLevelText('notEquipment') : undefined},
        {value: 'consumable', reason: document.equipmentType === 'consumable' ? undefined : useLevelText('notConsumable')},
        {value: 'sentry', reason: isSentryTool(document, catalog) ? undefined : useLevelText('notSentry')}
    ];
    return (
        <UseInLevelButton
            purposes={purposes}
            prepare={async () => {
                await source.save();
                await flushAndAssertDocumentSaved(store, documentKey);
                const saved = await store.get(documentKey);
                if (!saved) throw Error(useLevelText('missing'));
                return savedLevelWork('gear', documentKey, saved.name, saved);
            }}
        />
    );
}
