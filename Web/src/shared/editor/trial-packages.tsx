import {useEffect, useState, type ReactNode} from 'react';
import {queryOptions, useQuery, useQueryClient} from '@tanstack/react-query';
import {Trash2} from 'lucide-react';
import {errorMessage} from '../../forge/json.ts';
import type {InstalledTrialPackage} from '../../forge/map/trial-package.ts';
import {desktopHost} from '../desktop-host.ts';
import {languageTag, t} from '../i18n/i18n.ts';
import {Button} from '../ui/button.tsx';
import {notify} from '../ui/toast.tsx';

// 档案里的试装包：设置页列全部，导出窗口只列和这次的正式包抢位置的，用同一份数据和同一个列表。

const trialsQuery = (profile: string | undefined) =>
    queryOptions({
        queryKey: ['settings', 'trials', profile],
        queryFn: () => desktopHost()!.trialPackages(profile!),
        enabled: !!profile,
        staleTime: 0,
        networkMode: 'always'
    });

/** 选中档案里的试装包；回到这个窗口时重读一次（可能刚在档案文件夹里删过）。 */
export function useTrialPackages(profile: string | undefined) {
    const client = useQueryClient();
    useEffect(() => {
        const reread = () => void client.invalidateQueries({queryKey: ['settings', 'trials']});
        window.addEventListener('focus', reread);
        return () => window.removeEventListener('focus', reread);
    }, [client]);
    return useQuery(trialsQuery(profile));
}

const removalReasons = new Set(['content-modified', 'file-in-use']);
/** 把试装包放进回收站；有一个没删掉就说清是哪个、为什么。 */
export async function removeTrials(profile: string, rows: readonly InstalledTrialPackage[]): Promise<void> {
    const {failed} = await desktopHost()!.removeTrialPackages(
        profile,
        rows.map(row => row.package)
    );
    if (failed.length)
        throw Error(
            failed
                .map(row =>
                    t('glance.labelValue', {
                        label: row.package,
                        value: t(('mapPackageUi.trialFailed.' + (removalReasons.has(row.code) ? row.code : 'other')) as never)
                    })
                )
                .join('\n')
        );
}

function menuPlace(row: InstalledTrialPackage): string | null {
    if (row.menuMode === 'slot') return t('mapPackageUi.trialSlot', {slot: row.menuSlot});
    if (row.menuMode === 'single') return t('mapPackageUi.trialSingle');
    return row.menuMode === 'mtfo' ? t('mapPackageUi.trialMtfo') : null;
}

export function TrialPackageList({profile, rows, heading}: {profile: string; rows: readonly InstalledTrialPackage[]; heading?: ReactNode}) {
    const client = useQueryClient();
    const [busy, setBusy] = useState(false);
    const remove = async (chosen: readonly InstalledTrialPackage[]) => {
        setBusy(true);
        try {
            await removeTrials(profile, chosen);
            notify(t('mapPackageUi.trialsDeleted'), {type: 'success'});
        } catch (error) {
            notify(errorMessage(error));
        } finally {
            await client.invalidateQueries({queryKey: ['settings', 'trials']});
            setBusy(false);
        }
    };
    return (
        <div data-trials={rows.length}>
            {(heading || rows.length > 1) && (
                <div className="flex min-h-control items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-ui text-fg-1">{heading}</span>
                    {rows.length > 1 && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void remove(rows)}>
                            <Trash2 />
                            {t('mapPackageUi.trialsDeleteAll')}
                        </Button>
                    )}
                </div>
            )}
            <ul className="m-0 grid list-none p-0">
                {rows.map(row => (
                    <li key={row.package} className="flex min-h-10 min-w-0 items-center gap-3 text-ui-sm">
                        <span className="min-w-0 flex-1 truncate text-fg-1" title={row.package}>
                            {row.title ?? row.package}
                        </span>
                        <span className="shrink-0 text-fg-3">
                            {[menuPlace(row), new Date(row.modified).toLocaleString(languageTag(), {dateStyle: 'short', timeStyle: 'short'})]
                                .filter(Boolean)
                                .join(' · ')}
                        </span>
                        <Button size="sm" variant="outline" disabled={busy} data-remove-trial={row.package} onClick={() => void remove([row])}>
                            {t('mapPackageUi.trialDelete')}
                        </Button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
