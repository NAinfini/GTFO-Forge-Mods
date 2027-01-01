// The recovery routes (/403 /404 /429 /500 /503 /maintenance), the shell's own failure screen and a page
// that crashed in the browser. There is one status page in the site and it lives in the kit; this module only
// turns a page id from status-pages.ts into that component's words and actions.
//
// The static documents Tools/Web/build-pages.ts generates for real HTTP failures draw the same slip with
// the same stylesheet, but must render with no bundle, so they carry their own markup.
import {useSyncExternalStore} from 'react';
import {ArrowLeft, Download, HardDriveDownload, House, LogIn, RefreshCw} from 'lucide-react';
import {Link} from '@tanstack/react-router';
import {getLanguage, onLanguageChange, t} from '../shared/i18n/i18n.ts';
import {Button} from '../shared/ui/button.tsx';
import {StatusPage} from '../shared/ui/status-page.tsx';
import {DataResourceError, isMissingPack} from '../forge/lib/data-resource.ts';
import {editorsHere} from '../shared/desktop-host.ts';
import {returnToPreviousPage, statusPageActions, statusPageById} from './status-pages.ts';

const actionIcon = {retry: <RefreshCw />, home: <House />, account: <LogIn />, back: <ArrowLeft />} as const;

function useCopy() {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    return (key: string) => t(key, {}, language);
}

// 这一层就是路由页根：站壳的主内容区是定高的一屏，回执的台面靠 h-full 一路接到它才能在顶栏下方上下居中。
// 调用方（各状态路由、404、站壳的服务端故障）只写 <RecoveryPage/>，不再各自包一层。
export function RecoveryPage({pageId}: {pageId: string}) {
    const label = useCopy();
    const page = statusPageById(pageId);
    if (!page) return null;
    const actions = statusPageActions(page).map(action => (
        <Button
            key={action.id}
            id={action.id === 'retry' ? 'retry' : undefined}
            variant={action.primary ? 'default' : 'outline'}
            {...(action.to === 'reload'
                ? {onClick: () => window.location.reload()}
                : action.to === 'back'
                  ? {onClick: returnToPreviousPage}
                  : {nativeButton: false, role: 'link', render: <Link to={action.to} />})}
        >
            {actionIcon[action.id]}
            {label(action.labelKey)}
        </Button>
    ));
    return (
        <div data-router-page={page.id} data-page="status" data-status={page.status} className="h-full">
            <StatusPage kind={page.kind} code={page.httpCode} title={label(page.titleKey)} body={label(page.bodyKey)} actions={actions} />
        </div>
    );
}

/** 页面自己在浏览器里出错（不是服务器）：作品已经在这台电脑上，玩家要的是重新加载、回到刚才那一页，
 *  或者先把全部作品备份下来；原始错误收进详情，能复制给作者。 */
export function ClientErrorPage({error}: {error: unknown}) {
    const label = useCopy();
    const detail = error instanceof Error ? error.name + ': ' + error.message : String(error),
        // A page whose data could not be fetched (offline, or a request failed) says so; its message tells the reader to refresh.
        data = error instanceof DataResourceError,
        noPack = isMissingPack(error);
    return (
        <div data-router-page="error" data-page="status" data-status="client" className="h-full [#forge-app>&]:h-dvh">
            <StatusPage
                kind="failed"
                title={label(noPack ? 'status.client.noPackTitle' : data ? 'status.client.dataTitle' : 'status.client.title')}
                body={
                    noPack ? label('status.client.noPackBody') : data ? error.message : label(editorsHere() ? 'status.client.bodyWorks' : 'status.client.body')
                }
                detail={detail}
                actions={
                    <>
                        {noPack && (
                            <Button data-action="offline-packs" onClick={() => window.location.assign('/settings#settings-offline')}>
                                <HardDriveDownload />
                                {label('status.client.getPack')}
                            </Button>
                        )}
                        <Button id="retry" variant={noPack ? 'outline' : 'default'} onClick={() => window.location.reload()}>
                            <RefreshCw />
                            {label('status.client.reload')}
                        </Button>
                        <Button variant="outline" onClick={returnToPreviousPage}>
                            <ArrowLeft />
                            {label('status.back')}
                        </Button>
                        {editorsHere() && (
                            <Button variant="outline" nativeButton={false} role="link" render={<Link to="/settings" />}>
                                <Download />
                                {label('status.client.backup')}
                            </Button>
                        )}
                    </>
                }
            />
        </div>
    );
}
