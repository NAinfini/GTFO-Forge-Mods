import {loadEnemySources, validateAuthoringProject} from '../../forge/authoring-projects.ts';
import {draftModelFile, enemyGoneParts, prototypeById} from '../../forge/enemy/enemy-editor-model.ts';
import {draftInvisible} from '../../forge/enemy/enemy-authoring-fields.ts';
import {mountEnemyPreview} from './enemy-editor-preview.ts';
import {enemyPreviewSources} from './enemy-appearance-sources.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {mountAuthoringPreview} from '../../shared/ui/authoring-preview.ts';
import type {LibraryProject} from '../../shared/storage/project-library.ts';

/** 敌人条目的只读预览：与编辑器同一份外观换算（部位来源、换皮与摆放）。 */
export function mountEnemyProjectPreview(host: HTMLElement, item: LibraryProject) {
    return mountAuthoringPreview(host, async (host, signal, own) => {
        const sources = await loadEnemySources(signal),
            project = await validateAuthoringProject('enemy', item.project, {enemySources: async () => sources});
        const prototype = prototypeById(sources.profile, project.prototypeId),
            base = sources.visuals.entries.find(row => row.actorId === prototype?.rig.actorId);
        const rows =
            prototype && base
                ? enemyPreviewSources(
                      project.appearance,
                      draftModelFile(project, prototype),
                      base,
                      sources.visuals,
                      draftInvisible(project),
                      null,
                      enemyGoneParts(project)
                  )
                : null;
        if (!rows) throw Error(t('enemy.previewUnavailable'));
        signal.throwIfAborted();
        host.replaceChildren();
        const stage = document.createElement('div');
        stage.className = 'e1-preview';
        host.append(stage);
        const view = mountEnemyPreview(stage, {onSelect: () => {}, onLoaded: () => {}});
        own(() => view.dispose());
        await view.show(rows, sources.visuals.catalog);
    });
}
