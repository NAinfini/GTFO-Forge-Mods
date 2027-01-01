import {setAssistantCatalogs, setAssistantContentCatalog, setAssistantManual} from '../shared/editor/assistant/assistant-host.ts';
import {getLanguage, readyLanguage} from '../shared/i18n/i18n.ts';
import {allNamespacesForPage} from '../shared/i18n/namespace-routes.ts';

/** What page commands read without moving the page: each workshop's library, loaded only when asked, together with the copy
 *  of that workshop's page (a command may ask from any page). */
const withCopy = async <T>(page: string, catalog: Promise<T>): Promise<T> =>
    (await Promise.all([catalog, readyLanguage(getLanguage(), allNamespacesForPage(page))]))[0];
setAssistantCatalogs({
    map: () =>
        withCopy(
            '/map',
            import('../features/map/assistant/map-assistant-catalog.ts').then(module => module.catalog)
        ),
    room: () =>
        withCopy(
            '/room-editor',
            import('../features/room-editor/room-assistant-catalog.ts').then(module => module.catalog)
        ),
    enemy: () =>
        withCopy(
            '/enemy-editor',
            import('../features/enemy-editor/enemy-assistant-catalog.ts').then(module => module.catalog)
        ),
    equipment: () =>
        withCopy(
            '/workshop',
            import('../features/workshop/equipment-assistant-catalog.ts').then(module => module.catalog)
        ),
    behavior: () =>
        withCopy(
            '/logic',
            import('../features/logic/logic-assistant-catalog.ts').then(module => module.catalog)
        ),
    model: () =>
        withCopy(
            '/model-workshop',
            import('../features/model-workshop/model-assistant-catalog.ts').then(module => module.catalog)
        )
});
setAssistantContentCatalog(() => import('../features/content-catalog/content-catalog.ts').then(module => module.contentCatalog));
setAssistantManual(() => import('../features/content-catalog/manual.ts').then(module => module.readManual));
