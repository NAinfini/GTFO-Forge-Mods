import {lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useRouterState} from '@tanstack/react-router';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {RefreshCw} from 'lucide-react';
import {PageLoading} from '../../shared/ui/loading-state.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import type {GuideModule} from '../../forge/level-guide/guide-source.ts';
import {guideIndexQuery, guideMechanicsQuery} from '../../shared/level-guide/guide-data.ts';
import {GuideHome} from './guide-home.tsx';
import {useGuideAssistant} from '../level-guide-map/guide-assistant.ts';
import {GuideRail, isReference} from './guide-rail.tsx';
import {isCombatPageReference} from './guide-combat-tabs.ts';
import './guide-page.css';
const LevelGuideView = lazy(() => import('./guide-level.tsx').then(module => ({default: module.LevelGuideView})));
const ModuleView = lazy(() => import('./guide-module.tsx').then(module => ({default: module.ModuleView})));
const GuideReferenceView = lazy(() => import('./guide-reference.tsx').then(module => ({default: module.GuideReferenceView})));
const GuideCombatPage = lazy(() => import('./guide-combat.tsx').then(module => ({default: module.GuideCombatPage})));

// /level-guides：同一路由承载首页、关卡（?level=R1A1）、机制（?module=alarms）与查阅篇章
// （?reference=achievements|logs|combat-guns|combat-melee|combat-tools|combat-enemies|combat-loadouts）。
// 左栏见 guide-rail.tsx。

export default function LevelGuidePage() {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const search = useRouterState({select: state => state.location.search as Record<string, unknown>});
    const hash = useRouterState({select: state => state.location.hash});
    const level = typeof search.level === 'string' ? search.level.toUpperCase() : null;
    useGuideAssistant(level);
    const requestedModule = typeof search.module === 'string' ? search.module : null;
    const index = useQuery(guideIndexQuery);
    const module = index.data?.modules.some(entry => entry.id === requestedModule) ? (requestedModule as GuideModule) : null;
    const reference = !level && !module && isReference(search.reference) ? search.reference : null;
    const mechanics = useQuery({...guideMechanicsQuery, enabled: Boolean(requestedModule)});
    const pane = useRef<HTMLDivElement>(null);
    // 全攻略唯一的搜索框在左栏；首页用同一个搜索词过滤关卡网格。
    const [query, setQuery] = useState('');
    const summary = level ? (index.data?.rundowns.flatMap(rundown => rundown.levels).find(entry => entry.code === level) ?? null) : null;

    // 换关卡、模块或分页时回到顶部；带条目锚点时，条目渲染出来后滚到那一条。
    useEffect(() => {
        if (!hash) pane.current?.scrollTo({top: 0});
    }, [level, module, reference, hash]);
    useEffect(() => {
        if (!hash || !mechanics.data) return;
        const target = document.getElementById(hash);
        if (target) {
            target.scrollIntoView({block: 'start'});
            target.focus({preventScroll: true});
        }
    }, [hash, mechanics.data, module]);

    // 读取失败就地说明并给「重试」，不整页报错。
    const failure = (run: () => void) => (
        <StatusPage
            size="area"
            kind="failed"
            title={t('levelGuide.loadFailed')}
            actions={
                <Button onClick={run}>
                    <RefreshCw />
                    {t('levelGuide.levelGuideMap.retry')}
                </Button>
            }
        />
    );
    const loading = <PageLoading label={t('levelGuide.loading')} className="my-9 flex-none" />;
    let body: React.ReactNode;
    if (index.isError) body = failure(() => void index.refetch());
    else if (!index.data) body = loading;
    else if (level && !summary)
        body = (
            <div className="mx-auto max-w-[96ch] py-9">
                <p role="alert">{t('levelGuide.levelUnknown')}</p>
            </div>
        );
    else if (summary)
        body = (
            <Suspense fallback={loading}>
                <LevelGuideView key={summary.code} summary={summary} />
            </Suspense>
        );
    else if (reference)
        body = isCombatPageReference(reference) ? (
            <Suspense fallback={loading}>
                <GuideCombatPage key={reference} reference={reference} />
            </Suspense>
        ) : (
            <Suspense fallback={loading}>
                <GuideReferenceView key={reference} reference={reference} />
            </Suspense>
        );
    else if (module)
        body = mechanics.isError ? (
            failure(() => void mechanics.refetch())
        ) : mechanics.data ? (
            <Suspense fallback={loading}>
                <ModuleView module={module} entries={mechanics.data.entries} />
            </Suspense>
        ) : (
            loading
        );
    else body = <GuideHome index={index.data} query={query} onQuery={setQuery} />;

    return (
        <main
            data-level-guide-page=""
            className="mx-auto flex h-full min-h-0 w-full max-w-[1680px] gap-[clamp(20px,2.5vw,36px)] px-[clamp(20px,2.5vw,36px)] max-[1050px]:flex-col max-[1050px]:gap-0 max-[1050px]:px-4"
        >
            <GuideRail index={index.data} level={level} module={module} reference={reference} query={query} onQuery={setQuery} />
            <ScrollArea viewportRef={pane} className="min-h-0 min-w-0 flex-1" viewportClassName="[scrollbar-gutter:stable]">
                {body}
            </ScrollArea>
        </main>
    );
}
