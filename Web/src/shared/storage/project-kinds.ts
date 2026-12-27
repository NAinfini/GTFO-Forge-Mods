import {t} from '../i18n/i18n.ts';
import type {ProjectKind} from '../../forge/api-contract.ts';

// Project kinds, their editor pages and labels. Pages that only list projects (community, admin)
// read these without loading the project library's validators.
export const projectKinds = ['weapon', 'rundown', 'map', 'room', 'behavior', 'behavior-module', 'enemy', 'model'] as const;
export const isProjectKind = (kind: string): kind is ProjectKind => (projectKinds as readonly string[]).includes(kind);
export function projectEditorPath(kind: string) {
    const paths: Record<ProjectKind, string> = {
        weapon: '/workshop',
        rundown: '/map',
        map: '/map',
        room: '/room-editor',
        behavior: '/logic',
        'behavior-module': '/logic',
        enemy: '/enemy-editor',
        model: '/model-workshop'
    };
    if (!isProjectKind(kind)) throw Error(t('projects.invalid'));
    return paths[kind];
}
/** The kinds of work an editor page makes (`/map` makes Rundowns and levels), in `projectKinds` order. */
export const editorProjectKinds = (path: string): ProjectKind[] => projectKinds.filter(kind => projectEditorPath(kind) === path);
/** 作品种类的名字走词表（`common.kind.*`）；复合模块在社区里是自己的一类，标签走模块自己的文案。 */
export function projectKindLabel(kind: string) {
    return kind === 'behavior-module' ? t('behaviorModule.kindLabel') : t('common.kind.' + (kind === 'map' ? 'level' : kind));
}
