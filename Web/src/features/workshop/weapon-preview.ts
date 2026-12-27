import {createPreviewLoop, bindPreviewPreferences} from '../../shared/render/preview-loop.ts';
import {ViewportCamera} from '../../shared/render/viewport-camera.ts';
import {modelLoader} from '../../shared/render/model-loader.ts';
import {makeView} from '../../shared/render/review-render.ts';
import {frame} from '../../shared/render/review-camera.ts';
import {assemble, disposeAssembly} from './workshop-model.ts';
import {equipmentProjectSchema, validateState} from '../../forge/equipment/workshop-data.ts';
import type {ModelLoader} from '../../shared/render/model-loader.ts';
import {loadEquipmentCatalog} from '../../shared/storage/document-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {watchWebGLContext} from '../../shared/render/webgl-error.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {mountViewportHelp} from '../../shared/ui/viewport-input/viewport-help.tsx';
import type {LibraryProject} from '../../shared/storage/project-library.ts';
import {Object3D} from 'three';
import {errorMessage} from '../../forge/json.ts';

function mountMeshPreview<T extends Object3D>(host: HTMLElement, load: (loader: ModelLoader, signal: AbortSignal) => Promise<T>, release: (value: T) => void) {
    const stage = document.createElement('div');
    stage.className = 'community-preview-stage relative overflow-hidden';
    const status = document.createElement('p');
    status.role = 'status';
    status.textContent = t('community.loading');
    host.append(stage, status);
    const view = makeView(640, 400),
        loader = modelLoader(view.renderer);
    stage.append(view.renderer.domElement);
    view.renderer.domElement.setAttribute('aria-label', t('community.previewView'));
    view.renderer.domElement.setAttribute('role', 'img');
    let root: T | undefined,
        closed = false,
        controls!: ViewportCamera;
    const frameRoot = () => {
        if (root) frame(view, root, controls, 0.5, 0.12);
    };
    controls = new ViewportCamera(view.camera, view.renderer.domElement, {mode: 'model', hasSelection: () => false, onFrame: frameRoot});
    const unmountHelp = mountViewportHelp(stage, 'model');
    const controller = new AbortController(),
        loop = createPreviewLoop(() => {
            const moving = controls.update();
            if (!closed) view.renderer.render(view.scene, view.camera);
            return moving;
        }),
        draw = loop.invalidate,
        unbind = bindPreviewPreferences(view, controls, draw);
    controls.addEventListener('change', draw);
    const resize = new ResizeObserver(() => {
        const {width, height} = stage.getBoundingClientRect();
        if (!width || !height) return;
        view.renderer.setSize(width, height, false);
        view.camera.aspect = width / height;
        view.camera.updateProjectionMatrix();
        frameRoot();
        draw();
    });
    resize.observe(stage);
    void load(loader, controller.signal)
        .then(value => {
            if (closed) {
                release(value);
                return;
            }
            root = value;
            view.scene.add(root);
            frameRoot();
            status.textContent = t('community.readOnly');
            draw();
        })
        .catch(error => {
            if (!closed) {
                status.textContent = '';
                notify(t('community.previewFailed') + ' ' + errorMessage(error), {id: 'community-preview-error'});
            }
        });
    const stopWatchingContext = watchWebGLContext(view.renderer, {
        restored: draw,
        lost: () => {
            if (!closed) status.textContent = t('webgl.unavailable');
        }
    });
    return () => {
        if (closed) return;
        closed = true;
        stopWatchingContext();
        controller.abort();
        loop.dispose();
        unbind();
        resize.disconnect();
        controls.dispose();
        unmountHelp();
        if (root) release(root);
        loader.ktx2Loader?.dispose();
        view.renderer.dispose();
        view.renderer.forceContextLoss();
        host.replaceChildren();
    };
}
/** 武器条目的只读预览：按站点装备目录复核后组装模型。 */
export function mountEquipmentPreview(host: HTMLElement, item: LibraryProject) {
    return mountMeshPreview(
        host,
        async (loader, signal) => {
            const catalog = await loadEquipmentCatalog(signal);
            signal.throwIfAborted();
            const state = equipmentProjectSchema.parse(item.project);
            const checked = validateState(catalog, state);
            if (!checked.valid) throw Error(checked.errors.join('; '));
            const result = await assemble(catalog, state, loader, signal);
            if (!result.ready) {
                disposeAssembly(result.group);
                throw Error(t('community.emptyPreview'));
            }
            return result.group;
        },
        disposeAssembly
    );
}
