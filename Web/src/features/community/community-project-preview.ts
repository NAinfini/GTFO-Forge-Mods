import {type LibraryProject, type ProjectPreview} from '../../shared/storage/project-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {WebGLUnavailableError, showWebglNotice} from '../../shared/render/webgl-error.ts';
import {failureText} from '../../shared/api/community-resources.ts';

/** 每类条目的预览归它所属的功能；社区页在最上层，按类型按需加载。 */
const previews: Record<LibraryProject['kind'], () => Promise<ProjectPreview>> = {
    weapon: () => import('../workshop/weapon-preview.ts').then(module => module.mountEquipmentPreview),
    map: () => import('../map/map-project-preview.tsx').then(module => module.mountMapProjectPreview),
    rundown: () => import('../map/map-project-preview.tsx').then(module => module.mountMapProjectPreview),
    behavior: () => import('../logic/behavior-preview.tsx').then(module => module.mountBehaviorPreview),
    'behavior-module': () => import('../logic/behavior-preview.tsx').then(module => module.mountBehaviorPreview),
    room: () => import('../room-editor/room-project-preview.ts').then(module => module.mountRoomProjectPreview),
    enemy: () => import('../enemy-editor/enemy-project-preview.ts').then(module => module.mountEnemyProjectPreview),
    model: () => import('../model-workshop/model-project-preview.tsx').then(module => module.mountComposedModelPreview)
};
/** Mounts the read-only preview of one project into `host`; the returned function removes it. */
export function mountProjectPreview(host: HTMLElement, item: LibraryProject) {
    if (item.error) {
        host.replaceChildren();
        notify(item.error, {type: 'warning', id: 'community-recovery-warning'});
        return () => host.replaceChildren();
    }
    let closed = false,
        dispose = () => {};
    host.textContent = t('community.loading');
    void previews[item.kind]()
        .then(mount => {
            if (!closed) {
                host.replaceChildren();
                dispose = mount(host, item);
            }
        })
        .catch(error => {
            if (closed) return;
            host.replaceChildren();
            if (error instanceof WebGLUnavailableError) showWebglNotice(host, error.message);
            notify(failureText(error), {id: 'community-project-preview-error'});
        });
    return () => {
        closed = true;
        dispose();
        host.replaceChildren();
    };
}
