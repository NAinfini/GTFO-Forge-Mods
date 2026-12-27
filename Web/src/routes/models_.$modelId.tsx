import {createFileRoute} from '@tanstack/react-router';
import {detailLevels} from '../forge/review-catalog.ts';
import {ModelDetailPage} from '../features/review/model-detail-page.tsx';

type Tier = keyof typeof detailLevels;
// 模型详情：`/models/<模型标识>`，`?level=` 是正在看的那一档（没写就是「低」）。
export const Route = createFileRoute('/models_/$modelId')({
    validateSearch: (search: Record<string, unknown>): {level?: Tier} =>
        typeof search.level === 'string' && Object.hasOwn(detailLevels, search.level) ? {level: search.level as Tier} : {},
    component: function ModelDetailRoute() {
        const {modelId} = Route.useParams(),
            {level} = Route.useSearch();
        return <ModelDetailPage modelId={modelId} level={level} />;
    }
});
