import {lazy, Suspense, useSyncExternalStore} from 'react';
import {Link} from '@tanstack/react-router';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {ChevronRight, Download, Trash2} from 'lucide-react';
import {siteConfigQuery, useSession} from '../../shared/api/queries.ts';
import {formatBytes} from '../../shared/i18n/format.ts';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {getPreferences, onPreferencesChange} from '../../shared/lib/preferences.ts';
import {cn} from '../../shared/lib/utils.ts';
import {clearModelCache, modelCacheUsage} from '../../shared/storage/model-cache.ts';
import {Button} from '../../shared/ui/button.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {contentLooks, type Look} from '../../shared/visual/kinds.ts';
import {toneInk} from '../../shared/visual/tone.ts';
import {Interface, Preview} from './display-settings.tsx';
import {Group} from './settings-parts.tsx';
import {useSettingsAssistant} from './settings-assistant.ts';

// 网站的设置：左边是界面，右边是三维预览、下载和缓存，最下面是账号、休息室和版本。每一项改了立刻生效，没有保存按钮。
// 作品、备份和回收区只在地图工坊里有（workshop-settings.tsx）。

declare const __FORGE_VERSION__: string;
const tr = (key: string, params?: Record<string, unknown>) => t('settings.' + key, params);
const LoungePrefixSettings = lazy(() => import('./lounge-settings.tsx').then(module => ({default: module.LoungePrefixSettings})));

const cacheKey = ['settings', 'model-cache'];
function Downloads() {
    const client = useQueryClient();
    const config = useQuery(siteConfigQuery),
        limits = config.data?.downloadLimits,
        cache = useQuery({
            queryKey: cacheKey,
            queryFn: () => modelCacheUsage().catch(() => /* 浏览器不给读取：界面显示「不可用」 */ ({available: false, bytes: 0, count: 0})),
            staleTime: 0,
            networkMode: 'always'
        });
    const clear = useMutation({
        networkMode: 'always',
        mutationFn: clearModelCache,
        onSuccess: () => notify(tr('cleared'), {type: 'success'}),
        onError: () => notify(tr('failed')),
        onSettled: () => client.invalidateQueries({queryKey: cacheKey})
    });
    // 每日额度按 UTC 零点重置：写成读者自己的钟点。
    const reset = new Date(Date.UTC(2000, 0, 1)).toLocaleTimeString(languageTag(), {hour: '2-digit', minute: '2-digit'});
    return (
        <Group id="settings-downloads" icon={Download} title={tr('downloads')}>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2.5" id="download-allowance" role="status">
                <span className="flex items-center gap-1.5 text-ui text-fg-1">
                    {tr('allowance')}
                    <FieldHelp text={tr('allowanceHelp', {time: reset})} label={t('sharedUi.help.label')} />
                </span>
                <span className="font-mono text-ui text-fg-2 tabular-nums" data-state={limits ? 'ready' : config.isPending ? 'loading' : 'unavailable'}>
                    {limits
                        ? tr('allowanceValue', {minute: limits.perMinute, bytes: formatBytes(limits.bytesPerDay)})
                        : tr(config.isPending ? 'checking' : 'allowanceUnavailable')}
                </span>
            </div>
            <div className="flex min-h-14 items-center justify-between gap-4 py-2.5" data-store="model-cache">
                <span className="flex min-w-0 items-center gap-1.5 text-ui text-fg-1">
                    {tr('cache')}
                    <FieldHelp text={tr('cacheHelp')} label={t('sharedUi.help.label')} />
                </span>
                <span className="flex shrink-0 items-center gap-3">
                    <span className="font-mono text-ui text-fg-2 tabular-nums" data-field="usage">
                        {!cache.data ? tr('checking') : cache.data.available && cache.data.bytes !== null ? formatBytes(cache.data.bytes) : tr('unavailable')}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={clear.isPending || !cache.data?.available || !cache.data.count}
                        onClick={() => clear.mutate()}
                    >
                        <Trash2 />
                        {tr('clear')}
                    </Button>
                </span>
            </div>
        </Group>
    );
}

export function Place({look: {icon: Icon, tone}, title, detail, to}: {look: Look; title: string; detail: string; to: '/account' | '/lounge'}) {
    return (
        <Link
            to={to}
            className="group/place flex min-h-16 min-w-0 items-center gap-3 rounded-overlay border border-line bg-panel px-5 text-fg-1 no-underline outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-raised"
        >
            <Icon aria-hidden="true" className={cn('size-5 shrink-0', toneInk[tone])} />
            <span className="shrink-0 text-ui font-medium">{title}</span>
            <span className="ml-auto min-w-0 truncate text-ui-sm text-fg-3">{detail}</span>
            <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 text-fg-3 transition-[translate] duration-(--ui-dur-fast) group-hover/place:translate-x-0.5"
            />
        </Link>
    );
}

export function SiteSettings() {
    useLanguage();
    useSettingsAssistant();
    const preferences = useSyncExternalStore(onPreferencesChange, getPreferences);
    const session = useSession().data;
    return (
        <ScrollArea className="h-full" viewportClassName="[scrollbar-gutter:stable]">
            <main
                data-ready="true"
                className="mx-auto grid w-full max-w-[1120px] grid-cols-2 items-start gap-4 px-6 py-6 max-[1000px]:max-w-[640px] max-[1000px]:grid-cols-1 max-[760px]:px-4 max-[760px]:py-4"
            >
                <div className="grid min-w-0 gap-4">
                    <Interface preferences={preferences} />
                    <Downloads />
                </div>
                <div className="grid min-w-0 gap-4">
                    <Preview preferences={preferences} />
                    <Place look={contentLooks.account} title={t('site.account')} detail={session?.user.name ?? tr('signedOut')} to="/account" />
                    <Place look={contentLooks.lounge} title={t('site.lounge')} detail={tr('loungeIn')} to="/lounge" />
                </div>
                {session && ['owner', 'administrator'].includes(session.user.role) && (
                    <section className="col-span-full min-w-0 rounded-overlay border border-line bg-panel px-6 py-5 max-[600px]:px-4">
                        <Suspense fallback={null}>
                            <LoungePrefixSettings key={session.user.id} session={session} />
                        </Suspense>
                    </section>
                )}
                <p className="col-span-full m-0 text-center font-mono text-ui-sm text-fg-3" data-field="version">
                    GTFO Forge {__FORGE_VERSION__}
                </p>
            </main>
        </ScrollArea>
    );
}
