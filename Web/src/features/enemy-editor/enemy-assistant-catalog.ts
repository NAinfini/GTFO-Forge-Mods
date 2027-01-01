import {t} from '../../shared/i18n/i18n.ts';
import type {AssistantCatalog} from '../../shared/editor/assistant/assistant-host.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {enemyHomeDataResources} from '../../forge/lib/data-resource-paths.ts';
import {editedCount, prototypeChoices} from '../../forge/enemy/enemy-editor-model.ts';
import {prototypeName} from './enemy-choice-labels.ts';
import {EnemyWorkspace, enemySourcesQuery, type EnemySources} from './enemy-workspace.ts';

let sources: Promise<EnemySources> | null = null;
const loadSources = () =>
    (sources ??= preloadDataResources(enemyHomeDataResources)
        .then(() => enemySourcesQuery.queryFn({signal: new AbortController().signal}))
        .catch((error: unknown) => {
            sources = null;
            throw error;
        }));
export const catalog: AssistantCatalog = {
    works: async () => {
        const workspace = await EnemyWorkspace.open(await loadSources());
        try {
            return [
                ...workspace.rows.map(row => ({id: row.key, name: row.draft.name, detail: t('enemy.projectChangeCount', {count: editedCount(row.draft)})})),
                ...workspace.problems.map(problem => ({id: problem.key, name: problem.name, unreadable: problem.detail}))
            ];
        } finally {
            workspace.close();
        }
    },
    starts: async () =>
        prototypeChoices((await loadSources()).profile).map(choice => ({
            id: choice.id,
            name: prototypeName(choice),
            detail: `${t('enemy.health')} ${choice.healthMax ?? '—'}`
        }))
};
