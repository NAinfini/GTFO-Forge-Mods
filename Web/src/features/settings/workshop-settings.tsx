import {Component, lazy, Suspense, useEffect, useState, useSyncExternalStore, type ReactNode} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {useLocation} from '@tanstack/react-router';
import {Bot, Box, Cable, Gamepad2, HardDrive, HardDriveDownload, Info, Monitor, type LucideIcon} from 'lucide-react';
import {useSession} from '../../shared/api/queries.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {coreDataResources} from '../../forge/lib/data-resource-paths.ts';
import {errorMessage} from '../../forge/json.ts';
import {inWorkshop} from '../../shared/desktop-host.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {getPreferences, onPreferencesChange} from '../../shared/lib/preferences.ts';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {contentLooks} from '../../shared/visual/kinds.ts';
import {Interface, Preview} from './display-settings.tsx';
import {Group} from './settings-parts.tsx';
import {Place} from './site-settings.tsx';
import {useSettingsAssistant} from './settings-assistant.ts';
import {AiSection, ConnectionSection, OfflineSection, ProfileSection, StorageRows, UpdateSection, useSettingsState, Welcome} from './workshop-sections.tsx';

// 地图工坊（和开发服务器）唯一的设置页。界面和三维预览与网站的设置页是同一份；工坊自己的几段只在工坊里有。
// 连不上网站、又没有离线包时这一页也要能打开（在这里关离线模式、装离线包），所以要读关卡数据的作品那一半单独加载，读不到只影响它自己。

const LoungePrefixSettings = lazy(() => import('./lounge-settings.tsx').then(module => ({default: module.LoungePrefixSettings})));
const loadWorks = async () => {
    await preloadDataResources(coreDataResources);
    return import('./works-settings.tsx');
};
const WorksSettings = lazy(async () => ({default: (await loadWorks()).WorksSettings}));

class WorksBoundary extends Component<{children: ReactNode}, {error: unknown}> {
    override state = {error: null};
    static getDerivedStateFromError(error: unknown) {
        return {error};
    }
    override render() {
        const {error} = this.state;
        if (error === null) return this.props.children;
        return (
            <InlineNotice
                tone="warn"
                className="my-4"
                title={t('workshopApp.worksUnavailable')}
                description={inWorkshop() ? t('workshopApp.worksUnavailableHelp') : errorMessage(error)}
            />
        );
    }
}

type Section = {id: string; icon: LucideIcon; label: string; workshop?: true};
const sections: readonly Section[] = [
    {id: 'settings-profile', icon: Gamepad2, label: 'workshopApp.profile', workshop: true},
    {id: 'settings-interface', icon: Monitor, label: 'settings.interface'},
    {id: 'settings-preview', icon: Box, label: 'settings.preview'},
    {id: 'settings-connection', icon: Cable, label: 'workshopApp.connection', workshop: true},
    {id: 'settings-offline', icon: HardDriveDownload, label: 'workshopApp.packs', workshop: true},
    {id: 'settings-ai', icon: Bot, label: 'workshopApp.ai', workshop: true},
    {id: 'settings-update', icon: Info, label: 'workshopApp.update', workshop: true},
    // 作品那一半要等数据，高度会变，排在最后就不会把别的段推走。
    {id: 'settings-data', icon: HardDrive, label: 'workshopApp.storage'}
];
const shown = sections.filter(section => !section.workshop || inWorkshop());

function Navigation({hash}: {hash: string}) {
    return (
        <nav aria-label={t('settings.navigation')} className="sticky top-0 grid content-start gap-1 self-start py-6 max-[900px]:hidden">
            {shown.map(({id, icon: Icon, label}) => (
                <a
                    key={id}
                    href={'#' + id}
                    aria-current={hash === id ? 'location' : undefined}
                    className="flex min-h-control items-center gap-2.5 rounded-control px-3 text-ui text-fg-2 no-underline outline-none transition-colors duration-(--ui-dur-fast) hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent aria-[current=location]:bg-raised aria-[current=location]:text-fg-1"
                >
                    <Icon aria-hidden="true" className="size-4 shrink-0 text-fg-3" />
                    {t(label as never)}
                </a>
            ))}
        </nav>
    );
}

function Page({top, middle, storage, ready}: {top?: ReactNode; middle?: ReactNode; storage?: ReactNode; ready: boolean}) {
    const hash = useLocation({select: location => location.hash});
    const preferences = useSyncExternalStore(onPreferencesChange, getPreferences);
    const session = useSession().data;
    // 从菜单、提示或别的页面点进来的那一段：内容到齐、位置定下来以后再滚过去。
    useEffect(() => {
        if (ready && hash) document.getElementById(hash)?.scrollIntoView();
    }, [ready, hash]);
    return (
        <ScrollArea className="h-full" viewportClassName="[scrollbar-gutter:stable]">
            <div className="mx-auto grid w-full max-w-[1120px] grid-cols-[176px_minmax(0,1fr)] gap-6 px-6 max-[900px]:grid-cols-1 max-[760px]:px-4">
                <Navigation hash={hash} />
                <main data-ready={ready} className="grid min-w-0 content-start gap-4 py-6 max-[760px]:py-4">
                    {top}
                    <Interface preferences={preferences} />
                    <Preview preferences={preferences} />
                    {middle}
                    <Group id="settings-data" icon={HardDrive} title={t('workshopApp.storage')}>
                        {storage}
                        <WorksBoundary>
                            <Suspense fallback={<LoadingCard label={t('settings.checking')} className="min-h-0 py-4" />}>
                                <WorksSettings />
                            </Suspense>
                        </WorksBoundary>
                    </Group>
                    <Place look={contentLooks.lounge} title={t('site.lounge')} detail={t('settings.loungeIn')} to="/lounge" />
                    {session && ['owner', 'administrator'].includes(session.user.role) && (
                        <section className="min-w-0 rounded-overlay border border-line bg-panel px-6 py-5">
                            <Suspense fallback={null}>
                                <LoungePrefixSettings key={session.user.id} session={session} />
                            </Suspense>
                        </section>
                    )}
                </main>
            </div>
        </ScrollArea>
    );
}

function DesktopSettings() {
    const {state, error} = useSettingsState();
    // 点了「开始做图」就收起；之前一直在，档案选好了也不会突然跳走。
    const [welcomed, setWelcomed] = useState(false);
    if (error) return <Page ready top={<InlineNotice tone="danger" title={errorMessage(error)} />} />;
    if (!state) return <Page ready={false} top={<LoadingCard label={t('settings.checking')} />} />;
    return (
        <Page
            ready
            top={
                <>
                    {!state.onboarded && !welcomed && <Welcome state={state} onDone={() => setWelcomed(true)} />}
                    <ProfileSection state={state} />
                </>
            }
            middle={
                <>
                    <ConnectionSection key={state.site} state={state} />
                    <OfflineSection state={state} />
                    <AiSection state={state} />
                    <UpdateSection state={state} />
                </>
            }
            storage={<StorageRows state={state} />}
        />
    );
}

export function WorkshopSettings() {
    useLanguage();
    const client = useQueryClient();
    useSettingsAssistant({storage: async () => (await loadWorks()).readStorage(client)});
    return inWorkshop() ? <DesktopSettings /> : <Page ready />;
}
