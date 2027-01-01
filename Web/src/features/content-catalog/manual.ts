import {manualExamples} from '../../forge/assistant/manual/examples.ts';
import {loadManualFacts, manualTopics} from '../../forge/assistant/manual/topics.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {logicHomeDataResources} from '../../forge/lib/data-resource-paths.ts';
import type {ManualReader} from '../../shared/editor/assistant/assistant-host.ts';
import {getLanguage, readyLanguage, t} from '../../shared/i18n/i18n.ts';
import {allNamespacesForPage} from '../../shared/i18n/namespace-routes.ts';
import {behaviorTutorials, editorTutorials} from '../logic/tutorials/tutorial-catalog.ts';
import {loadTutorialTexts, tutorialText} from '../logic/tutorials/tutorial-texts.ts';
import {loadNativeGameData} from '../map/state/native-game-load.ts';

// What site_manual reads: the mechanics manual and the worked examples (`forge/assistant/manual`), and the behavior workshop's own lessons as the
// player reads them there. The numbers of a topic are counted from the vanilla data when it is read.

const heads = (rows: readonly {id: string; title: string; summary: string}[]) => rows.map(({id, title, summary}) => ({id, title, summary}));

async function lessons() {
    const language = getLanguage();
    await Promise.all([loadTutorialTexts(), preloadDataResources(logicHomeDataResources), readyLanguage(language, allNamespacesForPage('/logic'))]);
    const text = (value: Parameters<typeof tutorialText>[0]) => tutorialText(value, language);
    return [
        ...editorTutorials.map(lesson => ({
            id: lesson.id as string,
            title: t(lesson.title),
            summary: t(lesson.summary),
            steps: 'steps' in lesson ? lesson.steps.map(step => ({title: t(step.title), body: t(step.body)})) : []
        })),
        ...behaviorTutorials().map(lesson => ({
            id: lesson.id,
            title: text(lesson.title),
            summary: text(lesson.summary),
            ...(lesson.requirements ? {requirements: text(lesson.requirements)} : {}),
            steps: lesson.steps.map(step => ({title: text(step.title), body: text(step.body)})),
            ...(lesson.gameCheck ? {gameCheck: text(lesson.gameCheck)} : {}),
            // site_create opens the lesson's finished example; the official ones are the behavior templates of the same id.
            example: lesson.category === 'official' ? lesson.example.id : 'tutorial:' + lesson.id
        }))
    ];
}

export const readManual: ManualReader = async ({topic, example, lesson}, signal) => {
    if (topic !== undefined) {
        const found = manualTopics.find(row => row.id === topic);
        if (!found) return null;
        const [{data}] = await Promise.all([loadNativeGameData(signal), loadManualFacts(signal)]);
        return {id: found.id, title: found.title, text: found.text(data)};
    }
    if (example !== undefined) return manualExamples.find(row => row.id === example) ?? null;
    const all = await lessons();
    if (lesson !== undefined) return all.find(row => row.id === lesson) ?? null;
    return {topics: heads(manualTopics), examples: heads(manualExamples), lessons: heads(all)};
};
