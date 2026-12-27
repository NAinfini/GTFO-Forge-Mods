import {t} from '../../../shared/i18n/i18n.ts';
import {blankStart, type AssistantCatalog} from '../../../shared/editor/assistant/assistant-host.ts';
import {openLibraryDocuments} from '../../../shared/storage/document-library.ts';
import {corruptLocalRundown} from '../../../forge/map/map-document.ts';

/** A level's work id: its Rundown's storage key and the level id. The level editor's work id, and what a Rundown's page lists. */
export const levelWorkId = (rundownKey: string, levelId: string) => rundownKey + '/' + levelId;
/** The level id inside a level work id of that Rundown, or null. */
export const levelOfWork = (rundownKey: string, id: string) => (id.startsWith(rundownKey + '/') ? id.slice(rundownKey.length + 1) : null);

/** The Rundowns of this device. The levels of a Rundown come from its own page, once it is open. */
export const catalog: AssistantCatalog = {
    works: async () => {
        const store = await openLibraryDocuments('rundown');
        try {
            return (await store.list()).filter(record => !corruptLocalRundown(record)).map(record => ({id: record.key, name: record.name}));
        } finally {
            store.close();
        }
    },
    starts: async () => [{id: blankStart, name: t('site.worksStart.blankTitle')}]
};
