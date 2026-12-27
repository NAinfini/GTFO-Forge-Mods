// 导出向导的回执：一次导出实际下载了哪些文件、包清单写了哪些依赖。向导在跑一个去处时收集，完成页照着写
// 「下载了什么、装到哪里、要一起启用什么」。各去处只在真正下载或打包时报一声，不各写一套完成提示。
// 同一时间只有一个导出向导在跑（它是弹窗），所以收集器只有一个。
import {watchDownloads} from '../lib/download-blob.ts';
import type {ExportPackageInstallation} from '../../forge/package-documents.ts';
import type {RemovedFromPackage} from '../../forge/resource-snapshot.ts';
import type {ReloadOutcome} from '../desktop-host.ts';
import type {WorkContentIds} from '../../forge/content-ids.ts';
import type {ProjectKind} from '../../forge/api-contract.ts';

/** Read only the unique generated section. The result is plain text, never HTML or executable input.
 * The caller supplies headings from the export language, not the completion page's later language. */
export function exportInstallSection(document: string | Uint8Array | undefined, headings: readonly string[]): string | null {
    if (document === undefined) return null;
    let text: string;
    try {
        text = typeof document === 'string' ? document : new TextDecoder('utf-8', {fatal: true}).decode(document);
    } catch {
        return null;
    }
    const lines = text.replace(/\r\n?/g, '\n').split('\n'),
        titles = new Set(headings.filter(Boolean).map(heading => '## ' + heading));
    const starts = lines.flatMap((line, index) => (titles.has(line.trim()) ? [index] : []));
    if (starts.length !== 1) return null;
    const start = starts[0] + 1,
        next = lines.findIndex((line, index) => index >= start && /^#{1,2}\s/.test(line.trim()));
    return (
        lines
            .slice(start, next < 0 ? undefined : next)
            .join('\n')
            .trim() || null
    );
}

export interface ExportReceipt {
    /** 实际交给浏览器下载（或另存为）的文件名，按顺序。 */
    files: string[];
    /** 这次打出的包的 manifest 依赖；不是游戏包或内容包时为 null。 */
    dependencies: string[] | null;
    installation: ExportPackageInstallation | null;
    /** 这次导出时已被删除、没有打进包的单件资源。 */
    removedResources: readonly RemovedFromPackage[];
    /** 本地地图工坊装进档案后，开着的游戏怎么处理这次导出；网站上与没装进档案时为 null。 */
    reload: ReloadOutcome | null;
    /** 这次打出的单件内容包用到的号；作品把它记进自己的 `contentIds`，下次导出同一作品号不变。 */
    contentIds: WorkContentIds | null;
    /** 这次发布到社区的作品；没发布时为 null。完成页按它写「已发布」并给去社区的链接。 */
    published: {id: string; kind: ProjectKind} | null;
}

let active: ExportReceipt | null = null;

/** 跑一个导出去处，返回它这一次的回执。`settled` 在成功和失败时都拿到回执：包已打出、后面一步（例如装进档案）失败时，
 *  作品照样要记下包里用的号。 */
export async function collectExportReceipt(run: () => Promise<unknown>, settled?: (receipt: ExportReceipt) => void): Promise<ExportReceipt> {
    const receipt: ExportReceipt = {files: [], dependencies: null, installation: null, removedResources: [], reload: null, contentIds: null, published: null};
    active = receipt;
    const unwatch = watchDownloads(noteExportFile);
    try {
        await run();
        return receipt;
    } finally {
        unwatch();
        if (active === receipt) active = null;
        settled?.(receipt);
    }
}

/** 一个文件交给了浏览器下载；不在导出向导里（例如作品库的备份）时什么也不做。 */
export function noteExportFile(name: string) {
    active?.files.push(name);
}

/** 作品已发布到社区。 */
export function notePublished(published: {id: string; kind: ProjectKind}) {
    if (active) active.published = {...published};
}

/** 打好的包在 manifest 里声明的依赖。 */
export function noteExportDependencies(dependencies: readonly string[]) {
    if (active) active.dependencies = [...dependencies];
}

/** Snapshot the producer's result. Absent facts stay unknown, including on older/missing replies. */
export function noteExportPackageInstallation(installation: ExportPackageInstallation | null | undefined) {
    if (active) active.installation = installation ? {...installation} : null;
}

/** 这次导出时已被删除、没有打进包的资源。 */
export function noteExportRemovedResources(removed: readonly RemovedFromPackage[]) {
    if (active && removed.length) active.removedResources = [...active.removedResources, ...removed];
}

/** 打好的单件内容包用到的号（离线是本机号，联网或发布时是网站发的正式号）。 */
export function noteExportContentIds(ids: Readonly<WorkContentIds>) {
    if (active) active.contentIds = {...ids};
}

/** 开着的游戏对这次装进档案的导出的回答（I-RELOAD 交接）。 */
export function noteExportReload(reload: ReloadOutcome) {
    if (active) active.reload = reload;
}
