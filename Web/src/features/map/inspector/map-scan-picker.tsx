import {mapGroupProps} from '../../../forge/map/map-fields.ts';
import {MapField} from './map-fields.tsx';
/** 扫描宿主共用的扫描区：顶上“原版扫描 / 自定义扫描”二选一，原版扫描选一个原版安全扫描预设（`ChainedPuzzle` 块，
 *  按会不会拉警报分组，右边写几轮、每轮什么扫描、警报来什么敌人），自定义扫描逐轮添加原版扫描组件。
 *  预设列表只放原版块；本工程自己的自定义扫描不进这里。 */
import {useMemo, useState, type ReactNode} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {RotateCcw, Trash2} from 'lucide-react';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {MapFieldHeading} from '../map-info.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {scanPresetLabels, scanTypeLabel} from '../../../forge/map/map-scan-names.ts';
import {scanSourceMode, type ScanSourceChoice, type ScanSourceMode} from '../../../forge/map/map-scan-source.ts';
import {
    ListDetail,
    ListDetailDialog,
    ListDetailEmpty,
    ListDetailPane,
    listDetailDialogClass,
    type ListDetailGroup,
    type ListDetailRow
} from './map-list-detail.tsx';
import {WaveRoster} from '../map-wave-roster.tsx';
import {BlockPicker, type BlockCard} from '../environment/map-block-picker.tsx';
import {stripNativeAuthorIds} from '../../../forge/map/map-native-codec.ts';
import {ownedCopyOf} from '../../../forge/map/map-block-copy.ts';
import {type Choice} from './map-fields.tsx';

const waveRoles = [
    ['WaveRoleWeakling', 'mapDoorInspector.weakling'],
    ['WaveRoleStandard', 'mapDoorInspector.standard'],
    ['WaveRoleSpecial', 'mapDoorInspector.special'],
    ['WaveRoleMiniBoss', 'mapDoorInspector.miniBoss'],
    ['WaveRoleBoss', 'mapDoorInspector.boss']
] as const;

/** 扫描每一轮的类型名，按轮次排好。 */
function scanRoundLabels(game: NativeEditingDocument, data: NativeGameData, scan: NativeDataBlock): string[] {
    return nativeObjects(scan.ChainedPuzzle).map(component => {
        const id = nativeNumber(component.PuzzleType) ?? 0;
        return scanTypeLabel(String(blockFor(game, data, 'ChainedPuzzleType', id)?.name ?? id));
    });
}

/** 警报扫描拉起来的那一波敌人：五个档位各是哪种敌人。 */
function scanWaveRows(game: NativeEditingDocument, data: NativeGameData, scan: NativeDataBlock) {
    if (scan.TriggerAlarmOnActivate !== true) return [];
    const population = blockFor(game, data, 'SurvivalWavePopulation', nativeNumber(scan.SurvivalWavePopulation) ?? 0);
    return waveRoles.flatMap(([key, label]) => {
        const id = nativeNumber(population?.[key]);
        return id ? [{enemyId: id, count: null, role: t(label)}] : [];
    });
}

/** 原版扫描组件（`ChainedPuzzleType` 块）做成的选项：清单来自原版数据块，按扫描圈大小、集群、持续、移动、专用分组。
 *  `current` 是这一轮现在的类型：原版清单里没有的编号也留在列表里，不悄悄换掉。 */
function scanTypeChoices(game: NativeEditingDocument, data: NativeGameData, current?: number): Choice[] {
    const known = (data.ChainedPuzzleType?.Blocks ?? [])
        .map(block => {
            const name = String(block.name ?? block.persistentID);
            return {id: block.persistentID, name, family: scanTypeFamily(name)};
        })
        .sort((a, b) => scanFamilies.indexOf(a.family) - scanFamilies.indexOf(b.family));
    return [
        ...known.map((row): Choice => ({value: String(row.id), label: scanTypeLabel(row.name), group: t('mapDoorInspector.scanFamily.' + row.family)})),
        ...(current === undefined || known.some(row => row.id === current)
            ? []
            : [[String(current), String(blockFor(game, data, 'ChainedPuzzleType', current)?.name ?? current)] as Choice])
    ];
}

/** 自定义扫描的轮次：从空白开始，每加一轮就从原版扫描组件里选这一轮的类型。扫描覆盖按轮次下标记在工程里，
 *  所以只在末尾加减轮次，前面各轮的下标不会移动。 */
function ScanRounds({
    game,
    data,
    scan,
    edit
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    scan: NativeDataBlock;
    edit: (update: (row: NativeDataBlock) => void) => boolean;
}) {
    const components = nativeObjects(scan.ChainedPuzzle),
        last = components.length - 1,
        full = components.length >= maxScanRounds;
    return (
        <section className="grid gap-1" data-scan-rounds={components.length}>
            <MapFieldHeading {...mapGroupProps('mapDoorInspector.scanRounds')} />
            {components.map((component, index) => {
                const value = nativeNumber(component.PuzzleType) ?? 0;
                return (
                    <div key={index} className="flex min-w-0 items-end gap-1" data-scan-round={index}>
                        <div className="min-w-0 flex-1">
                            <MapField
                                control="map-scan-picker.roundNumber"
                                params={{round: index + 1}}
                                value={String(value)}
                                popupClassName="map-spawn-select"
                                choices={scanTypeChoices(game, data, value)}
                                onCommit={next =>
                                    edit(row => {
                                        const parts = nativeObjects(row.ChainedPuzzle);
                                        parts[index].PuzzleType = Number(next);
                                        row.ChainedPuzzle = parts;
                                    })
                                }
                            />
                        </div>
                        {index === last ? (
                            <IconButton
                                variant="destructive-ghost"
                                size="icon-xs"
                                label={t('mapDoorInspector.removeLastRound')}
                                icon={<Trash2 />}
                                onClick={() =>
                                    edit(row => {
                                        row.ChainedPuzzle = nativeObjects(row.ChainedPuzzle).slice(0, -1);
                                    })
                                }
                            />
                        ) : null}
                    </div>
                );
            })}
            {!components.length ? (
                <p role="alert" className="map-help" data-scan-rounds-empty="">
                    {t('mapInspector.scanSource.roundsEmpty')}
                </p>
            ) : null}
            <div data-scan-round-add="">
                <MapField
                    control="map-scan-picker.scanSource.addRound"
                    value=""
                    disabled={full}
                    popupClassName="map-spawn-select"
                    choices={[{value: '', label: t('mapInspector.scanSource.addRoundPlaceholder'), disabled: true}, ...scanTypeChoices(game, data)]}
                    onCommit={next => {
                        if (next)
                            edit(row => {
                                row.ChainedPuzzle = [...nativeObjects(row.ChainedPuzzle), {PuzzleType: Number(next)}];
                            });
                    }}
                />
            </div>
        </section>
    );
}

/** 扫描宿主顶上的二选一（合同 §4.2.9）：门、场景扫描都用这一个组件。
 *  - 原版扫描：整套选一个原版预设，只读地列出它几轮、每轮什么、会不会拉警报，不给轮次编辑；
 *  - 自定义扫描：本工程自己的块，从空白开始逐轮添加；`children` 是宿主自己的自定义项（警报、站位、覆盖……）。
 *  `waves` 是警报刷哪些波次（整套一串、每个扫描各一串），两种来源都显示：给原版预设挂波次时，宿主先把这扇门的
 *  扫描复制成它自己的一份再写，不改别处共用的预设。
 *  切换不弹确认，直接清掉另一边（`choose` 在一次编辑里做完，进撤销栈）。切到原版先弹预设选择，取消就什么都不变。 */
export function ScanSource({
    game,
    data,
    signal,
    scan,
    choose,
    edit,
    waves,
    children
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    signal: AbortSignal;
    scan: NativeDataBlock | undefined;
    choose: (choice: ScanSourceChoice) => boolean;
    edit: (update: (row: NativeDataBlock) => void) => boolean;
    waves?: ReactNode;
    children?: ReactNode;
}) {
    const mode = scanSourceMode(data, scan?.persistentID) ?? 'vanilla';
    const pickVanilla = () =>
        void pickScanPreset(signal, game, data, mode === 'vanilla' && scan ? scan.persistentID : 0).then(id => {
            if (id !== null) choose({mode: 'vanilla', preset: id});
        });
    const select = (next: ScanSourceMode) => {
        if (next === mode && scan) return;
        if (next === 'vanilla') pickVanilla();
        else choose({mode: 'custom'});
    };
    const origin = scan && mode === 'custom' ? ownedCopyOf(game, 'ChainedPuzzle', scan.persistentID) : undefined;
    return (
        <section className="grid gap-2" data-scan-source={mode}>
            {/* 两种来源怎么选、换边会清掉另一边：说明在旁边的 ⓘ 里，不常驻一段字。 */}
            <div className="flex min-w-0 items-center gap-1">
                <ToggleGroup
                    variant="segmented"
                    className="min-w-0 flex-1"
                    aria-label={t('mapInspector.scanSource.label')}
                    value={[mode]}
                    onValueChange={(value: string[]) => {
                        if (value[0]) select(value[0] as ScanSourceMode);
                    }}
                >
                    <ToggleGroupItem value="vanilla" data-scan-source-choice="vanilla">
                        {t('mapInspector.scanSource.vanilla')}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="custom" data-scan-source-choice="custom">
                        {t('mapInspector.scanSource.custom')}
                    </ToggleGroupItem>
                </ToggleGroup>
                {!scan ? <FieldHelp text={t('mapInspector.scanSource.none')} /> : null}
            </div>
            {mode === 'vanilla' ? (
                <ScanPicker
                    game={game}
                    data={data}
                    scan={scan}
                    choose={preset => choose({mode: 'vanilla', preset})}
                    tune={scan ? () => edit(() => {}) : undefined}
                />
            ) : null}
            {mode === 'vanilla' && scan ? <VanillaScanSummary game={game} data={data} scan={scan} /> : null}
            {mode === 'custom' && scan ? (
                <>
                    {origin ? (
                        <ScanOrigin data={data} scan={scan} sourceId={origin.sourceId} revert={() => choose({mode: 'vanilla', preset: origin.sourceId})} />
                    ) : null}
                    <ScanRounds game={game} data={data} scan={scan} edit={edit} />
                    {children}
                </>
            ) : null}
            {scan && mode ? waves : null}
        </section>
    );
}

/** 原版扫描的画廊：每个原版扫描一块示意（每轮一个点，颜色是这一轮的扫描种类），名字按轮数与是否拉警报生成，原版名作小字。
 *  选中后「以它为起点调整」把它复制成本关自有的扫描，下面出现自定义扫描的全部编辑项。 */
function ScanPicker({
    game,
    data,
    scan,
    choose,
    tune
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    scan: NativeDataBlock | undefined;
    choose: (preset: number) => void;
    tune?: () => void;
}) {
    const presetLabels = useMemo(() => scanPresetLabels(data.ChainedPuzzle?.Blocks ?? []), [data]);
    const cards = useMemo<BlockCard[]>(
        () =>
            (data.ChainedPuzzle?.Blocks ?? [])
                .filter(block => block.internalEnabled !== false)
                .map(block => {
                    const alarm = block.TriggerAlarmOnActivate === true,
                        rounds = nativeObjects(block.ChainedPuzzle);
                    return {
                        id: block.persistentID,
                        name: t('mapDoorInspector.scanRoundsCount', {count: rounds.length}),
                        alias: String(block.name ?? block.persistentID),
                        group: alarm ? 'alarm' : 'quiet',
                        title: presetLabels.get(block.persistentID) ?? String(block.persistentID),
                        tile: (
                            <span className="map-scan-tile" aria-hidden="true">
                                {rounds.slice(0, 8).map((round, index) => (
                                    <span
                                        key={index}
                                        data-family={scanTypeFamily(
                                            String(blockFor(game, data, 'ChainedPuzzleType', nativeNumber(round.PuzzleType) ?? 0)?.name ?? '')
                                        )}
                                    />
                                ))}
                            </span>
                        )
                    };
                }),
        [game, data, presetLabels]
    );
    const groups = useMemo(
        () => [
            {id: 'quiet', label: t('mapDoorInspector.scanGroupQuiet')},
            {id: 'alarm', label: t('mapDoorInspector.scanGroupAlarm')}
        ],
        []
    );
    return (
        <BlockPicker
            label={t('mapDoorInspector.scanPreset')}
            cards={cards}
            groups={groups}
            value={scan?.persistentID ?? 0}
            searchLabel={t('mapDoorInspector.pickScanPreset')}
            none={scan ? undefined : {label: t('mapDoorInspector.pickScanPreset')}}
            onPick={id => {
                if (id) choose(id);
            }}
            onTune={tune}
        />
    );
}

/** 从原版扫描复制来的自有扫描：说清来自哪个原版扫描、改了几项，一键恢复原版。 */
function ScanOrigin({data, scan, sourceId, revert}: {data: NativeGameData; scan: NativeDataBlock; sourceId: number; revert: () => void}) {
    const source = data.ChainedPuzzle?.Blocks.find(block => block.persistentID === sourceId);
    if (!source) return null;
    const skip = new Set(['persistentID', 'name', 'internalEnabled']);
    const changes = [...new Set([...Object.keys(scan), ...Object.keys(source)])].filter(
        key =>
            !skip.has(key) &&
            JSON.stringify(stripNativeAuthorIds({[key]: scan[key] ?? null})) !== JSON.stringify(stripNativeAuthorIds({[key]: source[key] ?? null}))
    ).length;
    return (
        <div className="flex min-w-0 items-center gap-1" data-scan-origin={String(sourceId)}>
            <span className="min-w-0 flex-1 truncate text-ui-sm text-fg-2">
                {scanPresetLabels(data.ChainedPuzzle?.Blocks ?? []).get(sourceId)}
                {changes ? ' · ' + t('mapEnvironment.blockPicker.changed', {count: changes}) : ''}
            </span>
            <IconButton size="icon-sm" icon={<RotateCcw />} label={t('mapEnvironment.blockPicker.revert')} data-scan-revert="" onClick={revert} />
        </div>
    );
}

/** 原版扫描的只读概要：会不会拉警报、几轮与每轮的类型。 */
function VanillaScanSummary({game, data, scan}: {game: NativeEditingDocument; data: NativeGameData; scan: NativeDataBlock}) {
    const rounds = scanRoundLabels(game, data, scan),
        kind = scan.TriggerAlarmOnActivate !== true ? 'scan' : scan.DisableSurvivalWaveOnComplete === true ? 'alarm' : 'error';
    return (
        <div className="grid gap-1" data-scan-vanilla={String(scan.persistentID)}>
            <p className="map-help">
                {t('mapShell.scanSource.vanillaKind.' + kind)} · {t('mapDoorInspector.scanRoundsCount', {count: rounds.length})}
            </p>
            <ol className="map-scan-rounds">
                {rounds.map((label, index) => (
                    <li key={index}>
                        {t('mapDoorInspector.roundNumber', {round: index + 1})} · {label}
                    </li>
                ))}
            </ol>
        </div>
    );
}

const maxScanRounds = 64;
/** 扫描类型分组的顺序：玩家先想到的是扫描圈大小，再是集群、持续、移动，最后是原版专用的扫描。 */
const scanFamilies = ['small', 'big', 'cluster', 'sustained', 'moving', 'special'] as const;
/** 按原版名字里的词归类（名字就是原版块的 `name`，不另编）：专用词优先，其次移动、持续、集群、小，其余是大扫描。 */
function scanTypeFamily(name: string): (typeof scanFamilies)[number] {
    const words = new Set(name.replace(/^SecurityScan[._]?/, '').split(/[_.]+/));
    const has = (...list: string[]) => list.some(word => words.has(word));
    if (has('Checkpoint', 'ExpeditionExit', 'ExitTeam', 'Bulkhead', 'Hack', 'Narrative')) return 'special';
    if (has('Moving', 'Moving1')) return 'moving';
    if (has('Sustained')) return 'sustained';
    if (has('Cluster', 'MegaCluster', 'Six')) return 'cluster';
    if (has('Small')) return 'small';
    return 'big';
}

export function pickScanPreset(signal: AbortSignal, game: NativeEditingDocument, data: NativeGameData, current: number): Promise<number | null> {
    return openDialog<number>(signal, finish => <ScanPresetPicker game={game} data={data} current={current} finish={finish} />, {
        size: 'lg',
        className: listDetailDialogClass
    });
}

/** 给还没有扫描的宿主加一个：直接打开原版扫描清单（左边列表、右边几轮与警报敌人），底栏另有「改用自定义扫描」。
 *  返回原版预设编号、`'custom'`，取消为 null。 */
export function pickNewScan(signal: AbortSignal, game: NativeEditingDocument, data: NativeGameData, title: string): Promise<number | 'custom' | null> {
    return openDialog<number | 'custom'>(
        signal,
        finish => <ScanPresetPicker game={game} data={data} current={0} finish={finish} title={title} custom={() => finish('custom')} />,
        {size: 'lg', className: listDetailDialogClass}
    );
}

function ScanPresetPicker({
    game,
    data,
    current,
    finish,
    title,
    custom
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    current: number;
    finish: (value: number | null) => void;
    title?: string;
    custom?: () => void;
}) {
    const presets = data.ChainedPuzzle?.Blocks ?? [],
        presetLabels = useMemo(() => scanPresetLabels(presets), [presets]);
    // 打开就选中一项（现在用的，或安静扫描里的第一个），右边一开始就有内容，不是一片空白。
    const [selected, setSelected] = useState<string | null>(() => {
        if (presets.some(block => block.persistentID === current)) return String(current);
        const first = presets.find(block => block.TriggerAlarmOnActivate !== true) ?? presets[0];
        return first ? String(first.persistentID) : null;
    });
    const row = (block: NativeDataBlock): ListDetailRow => {
        const rounds = scanRoundLabels(game, data, block);
        return {
            id: String(block.persistentID),
            title: presetLabels.get(block.persistentID) ?? String(block.persistentID),
            alias: String(block.name ?? block.persistentID),
            secondary: [t('mapDoorInspector.scanRoundsCount', {count: rounds.length}), ...new Set(rounds)].join(' · ')
        };
    };
    const groups: ListDetailGroup[] = [
        {id: 'quiet', title: t('mapDoorInspector.scanGroupQuiet'), rows: presets.filter(block => block.TriggerAlarmOnActivate !== true).map(row)},
        {id: 'alarm', title: t('mapDoorInspector.scanGroupAlarm'), rows: presets.filter(block => block.TriggerAlarmOnActivate === true).map(row)}
    ];
    const chosen = presets.find(block => String(block.persistentID) === selected);
    const rounds = chosen ? scanRoundLabels(game, data, chosen) : [],
        wave = chosen ? scanWaveRows(game, data, chosen) : [];
    return (
        <ListDetailDialog
            title={title ?? t('mapDoorInspector.pickScanPresetTitle')}
            close={() => finish(null)}
            secondary={
                custom ? (
                    <Button variant="outline" data-scan-custom="" onClick={custom}>
                        {t('mapDoorInspector.useCustomScan')}
                    </Button>
                ) : undefined
            }
            primary={{
                label: t('mapDoorInspector.useThisScan'),
                disabled: !chosen,
                onClick: () => {
                    if (chosen) finish(chosen.persistentID);
                },
                data: {'data-scan-preset-apply': ''}
            }}
        >
            <ListDetail label={t('mapDoorInspector.pickScanPreset')} groups={groups} selected={selected} onSelect={setSelected} searchable>
                {chosen ? (
                    <ListDetailPane
                        label={presetLabels.get(chosen.persistentID) ?? ''}
                        title={presetLabels.get(chosen.persistentID) ?? ''}
                        data-scan-preset={String(chosen.persistentID)}
                        status={chosen.TriggerAlarmOnActivate === true ? t('mapDoorInspector.scanGroupAlarm') : t('mapDoorInspector.scanGroupQuiet')}
                    >
                        <ol className="map-scan-rounds">
                            {rounds.map((label, index) => (
                                <li key={index}>
                                    {t('mapDoorInspector.roundNumber', {round: index + 1})} · {label}
                                </li>
                            ))}
                        </ol>
                        {wave.length ? <WaveRoster game={game} data={data} rows={wave} /> : null}
                    </ListDetailPane>
                ) : (
                    <ListDetailEmpty>
                        <p className="map-help">{t('mapDoorInspector.pickScanPresetEmpty')}</p>
                    </ListDetailEmpty>
                )}
            </ListDetail>
        </ListDetailDialog>
    );
}
