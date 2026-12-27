import {t} from '../../shared/i18n/i18n.ts';
import {blankStart, type AssistantCatalog} from '../../shared/editor/assistant/assistant-host.ts';
import {listComposedModels} from '../../shared/storage/composed-models.ts';

export const catalog: AssistantCatalog = {
    works: async () =>
        (await listComposedModels()).models.map(({model}) => ({
            id: model.reference.id,
            name: model.name,
            detail: t('modelWorkshop.cardMeta', {count: model.parts.length})
        })),
    starts: async () => [{id: blankStart, name: t('site.worksStart.blankTitle')}]
};
