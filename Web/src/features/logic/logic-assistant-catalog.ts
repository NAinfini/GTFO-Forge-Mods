import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {blankStart, type AssistantCatalog} from '../../shared/editor/assistant/assistant-host.ts';
import {errorMessage} from '../../forge/json.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {logicHomeDataResources} from '../../forge/lib/data-resource-paths.ts';
import {templateCopy} from '../../forge/template-library.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {openGraphDocumentStore, readLogicWorkHeads} from './logic-store.ts';
import {pickableTemplates} from './template-catalog.ts';

/** A starting point that is a tutorial's example (`tutorial:<id>`): the work opens with that tutorial beside it, as the guide's own button does. */
export const tutorialStart = 'tutorial:';

export const catalog: AssistantCatalog = {
    works: async () => {
        const store = await openGraphDocumentStore();
        try {
            return (await readLogicWorkHeads(store)).map(row => ({
                id: row.key,
                name: behaviorDisplayName(row),
                ...(row.readError === undefined ? {} : {unreadable: errorMessage(row.readError)})
            }));
        } finally {
            store.close();
        }
    },
    starts: async () => {
        await preloadDataResources(logicHomeDataResources);
        const language = getLanguage();
        const [{behaviorTutorials}, {loadTutorialTexts, tutorialText}] = await Promise.all([
            import('./tutorials/tutorial-catalog.ts'),
            import('./tutorials/tutorial-texts.ts')
        ]);
        await loadTutorialTexts();
        return [
            {id: blankStart, name: t('site.worksStart.blankTitle')},
            ...pickableTemplates().map(template => ({
                id: template.id,
                name: templateCopy(template.label, language),
                detail: templateCopy(template.description, language)
            })),
            // The official tutorials are the templates above; the basic and mechanism lessons bring examples of their own.
            ...behaviorTutorials()
                .filter(tutorial => tutorial.category !== 'official')
                .map(tutorial => ({
                    id: tutorialStart + tutorial.id,
                    name: tutorialText(tutorial.title, language),
                    detail: tutorialText(tutorial.summary, language)
                }))
        ];
    }
};
