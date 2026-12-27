import React, {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Link, useLocation} from '@tanstack/react-router';
import {downloadBlob} from '../../shared/lib/download-blob.ts';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {HardDrive, Download, Upload, Trash2, RefreshCw, Palette, Info, Recycle, Box, Layers, Armchair} from 'lucide-react';
import {Radio} from '@base-ui/react/radio';
import {RadioGroup} from '@/shared/ui/radio-group.tsx';
import {SelectField} from '@/shared/ui/select.tsx';
import {Switch} from '@/shared/ui/switch.tsx';
import {Button, IconButton} from '@/shared/ui/button.tsx';
import {confirm} from '@/shared/ui/alert-dialog.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {t, getLanguage, languageTag, languages, setLanguage} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {getPreferences, setPreference, onPreferencesChange, type Preferences} from '../../shared/lib/preferences.ts';
import {backupFileAccept, ProjectFileExtension} from '../../shared/storage/project-file.ts';
import {restoreBackupWithPrompts} from '../../shared/editor/backup-restore.ts';
import {modelCacheUsage, clearModelCache} from '../../shared/storage/model-cache.ts';
import {onWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import {InlineNotice} from '@/shared/ui/inline-notice.tsx';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {equipmentNameSchema} from '../../forge/equipment/equipment-authoring.ts';
import {ScrollArea} from '@/shared/ui/scroll-area.tsx';
import {openRecycleBin, RECYCLE_DAYS} from '../../forge/storage/recycle-bin.ts';
import {persistentStorageStatus} from '../../forge/storage/database.ts';
import {workKinds, type WorkCategory} from '../../shared/storage/work-kinds.ts';
import {SettingsSection, SettingsRow, SettingsBlock, SettingsActions} from './settings-section.tsx';
import {LocalDataInfo} from './local-data-info.tsx';
import {LocalWorkSizes, localWorkSizesQuery} from './local-work-sizes.tsx';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {LoungeSettings} from './lounge-settings.tsx';
import {useSettingsAssistant} from './settings-assistant.ts';
import {contentLooks, type Look} from '../../shared/visual/kinds.ts';
import {IconTile, StatTile} from '../../shared/visual/pieces.tsx';
import {Donut} from '../../shared/visual/donut.tsx';
import {readEquipment, deleteEquipment} from './settings-data.ts';
import {lastBackup, recordBackup, backupDue, type BackupKind} from '../../shared/storage/backup-record.ts';
import {formatBytes} from '../../shared/i18n/format.ts';
import {inWorkshop} from '../../shared/desktop-host.ts';

declare const __FORGE_VERSION__: string;
const tr = (key: string, params?: Record<string, unknown>) => t('settings.' + key, params);
const allBackup = () => import('../../shared/storage/all-backup.ts');
// 地图工坊里作品是数据目录里的文件，删掉的文件进系统回收站；模型缓存由工坊自己的设置窗口清理，浏览器的长期保存许可也不适用。
const workshop = inWorkshop();
/** Where works live decides the sentence: the browser's wording on the website, the workshop's inside the workshop. */
const hostText = (browser: string, desktop: string) => tr(workshop ? desktop : browser);
// 设置块只是页面的分区，不是内容种类，所以目录和块头的图标都是中性的；颜色只留给本机数据里按作品种类分的数量。
const sections: [string, React.ElementType][] = [
    ['appearance', Palette],
    ['lounge', Armchair],
    ['data', HardDrive],
    ['about', Info]
];
const themeSnapshot = () => document.documentElement.dataset.themePreference || 'dark';
const subscribeTheme = (callback: () => void) => {
    window.addEventListener('forge-theme-changed', callback);
    return () => window.removeEventListener('forge-theme-changed', callback);
};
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
    cache: {
        enabled: !workshop,
        queryKey: ['settings', 'model-cache'],
        queryFn: () => modelCacheUsage().catch(() => /* 浏览器不给读取：界面显示「不可用」 */ ({available: false, bytes: 0, count: 0})),
        staleTime: 0,
        networkMode: 'always' as const
    },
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
function Section({id, icon: Icon, current, children}: {id: string; icon: React.ElementType; current: boolean; children: React.ReactNode}) {
    return (
        <SettingsSection id={'settings-' + id} current={current} title={tr(id)} icon={<Icon />}>
            {children}
        </SettingsSection>
    );
}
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

// Fixed swatches of the two real themes; they describe the themes, so they are not theme tokens themselves.
const swatch: Record<string, string[]> = {dark: ['#0C1013', '#171E22', '#F2A93B', '#38444A'], light: ['#F4F5F1', '#FFFFFF', '#845808', '#D7DCD5']};
const paint = (theme: string, index: number) =>
    theme === 'system' ? `linear-gradient(105deg,${swatch.dark[index]} 0 49%,${swatch.light[index]} 51% 100%)` : swatch[theme][index];
function ThemePicker() {
    const theme = useSyncExternalStore(subscribeTheme, themeSnapshot);
    return (
        <SettingsBlock className="gap-4 py-4">
            <span id="setting-theme" className="text-ui font-semibold text-fg-1">
                {tr('theme')}
            </span>
            <RadioGroup
                aria-labelledby="setting-theme"
                value={theme}
                onValueChange={value => window.dispatchEvent(new CustomEvent('forge-theme-request', {detail: value}))}
                className="grid w-full grid-cols-3 gap-3 max-[600px]:gap-2"
            >
                {['dark', 'light', 'system'].map(value => (
                    <Radio.Root
                        key={value}
                        value={value}
                        data-slot="radio-group-item"
                        className="group grid min-w-0 cursor-pointer gap-2 rounded-md border border-line bg-page p-2 text-left outline-none transition-colors duration-(--ui-dur-fast) hover:border-accent hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-checked:border-accent data-checked:bg-accent-soft max-[600px]:p-1.5"
                    >
                        <span
                            aria-hidden="true"
                            className="grid h-[90px] grid-cols-[22px_1fr] grid-rows-3 gap-2 rounded-sm border p-3 max-[600px]:h-14 max-[600px]:grid-cols-[10px_1fr] max-[600px]:gap-1 max-[600px]:p-1.5"
                            style={{background: paint(value, 0), borderColor: value === 'system' ? '#38444A' : swatch[value][3]}}
                        >
                            <span className="row-span-3 rounded-[3px]" style={{background: paint(value, 1)}} />
                            {[2, 3, 3].map((index, key) => (
                                <i key={key} className="block rounded-[3px]" style={{background: paint(value, index)}} />
                            ))}
                        </span>
                        <span className="px-0.5 pb-0.5 text-ui-sm font-semibold text-fg-2 group-data-checked:text-fg-1">{tr(value)}</span>
                    </Radio.Root>
                ))}
            </RadioGroup>
        </SettingsBlock>
    );
}

function Settings() {
    useLanguage();
    useSettingsAssistant();
    const client = useQueryClient(),
        hash = useLocation({select: location => location.hash});
    const preferences = useSyncExternalStore(onPreferencesChange, getPreferences);
    const backupState = useSyncExternalStore(subscribeBackups, backupSnapshot);
    const backups = readBackups(backupState);
    const equipment = useQuery(queries.equipment),
        cache = useQuery(queries.cache),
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
    function update(key: keyof Preferences, value: unknown) {
        try {
            setPreference(key, value);
        } catch (error) {
            fail(error);
        }
    }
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
    const toggle = (key: 'lowPower' | 'autoplay' | 'reducedMotion', label: string, help: string) => (
        <Setting id={'setting-' + key} label={label} help={help}>
            <Switch id={'setting-' + key} checked={preferences[key]} onCheckedChange={value => update(key, value)} />
        </Setting>
    );
    const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map(value => ({value: String(value), label: value + '×'}));
    // 滚动条长在这一页自己身上，不是窗口右边：主内容区是固定的一屏高（app-shell.tsx）。
    return (
        <>
            <ScrollArea className="h-full" viewportClassName="[scrollbar-gutter:stable]">
                <main
                    className="mx-auto grid w-full max-w-[880px] content-start gap-4 px-6 pt-4 pb-10 max-[760px]:px-3 max-[760px]:pt-2 max-[760px]:pb-8"
                    data-ready="true"
                >
                    <nav
                        aria-label={tr('navigation')}
                        className="sticky top-0 z-(--ui-z-sticky) -mx-1 flex gap-1 overflow-x-auto overscroll-x-contain bg-page px-1 py-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                        {sections.map(([key, Icon]) => (
                            <a
                                key={key}
                                href={'#settings-' + key}
                                aria-current={hash === 'settings-' + key ? 'location' : undefined}
                                className="flex min-h-touch min-w-max items-center gap-3 rounded-sm border border-transparent px-3 py-2 text-ui font-medium text-fg-2 no-underline hover:border-line hover:bg-panel hover:text-fg-1 aria-[current=location]:border-line aria-[current=location]:bg-panel aria-[current=location]:text-fg-1 max-[600px]:px-2.5"
                            >
                                <Icon className="size-4 shrink-0 text-fg-3 max-[600px]:hidden" aria-hidden="true" />
                                <span>{tr(key)}</span>
                            </a>
                        ))}
                    </nav>
                    <Section id="appearance" icon={Palette} current={hash === 'settings-appearance'}>
                        <Setting id="setting-language" label="language">
                            <SelectField
                                id="setting-language"
                                label={tr('language')}
                                value={getLanguage()}
                                onValueChange={value => setLanguage(value)}
                                items={languages.map(({code, label}) => ({value: code, label}))}
                            />
                        </Setting>
                        <ThemePicker />
                        <Setting id="setting-text-size" label="textSize">
                            <SelectField
                                id="setting-text-size"
                                label={tr('textSize')}
                                value={String(preferences.textScale)}
                                onValueChange={value => update('textScale', Number(value))}
                                items={[
                                    {value: '1', label: tr('normal')},
                                    {value: '1.125', label: tr('large')},
                                    {value: '1.25', label: tr('largest')}
                                ]}
                            />
                        </Setting>
                        <Setting id="setting-density" label="density" help="densityHelp">
                            <Switch
                                id="setting-density"
                                checked={preferences.density === 'comfortable'}
                                onCheckedChange={value => update('density', value ? 'comfortable' : 'compact')}
                            />
                        </Setting>

                        <Setting id="setting-fps" label="fps">
                            <SimpleTooltip label={tr(preferences.lowPower ? 'fpsLocked' : 'fps')}>
                                <span tabIndex={preferences.lowPower ? 0 : undefined} className="w-full">
                                    <SelectField
                                        id="setting-fps"
                                        label={tr('fps')}
                                        value={String(preferences.lowPower ? 30 : preferences.fps)}
                                        disabled={preferences.lowPower}
                                        onValueChange={value => update('fps', Number(value))}
                                        items={[
                                            {value: '30', label: '30 FPS'},
                                            {value: '60', label: '60 FPS'}
                                        ]}
                                    />
                                </span>
                            </SimpleTooltip>
                        </Setting>
                        {toggle('lowPower', 'power', 'powerHelp')}
                        {toggle('autoplay', 'autoplay', 'autoplayHelp')}

                        <SettingsBlock title={tr('controlsTitle')}>
                            <p className={muted}>{tr('controlsHelp')}</p>
                        </SettingsBlock>
                        <Setting id="setting-rotateSpeed" label="rotate">
                            <SelectField
                                id="setting-rotateSpeed"
                                label={tr('rotate')}
                                value={String(preferences.rotateSpeed)}
                                onValueChange={value => update('rotateSpeed', Number(value))}
                                items={speeds}
                            />
                        </Setting>
                        <Setting id="setting-zoomSpeed" label="zoom">
                            <SelectField
                                id="setting-zoomSpeed"
                                label={tr('zoom')}
                                value={String(preferences.zoomSpeed)}
                                onValueChange={value => update('zoomSpeed', Number(value))}
                                items={speeds}
                            />
                        </Setting>
                        {toggle('reducedMotion', 'motion', 'motionHelp')}
                    </Section>
                    <LoungeSettings current={hash === 'settings-lounge'} />
                    <Section id="data" icon={HardDrive} current={hash === 'settings-data'}>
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
                                                const result = await (await allBackup()).backupAll();
                                                downloadBlob(result.file, 'gtfo-forge-local-backup-' + new Date().toLocaleDateString('sv-SE') + '.zip');
                                                recordBackup('all');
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
                                                                              .map(row =>
                                                                                  t('glance.labelValue', {label: row.name, value: row.from + ' → ' + row.to})
                                                                              )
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
                                                    <li
                                                        key={row.id}
                                                        className="flex flex-wrap items-center justify-between gap-2"
                                                        data-settings-broken-equipment={row.id}
                                                    >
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
                        {!workshop && (
                            <SettingsBlock
                                data-store="model-cache"
                                icon={Box}
                                tone="model"
                                title={tr('cache')}
                                status={
                                    !cache.data
                                        ? tr('checking')
                                        : cache.data.available && cache.data.bytes !== null
                                          ? tr('cacheSize', {size: formatBytes(cache.data.bytes), count: cache.data.count})
                                          : tr('unavailable')
                                }
                            >
                                <p className={muted}>{tr('cacheHelp')}</p>
                                <SettingsActions>
                                    <Button
                                        variant="destructive"
                                        disabled={!!busy || !cache.data?.available || !cache.data.count}
                                        onClick={() =>
                                            run('clear', async () => {
                                                await clearModelCache();
                                                notify(tr('cleared'), {type: 'success'});
                                            })
                                        }
                                    >
                                        <Trash2 />
                                        {working('clear')}
                                    </Button>
                                    <IconButton
                                        variant="outline"
                                        label={tr('refresh')}
                                        icon={<RefreshCw />}
                                        disabled={!!busy}
                                        onClick={() => run('refresh', () => client.refetchQueries({queryKey: queries.cache.queryKey}))}
                                    />
                                </SettingsActions>
                            </SettingsBlock>
                        )}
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
                    </Section>
                    <Section id="about" icon={Info} current={hash === 'settings-about'}>
                        <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-5 max-[600px]:grid-cols-1">
                            <dt className="text-ui-sm text-fg-2">{tr('version')}</dt>
                            <dd className="m-0 text-ui text-fg-1 tabular-nums" data-field="version">
                                {__FORGE_VERSION__}
                            </dd>
                        </dl>
                    </Section>
                </main>
            </ScrollArea>
        </>
    );
}
export function SettingsPage() {
    return <Settings />;
}
