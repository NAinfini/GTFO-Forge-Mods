import {useQuery} from '@tanstack/react-query';
import {Link} from '@tanstack/react-router';
import {Armchair, Download, Package} from 'lucide-react';
import type {PageId, PagePath} from '../../forge/page-routes.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {gameBackdrop} from '../../shared/ui/continue-card.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {contentLooks, type Look, workshopKinds, workshopLooks} from '../../shared/visual/kinds.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {toneInk} from '../../shared/visual/tone.ts';
import {installApps} from '../install/install-model.ts';
import {loadRecentWorks, recentWorksQueryKey} from './recent-works.ts';

const workshopApp = installApps.find(app => app.id === 'workshop')!;
const places = [
    {id: 'library', path: '/models', look: contentLooks.model},
    {id: 'audio', path: '/audio', look: contentLooks.audio},
    {id: 'level-guides', path: '/level-guides', look: contentLooks.guide},
    {id: 'community', path: '/community', look: contentLooks.community},
    {id: 'lounge', path: '/lounge', look: {icon: Armchair, tone: 'neutral'}},
    {id: 'install', path: '/install', look: {icon: Package, tone: contentLooks.install.tone}}
] as const satisfies readonly {id: PageId; path: PagePath; look: Look}[];

/** 网站的首页：做图只在本地地图工坊里，所以最上面是它的下载；下面是网站上能看的东西。这个浏览器里还留着以前在网站上做的作品时，
 *  多一条提示，带去设置里的备份，备份文件能在工坊里恢复。六个编辑器的旧地址都转到这里（routes/__root.tsx）。 */
export function SiteHome() {
    const works = useQuery({queryKey: recentWorksQueryKey, queryFn: loadRecentWorks, staleTime: 0, gcTime: 0});
    const kept = works.data?.works.length ?? 0;
    return (
        <main data-slot="site-home" className="mx-auto grid w-full max-w-[1120px] content-start gap-6 px-6 py-6 max-[760px]:px-4 max-[760px]:py-4">
            {(kept > 0 || !!works.data?.failures.length) && (
                <InlineNotice
                    tone="warn"
                    title={kept > 0 ? t('projects.siteHome.kept', {count: kept}) : t('projects.siteHome.keptUnreadable')}
                    description={t('projects.siteHome.keptHelp')}
                    action={
                        <Button variant="outline" nativeButton={false} render={<a href="/settings#settings-data" data-action="export-kept-works" />}>
                            <Download />
                            {t('projects.siteHome.export')}
                        </Button>
                    }
                />
            )}
            <section
                aria-labelledby="site-home-workshop"
                className="relative isolate grid min-h-80 min-w-0 content-end gap-5 overflow-hidden rounded-overlay border border-line bg-panel p-8 shadow-e2 max-sm:p-5"
            >
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
                    <img src={gameBackdrop} alt="" decoding="async" className="absolute inset-0 size-full object-cover opacity-45" />
                    <span className="absolute inset-0 bg-[linear-gradient(0deg,var(--ui-bg-panel)_15%,color-mix(in_oklab,var(--ui-bg-panel)_35%,transparent))]" />
                </span>
                <div className="flex min-w-0 items-center gap-4">
                    <img src={workshopApp.icon} alt="" width={64} height={64} className="size-16 shrink-0 object-contain" />
                    <div className="grid min-w-0 gap-1">
                        <h2 id="site-home-workshop" className="m-0 text-title text-fg-1">
                            {t('projects.siteHome.workshop')}
                        </h2>
                        <p className="m-0 text-ui text-fg-2">{t('projects.siteHome.workshopHelp')}</p>
                    </div>
                </div>
                <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0">
                    {workshopKinds.map(kind => {
                        const {icon: Icon, tone} = workshopLooks[kind];
                        return (
                            <li key={kind} className="flex items-center gap-1.5 text-ui text-fg-2">
                                <Icon aria-hidden="true" className={'size-4 ' + toneInk[tone]} />
                                {t('projects.workshop.' + kind + 'Purpose')}
                            </li>
                        );
                    })}
                </ul>
                <Button
                    size="lg"
                    className="justify-self-start"
                    nativeButton={false}
                    render={<a href={workshopApp.installer} data-action="download-workshop" className="no-underline" />}
                >
                    <Download />
                    {t('projects.siteHome.download')}
                </Button>
            </section>
            <ul className="m-0 grid list-none grid-cols-3 gap-3 p-0 max-[900px]:grid-cols-2 max-[560px]:grid-cols-1">
                {places.map(({id, path, look}) => (
                    <li key={id}>
                        <Link
                            to={path}
                            className="flex h-full min-w-0 items-center gap-3 rounded-control border border-line bg-panel p-4 text-fg-1 no-underline transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                        >
                            <IconTile icon={look.icon} tone={look.tone} size="lg" />
                            <span className="grid min-w-0 gap-0.5">
                                <strong className="text-ui font-semibold">{t('site.' + id)}</strong>
                                <span className="text-ui-sm text-fg-3">{t('projects.siteHome.place.' + id)}</span>
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
        </main>
    );
}
