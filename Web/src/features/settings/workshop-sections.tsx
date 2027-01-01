import {useEffect, useState, type ReactNode} from 'react';
import {queryOptions, useQuery, useQueryClient} from '@tanstack/react-query';
import {Bot, Cable, Copy, FolderOpen, FolderPlus, Gamepad2, HardDriveDownload, Info, Trash2, Wrench} from 'lucide-react';
import {
    desktopHost,
    type ChosenProfile,
    type DesktopFolder,
    type DesktopState,
    type OfflinePackAction,
    type OfflinePackState,
    type PackProgress,
    type ProfilePackage
} from '../../shared/desktop-host.ts';
import {errorMessage, isRecord} from '../../forge/json.ts';
import {refusalText, rejoinText} from '../../shared/editor/reload-text.ts';
import {TrialPackageList, useTrialPackages} from '../../shared/editor/trial-packages.tsx';
import {chosenProfile, GameProfileSelect, useWorkshopState, workshopStateQuery as stateQuery} from '../../shared/editor/workshop-state.tsx';
import {formatBytes} from '../../shared/i18n/format.ts';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {confirm} from '../../shared/ui/alert-dialog.tsx';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {Progress} from '../../shared/ui/progress.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {Group, Row} from './settings-parts.tsx';

// 设置页里只在地图工坊出现的几段：游戏档案、连接、离线资源、AI 控制、存储位置和更新。值都在工坊那边（desktopState），这里只显示和改它；
// 别处改了（命令行、装进游戏、下载进度）工坊会发事件，这里跟着变。

const tr = (key: string, params?: Record<string, unknown>) => t('workshopApp.' + key, params);
const host = () => desktopHost()!;
const updateQuery = queryOptions({queryKey: ['settings', 'desktop-update'], queryFn: () => host().updateState(), networkMode: 'always'});
const lastReloadQuery = queryOptions({queryKey: ['settings', 'last-reload'], queryFn: () => host().lastReload(), staleTime: 0, networkMode: 'always'});
const cacheQuery = queryOptions({queryKey: ['settings', 'desktop-cache'], queryFn: () => host().cacheSize(), staleTime: 0, networkMode: 'always'});
/** 设置页另外要的：更新的进度、离线包下完的通知，打开时向网站问一次离线包清单和新版本。 */
export function useSettingsState(): {state: DesktopState | undefined; error: Error | null} {
    const client = useQueryClient();
    useEffect(() => {
        const app = host();
        const stop = app.onDesktopEvent(event => {
            if (event.kind === 'update') client.setQueryData(updateQuery.queryKey, event.update);
            else if (event.kind === 'cache') void client.invalidateQueries({queryKey: cacheQuery.queryKey});
            else if (event.kind === 'pack' && event.end === 'done') notify(tr('packDone', {name: packName(event.id)}), {type: 'success'});
        });
        const askSite = async () => {
            const state = await app.desktopState(true);
            // 打开时先读的那次不带清单，可能回来得更晚，不让它盖掉这次的。
            await client.cancelQueries({queryKey: stateQuery.queryKey});
            client.setQueryData(stateQuery.queryKey, state);
            if (!state.offlineMode) await app.checkUpdate();
        };
        askSite().catch((error: unknown) => app.appLog('settings', errorMessage(error)));
        return stop;
    }, [client]);
    return useWorkshopState();
}

/** 一次只跑一个动作；没成的原因弹出来。 */
function useAction() {
    const [busy, setBusy] = useState<string | null>(null);
    const run = async (name: string, work: () => Promise<unknown>) => {
        setBusy(name);
        try {
            await work();
        } catch (error) {
            notify(errorMessage(error));
        } finally {
            setBusy(null);
        }
    };
    return {busy, run};
}

const packageTone: Record<ProfilePackage['state'], 'ok' | 'neutral' | 'warn'> = {current: 'ok', newer: 'ok', own: 'neutral', differs: 'warn', missing: 'warn'};

function Check({
    name,
    version,
    tone,
    state,
    help
}: {
    name: string;
    version?: string | null;
    tone: 'ok' | 'neutral' | 'warn' | 'danger';
    state: string;
    help?: string;
}) {
    return (
        <li className="flex min-h-9 min-w-0 items-center gap-3 text-ui-sm">
            <span className="min-w-0 flex-1 truncate text-fg-1">{name}</span>
            <span className="font-mono text-fg-3 tabular-nums">{version}</span>
            <span className="flex min-w-32 items-center justify-end gap-1">
                <Badge variant={tone} size="md">
                    {state}
                </Badge>
                {help && <FieldHelp text={help} label={t('sharedUi.help.label')} />}
            </span>
        </li>
    );
}

function profileBadge(state: DesktopState): ReactNode {
    const {profile} = state;
    if (!profile)
        return (
            <Badge variant="warn" size="md">
                {tr('notChosen')}
            </Badge>
        );
    if ('unavailable' in profile)
        return (
            <Badge variant="danger" size="md">
                {tr('profileUnreadable')}
            </Badge>
        );
    if (profile.ready)
        return (
            <Badge variant="ok" size="md">
                {tr(!profile.hasForge ? 'readyMtfo' : profile.packages.some(row => !row.shipped) ? 'readyDev' : 'ready')}
            </Badge>
        );
    const lacks = profile.missing[0] ?? profile.packages.find(row => !row.shipped && !row.version)?.name;
    return lacks ? (
        <Badge variant="danger" size="md">
            {tr('lacks', {name: lacks})}
        </Badge>
    ) : (
        <Badge variant="warn" size="md">
            {tr('needsRepair')}
        </Badge>
    );
}

function ProfileChecks({profile}: {profile: ChosenProfile}) {
    return (
        <ul className="m-0 grid list-none grid-cols-2 gap-x-8 p-0 py-3 max-[1180px]:grid-cols-1">
            <Check name="BepInEx" tone={profile.hasBepInEx ? 'ok' : 'danger'} state={tr(profile.hasBepInEx ? 'installed' : 'notInstalled')} />
            {profile.hasForge &&
                profile.packages.map(row => (
                    <Check
                        key={row.name}
                        name={row.name}
                        version={row.version}
                        tone={packageTone[row.state]}
                        state={tr('state.' + row.state)}
                        help={row.shipped && row.state !== 'current' ? tr('shipped', {version: row.shipped}) : undefined}
                    />
                ))}
            {profile.dependencies
                .filter(row => row.version || !row.optional)
                .map(row => (
                    <Check
                        key={row.package}
                        name={row.name}
                        version={row.version}
                        tone={row.ok ? 'ok' : 'danger'}
                        state={tr(row.ok ? 'installed' : row.version ? 'tooOld' : 'notInstalled')}
                    />
                ))}
        </ul>
    );
}

function Trials({profile}: {profile: string}) {
    const {data: rows = [], error} = useTrialPackages(profile);
    if (error) return <InlineNotice tone="danger" className="my-3" title={errorMessage(error)} />;
    if (!rows.length) return null;
    return (
        <div className="py-2.5">
            <TrialPackageList
                profile={profile}
                rows={rows}
                heading={
                    <>
                        {tr('trials')}
                        <Badge size="md">{rows.length}</Badge>
                        <FieldHelp text={tr('trialsHelp')} label={t('sharedUi.help.label')} />
                    </>
                }
            />
        </div>
    );
}

/** 游戏上次对「装进游戏」的回答：BepInEx/forge-reload/result.json 原样，写成和导出窗口同一句话。 */
function LastReload() {
    const last = useQuery(lastReloadQuery).data;
    const text = (value: unknown) => (typeof value === 'string' ? value : '');
    let answer = tr('lastReloadNone'),
        tone: 'ok' | 'warn' | null = null;
    if (last?.status === 'leaving') answer = tr('lastReloadLeaving');
    else if (last?.status === 'committed') {
        const rejoin = isRecord(last.rejoin) ? last.rejoin : {};
        answer = rejoinText({state: text(rejoin.state), level: text(rejoin.level), detail: text(rejoin.detail)}) ?? t('editorShell.reload.committed');
        tone = rejoin.state === 'failed' ? 'warn' : 'ok';
    } else if (last) {
        answer = refusalText({code: text(last.code), detail: text(last.detail)});
        tone = 'warn';
    }
    const written = text(last?.written);
    return (
        <Row label={tr('lastReload')} help={tr('lastReloadHelp')} sub={written && new Date(written).toLocaleString(languageTag())}>
            <span className={'max-w-[60%] text-right text-ui-sm ' + (tone === 'ok' ? 'text-ok-ink' : tone === 'warn' ? 'text-warn' : 'text-fg-3')}>
                {answer}
            </span>
        </Row>
    );
}

export function ProfileSection({state}: {state: DesktopState}) {
    const client = useQueryClient();
    const {busy, run} = useAction();
    const {profile, profiles} = state;
    const chosen = chosenProfile(state);
    const path = chosen?.path ?? '';
    const recheck = () => client.invalidateQueries({queryKey: ['settings']});
    const repair = chosen?.canRepair && (
        <Button
            size="sm"
            disabled={!!busy}
            loading={busy === 'repair'}
            onClick={() =>
                void run('repair', async () => {
                    await host().repairProfile();
                    notify(tr('repaired'), {type: 'success'});
                })
            }
        >
            <Wrench />
            {tr(busy === 'repair' ? 'repairing' : chosen.hasForge ? 'repair' : 'installForge')}
        </Button>
    );
    const again = (
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run('recheck', recheck)}>
            {tr('recheck')}
        </Button>
    );
    return (
        <Group id="settings-profile" icon={Gamepad2} title={tr('profile')} status={profileBadge(state)}>
            <div className="flex flex-wrap items-center gap-3 py-4">
                <div className="min-w-60 flex-1">
                    <GameProfileSelect state={state} label={tr('profile')} empty={tr(profiles.length ? 'profileChoose' : 'profileNone')} disabled={!!busy} />
                </div>
                <Button variant="outline" disabled={!!busy} onClick={() => void run('add', () => host().addProfile())}>
                    <FolderPlus />
                    {tr('profileAdd')}
                </Button>
            </div>
            {chosen && <p className="m-0 py-2 font-mono text-ui-sm text-fg-3 wrap-anywhere">{chosen.path}</p>}
            {profile && !chosen && (
                <InlineNotice
                    tone="danger"
                    className="my-3"
                    title={tr('profileUnreadable')}
                    description={'unavailable' in profile ? profile.unavailable : undefined}
                    action={again}
                />
            )}
            {chosen && (
                <div className="grid gap-3 py-1">
                    <ProfileChecks profile={chosen} />
                    {chosen.missing.length > 0 ? (
                        <InlineNotice
                            tone="warn"
                            className="mb-3"
                            title={tr('missingHelp', {packages: chosen.missing.join(', ')})}
                            action={
                                <span className="flex gap-2">
                                    {again}
                                    {chosen.hasForge && repair}
                                </span>
                            }
                        />
                    ) : (
                        repair && (
                            <InlineNotice
                                tone={chosen.hasForge ? 'warn' : 'info'}
                                className="mb-3"
                                title={tr(chosen.hasForge ? 'needsRepair' : 'forgeOptional')}
                                action={repair}
                            />
                        )
                    )}
                </div>
            )}
            {path && <Trials profile={path} />}
            <LastReload />
        </Group>
    );
}

export function ConnectionSection({state}: {state: DesktopState}) {
    const client = useQueryClient();
    const {busy, run} = useAction();
    const [site, setSite] = useState(state.site),
        [invalid, setInvalid] = useState(false);
    const save = () => {
        const next = site.trim();
        if (next === state.site) return setInvalid(false);
        void run('site', async () => {
            try {
                await host().setSite(next);
                setInvalid(false);
                notify(tr('siteSaved'), {type: 'success'});
            } catch {
                setInvalid(true);
                throw Error(tr('siteInvalid'));
            }
        });
    };
    return (
        <Group id="settings-connection" icon={Cable} title={tr('connection')}>
            <Row id="setting-offline" label={tr('offlineMode')} help={tr('offlineModeHelp')}>
                <Switch
                    id="setting-offline"
                    checked={state.offlineMode}
                    disabled={!!busy}
                    onCheckedChange={on =>
                        void run('offline', async () => {
                            await host().setOfflineMode(on);
                            if (!on) client.setQueryData(stateQuery.queryKey, await host().desktopState(true));
                        })
                    }
                />
            </Row>
            <Row id="setting-site" label={tr('site')}>
                <Input
                    id="setting-site"
                    className="w-72 font-mono"
                    value={site}
                    spellCheck={false}
                    aria-invalid={invalid || undefined}
                    disabled={state.offlineMode}
                    onChange={event => setSite(event.target.value)}
                    onBlur={save}
                    onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
                />
            </Row>
        </Group>
    );
}

const packNames: Record<string, string> = {base: 'packs.base', models: 'packs.models', audio: 'packs.audio'};
const packName = (id: string) => (packNames[id] ? tr(packNames[id]) : id);
function packStatus(pack: OfflinePackState, baseOutdated: boolean): string {
    const {active, installed, installedBytes, installedEntries, updateAvailable, otherBuild, downloadBytes, partialBytes} = pack;
    if (active) {
        if (active.phase === 'verifying') return tr('packVerifying');
        const amount = formatBytes(active.received) + ' / ' + formatBytes(active.total);
        if (active.phase === 'importing') return [tr('packImporting'), amount].join(' ');
        return [amount, active.bytesPerSecond && formatBytes(active.bytesPerSecond) + '/s'].filter(Boolean).join(' · ');
    }
    return [
        installed
            ? tr('packInstalled', {size: formatBytes(installedBytes), count: installedEntries.toLocaleString(languageTag())})
            : downloadBytes
              ? tr('packSize', {size: formatBytes(downloadBytes)})
              : tr('packNotInstalled'),
        installed && (updateAvailable ? tr('packUpdate') : otherBuild && !baseOutdated && tr('packOtherHelp')),
        partialBytes > 0 && tr('packPartial', {size: formatBytes(partialBytes)})
    ]
        .filter(Boolean)
        .join(' · ');
}
/** 网站上有、本机没有或旧了。 */
const lacksPack = (pack: OfflinePackState) => pack.downloadBytes !== null && (!pack.installed || pack.updateAvailable);
const sum = (packs: OfflinePackState[], of: (pack: OfflinePackState) => number) => packs.reduce((total, pack) => total + of(pack), 0);
const percent = ({received, total}: Pick<PackProgress, 'received' | 'total'>) => (total > 0 ? Math.min(100, (received / total) * 100) : null);

function Pack({pack, state}: {pack: OfflinePackState; state: DesktopState}) {
    const {busy, run} = useAction();
    const act = (action: OfflinePackAction) => run(action, () => host().offlinePack(pack.id, action));
    const title = packName(pack.id);
    const {active} = pack;
    const baseOutdated = state.offlinePacks.some(row => row.id === 'base' && row.updateAvailable);
    const fetchable = !state.offlineMode && lacksPack(pack);
    return (
        <div data-pack={pack.id} data-pack-phase={active?.phase ?? (pack.installed ? 'installed' : 'missing')}>
            <Row
                label={title}
                help={packNames[pack.id] && tr(packNames[pack.id] + 'Help')}
                sub={<span className="tabular-nums">{packStatus(pack, baseOutdated)}</span>}
            >
                <span className="flex shrink-0 gap-2">
                    {active ? (
                        active.phase === 'downloading' && (
                            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act('pause')}>
                                {tr('packPause')}
                            </Button>
                        )
                    ) : (
                        <>
                            {fetchable && (
                                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act('download')}>
                                    <HardDriveDownload />
                                    {tr(pack.partialBytes > 0 ? 'packResume' : pack.installed ? 'packUpdateNow' : 'packDownload')}
                                </Button>
                            )}
                            {pack.partialBytes > 0 && (
                                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act('discard')}>
                                    {tr('packDiscard')}
                                </Button>
                            )}
                            {pack.installed && (
                                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act('delete')}>
                                    <Trash2 />
                                    {tr('delete')}
                                </Button>
                            )}
                        </>
                    )}
                </span>
            </Row>
            {active && <Progress className="pb-4" aria-label={title} value={active.phase === 'verifying' ? null : percent(active)} />}
            {pack.lastError && !active && <InlineNotice tone="danger" className="mb-3" title={pack.lastError} />}
        </div>
    );
}

/** 三份一起：总大小、还差多少，一个按钮全部下载、更新或暂停。 */
function AllPacks({state}: {state: DesktopState}) {
    const {busy, run} = useAction();
    const packs = state.offlinePacks;
    const downloading = packs.filter(pack => pack.active?.phase === 'downloading');
    const wanted = state.offlineMode ? [] : packs.filter(pack => !pack.active && lacksPack(pack));
    const known = packs.every(pack => pack.installed || pack.downloadBytes);
    const size = formatBytes(sum(packs, pack => pack.downloadBytes ?? pack.installedBytes));
    const left = sum([...downloading, ...wanted], pack => (pack.downloadBytes ?? 0) - (pack.active?.received ?? pack.partialBytes));
    const forAll = (action: OfflinePackAction, rows: OfflinePackState[]) =>
        run(action, async () => {
            const failed = (await Promise.allSettled(rows.map(pack => host().offlinePack(pack.id, action)))).find(result => result.status === 'rejected');
            if (failed) throw failed.reason;
        });
    return (
        <Row
            label={tr('packsAll')}
            sub={
                known ? (
                    <span className="tabular-nums">{left > 0 ? tr('packsLeft', {size, left: formatBytes(left)}) : tr('packsTotal', {size})}</span>
                ) : (
                    state.offlineMode && tr('host.offlineMode')
                )
            }
        >
            {downloading.length ? (
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void forAll('pause', downloading)}>
                    {tr('packsPauseAll')}
                </Button>
            ) : (
                wanted.length > 0 && (
                    <Button size="sm" disabled={!!busy} onClick={() => void forAll('download', wanted)}>
                        <HardDriveDownload />
                        {tr(wanted.every(pack => pack.installed) ? 'packsUpdateAll' : 'packsDownloadAll')}
                    </Button>
                )
            )}
        </Row>
    );
}

function packsBadge(packs: OfflinePackState[]) {
    const count = packs.filter(pack => pack.installed).length;
    const [variant, text] = packs.some(pack => pack.updateAvailable)
        ? (['warn', 'packUpdate'] as const)
        : packs.some(pack => pack.otherBuild)
          ? (['warn', 'packOther'] as const)
          : ([count === packs.length ? 'ok' : 'neutral', count ? 'packsCount' : 'packNotInstalled'] as const);
    return (
        <Badge variant={variant} size="md">
            {tr(text, {count, total: packs.length})}
        </Badge>
    );
}

function OpenFolder({folder}: {folder: DesktopFolder}) {
    return <IconButton size="icon-sm" variant="outline" label={tr('openFolder')} icon={<FolderOpen />} onClick={() => void host().openFolder(folder)} />;
}

export function OfflineSection({state}: {state: DesktopState}) {
    const client = useQueryClient();
    const {busy, run} = useAction();
    const refresh = () => run('refresh', async () => client.setQueryData(stateQuery.queryKey, await host().desktopState(true)));
    return (
        <Group id="settings-offline" icon={HardDriveDownload} title={tr('packs')} status={packsBadge(state.offlinePacks)}>
            {state.listError && !state.offlineMode && (
                <InlineNotice
                    tone="warn"
                    className="my-3"
                    title={tr('packListError')}
                    action={
                        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void refresh()}>
                            {tr('retry')}
                        </Button>
                    }
                />
            )}
            <AllPacks state={state} />
            {state.offlinePacks.map(pack => (
                <Pack key={pack.id} pack={pack} state={state} />
            ))}
            <Row label={tr('packFolder')} sub={state.folders.packs}>
                <span className="flex shrink-0 gap-2">
                    <OpenFolder folder="packs" />
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run('import', () => host().importOfflinePack())}>
                        {tr('packImport')}
                    </Button>
                    {!state.offlineMode && (
                        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void refresh()}>
                            {tr('packRefresh')}
                        </Button>
                    )}
                </span>
            </Row>
        </Group>
    );
}

export function AiSection({state}: {state: DesktopState}) {
    const {busy, run} = useAction();
    return (
        <Group id="settings-ai" icon={Bot} title={tr('ai')}>
            <Row id="setting-ai" label={tr('aiAllow')} help={tr('aiAllowHelp')}>
                <Switch id="setting-ai" checked={state.aiControl} disabled={!!busy} onCheckedChange={on => void run('ai', () => host().setAiControl(on))} />
            </Row>
            <Row label={tr('aiCommand')} sub={<span className="font-mono">{state.aiCommand}</span>}>
                <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    onClick={() =>
                        void run('copy', async () => {
                            await navigator.clipboard.writeText(state.aiInstructions);
                            notify(tr('copied'), {type: 'success'});
                        })
                    }
                >
                    <Copy />
                    {tr('aiCopy')}
                </Button>
            </Row>
        </Group>
    );
}

/** 存储一段里只有工坊才有的两行：数据文件夹在哪、下载缓存占多少。 */
export function StorageRows({state}: {state: DesktopState}) {
    const client = useQueryClient();
    const {busy, run} = useAction();
    const cache = useQuery(cacheQuery).data;
    const move = () =>
        run('move', async () => {
            const moved = await host().moveDataFolder();
            if (!moved) return;
            if (!moved.ok) throw Error(tr('moveFailed.' + moved.reason, {detail: moved.detail ?? ''}));
            if (moved.leftover)
                await confirm({title: tr('moveLeftoverTitle'), message: tr('moveLeftover', {path: moved.leftover}), confirmLabel: tr('moveOk')});
            // 作品和设置都是新文件夹里的了。
            window.location.reload();
        });
    return (
        <>
            <Row label={tr('dataFolder')} help={tr('dataFolderHelp')} sub={state.folders.data}>
                <span className="flex shrink-0 gap-2">
                    <OpenFolder folder="data" />
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void move()}>
                        {tr(busy === 'move' ? 'moving' : 'move')}
                    </Button>
                </span>
            </Row>
            <Row
                label={tr('downloadCache')}
                help={tr('downloadCacheHelp')}
                sub={
                    cache && (cache.files ? tr('cacheValue', {size: formatBytes(cache.bytes), count: cache.files.toLocaleString(languageTag())}) : tr('empty'))
                }
            >
                <span className="flex shrink-0 gap-2">
                    <OpenFolder folder="cache" />
                    <Button
                        size="sm"
                        variant="outline"
                        disabled={!!busy || !cache?.files}
                        onClick={() =>
                            void run('cache', async () => {
                                await host().clearCache();
                                await client.invalidateQueries({queryKey: cacheQuery.queryKey});
                                notify(tr('cacheCleared'), {type: 'success'});
                            })
                        }
                    >
                        <Trash2 />
                        {tr('clearCache')}
                    </Button>
                </span>
            </Row>
        </>
    );
}

export function UpdateSection({state}: {state: DesktopState}) {
    const {busy, run} = useAction();
    const update = useQuery(updateQuery).data ?? {phase: 'idle' as const};
    const {phase} = update;
    const notice = phase === 'available' || phase === 'portable' ? update.notice : undefined;
    const sub =
        phase === 'available'
            ? tr('updateAvailable', {version: update.version})
            : phase === 'portable'
              ? [tr('updateAvailable', {version: update.version}), tr('updatePortable')].join(' · ')
              : phase === 'downloading'
                ? tr('updateDownloading', {version: update.version})
                : phase === 'ready'
                  ? tr('updateReady', {version: update.version})
                  : tr('update' + phase[0].toUpperCase() + phase.slice(1));
    return (
        <Group id="settings-update" icon={Info} title={tr('update')}>
            <Row label={`Forge ${state.version} · ${tr('edition.' + state.edition)}`} sub={<span data-update={phase}>{sub}</span>}>
                {phase === 'available' ? (
                    <Button size="sm" disabled={!!busy} onClick={() => void run('download', () => host().downloadUpdate())}>
                        {tr('updateDownload')}
                    </Button>
                ) : phase === 'ready' ? (
                    <Button size="sm" disabled={!!busy} onClick={() => void run('install', () => host().installUpdate())}>
                        {tr('updateInstall')}
                    </Button>
                ) : phase === 'downloading' || phase === 'dev' ? null : (
                    <Button size="sm" variant="outline" disabled={!!busy || phase === 'checking'} onClick={() => void run('check', () => host().checkUpdate())}>
                        {tr('updateCheck')}
                    </Button>
                )}
            </Row>
            {phase === 'downloading' && <Progress className="py-4" aria-label={sub} showValue value={percent(update)} />}
            {notice && <InlineNotice tone="info" className="my-3" title={notice.message} description={notice.detail} />}
        </Group>
    );
}

/** 第一次打开工坊：准备好一个游戏档案，在下面选中它。 */
export function Welcome({state, onDone}: {state: DesktopState; onDone: () => void}) {
    const {busy, run} = useAction();
    return (
        <section className="min-w-0 rounded-overlay border border-accent-line bg-panel px-6 py-5" data-welcome="">
            <h2 className="m-0 text-section text-fg-1">{tr('welcome')}</h2>
            <ol className="m-0 mt-3 grid gap-1.5 pl-5 text-ui text-fg-2">
                <li>{tr('welcomeManager')}</li>
                <li>{tr('welcomeMods')}</li>
                <li>{tr('welcomeChoose')}</li>
            </ol>
            <div className="mt-4 flex justify-end">
                <Button
                    disabled={!!busy}
                    variant={state.profile ? 'default' : 'outline'}
                    onClick={() =>
                        void run('done', async () => {
                            await host().finishWelcome();
                            onDone();
                        })
                    }
                >
                    {tr('welcomeStart')}
                </Button>
            </div>
        </section>
    );
}
