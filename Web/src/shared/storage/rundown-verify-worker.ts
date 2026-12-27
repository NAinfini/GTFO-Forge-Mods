import '../../forge/lib/zod-jitless.ts';
import {saveRefusal} from '../../forge/map/map-issues.ts';
import {answerWorkerCalls} from '../../forge/lib/worker-call.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {mapEditorDataResources} from '../../forge/lib/data-resource-paths.ts';
import {readyLanguage, setLanguage} from '../i18n/i18n.ts';
import {allNamespacesForPage} from '../i18n/namespace-routes.ts';

// 存盘前的读回核对（document-store 的 verifyStored）在这里做：按要写的那份字节重新解析、核行为引用，与下一次打开读到的完全一致。
// 整份 Rundown 的解析与校验要几秒，放在页面线程会让保存那一刻卡住编辑；这里只回答过或不过，原因原样带回。
answerWorkerCalls<{json: string; language: string}, null>(async ({json, language}) => {
    await Promise.all([preloadDataResources(mapEditorDataResources), readyLanguage(language, allNamespacesForPage('/map')).then(() => setLanguage(language))]);
    const [{parseRundown}, {verifyMapBehaviors}, {prepareCoordinateMigration}] = await Promise.all([
        import('../../forge/map/map-rundown.ts'),
        import('../../forge/map/map-behaviors.ts'),
        import('../../forge/map/map-coordinate-migration.ts')
    ]);
    await prepareCoordinateMigration(json);
    try {
        await verifyMapBehaviors(parseRundown(json));
    } catch (error) {
        throw saveRefusal(error);
    }
    return null;
});
