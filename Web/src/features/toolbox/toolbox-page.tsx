import {lazy, Suspense, useSyncExternalStore} from 'react';
import {useNavigate, useRouterState} from '@tanstack/react-router';
import {Calculator, Dices} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {Tabs, TabsList, TabsTrigger} from '../../shared/ui/tabs.tsx';
import {PageLoading} from '../../shared/ui/loading-state.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {toneInk} from '../../shared/visual/tone.ts';
import {useToolboxAssistant} from './toolbox-assistant.ts';
const DamageTool = lazy(() => import('./damage-tool.tsx').then(module => ({default: module.DamageTool})));
const RandomizerTool = lazy(() => import('./randomizer-tool.tsx').then(module => ({default: module.RandomizerTool})));

// /tools：工具箱。?tool=damage（默认）是伤害计算器，?tool=randomizer 是随机器（结果在 roll= 里）。

export const toolboxTools = [
    {id: 'damage', icon: Calculator, tone: 'weapon'},
    {id: 'randomizer', icon: Dices, tone: 'guide'}
] as const;
type ToolId = (typeof toolboxTools)[number]['id'];
const isTool = (value: unknown): value is ToolId => toolboxTools.some(tool => tool.id === value);

export default function ToolboxPage() {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const search = useRouterState({select: state => state.location.search as Record<string, unknown>});
    const navigate = useNavigate();
    const tool: ToolId = isTool(search.tool) ? search.tool : 'damage';
    useToolboxAssistant(tool);
    return (
        <ScrollArea className="h-full min-h-0" viewportClassName="[scrollbar-gutter:stable]">
            <main data-toolbox-page="" className="mx-auto w-full min-w-0 max-w-[76em] px-[clamp(16px,2.5vw,36px)] pt-5 pb-10">
                <Tabs
                    value={tool}
                    onValueChange={value => {
                        if (isTool(value) && value !== tool) void navigate({to: '/tools', search: {tool: value}});
                    }}
                    className="mb-5 gap-0"
                >
                    <TabsList aria-label={t('site.tools')}>
                        {toolboxTools.map(entry => {
                            const Icon = entry.icon;
                            return (
                                <TabsTrigger key={entry.id} value={entry.id} data-toolbox-tab={entry.id} className="gap-2">
                                    <Icon aria-hidden="true" className={toneInk[entry.tone]} />
                                    {t('toolbox.tool.' + entry.id)}
                                </TabsTrigger>
                            );
                        })}
                    </TabsList>
                </Tabs>
                <Suspense fallback={<PageLoading label={t('levelGuide.loading')} className="my-9 flex-none" />}>
                    {tool === 'damage' ? <DamageTool /> : <RandomizerTool />}
                </Suspense>
            </main>
        </ScrollArea>
    );
}
