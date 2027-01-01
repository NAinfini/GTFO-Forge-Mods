import {forgeRelease} from '../../forge/forge-release.ts';
import {standaloneMods} from '../../forge/standalone-mods.ts';
import {requestJson} from '../../shared/api/api.ts';
import {apiPath, basePackageRecordSchema, type BasePackageRecord} from '../../forge/api-contract.ts';
import {downloadOrigin} from '../../forge/download-host.ts';
import {isRecord} from '../../forge/json.ts';
import {z} from 'zod';

/** 安装页列出的一个包，不带版本：版本由网站存档决定。`thunderstore` 只在它真的上了 Thunderstore 时有。 */
export interface InstallSlot {
    packageName: string;
    name: string;
    /** 显示用的项目名；没有时显示包名。 */
    project?: string;
    /** 包自己的图标（Thunderstore 包里的 icon.png），独立文件放在 Web/public/assets/install。 */
    icon: string;
    thunderstore?: string;
}
/** 安装页的一张包卡：一个包在网站存档里的最新版本，`download` 是网站的下载地址。 */
export interface InstallPackage extends InstallSlot {
    version: string;
    download: string;
}

// 不在 Thunderstore 上的包：ForgeEngine 暂不上架，ForgeDevelopment 不上架（合同 §3.7）。
const notOnThunderstore = new Set(['NAinfini-ForgeEngine', 'NAinfini-ForgeDevelopment']);
const nameShape = /^([A-Za-z0-9_]+)-([A-Za-z0-9_]+)$/;
/** 图标文件按名字放在 Web/public/assets/install（本机与 VPS 各一份，合同 §3.5；服务器只从资源根发 assets 与 data）。 */
export const installIcon = (name: string) => '/assets/install/' + name + '.png';
function slot(packageName: string, project?: string): InstallSlot {
    const match = nameShape.exec(packageName);
    if (!match) throw Error('Invalid Thunderstore package name ' + packageName);
    return {
        packageName,
        name: match[2],
        icon: installIcon(match[2]),
        ...(project ? {project} : {}),
        ...(notOnThunderstore.has(packageName) ? {} : {thunderstore: `https://thunderstore.io/c/gtfo/p/${match[1]}/${match[2]}/`})
    };
}
export const basePackageDownload = (packageName: string, version: string) => apiPath(`community/base-packages/${packageName}/${version}/download`);
const byVersionDescending = (a: {version: string}, b: {version: string}) => b.version.localeCompare(a.version, undefined, {numeric: true});

/** 页面列出的全部模组：公共库、基础包（含 ForgeDevelopment）、独立模组。都走网站存档，不含皮肤包。 */
export const installMods: readonly InstallSlot[] = [
    ...forgeRelease.libraries.map(row => slot(row.packageName)),
    ...forgeRelease.packages.map(row => slot(row.packageName)),
    ...standaloneMods.map(mod => slot(mod.packageName, mod.project))
];

/** 给做图、做皮肤的人用的 Windows 桌面程序。安装包先从网站下（siteInstallersQuery），镜像的发行是备用：`installer` 是那里的安装程序，`release` 是发行页。 */
export interface InstallApp {
    id: 'workshop' | 'skinEditor';
    release: string;
    installer: string;
    icon: string;
}
const mirrorReleases = 'https://github.com/NAinfini/GTFO-Forge-Mods/releases';
export const installApps: readonly InstallApp[] = [
    // 更新源发行里的 Setup.exe 每版原地替换、名字不变，链接一直指向最新版（Desktop/workshop/forge.config.ts）。
    {
        id: 'workshop',
        release: mirrorReleases + '/tag/ForgeWorkshop-update',
        installer: mirrorReleases + '/download/ForgeWorkshop-update/ForgeWorkshop-Setup.exe',
        icon: installIcon('ForgeWorkshop')
    },
    // 皮肤编辑器的每一版是镜像上标为 Latest 的那个发行；它的 Setup.exe 名字带版本号，所以链到发行页。
    {id: 'skinEditor', release: mirrorReleases + '/latest', installer: mirrorReleases + '/latest', icon: installIcon('ForgeSkinEditor')}
];

/** 下载站上放着的那一版安装程序（Tools/Deployment/release-installer.ps1 写的记录，nginx 直接发）。 */
export interface SiteInstaller {
    version: string;
    bytes: number;
    download: string;
}
async function siteInstaller(id: InstallApp['id'], signal: AbortSignal): Promise<SiteInstaller | undefined> {
    const response = await fetch(downloadOrigin + '/downloads/' + id + '.json', {signal, headers: {Accept: 'application/json'}});
    // 还没放过安装包时是 404：用镜像的链接。
    if (response.status === 404) return undefined;
    if (!response.ok) throw Error('HTTP ' + response.status);
    const {version, bytes, file} = siteInstallerSchema.parse(await response.json());
    return {version, bytes, download: downloadOrigin + '/downloads/' + file};
}
const siteInstallerSchema = z.object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    file: z.string().regex(/^[A-Za-z0-9._-]+\.exe$/),
    bytes: z.number().int().positive()
});
/** 两个程序在网站上的安装包；网站上没有或读不到的不在结果里。 */
export const siteInstallersQuery = {
    queryKey: ['install', 'site-installers'],
    queryFn: async ({signal}: {signal: AbortSignal}): Promise<Partial<Record<InstallApp['id'], SiteInstaller>>> =>
        Object.fromEntries(
            await Promise.all(
                installApps.map(async ({id}) => [
                    id,
                    await siteInstaller(id, signal).catch((error: unknown) => {
                        if (!signal.aborted) console.warn('Installer record of ' + id + ' unavailable, linking the GitHub release:', error);
                        return undefined;
                    })
                ])
            )
        )
};

/** 网站存档里实际存在的包版本（服务端按共享存档目录列出）。 */
export function archivedBasePackages(signal?: AbortSignal): Promise<BasePackageRecord[]> {
    return requestJson(apiPath('community/base-packages'), {signal}, value => {
        if (!isRecord(value) || !Array.isArray(value.items)) throw Error('INVALID_RESPONSE');
        return value.items.map(item => basePackageRecordSchema.parse(item));
    });
}

/** 每个包取存档里最新的版本；存档里没有的包不列，存档还没读到时一个都不列。 */
export const listed = (entries: readonly InstallSlot[], archive: readonly BasePackageRecord[] | undefined): InstallPackage[] =>
    archive
        ? entries.flatMap(entry => {
              const newest = archive.filter(row => row.packageName === entry.packageName).sort(byVersionDescending)[0];
              return newest ? [{...entry, version: newest.version, download: basePackageDownload(newest.packageName, newest.version)}] : [];
          })
        : [];
