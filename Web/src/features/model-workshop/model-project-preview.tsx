import {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {readComposedModel, type ComposedModel} from '../../forge/composed-model.ts';
import {loadModelPartsLibrary, type ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import type {ProjectPreview} from '../../shared/storage/project-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {StageLoading} from '../../shared/ui/loading-state.tsx';
import {dismiss, notify} from '../../shared/ui/toast.tsx';
import {ModelPreviewStage} from './model-workshop-stage.tsx';

function ModelProjectAppearance({model, library}: {model: ComposedModel; library: readonly ModelLibraryEntry[]}) {
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (error) notify(t('modelWorkshop.previewFailed', {reason: error}), {id: 'model-workshop-project-preview', type: 'warning'});
        else dismiss('model-workshop-project-preview');
    }, [error]);
    useEffect(() => () => dismiss('model-workshop-project-preview'), []);
    return (
        <section className="relative h-80 w-full bg-stage-3d" aria-label={t('modelWorkshop.preview')}>
            <ModelPreviewStage model={model} library={library} selected={null} onStatus={setError} />
        </section>
    );
}
function Preview({model}: {model: ComposedModel}) {
    const [library, setLibrary] = useState<readonly ModelLibraryEntry[]>([]),
        [error, setError] = useState<string | null>(null),
        [loading, setLoading] = useState(true);
    useEffect(() => {
        const controller = new AbortController();
        void loadModelPartsLibrary(controller.signal)
            .then(parts => {
                if (!controller.signal.aborted) setLibrary(parts);
            })
            .catch(() => {
                if (!controller.signal.aborted) setError(t('modelWorkshop.libraryUnavailable'));
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, []);
    useEffect(() => {
        if (error) notify(error, {id: 'model-workshop-community-preview'});
        else dismiss('model-workshop-community-preview');
    }, [error]);
    useEffect(() => () => dismiss('model-workshop-community-preview'), []);
    return (
        <div className="grid min-w-0 gap-3">
            {loading ? (
                <div className="h-80">
                    <StageLoading label={t('modelWorkshop.loadingParts')} />
                </div>
            ) : (
                <ModelProjectAppearance model={model} library={library} />
            )}
        </div>
    );
}
export const mountComposedModelPreview: ProjectPreview = (host, item) => {
    const model = readComposedModel(item.project),
        root = createRoot(host);
    root.render(<Preview model={model} />);
    return () => root.unmount();
};
