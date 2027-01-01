import {useEffect, useState, useSyncExternalStore, type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Download, ExternalLink} from 'lucide-react';
import {formatBytes} from '../../shared/i18n/format.ts';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {inWorkshop} from '../../shared/desktop-host.ts';
import {downloadBlob} from '../../shared/lib/download-blob.ts';
import {errorMessage} from '../../forge/json.ts';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import type {BasePackageRecord} from '../../forge/api-contract.ts';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {
    archivedBasePackages,
    installApps,
    installMods,
    listed,
    siteInstallersQuery,
    type InstallApp,
    type InstallPackage,
    type InstallSlot,
    type SiteInstaller
} from './install-model.ts';

// /install：我们所有的模组和工具排成一列，每项一行：左边自己的图标，中间名称、最新版本和一句话说明，右边下载；
// 上了 Thunderstore 的另有一个链接。两个桌面程序排在最后，从网站直接下载，左格是公开镜像的发行作备用（合同 §3.7）。

/** 项目名（没有时用包名），下划线显示成空格。 */
const displayName = (entry: InstallSlot) => (entry.project ?? entry.name).replaceAll('_', ' ');

export default function InstallPage() {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    // 存档列表决定哪些包有一行、显示哪个版本；存档里没有的包不显示，读不到存档时不列出任何可下载的包。
    const [archive, setArchive] = useState<readonly BasePackageRecord[]>();
    useEffect(() => {
        const controller = new AbortController();
        archivedBasePackages(controller.signal).then(setArchive, error => {
            if (controller.signal.aborted) return;
            console.error('Install archive unavailable:', error);
            notify(t('install.listFailed'), {id: 'install-archive'});
            setArchive([]);
        });
        return () => controller.abort();
    }, []);
    const mods = listed(installMods, archive);
    const installers = useQuery(siteInstallersQuery).data;
    const listData = () => ({
        mods: mods.map(entry => ({
            package: entry.packageName,
            name: displayName(entry),
            version: entry.version,
            for: t('install.purpose.' + entry.name),
            ...(entry.thunderstore ? {thunderstore: entry.thunderstore} : {})
        })),
        tools: installApps.map(app => {
            const site = installers?.[app.id];
            return {
                name: t('install.app.' + app.id),
                ...(site ? {version: site.version, bytes: site.bytes} : {}),
                for: t('install.appPurpose.' + app.id),
                download: site?.download ?? app.installer,
                github: app.release
            };
        })
    });
    useAssistantPage({
        page: 'install',
        summary: async () => '[Open page]\nOne list of every Forge mod and tool with its latest version and download.\n\n[Request]',
        data: listData,
        run: async ({name, input}) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            if (name === 'install_list') return toolDone(listData(), line);
            if (name === 'install_download') {
                const link =
                    typeof input.package === 'string'
                        ? document.querySelector<HTMLAnchorElement>('[data-install-package="' + CSS.escape(input.package) + '"] a[download]')
                        : null;
                if (!link) return toolRefused('NOT_FOUND', 'No downloadable package with that name; copy it from install_list', line);
                if (inWorkshop())
                    try {
                        const response = await fetch(link.href);
                        if (!response.ok) throw Error('HTTP ' + response.status);
                        downloadBlob(await response.blob(), link.download || new URL(link.href).pathname.split('/').at(-1)!);
                    } catch (error) {
                        return toolRefused('FAILED', errorMessage(error), line);
                    }
                else link.click();
                return toolDone({downloading: input.package}, line);
            }
            return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
        }
    });
    return (
        <ScrollArea className="h-full min-h-0" viewportClassName="[scrollbar-gutter:stable]">
            <main
                data-install-page=""
                aria-label={t('site.install')}
                className="mx-auto grid w-full min-w-0 max-w-[880px] gap-4 px-6 py-6 max-[760px]:px-4 max-[760px]:py-4"
            >
                <div className="flex min-w-0 items-center gap-2">
                    <h1 className="m-0 min-w-0 text-section text-fg-1">{t('install.title')}</h1>
                    <FieldHelp text={t('install.help') + ' ' + t('install.smartScreen')} label={t('install.title')} />
                </div>
                {archive && !mods.length && <p className="m-0 text-ui-sm text-fg-3">{t('install.none')}</p>}
                <ul className="m-0 grid min-w-0 list-none gap-2 p-0">
                    {mods.map(entry => (
                        <Row
                            key={entry.packageName}
                            id={entry.packageName}
                            icon={entry.icon}
                            name={displayName(entry)}
                            version={entry.version}
                            purpose={t('install.purpose.' + entry.name)}
                        >
                            {entry.thunderstore && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="w-full"
                                    render={<a href={entry.thunderstore} target="_blank" rel="noreferrer" />}
                                >
                                    <ExternalLink aria-hidden="true" />
                                    {t('install.thunderstore')}
                                </Button>
                            )}
                            <Button variant="secondary" size="sm" className="w-full [grid-column:2]" render={<a href={entry.download} download />}>
                                <Download aria-hidden="true" />
                                {t('install.download')}
                            </Button>
                        </Row>
                    ))}
                    {installApps.map(app => (
                        <AppRow key={app.id} app={app} site={installers?.[app.id]} />
                    ))}
                </ul>
            </main>
        </ScrollArea>
    );
}

/** 一行：左边大图标，中间名称、版本与说明，右边两格固定宽度的按钮（左格 Thunderstore，右格下载；没有 Thunderstore 时左格空着）。
 *  窄屏时按钮挪到说明下面。 */
function Row({
    id,
    icon,
    name,
    version,
    size,
    purpose,
    children
}: {
    id: string;
    icon: string;
    name: string;
    version?: string;
    size?: string;
    purpose: string;
    children: ReactNode;
}) {
    return (
        <li
            data-install-package={id}
            className="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 rounded-control border border-line bg-raised p-3 max-[640px]:grid-cols-[4rem_minmax(0,1fr)]"
        >
            <img src={icon} alt="" width={64} height={64} loading="lazy" className="size-16 shrink-0 rounded-control object-contain" />
            <div className="grid min-w-0 gap-0.5">
                <div className="flex min-w-0 items-baseline gap-2">
                    <span className="min-w-0 text-ui font-semibold break-words text-fg-1">{name}</span>
                    {version && <span className="shrink-0 font-mono text-ui-sm tabular-nums text-fg-3">{version}</span>}
                    {size && <span className="shrink-0 text-ui-sm tabular-nums text-fg-3">{size}</span>}
                </div>
                <span className="min-w-0 text-ui-sm text-fg-2">{purpose}</span>
            </div>
            <div className="grid w-[17.5rem] shrink-0 grid-cols-2 gap-2 max-[640px]:col-start-2 max-[640px]:w-full">{children}</div>
        </li>
    );
}

/** 一个桌面程序：右格从网站下载，左格是镜像的发行；网站上还没有安装包时，右格直接指向镜像，左格空着。 */
function AppRow({app, site}: {app: InstallApp; site?: SiteInstaller}) {
    return (
        <Row
            id={'app-' + app.id}
            icon={app.icon}
            name={t('install.app.' + app.id)}
            version={site?.version}
            size={site && formatBytes(site.bytes)}
            purpose={t('install.appPurpose.' + app.id)}
        >
            {site && (
                <Button variant="outline" size="sm" className="w-full" render={<a href={app.release} target="_blank" rel="noreferrer" />}>
                    <ExternalLink aria-hidden="true" />
                    {t('install.github')}
                </Button>
            )}
            <Button
                variant="secondary"
                size="sm"
                className="w-full [grid-column:2]"
                render={site ? <a href={site.download} download /> : <a href={app.installer} target="_blank" rel="noreferrer" />}
            >
                <Download aria-hidden="true" />
                {t('install.download')}
            </Button>
        </Row>
    );
}
