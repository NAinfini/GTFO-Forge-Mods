/**
 * /model-workshop：模型工坊。没有 ?model= 时是工坊首页（我的模型、回收区）；有就进编辑器。
 * ?share= 是社区模型：存成这台设备上的副本后打开。?part= 来自原版模型库的“用于作品”：用这个零件新建一件模型。
 * ?return= 是从别的页面（地图）跳来时回去的站内地址：编辑器的返回按钮就回那里。
 */
import * as React from 'react';
import {useRouter, useSearch} from '@tanstack/react-router';
import {readComposedModel} from '../../forge/composed-model.ts';
import {pickableModelEntries} from '../../forge/model-parts-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {saveComposedModel} from '../../shared/storage/composed-models.ts';
import {PageLoading} from '../../shared/ui/loading-state.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {ModelEditor} from './model-editor.tsx';
import {ModelHome} from './model-home.tsx';
import {useModelLibrary} from './model-workshop-library.ts';
import {copyModelWorkshopAsLocal} from './model-workshop-import.ts';
import {createModelWork} from './model-workshop-works.ts';

const report = () => notify(t('modelWorkshop.saveInvalid'), {id: 'model-workshop-start'});

export function ModelWorkshopPage() {
    const router = useRouter();
    const language = useLanguage();
    const {model, share, part, return: returnTo} = useSearch({strict: false}) as {model?: string; share?: string; part?: string; return?: string};
    const go = React.useCallback(
        (id: string | undefined, replace = false) =>
            void router.navigate({
                to: '/model-workshop',
                search: (previous: Record<string, unknown>) => ({...previous, model: id, share: undefined, part: undefined, return: undefined}),
                replace
            }),
        [router]
    );
    // 只认站内地址（以单个 / 开头），别的一律回「我的模型」。
    const inSite = typeof returnTo === 'string' && /^\/(?!\/)/.test(returnTo) ? returnTo : null;
    const back = React.useMemo(
        () =>
            inSite
                ? {label: inSite.startsWith('/map') ? t('modelWorkshop.backToMap') : t('modelWorkshop.back'), run: () => void router.navigate({href: inSite})}
                : {label: t('modelWorkshop.backToWorks'), run: () => go(undefined)},
        [inSite, router, go, language]
    );

    // 社区模型：存成本机副本（记下来源）再打开；不成就回到首页并说原因。
    React.useEffect(() => {
        if (!share) return;
        const controller = new AbortController();
        let fetched = false;
        void (async () => {
            const {communityPublication} = await import('../../shared/storage/project-library.ts');
            const {item} = await communityPublication(share, 'model', controller.signal);
            fetched = true;
            const original = readComposedModel(item.project),
                copy = copyModelWorkshopAsLocal(original);
            if (item.origin) copy.origin = structuredClone(item.origin);
            if (controller.signal.aborted) return;
            const saved = await saveComposedModel(copy);
            if (!controller.signal.aborted) go(saved.reference.id, true);
        })().catch(error => {
            if (!controller.signal.aborted) {
                // Fetching failed: the community is unreachable. Reading or saving failed: the model or this device is the problem.
                if (fetched) console.error('Community model copy failed:', error);
                notify(t(fetched ? 'modelWorkshop.saveInvalid' : 'modelWorkshop.communityUnavailable'), {id: 'model-workshop-start'});
                go(undefined, true);
            }
        });
        return () => controller.abort();
    }, [share, go]);

    return (
        <div
            data-page-body="model-workshop"
            data-model-workshop=""
            lang={language}
            className="model-workshop flex h-full min-h-0 w-full flex-col bg-page text-fg-1"
        >
            {share ? (
                <PageLoading editor label={t('modelWorkshop.loadingCommunity')} />
            ) : model ? (
                <ModelEditor key={model} id={model} back={back} />
            ) : part ? (
                <StartFromPart partId={part} onDone={go} />
            ) : (
                <ModelHome onOpen={id => go(id)} onShare={id => void router.navigate({to: '/model-workshop', search: {share: id}})} />
            )}
        </div>
    );
}

/** 从模型库带来一个原版零件：能加入就用它新建一件模型并打开；否则回首页并说明原因。 */
function StartFromPart({partId, onDone}: {partId: string; onDone: (id: string | undefined, replace?: boolean) => void}) {
    const {library, status} = useModelLibrary();
    const naming = useModelPartNames();
    const done = React.useRef(false);
    React.useEffect(() => {
        if (done.current || status === 'loading' || naming.status === 'loading') return;
        done.current = true;
        if (status === 'error') {
            notify(t('modelWorkshop.libraryUnavailable'), {id: 'model-workshop-start'});
            onDone(undefined, true);
            return;
        }
        const entry = library.find(row => row.id === partId);
        if (!entry) {
            notify(t('modelWorkshop.partMissing'), {id: 'model-workshop-start'});
            onDone(undefined, true);
            return;
        }
        if (!pickableModelEntries([entry]).length) {
            notify(t('modelWorkshop.partNotUsable', {name: naming.name(entry)}), {id: 'model-workshop-start'});
            onDone(undefined, true);
            return;
        }
        if (!entry.selectable || !entry.source) {
            notify(t('modelWorkshop.partUnavailable', {name: naming.name(entry)}), {id: 'model-workshop-start'});
            onDone(undefined, true);
            return;
        }
        void createModelWork(t('modelWorkshop.untitled'), entry).then(
            created => onDone(created.reference.id, true),
            () => {
                report();
                onDone(undefined, true);
            }
        );
    }, [status, naming.status, library, partId, naming, onDone]);
    return <PageLoading editor label={t('modelWorkshop.loadingWork')} />;
}
