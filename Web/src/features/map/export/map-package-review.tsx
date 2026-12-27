import {useEffect, useMemo, useState} from 'react';
import {t, getLanguage} from '../../../shared/i18n/i18n.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {expeditionSlot} from '../../../forge/map/map-rundown.ts';
import {balanceAssumptions} from '../../../forge/map/map-balance-settings.ts';
import {loadRundownEquipmentCatalog, loadRundownEquipment} from '../../../shared/storage/rundown-equipment.ts';
import {resolveMapRoomParts} from '../../../forge/map/map-room-library.ts';
import {loadRoomSources} from '../../../forge/room/room-library-sources.ts';
import {rundownTotals} from '../map-package-review.ts';
import {enemyRangeText} from '../review/map-balance.ts';
import {startBalanceAnalysis} from '../review/map-balance-task.ts';
import {planBalance, type BalancePlan} from '../review/map-balance-plan.ts';
import {RundownBalanceReport} from '../review/map-balance-thresholds.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {PackageRegions} from './map-package-regions.tsx';
import {persistRundownRooms} from '../../../forge/map/map-room-references.ts';
import {Checkbox} from '../../../shared/ui/checkbox.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../../shared/ui/table.tsx';
import {errorMessage} from '../../../forge/json.ts';

/** The package inventory is one step in ExportStepper, including the optional inline region preview. */
export function RundownOverview({
    rundown,
    expeditionId,
    loadNativeContext,
    onLevelSelection
}: {
    rundown: MapRundown;
    expeditionId?: string;
    loadNativeContext: () => Promise<{data: NativeGameData}>;
    onLevelSelection?: (id: string, checked: boolean) => void;
}) {
    // 敌人只数读区域平衡账本，要原版数据；读到之前（或读不出来）敌人一列写「—」。
    const [data, setData] = useState<NativeGameData | null>(null);
    useEffect(() => {
        let live = true;
        Promise.resolve()
            .then(loadNativeContext)
            .then(
                context => {
                    if (live) setData(context.data);
                },
                () => undefined
            );
        return () => {
            live = false;
        };
    }, [loadNativeContext]);
    const summary = useMemo(() => rundownTotals(rundown, data, expeditionId), [rundown, data, expeditionId]);
    const selection = useMemo(
        () => ({...rundown, expeditions: rundown.expeditions.filter(entry => (expeditionId ? entry.id === expeditionId : entry.exportEnabled !== false))}),
        [rundown, expeditionId]
    );
    return (
        <div className="grid gap-3" data-map-package-overview="">
            {onLevelSelection && (
                <fieldset className="grid gap-1 border-0 p-0" data-export-level-choice="">
                    <legend className="flex items-center gap-1 text-ui font-medium text-fg-1">
                        {t('mapExport.selectLevels')}
                        <FieldHelp text={t('mapExport.selectLevelsHelp')} />
                    </legend>
                    {rundown.expeditions.map(entry => (
                        <label key={entry.id} className="flex min-h-touch items-center gap-3 border-b border-line px-1 text-ui text-fg-1">
                            <Checkbox
                                data-expedition-id={entry.id}
                                checked={entry.exportEnabled !== false}
                                aria-label={entry.project.name}
                                onCheckedChange={checked => {
                                    // 一关都不剩是刚刚这一下造成的：当场用提示告诉作者；这个状态一直存在，导出的「检查」里还有一条对应的阻断项。
                                    if (checked !== true && selection.expeditions.length === 1 && selection.expeditions[0]!.id === entry.id)
                                        notify(t('mapExport.noLevels'), {type: 'warning', id: 'map-export-no-levels'});
                                    onLevelSelection(entry.id, checked === true);
                                }}
                            />
                            <span>
                                {expeditionSlot(rundown, entry.id)} · {entry.project.name}
                            </span>
                        </label>
                    ))}
                </fieldset>
            )}
            <Table containerProps={{className: 'rounded-control border border-line'}}>
                <TableHeader>
                    <TableRow>
                        <TableHead>
                            {t('mapExport.level')}
                            <FieldHelp text={t('mapExport.overviewHelp')} />
                        </TableHead>
                        {(['rooms', 'zones', 'enemies', 'terminals', 'items', 'doors'] as const).map(key => (
                            <TableHead key={key} className="text-right">
                                {t('mapExport.' + key)}
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {summary.levels.map(level => (
                        <TableRow key={level.id}>
                            <TableCell>
                                {level.slot} · {level.name}
                            </TableCell>
                            {[level.rooms, level.zones, enemyRangeText(level.enemies), level.terminals, level.items, level.doors].map((value, index) => (
                                <TableCell key={index} className="text-right font-mono whitespace-nowrap tabular-nums">
                                    {value}
                                </TableCell>
                            ))}
                        </TableRow>
                    ))}
                    <TableRow className="font-semibold">
                        <TableCell>{t('mapExport.total')}</TableCell>
                        {[
                            summary.total.rooms,
                            summary.total.zones,
                            enemyRangeText(summary.total.enemies),
                            summary.total.terminals,
                            summary.total.items,
                            summary.total.doors
                        ].map((value, index) => (
                            <TableCell key={index} className="text-right font-mono whitespace-nowrap tabular-nums">
                                {value}
                            </TableCell>
                        ))}
                    </TableRow>
                </TableBody>
            </Table>
            {summary.levels.map(level => (
                <PackageRegionPreview key={level.id} rundown={selection} level={level} />
            ))}
        </div>
    );
}

/** A closed optional preview must not load every room while an author advances the wizard. */
function PackageRegionPreview({rundown, level}: {rundown: MapRundown; level: {id: string; slot: string; name: string}}) {
    const [open, setOpen] = useState(false),
        [preview, setPreview] = useState<MapRundown | null>(null),
        [error, setError] = useState('');
    useEffect(() => {
        setPreview(null);
        setError('');
        if (!open) return;
        const controller = new AbortController();
        const selection = {...rundown, expeditions: rundown.expeditions.filter(entry => entry.id === level.id)};
        void (async () => resolveMapRoomParts(structuredClone(selection), await loadRoomSources({signal: controller.signal})))()
            .then(result => {
                if (!controller.signal.aborted) setPreview(result.value);
            })
            .catch(failure => {
                if (!controller.signal.aborted) setError(errorMessage(failure));
            });
        return () => controller.abort();
    }, [open, rundown, level.id]);
    const project = preview?.expeditions[0]?.project;
    return (
        <details onToggle={event => setOpen(event.currentTarget.open)}>
            <summary>
                {level.slot} · {level.name} · {t('mapExport.regions3d')}
            </summary>
            {open && (
                <>
                    {error ? (
                        <p role="alert" className="text-ui-sm text-danger-ink">
                            {error}
                        </p>
                    ) : project ? (
                        <PackageRegions project={project} />
                    ) : (
                        <LoadingCard label={t('mapExport.roomLoading')} />
                    )}
                </>
            )}
        </details>
    );
}

/** Evaluate each exported level with the existing balance worker and the author's saved assumptions. */
export function RundownBalanceStep({
    rundown,
    expeditionId,
    loadNativeContext
}: {
    rundown: MapRundown;
    expeditionId?: string;
    loadNativeContext: () => Promise<{data: NativeGameData}>;
}) {
    const [plans, setPlans] = useState<ReadonlyMap<string, BalancePlan>>(new Map());
    const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
    const [running, setRunning] = useState(true);
    useEffect(() => {
        let live = true,
            task: ReturnType<typeof startBalanceAnalysis> | null = null;
        const controller = new AbortController();
        setPlans(new Map());
        setErrors(new Map());
        setRunning(true);
        void (async () => {
            const levels = rundown.expeditions.filter(entry => (expeditionId ? entry.id === expeditionId : entry.exportEnabled !== false));
            try {
                const [{data}, catalog] = await Promise.all([loadNativeContext(), loadRundownEquipmentCatalog(controller.signal)]);
                if (!live) return;
                const equipment = await loadRundownEquipment(catalog, rundown, controller.signal);
                for (const entry of levels) {
                    if (!live) return;
                    try {
                        task = startBalanceAnalysis({
                            rundown: persistRundownRooms(rundown),
                            expeditionId: entry.id,
                            data,
                            catalog,
                            assumptions: {distance: balanceAssumptions(entry.project.balance).distance, equipment},
                            language: getLanguage()
                        });
                        const analysis = await task.promise;
                        task = null;
                        if (!live) return;
                        const plan = planBalance(analysis, balanceAssumptions(entry.project.balance), 'cheap', 'average');
                        setPlans(current => new Map(current).set(entry.id, plan));
                    } catch (error) {
                        if (!live) return;
                        setErrors(current => new Map(current).set(entry.id, errorMessage(error)));
                    }
                }
            } catch (error) {
                if (live) for (const entry of levels) setErrors(current => new Map(current).set(entry.id, errorMessage(error)));
            } finally {
                if (live) setRunning(false);
            }
        })();
        return () => {
            live = false;
            controller.abort();
            task?.cancel();
        };
    }, [rundown, expeditionId, loadNativeContext]);
    return <RundownBalanceReport rundown={rundown} plans={plans} errors={errors} running={running} expeditionId={expeditionId} />;
}
