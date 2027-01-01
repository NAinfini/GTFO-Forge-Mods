// 在本地地图工坊里换上工坊的宿主端口（FORGE-FRAMEWORK §3.7），网站入口在读任何端口之前调用一次；网站里没有 window.forgeHost，什么都不做。
// 作品库：全部作品存成工坊数据目录里的文件。Rundown 一件一个文件（desktop-rundowns.ts）；房间、行为、敌人与各记录库的库代码和网站同一份，
// 底下的表换成作品文件（desktop-tables.ts）。工作线程没有宿主桥：页面把作品文件的读写经一个消息口借给它（shareHostWithWorker）。
// 导出：「下载安装包」存成作者选的文件；「装进游戏」把包装进所选档案，开着的游戏随即换上（I-RELOAD）。模型资源照旧取：工坊的页面协议把 /assets 与 /data
// 转发到线上并在本机缓存。
import {t} from './i18n/i18n.ts';
import {noteExportFile, noteExportReload} from './editor/export-receipt.ts';
import {saveForCommand} from './lib/command-saves.ts';
import {desktopHost, type ForgeHost, type WorkFiles} from './desktop-host.ts';
import {installHostPorts, worksOver, type WorkStorage, type WorkTables} from './host-ports.ts';
import {installRecycleBin} from '../forge/storage/recycle-bin.ts';
import {desktopIdentities} from './storage/desktop-identities.ts';
import {isRecord} from '../forge/json.ts';
import type {DesktopLayout} from './storage/desktop-tables.ts';

const named = (value: unknown) => (isRecord(value) && typeof value.name === 'string' ? value.name : undefined);
const recordName = (value: unknown) => (isRecord(value) ? (named(value.data) ?? (typeof value.id === 'string' ? value.id : undefined)) : undefined);
const recordStores = ['weapon', 'enemy-preset', 'audio', 'model', 'imported-model', 'animation'] as const;
/** Which work files each library's tables are: a room is one file (its head, draft head and draft), its immutable revisions and parts
 *  are internal rows; every behavior, enemy and record is its own file. */
const layouts: Record<keyof WorkTables, [string, DesktopLayout]> = {
    rooms: [
        'rooms',
        {
            heads: {kind: 'room', group: true, name: named, trash: true},
            draftHeads: {kind: 'room', group: true, name: named, trash: true},
            drafts: {kind: 'room', group: true, trash: true},
            rooms: {kind: 'room-revision', trash: false},
            resources: {kind: 'room-part', trash: false}
        }
    ],
    behaviors: ['behaviors', {documents: {kind: 'behavior', keyPath: 'id', name: named, trash: true}}],
    enemies: ['enemies', {drafts: {kind: 'enemy', keyPath: 'id', name: named, trash: true}}],
    records: [
        'records',
        {
            ...Object.fromEntries(recordStores.map(store => [store, {kind: store, keyPath: 'id', name: recordName, trash: true}])),
            catalog: {catalogOf: recordStores}
        }
    ]
};

/** Every work library over the workshop's work files. */
function desktopWorks(works: WorkFiles, log: (detail: string) => void): WorkStorage {
    let module: Promise<typeof import('./storage/desktop-tables.ts')> | undefined;
    const table =
        ([name, layout]: [string, DesktopLayout]) =>
        async () =>
            (await (module ??= import('./storage/desktop-tables.ts'))).openDesktopDatabase(works, name, layout, log);
    return {
        ...worksOver({rooms: table(layouts.rooms), behaviors: table(layouts.behaviors), enemies: table(layouts.enemies), records: table(layouts.records)}),
        rundowns: {
            open: async () => (await import('./storage/desktop-rundowns.ts')).openDesktopRundowns(works),
            heads: async () => (await import('./storage/desktop-rundowns.ts')).listDesktopRundownHeads(works),
            sizes: async () => (await import('./storage/desktop-rundowns.ts')).listDesktopRundownSizes(works)
        }
    };
}

export function installDesktopHostPorts(): void {
    const host = desktopHost();
    if (!host) return;
    const log = (detail: string) => host.appLog('works', detail);
    const recycle = () => import('./storage/desktop-recycle.ts');
    installRecycleBin(async () => (await recycle()).desktopRecycleBin(host.recycle));
    void recycle()
        .then(module => module.moveBrowserRecycleBin(host.recycle))
        .catch(error => log(`the old recycle bin was not moved: ${error instanceof Error ? error.message : String(error)}`));
    installHostPorts({
        works: desktopWorks(host.works, log),
        identities: desktopIdentities(host.identities, localStorage, log),
        // 「下载安装包」：存成作者选的文件（页面命令不问，存到它给的路径或导出文件夹），可以发给别人；装进档案只走「装进游戏」（installForReload）。
        exportTarget: async (archive, filename) => {
            const path = await (saveForCommand(archive, filename) ?? host.saveFile(archive, filename, true));
            if (path === null) throw Error(t('mapPackageUi.saveCancelled'));
            noteExportFile(path);
        }
    });
}

export async function installForReload(archive: Uint8Array<ArrayBuffer>, filename: string, dependencies?: readonly string[]): Promise<void> {
    const host = desktopHost();
    if (!host) throw Error(t('mapPackageUi.reloadWorkshopOnly'));
    const result = await host.install(archive, filename, dependencies);
    if (!result.ok)
        throw Error(
            result.code === 'mtfo-root-conflict' ? t('mapPackageUi.mtfoRootConflict', {folder: result.detail ?? '', saved: result.saved ?? ''}) : result.message
        );
    noteExportFile(t('mapPackageUi.installedInProfile', {file: filename, profile: result.profile}));
    if (!result.nativeOnly) {
        if (result.forge === 'installed') noteExportFile(t('mapPackageUi.forgePackagesInstalled'));
        if (result.forge === 'not-installed') noteExportFile(t('mapPackageUi.forgePackagesNotInstalled', {detail: result.forgeDetail ?? ''}));
        if (result.reload) return noteExportReload(result.reload);
    }
    noteExportFile(t('mapPackageUi.nativeInstallRestart'));
}

type WorkCall = {call: number; method: keyof WorkFiles; args: unknown[]};
type WorkReply = {call: number} & ({ok: true; value: unknown} | {ok: false; message: string});
const PORT = 'forgeHostWorks';

/** Lends a worker this page's work files (call right after creating a worker that opens a work library). Outside the workshop
 *  it does nothing and the worker uses the browser's storage like the page. */
export function shareHostWithWorker(worker: Worker): Worker {
    const host: ForgeHost | undefined = desktopHost();
    if (!host) return worker;
    const channel = new MessageChannel();
    channel.port1.onmessage = ({data}: MessageEvent<WorkCall>) => {
        void (async () => {
            try {
                const method = host.works[data.method] as (...args: unknown[]) => Promise<unknown>;
                channel.port1.postMessage({call: data.call, ok: true, value: await method(...data.args)} satisfies WorkReply);
            } catch (error) {
                channel.port1.postMessage({call: data.call, ok: false, message: error instanceof Error ? error.message : String(error)} satisfies WorkReply);
            }
        })();
    };
    worker.postMessage({[PORT]: channel.port2}, [channel.port2]);
    return worker;
}

/** The worker side, called at the top of the worker module before it answers anything: when the page lent its work files, the
 *  worker's libraries use them. The lending message is consumed here, so the worker's own handler never sees it. */
export function installWorkerHostPorts(): void {
    const scope = globalThis as unknown as {addEventListener(type: 'message', listener: (event: MessageEvent) => void): void};
    scope.addEventListener('message', event => {
        if (!isRecord(event.data) || !(event.data[PORT] instanceof MessagePort)) return;
        event.stopImmediatePropagation();
        const port = event.data[PORT],
            pending = new Map<number, {resolve: (value: unknown) => void; reject: (error: unknown) => void}>();
        let calls = 0;
        port.onmessage = ({data}: MessageEvent<WorkReply>) => {
            const call = pending.get(data.call);
            pending.delete(data.call);
            if (data.ok) call?.resolve(data.value);
            else call?.reject(Error(data.message));
        };
        const remote =
            (method: keyof WorkFiles) =>
            (...args: unknown[]) =>
                new Promise((resolve, reject) => {
                    const call = ++calls;
                    pending.set(call, {resolve, reject});
                    port.postMessage({call, method, args} satisfies WorkCall);
                });
        const methods: (keyof WorkFiles)[] = ['list', 'readAll', 'commit', 'read', 'raw', 'write', 'remove', 'restoreRaw'];
        const works = Object.fromEntries(methods.map(method => [method, remote(method)])) as unknown as WorkFiles;
        installHostPorts({works: desktopWorks(works, detail => console.warn('works: ' + detail))});
    });
}
