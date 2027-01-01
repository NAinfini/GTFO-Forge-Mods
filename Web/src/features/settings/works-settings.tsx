import React, {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Link} from '@tanstack/react-router';
import {useMutation, useQuery, useQueryClient, type QueryClient} from '@tanstack/react-query';
import {Download, Upload, Trash2, Recycle, Layers} from 'lucide-react';
import {SelectField} from '@/shared/ui/select.tsx';
import {Button} from '@/shared/ui/button.tsx';
import {confirm} from '@/shared/ui/alert-dialog.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {t, languageTag} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {getPreferences, onPreferencesChange} from '../../shared/lib/preferences.ts';
import {backupFileAccept, ProjectFileExtension} from '../../shared/storage/project-file.ts';
import {restoreBackupWithPrompts} from '../../shared/editor/backup-restore.ts';
import {onWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import {InlineNotice} from '@/shared/ui/inline-notice.tsx';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {equipmentNameSchema} from '../../forge/equipment/equipment-authoring.ts';
import {openRecycleBin, RECYCLE_DAYS} from '../../forge/storage/recycle-bin.ts';
import {persistentStorageStatus} from '../../forge/storage/database.ts';
import {workKinds, type WorkCategory} from '../../shared/storage/work-kinds.ts';
import {SettingsRow, SettingsBlock, SettingsActions} from './settings-section.tsx';
import {update} from './settings-parts.tsx';
import {LocalDataInfo} from './local-data-info.tsx';
import {LocalWorkSizes, localWorkSizesQuery} from './local-work-sizes.tsx';
import {contentLooks, type Look} from '../../shared/visual/kinds.ts';
import {IconTile, StatTile} from '../../shared/visual/pieces.tsx';
import {Donut} from '../../shared/visual/donut.tsx';
import {readEquipment, deleteEquipment, saveAllBackup} from './settings-data.ts';
import {lastBackup, backupDue, type BackupKind} from '../../shared/storage/backup-record.ts';
import {formatBytes} from '../../shared/i18n/format.ts';
import {inWorkshop} from '../../shared/desktop-host.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('settings.' + key, params);
// 地图工坊里作品是数据目录里的文件，删掉的文件进系统回收站；浏览器的长期保存许可不适用。
const workshop = inWorkshop();
/** Where works live decides the sentence: the browser's wording on the website, the workshop's inside the workshop. */
const hostText = (browser: string, desktop: string) => tr(workshop ? desktop : browser);
// Backup times are a device preference in localStorage; the snapshot is a string so it stays stable between reads.
const backupEvents = ['focus', 'storage', 'forge-backup-changed'];
const subscribeBackups = (callback: () => void) => {
    for (const name of backupEvents) window.addEventListener(name, callback);
    return () => {
        for (const name of backupEvents) window.removeEventListener(name, callback);
    };
};
const backupSnapshot = () => {
    try {
        return JSON.stringify({all: lastBackup('all')});
    } catch {
        return 'unavailable';
    }
};

const queries = {
    equipment: {queryKey: ['settings', 'equipment'], queryFn: () => readEquipment(), staleTime: 0, networkMode: 'always' as const},
    works: localWorkSizesQuery,
    recycle: {
        queryKey: ['settings', 'recycle'],
        queryFn: async () => {
            const bin = await openRecycleBin();
            try {
                const rows = await bin.list();
                return {rows, count: rows.length, bytes: rows.reduce((total, row) => total + new TextEncoder().encode(JSON.stringify(row)).byteLength, 0)};
            } finally {
                bin.close();
            }
        },
        staleTime: 0,
        networkMode: 'always' as const
    },
    persistence: {queryKey: ['settings', 'persistence'], queryFn: persistentStorageStatus, enabled: !workshop, staleTime: 0, networkMode: 'always' as const}
};
function fail(value: unknown, kind?: BackupKind) {
    const error = value instanceof Error ? value : Error(String(value));
    if (error instanceof ProjectFileExtension) {
        notify(error.message);
        return;
    }
    if (kind === 'all') {
        notify(
            'code' in error && error.code === 'BACKUP_RESTORE_FAILED'
                ? error.message
                : tr(error.message === 'BACKUP_TOO_LARGE' ? 'allBackupTooLarge' : error.message === 'INVALID_BACKUP' ? 'allBackupInvalid' : 'allBackupFailed')
        );
        return;
    }
    const key = {
        INVALID_BACKUP: 'invalid',
        INVALID_EQUIPMENT: 'invalid',
        BACKUP_TOO_LARGE: 'tooLarge',
        EQUIPMENT_CHANGED: 'changed',
        CACHE_UNAVAILABLE: 'unavailable',
        CATALOG_UNAVAILABLE: 'catalogError'
    }[error.message];
    notify(tr(key || (['QuotaExceededError', 'SecurityError'].includes(error.name) ? 'storageError' : 'failed')));
}
/** A confirm box shows the thrown message as it is, so a code becomes the reader's sentence before it is thrown. */
function readable(value: unknown): Error {
    const error = value instanceof Error ? value : Error(String(value));
    const key = {EQUIPMENT_CHANGED: 'changed', RECYCLE_UNAVAILABLE: 'unavailable'}[error.message];
    return Error(tr(key || (['QuotaExceededError', 'SecurityError'].includes(error.name) ? 'storageError' : 'failed')), {cause: error});
}
function readBackups(value: string): {all: number | null} | null {
    if (value === 'unavailable') return null;
    try {
        const parsed: unknown = JSON.parse(value);
        if (!isRecord(parsed)) return null;
        const valid = (entry: unknown): entry is number | null => entry === null || (isFiniteNumber(entry) && entry >= 0);
        return valid(parsed.all) ? {all: parsed.all} : null;
    } catch {
        return null;
    }
}

const equipmentRecordName = (data: unknown) => {
    const name = equipmentNameSchema.safeParse(isRecord(data) ? data.name : undefined);
    return name.success ? name.data : tr('unnamedEquipment');
};
const muted = 'm-0 max-w-[62ch] text-ui-sm text-fg-2';
function Setting({id, label, help, children}: {id: string; label: string; help?: string; children: React.ReactNode}) {
    return (
        <SettingsRow htmlFor={id} label={tr(label)} help={help ? tr(help) : undefined}>
            {children}
        </SettingsRow>
    );
}
// 本机每一种作品：图标和颜色与侧栏里对应的工坊一致。
const workLooks = Object.fromEntries(workKinds.map(row => [row.category, contentLooks[row.kind]])) as Record<WorkCategory, Look>;
const workLabels = Object.fromEntries(workKinds.map(row => [row.category, row.label])) as Record<WorkCategory, string>;

/** What this part of the page shows, for settings_read. */
export async function readStorage(client: QueryClient) {
    const [works, recycle] = await Promise.all([client.fetchQuery(queries.works), client.fetchQuery(queries.recycle)]);
    return {works, recycleBin: {count: recycle.count, bytes: recycle.bytes}, lastBackup: lastBackup('all')};
}

/** 设置页「存储」里作品那一半：备份与恢复、回收区、各种类占多少。只在地图工坊（和开发服务器）里有。 */
export function WorksSettings() {
    useLanguage();
    const client = useQueryClient();
    const preferences = useSyncExternalStore(onPreferencesChange, getPreferences);
    const backupState = useSyncExternalStore(subscribeBackups, backupSnapshot);
    const backups = readBackups(backupState);
    const equipment = useQuery(queries.equipment),
        works = useQuery(queries.works),
        recycle = useQuery(queries.recycle),
        persistence = useQuery(queries.persistence);
    const [equipmentRepairs, setEquipmentRepairs] = useState<string[]>([]);
    // 删除本机装备备份是站点确认框的两种用途之一：确认框开着时执行，失败原因留在框里。
    const askDelete = (onlyBroken: boolean) =>
        readEquipment().then(
            data =>
                confirm({
                    title: onlyBroken
                        ? tr('brokenDeleteTitle', {count: data.broken.length})
                        : tr('deleteTitle', {count: data.library.projects.length + data.broken.length}),
                    message: hostText('deleteHelp', 'deleteHelpWorkshop'),
                    confirmLabel: tr('confirmDelete'),
                    danger: true,
                    onConfirm: async () => {
                        try {
                            await deleteEquipment(data.raw, {onlyBroken});
                        } catch (error) {
                            throw readable(error);
                        }
                        await client.invalidateQueries({queryKey: ['settings']});
                        notify(tr('deleted'), {type: 'success'});
                    }
                }),
            fail
        );
    const askClear = () =>
        confirm({
            title: tr('recycleClearTitle'),
            message: hostText('recycleClearHelp', 'recycleClearHelpWorkshop'),
            confirmLabel: tr('recycleClear'),
            danger: true,
            onConfirm: async () => {
                try {
                    const bin = await openRecycleBin();
                    try {
                        if (!bin.clear) throw Error('RECYCLE_UNAVAILABLE');
                        await bin.clear();
                    } finally {
                        bin.close();
                    }
                } catch (error) {
                    throw readable(error);
                }
                await client.invalidateQueries({queryKey: ['settings']});
                notify(tr('recycleCleared'), {type: 'success'});
            }
        });
    const allInput = useRef<HTMLInputElement>(null);
    useEffect(() => onWorkshopSaved(() => void client.invalidateQueries({queryKey: ['settings']})), [client]);
    useEffect(() => {
        const refresh = () => void client.invalidateQueries({queryKey: queries.persistence.queryKey});
        window.addEventListener('forge-persistence-changed', refresh);
        return () => window.removeEventListener('forge-persistence-changed', refresh);
    }, [client]);
    // One action at a time: every data button is disabled while any of them runs.
    const task = useMutation({
        networkMode: 'always',
        mutationFn: ({work}: {name: string; kind?: BackupKind; work: () => Promise<unknown>}) => work(),
        onError: (error: Error, {kind}) => fail(error, kind),
        onSettled: () => client.invalidateQueries({queryKey: ['settings']})
    });
    const busy = task.isPending ? task.variables?.name : null;
    const run = (name: string, work: () => Promise<unknown>, kind?: BackupKind) => task.mutate({name, kind, work});
    const storageFailed = equipment.isError || !backups;
    const count = equipment.data?.library.projects.length || 0;
    const working = (name: string) => (busy === name ? tr('busy') : tr(name));
    const usage = works.data?.usage;
    const allCount = usage ? Object.values(usage).reduce((total, item) => total + item.count, 0) : 0;
    function reminder(total: number) {
        const last = backups?.all ?? null;
        return (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ui-sm text-fg-3" data-backup="all">
                <p className="m-0">{last ? tr('lastBackup', {date: new Date(last).toLocaleDateString(languageTag())}) : tr('neverBackedUp')}</p>
                {backupDue(total, preferences.backupReminderDays, last) && (
                    <p className="m-0 font-semibold text-accent-ink" data-due="true">
                        {hostText('backupDue', 'backupDueWorkshop')}
                    </p>
                )}
            </div>
        );
    }
    return (
        <div className="grid min-w-0 pt-4" data-works="ready">
            <p className={muted}>{hostText('storageLocalOnly', 'storageWorkshopFiles')}</p>
            {persistence.data === 'denied' && <InlineNotice tone="warn" title={tr('persistenceDenied')} />}
            {persistence.data === 'granted' && <p className={muted}>{tr('persistenceGranted')}</p>}
            <SettingsBlock className="gap-0 py-4">
                <details className="text-ui-sm text-fg-2">
                    <summary className="flex min-h-control cursor-pointer items-center font-semibold text-fg-1 pointer-coarse:min-h-touch">
                        {tr('storageDetails')}
                    </summary>
                    <p className="m-0 mt-2 max-w-[68ch]">{hostText('allStorageEstimate', 'allStorageEstimateWorkshop')}</p>
                </details>
            </SettingsBlock>
            <Setting id="setting-backup-reminder" label="reminder" help="reminderHelp">
                <SelectField
                    id="setting-backup-reminder"
                    label={tr('reminder')}
                    value={String(preferences.backupReminderDays)}
                    onValueChange={value => update('backupReminderDays', Number(value))}
                    items={[
                        {value: '0', label: tr('off')},
                        {value: '7', label: tr('weekly')},
                        {value: '30', label: tr('monthly')}
                    ]}
                />
            </Setting>
            <SettingsBlock
                data-store="all"
                icon={Download}
                title={tr('backupAllTitle')}
                status={
                    usage
                        ? tr('localUsage', {size: formatBytes(Object.values(usage).reduce((sum, row) => sum + row.bytes, 0)), count: allCount})
                        : tr('checking')
                }
            >
                <p className={muted}>{tr('backupAllHelp', {kinds: workKinds.map(row => tr(row.label)).join(tr('kindSeparator'))})}</p>
                {equipmentRepairs.length > 0 && (
                    <InlineNotice
                        tone="warn"
                        title={tr('restoreEquipmentRepair')}
                        description={tr('restoreEquipmentRepairHelp', {names: equipmentRepairs.join(', ')})}
                        action={<Link to="/map">{tr('openMaps')}</Link>}
                    />
                )}
                {reminder(allCount)}
                <SettingsActions>
                    <Button
                        data-action="backup-all-works"
                        disabled={!!busy || works.isError}
                        onClick={() =>
                            run(
                                'backupAllTitle',
                                async () => {
                                    await saveAllBackup();
                                    notify(tr('exported'), {type: 'success'});
                                },
                                'all'
                            )
                        }
                    >
                        <Download />
                        {working('backupAllTitle')}
                    </Button>
                    <Button variant="outline" disabled={!!busy} onClick={() => allInput.current?.click()}>
                        <Upload />
                        {tr('restoreAllTitle')}
                    </Button>
                    {/* 全站备份与各工坊的 .forge 是同一种文件，这里都能恢复。 */}
                    <input
                        ref={allInput}
                        type="file"
                        accept={backupFileAccept}
                        hidden
                        onChange={event => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file)
                                run(
                                    'restoreAllTitle',
                                    async () => {
                                        const result = await restoreBackupWithPrompts(file, (mapping, preview) =>
                                            confirm({
                                                title: tr('restorePreviewTitle'),
                                                message:
                                                    tr('restorePreviewHelp', {
                                                        rows: workKinds
                                                            .map(row =>
                                                                tr('restorePreviewRow', {
                                                                    kind: tr(row.label),
                                                                    count: preview.counts[row.category],
                                                                    skipped: preview.skipped[row.category]
                                                                })
                                                            )
                                                            .join('\n')
                                                    }) +
                                                    (mapping.length
                                                        ? '\n' +
                                                          tr('backupRemapHelp', {
                                                              rows: mapping
                                                                  .map(row => t('glance.labelValue', {label: row.name, value: row.from + ' → ' + row.to}))
                                                                  .join('\n')
                                                          })
                                                        : ''),
                                                confirmLabel: tr(mapping.length ? 'backupRemapConfirm' : 'restore')
                                            })
                                        );
                                        if (result) setEquipmentRepairs(result.equipmentRepairs);
                                    },
                                    'all'
                                );
                        }}
                    />
                </SettingsActions>
            </SettingsBlock>
            {/* 本机作品按种类：每种一格（图标、份数、占用）；有作品时再用一个环看各种类占多少份。 */}
            {usage && (
                <SettingsBlock data-store="kinds" icon={Layers} title={tr('worksByKind')}>
                    <div className="grid grid-cols-3 gap-2 max-[760px]:grid-cols-2">
                        {workKinds
                            .map(row => row.category)
                            .map(kind => (
                                <StatTile
                                    key={kind}
                                    data-work-kind={kind}
                                    compact
                                    icon={workLooks[kind].icon}
                                    tone={workLooks[kind].tone}
                                    label={tr(workLabels[kind])}
                                    value={usage[kind].count}
                                    detail={` ${tr('worksTotal')} / ${formatBytes(usage[kind].bytes)}`}
                                />
                            ))}
                    </div>
                    <Donut
                        className="mt-3"
                        label={tr('worksByKind')}
                        center={{value: allCount, caption: tr('worksTotal')}}
                        parts={(Object.keys(workLooks) as WorkCategory[]).map(kind => ({
                            key: kind,
                            label: tr(workLabels[kind]),
                            count: usage[kind].count,
                            tone: workLooks[kind].tone
                        }))}
                    />
                </SettingsBlock>
            )}
            <LocalWorkSizes />
            <SettingsBlock
                data-store="recycle"
                icon={Recycle}
                title={tr('recycleTitle')}
                status={recycle.data ? tr('localUsage', {size: formatBytes(recycle.data.bytes), count: recycle.data.count}) : tr('checking')}
            >
                {recycle.data?.rows.length ? (
                    <ul className="m-0 grid gap-2 p-0 list-none">
                        {recycle.data.rows.map(row => (
                            <li key={row.trashId} className="flex min-w-0 justify-between gap-3 text-ui-sm">
                                <span className="truncate">{row.name}</span>
                                <span className="shrink-0 tabular-nums text-fg-2">
                                    {tr('recycleRemaining', {
                                        days: Math.max(0, RECYCLE_DAYS - Math.floor((Date.now() - row.deletedAt) / 86400000))
                                    })}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className={muted}>{tr('recycleEmpty')}</p>
                )}
                <SettingsActions>
                    <Button variant="destructive" disabled={!!busy || !recycle.data?.count} onClick={() => void askClear()}>
                        <Trash2 />
                        {tr('recycleClear')}
                    </Button>
                </SettingsActions>
            </SettingsBlock>
            <SettingsBlock
                data-store="rundowns"
                icon={contentLooks.rundown.icon}
                tone="map"
                title={tr('rundowns')}
                status={
                    works.isError
                        ? tr('unavailable')
                        : !usage
                          ? tr('checking')
                          : tr('localUsage', {size: formatBytes(usage.rundowns.bytes), count: usage.rundowns.count})
                }
            >
                <SettingsActions>
                    <Link
                        to="/map"
                        className="inline-flex min-h-control items-center px-0.5 text-ui-sm font-semibold text-accent-ink underline-offset-4 pointer-coarse:min-h-touch"
                    >
                        {tr('openMaps')}
                    </Link>
                </SettingsActions>
            </SettingsBlock>
            <SettingsBlock
                data-store="equipment"
                icon={contentLooks.weapon.icon}
                tone="weapon"
                title={tr('equipment')}
                status={
                    storageFailed
                        ? tr('unavailable')
                        : equipment.data
                          ? tr('localUsage', {size: formatBytes(new TextEncoder().encode(equipment.data.raw || '').byteLength), count})
                          : tr('checking')
                }
            >
                {!!equipment.data?.broken.length && (
                    <InlineNotice
                        tone="warn"
                        className="mt-2"
                        title={tr('brokenTitle', {count: equipment.data.broken.length})}
                        description={
                            <>
                                <p className="m-0">{tr('brokenHelp')}</p>
                                <ul className="m-0 mt-1 grid gap-0.5 pl-4">
                                    {equipment.data.broken.map(row => (
                                        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2" data-settings-broken-equipment={row.id}>
                                            <div className="min-w-0 flex-1 break-words">
                                                <span>{equipmentRecordName(row.data)}</span>
                                                <details className="mt-1 text-ui-sm text-fg-3">
                                                    <summary className="cursor-pointer">{tr('repairDiagnostics')}</summary>
                                                    <p className="m-0 mt-1 break-all">{row.text}</p>
                                                    <p className="m-0 break-all">{row.id}</p>
                                                </details>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <Button size="sm" variant="destructive" disabled={!!busy} onClick={() => void askDelete(true)}>
                                        <Trash2 />
                                        {tr('brokenDelete')}
                                    </Button>
                                </div>
                            </>
                        }
                    />
                )}
            </SettingsBlock>
            <div className="flex items-center justify-between gap-6 pt-6 max-[600px]:flex-col max-[600px]:items-stretch">
                <div className="grid gap-2">
                    <h3 className="m-0 flex items-center gap-2 text-ui font-semibold text-fg-1">
                        <IconTile icon={Trash2} tone="danger" size="sm" />
                        {tr('remove')}
                    </h3>
                    <p className={muted}>{hostText('removeHelp', 'removeHelpWorkshop')}</p>
                </div>
                <Button variant="destructive" disabled={!!busy || !count} onClick={() => void askDelete(false)}>
                    <Trash2 />
                    {tr('remove')}
                </Button>
            </div>
            <LocalDataInfo />
        </div>
    );
}
