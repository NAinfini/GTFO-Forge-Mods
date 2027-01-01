import {rememberWorkLocation} from '../shared/storage/recent-work-location.ts';
import {useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import {Link, Outlet, useRouter, useRouterState} from '@tanstack/react-router';
import {Armchair, CircleHelp, CircleUserRound, House, Menu, PanelLeftClose, PanelLeftOpen, Scale, Settings, ShieldCheck, X} from 'lucide-react';
import {contentLooks, type ContentKind} from '../shared/visual/kinds.ts';
import {toneInk} from '../shared/visual/tone.ts';
import {observeHeaderHeight} from './header-size.ts';
import {getLanguage, onLanguageChange, t} from '../shared/i18n/i18n.ts';
import {useSession} from '../shared/api/queries.ts';
import {mapLocation, pageOfPath, type PageId, type PagePath} from '../forge/page-routes.ts';
import {RecoveryPage} from './recovery-page.tsx';
import {statusPageById} from './status-pages.ts';
import {cn} from '../shared/lib/utils.ts';
import {IconButton} from '../shared/ui/button.tsx';
import {Dialog, DialogContent, DialogTitle} from '../shared/ui/dialog.tsx';
import {Sidebar, SidebarGroup, SidebarItem} from '../shared/ui/sidebar.tsx';
import {TooltipProvider} from '../shared/ui/tooltip.tsx';
import {TitleTooltips} from '../shared/ui/title-tooltip.tsx';
import {AccountMenu, LanguageMenu, ThemeMenu} from '../shared/ui/controls.tsx';
import {DialogHost} from '../shared/ui/dialog-host.tsx';
import {PageLoading} from '../shared/ui/loading-state.tsx';
import {Toaster, notify} from '../shared/ui/toast.tsx';
import {setSiteNavExpanded, useSiteNavExpanded} from '../shared/ui/site-nav.ts';
import {useEditorOpen} from '../shared/editor/editor-presence.ts';
import {desktopHost, editorsHere, inWorkshop, workshopOmits} from '../shared/desktop-host.ts';
/** The methods of `window.forge` (Web/src/shared/editor/assistant/site-page-api.ts). */
const forgeMethods = ['help', 'context', 'read', 'run', 'batch', 'check', 'undo', 'redo', 'export', 'open', 'createWork'] as const;
/** `window.forge` is there from the start for a script or the player's own AI: its first call loads the page commands and runs there. */
function PageApiStub() {
    const router = useRouter();
    useEffect(() => {
        let loading = false,
            failed: {error: unknown} | undefined;
        function load() {
            if (loading) return;
            loading = true;
            failed = undefined;
            void (async () => {
                const {mountSitePageApi} = await import('../shared/editor/assistant/site-page-api.ts'),
                    {bindSiteNavigator} = await import('../shared/editor/assistant/assistant-site.ts');
                mountSitePageApi();
                // The page commands move between pages through the router.
                bindSiteNavigator(router);
            })().catch(error => {
                // A chunk that failed to load is tried again on the next call; a waiting `window.forge` call gets the failure.
                loading = false;
                failed = {error};
                notify(t('assistant.loadFailed'), {id: 'assistant-load'});
            });
        }
        const host = window as unknown as {forge?: Record<string, (...args: unknown[]) => Promise<unknown>>};
        if (!host.forge) {
            const stub: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
            for (const name of forgeMethods)
                stub[name] = async (...args) => {
                    load();
                    while (host.forge === stub) {
                        if (failed) throw failed.error;
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                    return host.forge![name]!(...args);
                };
            host.forge = Object.freeze(stub);
        }
    }, [router]);
    return null;
}
import './assistant-catalogs.ts';

// The brand mark the boot screen already fetched (Tools/Web/build-ui.ts), so the sidebar costs no second request.
declare const __FORGE_MARK__: string;

// 站壳跨越每一条应用路由，永不进入编辑器内部（规范 §3.2）：左边一列站点导航，右边顶栏加路由内容。
// 导航表在这里写死路径而不是遍历 pageRoutes，因为导航要的是分组和顺序，而 pageRoutes 是服务端
// 解析文档用的平表；satisfies readonly NavItem[] 让两张表一旦对不上就编译失败。
//
// 导航展开 248px；收起成 56px 时每项是含义色图标加下面一行短名，不用悬停也读得懂。桌面宽度（≥1280px）默认展开，
// 更窄默认收起；编辑器开着时默认收起，宽度留给画布。读者按过折叠键就听读者的，站点页面与编辑器各记各的。
// 顶栏 44px 只回答「现在在哪一页」：页图标（含义色）加页名（整站唯一的 h1）；右端是语言、外观、账号。
// 编辑器开着时（shared/editor/editor-presence）顶栏不画：编辑器自己的顶栏是唯一一条，页名（h1）也由它给出。
// ≤760px 没有导航列：顶栏左边是菜单键，点开是盖住整个窗口的一页菜单，选一项或按 Esc 关闭。
//
// 页头的高度来自固定的 --ui-site-header-h；量到的占用高度写进 --ui-shell-header-h（编辑器开着时为 0）给页面扣。
// 主内容区自己不滚：站壳把它裁成一屏高，滚动条由页面内部真正要滚的那块自己出。

interface NavItem {
    id: PageId;
    path: PagePath;
    icon: ReactNode;
}

// 每个工具与库的图标和颜色来自全站词汇（shared/visual/kinds.ts）：地图是蓝、敌人是红……
// 颜色只上图标，文字保持中性；「当前」由琥珀左条和选中底表达。
const look = (kind: ContentKind) => {
    const {icon: Icon, tone} = contentLooks[kind];
    return <Icon className={toneInk[tone]} />;
};
const createItems = [
    {id: 'home', path: '/', icon: <House />},
    {id: 'map', path: '/map', icon: look('map')},
    {id: 'room-editor', path: '/room-editor', icon: look('room')},
    {id: 'enemy-editor', path: '/enemy-editor', icon: look('enemy')},
    {id: 'workshop', path: '/workshop', icon: look('weapon')},
    {id: 'logic', path: '/logic', icon: look('behavior')},
    {id: 'model-workshop', path: '/model-workshop', icon: look('model')}
] as const satisfies readonly NavItem[];
const browseItems = [
    {id: 'library', path: '/models', icon: look('model')},
    {id: 'audio', path: '/audio', icon: look('audio')},
    {id: 'level-guides', path: '/level-guides', icon: look('guide')},
    {id: 'community', path: '/community', icon: look('community')},
    {id: 'lounge', path: '/lounge', icon: <Armchair />},
    {id: 'tools', path: '/tools', icon: look('tools')},
    {id: 'install', path: '/install', icon: look('install')}
] as const satisfies readonly NavItem[];
const consoleItems = [
    {id: 'settings', path: '/settings', icon: <Settings />},
    {id: 'privacy', path: '/privacy', icon: <Scale />},
    {id: 'help', path: '/help', icon: <CircleHelp />},
    {id: 'admin', path: '/admin', icon: <ShieldCheck />}
] as const satisfies readonly NavItem[];
const iconByPage = new Map<string, ReactNode>(
    [...createItems, ...browseItems, ...consoleItems, {id: 'account', icon: <CircleUserRound />}].map(entry => [entry.id, entry.icon])
);

const pageTitle = (id: string) => t('site.' + id);
const statusIds: Record<string, string> = {
    '401': 'forbidden',
    '403': 'forbidden',
    '404': 'not-found',
    '429': 'rate-limited',
    '500': 'error',
    '503': 'unavailable'
};
const mobileQuery = '(max-width:760px)';

/** 第一次进站、站壳自己还在读这一页的数据时：画一个同形的站壳（导航列按读者的展开状态，44 顶栏），内容区是页面骨架。
 *  没有一行字；读得快就只看到站壳的底色。 */
export function ShellLoading() {
    const mobile = matchMedia(mobileQuery).matches;
    // 地址指向一份 Rundown 或一关时，页面最终是编辑器外壳：骨架也画成它的形状。
    const editor = useRouterState({select: state => state.location.pathname === '/map' && mapLocation(state.location.searchStr).screen !== 'projects'});
    const expanded = useSiteNavExpanded(editor);
    return (
        <div data-slot="site-shell" data-loading="shell" className="flex h-dvh min-h-0 w-full overflow-hidden bg-page text-ui text-fg-1">
            {!mobile && (
                <div aria-hidden="true" className={cn('h-full shrink-0 border-r border-line bg-chrome', expanded ? 'w-sidebar' : 'w-sidebar-collapsed')} />
            )}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div aria-hidden="true" className="h-topbar shrink-0 border-b border-line bg-chrome" />
                <PageLoading editor={editor} label={t('loading.opening')} />
            </div>
        </div>
    );
}

/** This shell survives every application route. It never moves into an editor. */
export function AppShell() {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const href = useRouterState({select: state => state.location.href});
    const pathname = useRouterState({select: state => state.matches.at(-1)?.pathname || state.location.pathname});
    useEffect(() => rememberWorkLocation(href), [href]);
    // In the local workshop the menu and the update question open a section of the settings page.
    const router = useRouter();
    useEffect(
        () =>
            desktopHost()?.onOpenSettings(section => {
                const hash = 'settings-' + section;
                void router.navigate({to: '/settings', hash}).then(() => document.getElementById(hash)?.scrollIntoView());
            }),
        [router]
    );
    // In the local workshop: what the game said about Forge after an export into a profile or a hot reload (contract §3.7); the workshop
    // passes each finding once per run.
    useEffect(
        () =>
            desktopHost()?.onGameNotes(({notes, lines}) => {
                for (const note of notes)
                    notify(note.detail || note.code, {type: 'error', id: 'game-note-' + note.code, title: t('assistant.report.gameNote')});
                if (lines.length)
                    notify(lines.map(line => `[${line.level}:${line.source}] ${line.text}`).join('\n'), {
                        type: lines.some(line => line.level !== 'Warning') ? 'error' : 'warning',
                        id: 'game-log-lines',
                        title: t('assistant.report.gameLines', {count: lines.length})
                    });
            }),
        []
    );
    const editorOpen = useEditorOpen();
    const expanded = useSiteNavExpanded(editorOpen);
    const [mobile, setMobile] = useState(() => matchMedia(mobileQuery).matches);
    const [menuOpen, setMenuOpen] = useState(false);
    const session = useSession().data;
    const header = useRef<HTMLElement>(null);
    const [failure] = useState(() => ({
        href: location.pathname + location.search + location.hash,
        id:
            document.body.dataset.serverStatus === '503' && document.body.dataset.status === 'maintenance'
                ? 'maintenance'
                : statusIds[document.body.dataset.serverStatus || '']
    }));
    const failed = Boolean(failure.id) && failure.href === href;

    const canAdminister = session?.user?.role === 'owner' || Boolean(session?.user?.permissions?.length);
    const footerItems = useMemo(() => consoleItems.filter(entry => entry.id !== 'admin' || canAdminister), [canAdminister]);
    const groups = useMemo(
        () => [
            ...(editorsHere() ? [{key: 'create', label: t('site.groupCreate'), items: createItems as readonly NavItem[]}] : []),
            {
                key: 'browse',
                label: t('site.groupBrowse'),
                items: [...(editorsHere() ? [] : [createItems[0]]), ...browseItems.filter(entry => !workshopOmits(entry.id))] as readonly NavItem[]
            }
            // eslint-disable-next-line react-hooks/exhaustive-deps
        ],
        [language]
    );
    const current = useMemo(() => pageOfPath(pathname), [pathname]);
    // A page the local map workshop leaves out, opened by its address: one sentence instead of the page.
    const omitted = !failed && current !== undefined && workshopOmits(current.id);
    const pageId = failed ? (failure.id as string) : current?.id || 'not-found';
    const status = statusPageById(pageId);
    const title = status ? t(status.titleKey) : current ? pageTitle(current.id) : 'GTFO Forge';
    const pageIcon = iconByPage.get(pageId);

    // 编辑器里不渲染站点页头：高度变量归零，否则页面按旧页头高度扣掉的一截会在编辑器底部留成空带。
    useLayoutEffect(() => {
        const node = header.current,
            style = document.documentElement.style;
        if (node) return observeHeaderHeight(node, style);
        style.setProperty('--ui-shell-header-h', '0px');
    }, [editorOpen]);
    useEffect(() => {
        const query = matchMedia(mobileQuery),
            update = () => {
                setMobile(query.matches);
                setMenuOpen(false);
            };
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);
    useLayoutEffect(() => {
        // body[data-page] is the page root every page stylesheet is scoped under (FORGE-FRAMEWORK §3.5):
        // it names the page on screen, so a stylesheet that stays loaded after its page left matches nothing.
        setMenuOpen(false);
        document.body.dataset.page = pageId;
        document.title = title + ' · GTFO Forge';
    }, [href, pageId, title]);

    const row = (entry: NavItem) => (
        <SidebarItem
            key={entry.id}
            icon={entry.icon}
            label={pageTitle(entry.id)}
            short={t('site.short.' + entry.id)}
            current={current?.path === entry.path}
            // Tailwind's preflight is off on purpose (shared/ui/ui.css), so an <a> keeps the user agent's
            // underline unless the caller says otherwise; a navigation row is a row, not a link in prose.
            render={<Link to={entry.path} className="no-underline" onClick={() => setMenuOpen(false)} />}
        />
    );
    const mark = (
        <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-control border border-line bg-raised shadow-[inset_0_1px_0_var(--ui-edge-hair)]"
        >
            <img src={__FORGE_MARK__} width="24" height="24" alt="" className="size-6" />
        </span>
    );
    const brand = (
        <Link
            to="/"
            aria-label="GTFO Forge"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control py-1 pr-2 pl-0.5 text-brand text-fg-1 no-underline outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent"
        >
            {mark}
            <span className="min-w-0 truncate tracking-[-.01em]">
                GTFO<strong className="font-semibold text-accent-ink">Forge</strong>
            </span>
        </Link>
    );
    // 本地地图工坊的标题栏已经画了程序图标和名字（Desktop/workshop），这里不再画第二份品牌；展开时也不留抬头，
    // 折叠键并进第一个分组标题的右端。收起后抬头只剩这个键，两边一样。
    const foldInGroup = expanded && inWorkshop();
    const foldControl = (
        <IconButton
            size={foldInGroup ? 'icon-xs' : 'icon-sm'}
            label={t(expanded ? 'site.collapseNav' : 'site.expandNav')}
            icon={expanded ? <PanelLeftClose /> : <PanelLeftOpen />}
            aria-controls="site-nav"
            aria-expanded={expanded}
            className="shrink-0"
            tooltipSide="right"
            onClick={() => setSiteNavExpanded(!expanded, editorOpen)}
        />
    );
    const footer = footerItems.map(row);

    return (
        <TooltipProvider>
            <div data-slot="site-shell" className="flex h-dvh min-h-0 w-full overflow-hidden bg-page text-ui text-fg-1">
                {!mobile && (
                    <Sidebar
                        id="site-nav"
                        label={t('site.nav')}
                        collapsed={!expanded}
                        header={
                            foldInGroup ? undefined : (
                                <>
                                    {expanded && brand}
                                    {foldControl}
                                </>
                            )
                        }
                        headerClassName={cn('h-topbar', !expanded && 'justify-center px-0')}
                        footer={footer}
                    >
                        {groups.map((group, index) => (
                            <SidebarGroup key={group.key} label={group.label} action={foldInGroup && index === 0 ? foldControl : undefined}>
                                {group.items.map(row)}
                            </SidebarGroup>
                        ))}
                    </Sidebar>
                )}
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {!editorOpen && (
                        <header
                            ref={header}
                            data-slot="site-header"
                            className={cn(
                                'relative flex h-topbar shrink-0 items-center gap-2 border-b border-line bg-chrome',
                                mobile ? 'pr-2 pl-1' : 'pr-3 pl-4'
                            )}
                        >
                            {mobile && (
                                <IconButton
                                    size="icon-sm"
                                    label={t('site.openNav')}
                                    icon={<Menu />}
                                    aria-haspopup="dialog"
                                    aria-expanded={menuOpen}
                                    onClick={() => setMenuOpen(true)}
                                />
                            )}
                            <div data-slot="site-title-wrap" className="flex min-w-0 flex-1 items-center gap-2.5">
                                {pageIcon != null && (
                                    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center text-fg-2 [&_svg]:size-5">
                                        {pageIcon}
                                    </span>
                                )}
                                <h1 data-slot="site-page-title" className="m-0 min-w-0 truncate text-ui font-medium text-fg-1">
                                    {title}
                                </h1>
                            </div>
                            <LanguageMenu />
                            <ThemeMenu />
                            <AccountMenu />
                        </header>
                    )}
                    <div className="forge-route-content min-h-0 flex-1 overflow-hidden">
                        {failed ? (
                            <RecoveryPage pageId={failure.id as string} />
                        ) : omitted ? (
                            <p data-workshop-omitted="" className="m-0 p-6 text-ui text-fg-2">
                                {t('site.workshopOmitted')}
                            </p>
                        ) : (
                            <Outlet />
                        )}
                    </div>
                </div>
                <PageApiStub />
                {mobile && (
                    <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
                        <DialogContent
                            size="md"
                            showCloseButton={false}
                            data-site-menu=""
                            className="inset-0 h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 p-0 sm:max-h-dvh sm:max-w-none"
                        >
                            <div className="flex h-topbar shrink-0 items-center gap-2 border-b border-line bg-chrome pr-1 pl-3">
                                <DialogTitle className="m-0 flex min-w-0 flex-1 items-center gap-2.5 text-brand font-normal">
                                    {mark}
                                    <span className="truncate">
                                        GTFO<strong className="font-semibold text-accent-ink">Forge</strong>
                                    </span>
                                </DialogTitle>
                                <IconButton size="icon-sm" label={t('site.closeNav')} icon={<X />} onClick={() => setMenuOpen(false)} />
                            </div>
                            <nav aria-label={t('site.nav')} className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-3">
                                {groups.map(group => (
                                    <SidebarGroup key={group.key} label={group.label}>
                                        {group.items.map(row)}
                                    </SidebarGroup>
                                ))}
                                <SidebarGroup label={t('site.groupConsole')}>{footer}</SidebarGroup>
                            </nav>
                        </DialogContent>
                    </Dialog>
                )}
                <TitleTooltips />
                <DialogHost />
                <Toaster closeLabel={t('common.action.close')} containerLabel={t('notification.region')} />
            </div>
        </TooltipProvider>
    );
}
