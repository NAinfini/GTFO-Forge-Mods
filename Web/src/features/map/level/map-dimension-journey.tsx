import {mapControl, mapControlText, mapControlHelp, mapControlChoices, mapControlsVisible} from '../../../forge/map/map-fields.ts';

import {MapField} from '../inspector/map-fields.tsx';
/** 新建维度与维度旅程（合同 §4.2.7 / §4.2.8）：维度是空间，旅程是引用维度的定向连接。向导先定名字，再选
 *  怎么进入（终端指令 / 某个区域的门打开时，或先只建空间）与怎么回来（完成目标后返回、条件返回、单向前进）。
 *  生成的都是宿主上的普通原版效果：关掉向导后在终端、门和目标事件里照常拆开修改，没有隐藏执行器。
 *  维度列表下的「进出这个维度」读同一批事件（`dimensionJourneys`），不另存旅程记录；末尾是这个维度自己的两项跃迁搬运规则。 */
import {useMemo, useState, type ReactNode} from 'react';
import {ArrowRight, Boxes, LogIn, MapPin, Plus, Route, Undo2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {openAdd} from '../place/map-add-context.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import {Dialog, DialogContent} from '../../../shared/ui/dialog.tsx';
import {DialogShell, DialogShellBody} from '../../../shared/editor/dialog-shell.tsx';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {RadioGroup, RadioGroupItem} from '../../../shared/ui/radio-group.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {
    addDimension,
    addDimensionJourney,
    addVanillaDimension,
    dimensionJourneyProblems,
    dimensionJourneys,
    dimensionName,
    dimensionSpaceKinds,
    dimensionWarps,
    isOnwardWarp,
    journeyProblemText,
    journeyReturnLanding,
    journeyScans,
    journeyTimedDefault,
    setDimensionSpace,
    type DimensionJourney,
    type DimensionSpaceKind,
    type JourneyEntryHost,
    type JourneyHost,
    type JourneyPlan,
    type JourneyReturnMode,
    triggerWarpBehavior,
    triggerZoneHostRequest
} from '../../../forge/map/map-dimensions.ts';
import {dimensionLandingRows, dimensionLandingSlots, landingDimensionId} from '../../../forge/map/map-dimension-landings.ts';
import {validateNativeAuthoring} from '../../../forge/map/map-native-authoring.ts';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {vanillaDimensionChoices, vanillaDimensionName, vanillaDimensionSummary as vanillaSummary} from '../../../forge/map/map-vanilla-dimensions.ts';
import type {MapProject, NativeMapProject} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import {ChoiceField, type Choice} from '../inspector/map-fields.tsx';
import {DimensionLandingsPanel, LandingFloorNotice} from '../inspector/map-dimension-landings.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {MapPanelSection} from '../map-info.tsx';
import {openObjective} from '../inspector/map-native-editor.tsx';
import {DimensionWarpRules} from '../inspector/map-system-objects.tsx';
import {planObjectives, type PlanObjective} from '../../../forge/map/map-objective-zones.ts';
import {objectiveLayerName, objectivePlace, objectiveTypeName} from './map-objective-layers.tsx';
import {extractionRoomId} from '../../../forge/map/map-extraction.ts';
import {errorMessage} from '../../../forge/json.ts';
import type {GraphDocument} from '../../../forge/graph-document.ts';
import {forgeTemplates} from '../../logic/template-catalog.ts';
import {
    attachJourneyCountdown,
    journeyCountdownHost,
    journeyCountdowns,
    removeJourneyCountdown,
    setJourneyCountdownLabel
} from '../../../forge/map/map-dimension-countdown.ts';
import {hostedDocument} from '../../logic/logic-host.ts';
import {Switch} from '../../../shared/ui/switch.tsx';
import {TextResourceField} from '../inspector/text-resource-field.tsx';
import type {TextResourceContract} from '../../../forge/text-resource.ts';

const tj = (key: string, params?: Record<string, unknown>) => t('mapShell.journey.' + key, params as never);
const tf = (key: string, params?: Record<string, unknown>) => t('mapFlow.dimension.' + key, params as never);
/** 向导里的进入方式：目标的开始与完成分成两项，其余与宿主种类同名。 */
type EntryKind = 'none' | Exclude<JourneyEntryHost['kind'], 'objective'> | 'objective-start' | 'objective-complete';
/** 选了区域就能定下宿主的进入方式。 */
const zoneEntries: ReadonlySet<EntryKind> = new Set(['terminal', 'door', 'zone-enter']);

const zoneLayout = (project: MapProject, zoneId: string) =>
    project.native?.layouts.find(layout => layout.id === project.zones.find(zone => zone.id === zoneId)?.layoutId);
const zoneDimension = (project: MapProject, zoneId: string): string | null => zoneLayout(project, zoneId)?.dimensionId ?? null;
/** 区域在列表里的名字：不在现实维度的区域前面带上维度名，次要 / 附加目标层的区域带上层名，
 *  免得不同维度、不同层里同号的区域认错。 */
function zoneLabel(project: MapProject, zoneId: string): string {
    const layout = zoneLayout(project, zoneId),
        dimension = layout?.dimensionId;
    return [
        dimension ? dimensionName(project, dimension) : '',
        layout && !dimension && layout.layer > 0 ? objectiveLayerName(layout.layer as 1 | 2) : '',
        zoneTitle(project, zoneId)
    ]
        .filter(Boolean)
        .join(' · ');
}

/** 任务在旅程里的叫法：「反应堆启动」（主要目标层 · 第 2 项），和左栏、检查器标题一致。 */
const objectiveTitle = (project: MapProject, row: PlanObjective) =>
    tj('objectiveTitle', {name: objectiveTypeName(row.type), place: objectivePlace(project, row.context)});

/** 「走进触发区」进入维度的那份行为：触发区的空行为接上传送（`triggerWarpBehavior`）。 */
function triggerWarp(project: MapProject, triggerZoneId: string, nodeId: string, dimension: number, dimensionTitle: string): GraphDocument {
    const hosted = hostedDocument(triggerZoneHostRequest(project, triggerZoneId), crypto.randomUUID(), tj('triggerBehaviorName', {dimension: dimensionTitle}));
    return triggerWarpBehavior(hosted, nodeId, dimension);
}
/** 单选一行：弹窗样式表把对话框里的 label 都排成上下两行，这里要圆点和文字并排。 */
const radioRow = {display: 'flex'} as const;

/** 旅程的一步：编号圆点、竖线把三步串起来，标题下是这一步的选项。 */
function FlowStep({
    step,
    icon,
    title,
    last,
    children,
    ...props
}: {step: number; icon: ReactNode; title: string; last?: boolean; children: ReactNode} & Record<`data-${string}`, string>) {
    return (
        <li className="relative grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3 px-6 py-3" {...props}>
            {last ? null : <span aria-hidden="true" className="absolute top-10 bottom-0 left-[2.36rem] border-l border-dashed border-line" />}
            <span aria-hidden="true" className="relative grid size-7 place-items-center rounded-full bg-raised text-hue-map [&_svg]:size-4">
                {icon}
            </span>
            <div className="grid min-w-0 gap-2">
                <h3 className="m-0 flex items-center gap-2 text-ui font-semibold text-fg-1">
                    <span className="text-ui-sm tabular-nums text-fg-3">{step}</span>
                    {title}
                </h3>
                {children}
            </div>
        </li>
    );
}

interface WizardProps {
    store: MapState;
    data: NativeGameData;
    dimensionId: string | null;
    initialEntryZoneId?: string;
    finish: (value: string | null) => void;
}
/** 向导本体。`dimensionId` 为 null 时新建维度（可以不接入玩法），否则给已有维度加一条旅程。 */
function DimensionWizard({store, data, dimensionId, initialEntryZoneId, finish}: WizardProps) {
    const project = store.doc.project as NativeMapProject;
    const [name, setName] = useState(() =>
        dimensionId ? dimensionName(project, dimensionId) : t('mapOutline.dimensionName', {n: project.native.dimensions.length + 2})
    );
    // 第三种来法「用一个原版维度」：维度直接引用原版块，不写自己的数据。
    const [space, setSpace] = useState<DimensionSpaceKind | 'vanilla'>('site');
    const vanillaChoices = useMemo(() => vanillaDimensionChoices(data), [data]);
    const [vanilla, setVanilla] = useState(String(vanillaChoices[0]?.id ?? ''));
    const vanillaRow = vanillaChoices.find(row => String(row.id) === vanilla);
    const useVanilla = !dimensionId && space === 'vanilla';
    const [entry, setEntry] = useState<EntryKind>(dimensionId || initialEntryZoneId ? 'terminal' : 'none'),
        [mode, setMode] = useState<JourneyReturnMode>('objective');
    // 新建的维度还没有区域，现有区域都在它外面。
    const outside = dimensionId ? project.zones.filter(zone => zoneDimension(project, zone.id) !== dimensionId) : project.zones;
    const [entryZone, setEntryZone] = useState(initialEntryZoneId ?? outside[0]?.id ?? ''),
        [entryCommand, setEntryCommand] = useState('WARP'),
        [scan, setScan] = useState(''),
        [triggerZone, setTriggerZone] = useState(''),
        [entryObjective, setEntryObjective] = useState('0');
    const [returnCommand, setReturnCommand] = useState('RETURN'),
        [objective, setObjective] = useState('0'),
        [seconds, setSeconds] = useState(String(journeyTimedDefault)),
        [hints, setHints] = useState(false),
        [enterHint, setEnterHint] = useState<TextResourceContract>(),
        [backHint, setBackHint] = useState<TextResourceContract>(),
        [countdown, setCountdown] = useState(false),
        [countdownLabel, setCountdownLabel] = useState<TextResourceContract>(),
        [landing, setLanding] = useState<string | null>(null),
        [error, setError] = useState('');
    const inside = dimensionId ? project.zones.filter(zone => zoneDimension(project, zone.id) === dimensionId) : [];
    const [returnZone, setReturnZone] = useState(inside[0]?.id ?? '');
    // 目标选项和左栏「目标与撤离」读同一份任务清单：任务名加它在哪一层的第几项。
    const objectives = useMemo(() => planObjectives(project), [project]);
    const objectiveChoices: Choice[] = objectives.map((row, index) => [String(index), objectiveTitle(project, row)]);
    // 扫描完成：有入口门的区域的门扫描，和作者装的场景扫描；值是「区域|场景扫描」。
    const scans = useMemo(() => journeyScans(project, data), [project, data]);
    const scanChoices: [string, string][] = scans.map(row => [
        row.zoneId + '|' + (row.sceneScanId ?? ''),
        tj(row.sceneScanId ? 'scanScene' : 'scanDoor', {zone: zoneLabel(project, row.zoneId)})
    ]);
    const scanKey = scanChoices.some(([value]) => value === scan) ? scan : (scanChoices[0]?.[0] ?? '');
    // 入口默认在维度外面，但维度里的区域也能选（传送回这个维度的起点）；开门进入只列有入口门的区域。
    const entryZones = entry === 'door' ? project.zones.filter(zone => zone.parentZoneId) : project.zones;
    // 走进触发区：选一个已摆的触发区，旅程的出发区域就是它所在房间的区域。
    const triggers = project.triggerZones ?? [],
        triggerKey = triggers.some(row => row.id === triggerZone) ? triggerZone : (triggers[0]?.id ?? ''),
        triggerRoomZone = project.rooms.find(room => room.id === triggers.find(row => row.id === triggerKey)?.roomId)?.zoneId ?? '';
    const zoneOfEntry =
        entry === 'scan'
            ? scanKey.split('|')[0]
            : entry === 'trigger-zone'
              ? triggerRoomZone
              : entry === 'door'
                ? entryZones.some(zone => zone.id === entryZone)
                    ? entryZone
                    : (entryZones[0]?.id ?? '')
                : zoneEntries.has(entry)
                  ? entryZone
                  : '';
    const objectiveEntry = entry === 'objective-start' || entry === 'objective-complete';
    // 两种合法但少见的接法只提示、不拦：入口就在要进入的维度里，返回终端放在维度外面。
    const entryInside = !!dimensionId && !!zoneOfEntry && zoneDimension(project, zoneOfEntry) === dimensionId;
    const returnOutside = !!dimensionId && mode === 'condition' && !!returnZone && zoneDimension(project, returnZone) !== dimensionId;
    const zoneChoices = (zones: readonly {id: string}[]): Choice[] => zones.map(zone => [zone.id, zoneLabel(project, zone.id)]);
    // 限时返回是原版闪入，只能写进原版事件表；「走进区域」「走进触发区」都是行为，那里没有闪入秒数。
    // 引用原版的维度在这一关里没有区域，放不下返回终端，所以没有「条件返回」。
    const noZones = useVanilla || (!!dimensionId && !project.native.layouts.some(layout => layout.dimensionId === dimensionId));
    const returnModes = mapControlChoices('journey.return').filter(
        row => ((entry !== 'zone-enter' && entry !== 'trigger-zone') || row.value !== 'timed') && (!noZones || row.value !== 'condition')
    );
    const returnMode: JourneyReturnMode = returnModes.some(row => row.value === mode) ? mode : 'objective';
    // 回来落在出发维度的哪个区域：返回事件写在哪一层，区域就在那一层里数（目标层的事件在目标那一层，终端在终端那一层）。
    const originDimension = objectiveEntry ? null : zoneOfEntry ? zoneDimension(project, zoneOfEntry) : null;
    const returnLayer =
        returnMode === 'objective'
            ? objectiveEntry
                ? (objectives[Number(entryObjective)]?.context.layer ?? 0)
                : (zoneLayout(project, zoneOfEntry)?.layer ?? 0)
            : dimensionId && returnZone
              ? (zoneLayout(project, returnZone)?.layer ?? 0)
              : 0;
    const landingZones = project.zones.filter(
        zone => zoneDimension(project, zone.id) === originDimension && zoneLayout(project, zone.id)?.layer === returnLayer
    );
    const landingDefault = journeyReturnLanding === 'origin' && landingZones.some(zone => zone.id === zoneOfEntry) ? zoneOfEntry : '';
    const landingZone = landing !== null && (landing === '' || landingZones.some(zone => zone.id === landing)) ? landing : landingDefault;
    const secondsValue = Number(seconds);
    // 顶部倒计时的起点是进入那一刻宿主自己的触发：目标、门的扫描与场景扫描没有能点名宿主的触发，开关置灰并写明原因。
    const countdownBlocked = objectiveEntry
        ? tj('countdownObjective')
        : entry === 'scan'
          ? tj(scanKey.split('|')[1] ? 'countdownSceneScan' : 'countdownDoorScan')
          : '';
    const entryHost = (): JourneyEntryHost => {
        if (entry === 'terminal') return {kind: 'terminal', zoneId: entryZone, command: entryCommand};
        if (entry === 'scan') return {kind: 'scan', zoneId: zoneOfEntry, ...(scanKey.split('|')[1] ? {sceneScanId: scanKey.split('|')[1]} : {})};
        if (entry === 'trigger-zone') {
            if (!triggerKey) throw Error(tj('triggerZoneNone'));
            return {
                kind: 'trigger-zone',
                triggerZoneId: triggerKey,
                behavior: (nodeId, index) => triggerWarp(project, triggerKey, nodeId, index, target)
            };
        }
        if (objectiveEntry) {
            const context = objectives[Number(entryObjective)]?.context;
            if (!context) throw Error(tj('objectiveNone'));
            return {kind: 'objective', objective: context, phase: entry === 'objective-start' ? 'start' : 'complete'};
        }
        return {kind: entry === 'zone-enter' ? 'zone-enter' : 'door', zoneId: zoneOfEntry};
    };
    const plan = (target: string): JourneyPlan | null => {
        if (entry === 'none') return null;
        return {
            dimensionId: target,
            entry: entryHost(),
            mode: returnMode,
            ...(returnMode === 'objective' ? {objective: objectives[Number(objective)]?.context} : {}),
            ...(returnMode === 'condition' ? {returnCommand, ...(dimensionId ? {returnZoneId: returnZone} : {})} : {}),
            ...(returnMode === 'timed' ? {seconds: secondsValue, ...(hints ? {hints: {enter: enterHint, back: backHint}} : {})} : {}),
            ...(landingZone && (returnMode === 'objective' || returnMode === 'condition') ? {landingZoneId: landingZone} : {})
        };
    };
    // 底部一句话把整条旅程连起来读：从哪进、怎么回、回来落在哪。
    const target = dimensionId
        ? dimensionName(project, dimensionId)
        : useVanilla
          ? vanillaRow
              ? vanillaDimensionName(vanillaRow.id, 0)
              : tj('summary.newDimension')
          : name.trim() || tj('summary.newDimension');
    const objectiveName = (index: string) => (objectives[Number(index)] ? objectiveTitle(project, objectives[Number(index)]) : '—');
    const summary =
        entry === 'none'
            ? tj('summary.none', {dimension: target})
            : [
                  tj('summary.in.' + entry, {
                      zone: zoneOfEntry ? zoneLabel(project, zoneOfEntry) : '—',
                      command: entryCommand || '—',
                      trigger: triggers.find(row => row.id === triggerKey)?.name ?? '—',
                      objective: objectiveName(entryObjective),
                      dimension: target
                  }),
                  returnMode === 'objective'
                      ? tj('summary.back.objective', {objective: objectiveName(objective)})
                      : returnMode === 'condition'
                        ? tj('summary.back.condition', {
                              zone: dimensionId && returnZone ? zoneLabel(project, returnZone) : tj('summary.startZone'),
                              command: returnCommand || '—'
                          })
                        : returnMode === 'timed'
                          ? tj('summary.back.timed', {seconds: seconds || '—'})
                          : tj('summary.back.one-way'),
                  ...(landingZone && (returnMode === 'objective' || returnMode === 'condition')
                      ? [tj('summary.landingZone', {zone: zoneLabel(project, landingZone)})]
                      : [])
              ].join(tj('summary.joiner')) + tj('summary.end');
    // 落点状态：已摆几个、还能不能去摆（维度里还没有房间时不能摆）。
    const landingCount = dimensionId ? dimensionLandingRows(project, dimensionId).length : 0,
        landingRooms = dimensionId ? project.rooms.filter(room => landingDimensionId(project, room.id) === dimensionId).length : 0;
    const submit = () => {
        let created = '';
        const run = (next: MapProject) => {
            const native = next as NativeMapProject;
            validateNativeAuthoring(native);
            if (useVanilla) {
                if (!vanillaRow) throw Error(tj('vanillaNone'));
                created = addVanillaDimension(native, data, vanillaRow.id);
            } else if (!dimensionId) {
                created = addDimension(native, data, name.trim() || t('mapOutline.dimensionName', {n: native.native.dimensions.length + 2}));
                setDimensionSpace(native, created, space as DimensionSpaceKind);
            } else created = dimensionId;
            const journey = plan(created);
            if (!journey) return;
            const journeyId = addDimensionJourney(native, data, journey);
            if (journey.mode !== 'timed' || !countdown || countdownBlocked) return;
            setJourneyCountdownLabel(native, journeyId, countdownLabel);
            attachJourneyCountdown(native, forgeTemplates(), journeyId, dimensionName(native, created));
        };
        // 先在副本上跑一遍，失败的原因留在向导里；通过了再作为一条撤销记录提交。
        try {
            run(structuredClone(project));
        } catch (failure) {
            setError(errorMessage(failure));
            return;
        }
        if (store.change(run)) finish(created);
    };
    // 文字字段是一行属性：标签在左，输入框在右（框用这一行的 id 和名字）。
    const field = (label: string, control: ReactNode) => (
        <PropertyRow label={label} width="wide">
            {control}
        </PropertyRow>
    );
    const joined = entry !== 'none';
    // 步骤号：新建维度时第一步问这个维度怎么来。
    const step = (index: number) => index + (dimensionId ? 0 : 1);
    const radios = (
        label: string,
        value: string,
        onChange: (value: string) => void,
        options: {value: string; label: string; help?: string}[],
        data: string
    ) => (
        <RadioGroup aria-label={label} value={value} onValueChange={next => onChange(String(next))}>
            {options.map(option => (
                <label key={option.value} className="items-start gap-2 text-fg-1" style={radioRow}>
                    <RadioGroupItem value={option.value} className="mt-0.5" {...{[data]: option.value}} />
                    <span className="grid gap-0.5">
                        <span className={option.help ? 'font-semibold' : 'font-normal'}>{option.label}</span>
                        {option.help ? <small className="font-normal text-fg-3">{option.help}</small> : null}
                    </span>
                </label>
            ))}
        </RadioGroup>
    );
    return (
        <DialogShellBody
            title={dimensionId ? tj('addTitle', {dimension: dimensionName(project, dimensionId)}) : tj('title')}
            help={tj('help')}
            onCancel={() => finish(null)}
            primary={{label: dimensionId ? tj('addJourney') : tj('create'), onClick: submit, data: {'data-journey-create': ''}}}
            note={
                error ? (
                    <span role="alert" className="text-danger-ink">
                        {error}
                    </span>
                ) : undefined
            }
        >
            <div className="grid min-w-0 gap-3" data-dimension-wizard="">
                {!dimensionId && !useVanilla
                    ? field(
                          mapControlText('journey.name'),
                          <Input
                              inline
                              data-dimension-name
                              value={name}
                              maxLength={mapControl('journey.name').maxLength ?? undefined}
                              onChange={event => setName(event.currentTarget.value)}
                          />
                      )
                    : null}
                <ol className="m-0 grid list-none gap-0 p-0" data-journey-flow="">
                    {!dimensionId ? (
                        <FlowStep step={1} icon={<Boxes />} title={tj('spaceTitle')} data-journey-space={space}>
                            {radios(
                                tj('spaceTitle'),
                                space,
                                value => {
                                    setSpace(value as DimensionSpaceKind | 'vanilla');
                                    setError('');
                                },
                                [...(Object.keys(dimensionSpaceKinds) as DimensionSpaceKind[]), 'vanilla'].map(kind => ({
                                    value: kind,
                                    label: tj('space.' + kind),
                                    help: tj('space.' + kind + 'Help')
                                })),
                                'data-journey-space-option'
                            )}
                            {useVanilla ? (
                                vanillaChoices.length ? (
                                    <div className="grid min-w-0 gap-1" data-journey-vanilla={vanilla}>
                                        <ChoiceField
                                            label={tj('vanillaPick')}
                                            value={vanilla}
                                            searchable
                                            choices={vanillaChoices.map(row => ({
                                                value: String(row.id),
                                                label: vanillaDimensionName(row.id, 0),
                                                hint: row.levels[0] + (row.levels.length > 1 ? '…' : '')
                                            }))}
                                            onCommit={setVanilla}
                                        />
                                        {vanillaRow ? <p className="map-help">{vanillaSummary(vanillaRow)}</p> : null}
                                    </div>
                                ) : (
                                    <p role="alert" className="map-help">
                                        {tj('vanillaNone')}
                                    </p>
                                )
                            ) : null}
                        </FlowStep>
                    ) : null}
                    <FlowStep step={step(1)} icon={<LogIn />} title={mapControlText('journey.entry')} data-journey-entry={entry}>
                        {radios(
                            mapControlText('journey.entry'),
                            entry,
                            value => {
                                setEntry(value as EntryKind);
                                setError('');
                            },
                            mapControlChoices('journey.entry').filter(row => !dimensionId || row.value !== 'none'),
                            'data-journey-entry-option'
                        )}
                        {entry === 'scan' ? (
                            scanChoices.length ? (
                                <ChoiceField label={tj('scan')} value={scanKey} choices={scanChoices} onCommit={setScan} />
                            ) : (
                                <p role="alert" className="map-help">
                                    {tj('scanNone')}
                                </p>
                            )
                        ) : null}
                        {entry === 'trigger-zone' ? (
                            triggers.length ? (
                                <ChoiceField
                                    label={tj('triggerZone')}
                                    value={triggerKey}
                                    choices={triggers.map(row => [
                                        row.id,
                                        row.name + ' · ' + zoneLabel(project, project.rooms.find(room => room.id === row.roomId)?.zoneId ?? '')
                                    ])}
                                    onCommit={setTriggerZone}
                                />
                            ) : (
                                <p role="alert" className="map-help">
                                    {tj('triggerZoneNone')}
                                </p>
                            )
                        ) : null}
                        {objectiveEntry ? (
                            objectiveChoices.length ? (
                                <ChoiceField label={tj('entryObjective')} value={entryObjective} choices={objectiveChoices} onCommit={setEntryObjective} />
                            ) : (
                                <p role="alert" className="map-help">
                                    {tj('objectiveNone')}
                                </p>
                            )
                        ) : null}
                        {entryInside ? (
                            <p role="status" className="map-help text-warn" data-journey-hint="entry-inside">
                                {tj('entryInside')}
                            </p>
                        ) : null}
                        {mapControlsVisible('map-dimension-journey.visible.1', {entry}) ? (
                            <>
                                <MapField
                                    control="map-dimension-journey.journey.entryZone"
                                    value={zoneOfEntry}
                                    choices={zoneChoices(entryZones)}
                                    onCommit={setEntryZone}
                                />
                                {!entryZones.length ? (
                                    <p role="alert" className="map-help">
                                        {tj('entryNoZone')}
                                    </p>
                                ) : null}
                                {entry === 'terminal'
                                    ? field(
                                          mapControlText('journey.entryCommand'),
                                          <Input
                                              inline
                                              data-journey-entry-command
                                              value={entryCommand}
                                              maxLength={mapControl('journey.entryCommand').maxLength ?? undefined}
                                              onChange={event => setEntryCommand(event.currentTarget.value)}
                                          />
                                      )
                                    : null}
                            </>
                        ) : null}
                    </FlowStep>
                    {joined ? (
                        <FlowStep step={step(2)} icon={<MapPin />} title={tj('landingTitle')} data-journey-landing={dimensionId ? landingCount : 'new'}>
                            <p className="m-0 text-ui-sm text-fg-2">
                                {noZones
                                    ? tj('landingVanilla')
                                    : dimensionId
                                      ? tj('landingStatus', {count: landingCount, max: dimensionLandingSlots})
                                      : tj('landingNew')}
                            </p>
                            {dimensionId && !noZones ? (
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    className="justify-self-start"
                                    data-journey-landing-add=""
                                    disabled={!landingRooms || landingCount >= dimensionLandingSlots}
                                    disabledReason={
                                        !landingRooms ? t('mapFlow.landings.noRoom') : t('mapInspector.landings.full', {max: dimensionLandingSlots})
                                    }
                                    onClick={() => {
                                        finish(null);
                                        openAdd(store, {specialPoint: {kind: 'dimension-landing', dimensionId}});
                                    }}
                                >
                                    <MapPin />
                                    {tj('landingAdd')}
                                </Button>
                            ) : null}
                            {/* 已放的落点里游戏会拒绝传送的，在这一步就指出来并给吸附。 */}
                            {dimensionId
                                ? dimensionLandingRows(project, dimensionId).map(({room, landing}) => (
                                      <LandingFloorNotice key={landing.id} store={store} room={room} landing={landing} named />
                                  ))
                                : null}
                        </FlowStep>
                    ) : null}
                    {mapControlsVisible('map-dimension-journey.visible.2', {entry}) ? (
                        <FlowStep step={step(3)} last icon={<Undo2 />} title={mapControlText('journey.return')} data-journey-mode={returnMode}>
                            {radios(
                                mapControlText('journey.return'),
                                returnMode,
                                value => {
                                    setMode(value as JourneyReturnMode);
                                    setError('');
                                },
                                returnModes.map(row => ({...row, help: mapControlHelp('journey.return.' + row.value)})),
                                'data-journey-mode-option'
                            )}
                            {returnMode === 'timed'
                                ? field(
                                      tj('seconds'),
                                      <Input
                                          inline
                                          type="number"
                                          min={1}
                                          step={1}
                                          data-journey-seconds
                                          value={seconds}
                                          onChange={event => setSeconds(event.currentTarget.value)}
                                      />
                                  )
                                : null}
                            {mapControlsVisible('map-dimension-journey.visible.3', {mode: returnMode}) ? (
                                objectiveChoices.length ? (
                                    <MapField
                                        control="map-dimension-journey.journey.objective"
                                        value={objective}
                                        choices={objectiveChoices}
                                        onCommit={setObjective}
                                    />
                                ) : (
                                    <p role="alert" className="map-help">
                                        {tj('objectiveNone')}
                                    </p>
                                )
                            ) : null}
                            {mapControlsVisible('map-dimension-journey.visible.5', {mode: returnMode}) ? (
                                <>
                                    {dimensionId ? (
                                        <MapField
                                            control="map-dimension-journey.journey.returnZone"
                                            value={returnZone}
                                            choices={zoneChoices([...inside, ...outside])}
                                            onCommit={setReturnZone}
                                        />
                                    ) : (
                                        <p className="map-help">{tj('returnZoneNew')}</p>
                                    )}
                                    {returnOutside ? (
                                        <p role="status" className="map-help text-warn" data-journey-hint="return-outside">
                                            {tj('returnOutside')}
                                        </p>
                                    ) : null}
                                    {field(
                                        mapControlText('journey.returnCommand'),
                                        <Input
                                            inline
                                            data-journey-return-command
                                            value={returnCommand}
                                            maxLength={mapControl('journey.returnCommand').maxLength ?? undefined}
                                            onChange={event => setReturnCommand(event.currentTarget.value)}
                                        />
                                    )}
                                </>
                            ) : null}
                            {returnMode === 'objective' || returnMode === 'condition' ? (
                                <ChoiceField
                                    label={tj('landingZone')}
                                    value={landingZone}
                                    choices={[['', tj('landingZoneNative')], ...zoneChoices(landingZones)]}
                                    onCommit={setLanding}
                                />
                            ) : returnMode === 'timed' ? (
                                <>
                                    <p className="map-help">{tj('timedBackHint')}</p>
                                    <PropertyRow label={tj('hints')}>
                                        <Switch inline aria-label={tj('hints')} data-journey-hints="" checked={hints} onCheckedChange={setHints} />
                                    </PropertyRow>
                                    {hints ? (
                                        <>
                                            <p className="map-help">{tj('hintsHelp')}</p>
                                            {(
                                                [
                                                    ['enterHint', enterHint, setEnterHint],
                                                    ['backHint', backHint, setBackHint]
                                                ] as const
                                            ).map(([key, value, set]) => (
                                                <div key={key} className="grid min-w-0 gap-1" data-journey-hint-text={key}>
                                                    <span className="text-ui-sm text-fg-2">{tj(key)}</span>
                                                    <TextResourceField label={tj(key)} value={value} onChange={set} />
                                                </div>
                                            ))}
                                        </>
                                    ) : null}
                                    <PropertyRow label={tj('countdown')}>
                                        <Switch
                                            inline
                                            aria-label={tj('countdown')}
                                            data-journey-countdown=""
                                            checked={countdown && !countdownBlocked}
                                            disabled={!!countdownBlocked}
                                            onCheckedChange={setCountdown}
                                        />
                                    </PropertyRow>
                                    {countdownBlocked ? (
                                        <p className="map-help" data-journey-countdown-blocked="">
                                            {countdownBlocked}
                                        </p>
                                    ) : countdown ? (
                                        <>
                                            <p className="map-help">{tj('countdownHelp')}</p>
                                            <div className="grid min-w-0 gap-1" data-journey-countdown-label="">
                                                <span className="text-ui-sm text-fg-2">{tj('countdownLabel')}</span>
                                                <TextResourceField label={tj('countdownLabel')} value={countdownLabel} onChange={setCountdownLabel} />
                                            </div>
                                        </>
                                    ) : null}
                                </>
                            ) : null}
                        </FlowStep>
                    ) : null}
                </ol>
                <p className="m-0 flex items-start gap-2 rounded-control bg-raised px-3 py-2 text-ui-sm text-fg-1" data-journey-summary="">
                    <Route aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-hue-map" />
                    {summary}
                </p>
            </div>
        </DialogShellBody>
    );
}

/** 统一添加会话中的维度向导；确认才提交原维度与旅程事务。 */
export function DimensionWizardSession({
    store,
    dimensionId,
    initialEntryZoneId,
    selectCreated,
    close
}: {
    store: MapState;
    dimensionId: string | null;
    initialEntryZoneId?: string;
    selectCreated?: boolean;
    close: () => void;
}) {
    const {data, error} = useMapSpawnData(store);
    return (
        <Dialog
            open
            onOpenChange={open => {
                if (!open) close();
            }}
        >
            <DialogContent size="md" showCloseButton={false} className="flex flex-col gap-0 overflow-hidden p-0">
                {error ? (
                    <p role="alert" className="m-0 p-5 text-ui-sm text-danger-ink">
                        {error}
                    </p>
                ) : data ? (
                    <DimensionWizard
                        store={store}
                        data={data}
                        dimensionId={dimensionId}
                        initialEntryZoneId={initialEntryZoneId}
                        finish={created => {
                            close();
                            if (created && selectCreated) void store.selectDimension(created);
                        }}
                    />
                ) : (
                    <p role="status" className="m-0 p-5 text-ui-sm text-fg-3">
                        {t('mapOutline.dimensionAddLoading')}
                    </p>
                )}
            </DialogContent>
        </Dialog>
    );
}

/** 区域事件表在旅程里的叫法。 */
const zoneHostKeys: Record<string, string> = {
    EventsOnOpenDoor: 'host.door',
    EventsOnDoorScanDone: 'host.scan',
    WorldEventChainedPuzzleDatas: 'host.sceneScan'
};
/** 宿主的人话名字：哪个区域的哪条终端指令、哪个区域的门、哪个目标完成时。 */
function journeyTerminalIndex(project: MapProject, host: Extract<JourneyHost, {kind: 'terminal'}>, journeyId?: string): number {
    const zone = project.zones.find(row => row.id === host.zoneId);
    const matches = nativeObjects(zone?.nativeFields.TerminalPlacements).flatMap((terminal, index) =>
        nativeObjects(terminal.UniqueCommands).some(
            row =>
                nativeString(row.Command) === host.command &&
                (!journeyId || nativeObjects(row.CommandEvents).some(event => nativeString(event.authorId)?.startsWith('fx/journey:' + journeyId + ':')))
        )
            ? [index]
            : []
    );
    return matches.length === 1 ? matches[0] : -1;
}
function hostText(project: MapProject, host: JourneyHost, journeyId?: string): string {
    if (host.kind === 'terminal') {
        const index = journeyTerminalIndex(project, host, journeyId);
        return index < 0
            ? tj('host.terminal', {zone: zoneLabel(project, host.zoneId), command: host.command})
            : tf('terminalHost', {zone: zoneLabel(project, host.zoneId), n: index + 1, command: host.command});
    }
    if (host.kind === 'zone')
        return tj(zoneHostKeys[host.trigger] ?? 'host.zone', {
            zone: zoneLabel(project, host.zoneId)
        });
    if (host.kind === 'zone-event') return tj('host.zoneEnter', {zone: zoneLabel(project, host.zoneId)});
    if (host.kind === 'trigger-zone')
        return tj('host.triggerZone', {
            trigger: project.triggerZones?.find(row => row.id === host.triggerZoneId)?.name ?? '',
            zone: zoneLabel(project, host.zoneId)
        });
    if (host.kind === 'objective') {
        const row = planObjectives(project).find(entry => entry.blockId === host.blockId),
            start = host.trigger === 'EventsOnActivate';
        return row
            ? tj(start ? 'host.objectiveStartNamed' : 'host.objectiveNamed', {objective: objectiveTitle(project, row)})
            : tj(start ? 'host.objectiveStart' : 'host.objective');
    }
    return tj('host.dimension');
}
/** 点旅程的一端：选中它的宿主，打开宿主上能改这条效果的地方。 */
function openJourneyHost(store: MapState, host: JourneyHost, journeyId?: string): boolean {
    const project = store.doc.project;
    if (!project) return false;
    if (host.kind === 'objective') {
        const context = planObjectives(project).find(row => row.blockId === host.blockId)?.context;
        if (!context) return false;
        void openObjective(store, context, 'when');
        return true;
    }
    if (host.kind === 'terminal') {
        const index = journeyTerminalIndex(project, host, journeyId);
        if (index < 0) return false;
        void store.setSelection({id: String(index), type: 'terminal', roomId: host.zoneId}).then(ok => {
            if (ok) store.openInspectorTab('when');
        });
        return true;
    }
    if (host.kind === 'trigger-zone') {
        const trigger = project.triggerZones?.find(row => row.id === host.triggerZoneId);
        if (!trigger) return false;
        void store.setSelection({id: trigger.id, type: 'trigger-zone', roomId: trigger.roomId}).then(ok => {
            if (ok) store.openInspectorTab('when');
        });
        return true;
    }
    if ((host.kind === 'zone' || host.kind === 'zone-event') && project.zones.some(zone => zone.id === host.zoneId)) {
        void store.setSelection({id: host.zoneId, type: 'zone'}).then(ok => {
            if (ok) store.openInspectorTab('when');
        });
        return true;
    }
    return false;
}

/** 限时旅程的顶部倒计时开关：开着时写明从几秒开始；关掉就把那份倒计时行为连同挂载一起删掉，再打开按闪入秒数重新挂一份。 */
function JourneyCountdownSwitch({store, journey}: {store: MapState; journey: DimensionJourney}) {
    const project = store.doc.project!,
        entry = journey.entries[0]!;
    const row = journeyCountdowns(project).find(item => item.journeyId === journey.id);
    const host = journeyCountdownHost(project, entry),
        blocked = !row && 'reason' in host ? host.reason : '';
    const toggle = (on: boolean) =>
        store.change(next => {
            if (!on) return removeJourneyCountdown(next, journey.id);
            attachJourneyCountdown(next, forgeTemplates(), journey.id, typeof journey.dimensionId === 'string' ? dimensionName(next, journey.dimensionId) : '');
        });
    return (
        <>
            <PropertyRow label={tj('countdown')}>
                <Switch
                    inline
                    aria-label={tj('countdown')}
                    data-journey-countdown-switch={journey.id}
                    checked={!!row}
                    disabled={!!blocked}
                    onCheckedChange={toggle}
                />
            </PropertyRow>
            {row || blocked ? (
                <p className="map-help" data-journey-countdown-state={row ? 'on' : 'blocked'}>
                    {row ? tj('countdownOn', {start: JSON.stringify(row.start ?? null)}) : blocked}
                </p>
            ) : null}
        </>
    );
}

/** 「进出这个维度」：送进当前维度的每条旅程，写明怎么进、怎么回来、还缺什么；可以再加一条。 */
export function DimensionJourneys({store, data}: {store: MapState; data: NativeGameData | null}) {
    const [successor, setSuccessor] = useState(false),
        [destination, setDestination] = useState('');
    const project = store.doc.project!,
        current = store.dimensionId;
    if (!current || !project.native) return null;
    const journeys = dimensionJourneys(project).filter(row => row.dimensionId === current);
    const problems = dimensionJourneyProblems(project);
    const onward = dimensionWarps(project).filter(warp => isOnwardWarp(warp, current));
    const extraction = project.rooms.find(room => room.id === extractionRoomId(project) && zoneDimension(project, room.zoneId) === current);
    const title = (journey: DimensionJourney) => (journey.mode ? tj('mode.' + journey.mode) : tj('modeUnknown'));
    // 限时旅程没有返回事件：进入那一条写明几秒后自动送回。
    const hosts = (journey: DimensionJourney) => [
        ...journey.entries.map(row => ({
            key: 'in',
            text:
                tj('enter', {host: hostText(project, row.host, journey.id)}) +
                (row.seconds !== undefined ? tj('summary.joiner') + tj('timedBack', {seconds: row.seconds}) : ''),
            host: row.host
        })),
        ...journey.returns.map(row => ({key: 'back', text: tj('back', {host: hostText(project, row.host, journey.id)}), host: row.host}))
    ];
    // 大纲底部这一格没有自己的内边距：与上方清单对齐，开关的触控外沿也不会顶出面板。
    return (
        <div className="px-3 pb-2">
            <MapPanelSection
                title={tj('listTitle')}
                icon={<Route />}
                help={tj('listHelp')}
                count={journeys.length}
                data-dimension-journeys=""
                actions={
                    <IconButton
                        size="icon-sm"
                        className="text-accent-ink"
                        label={data ? tj('addJourney') : t('mapOutline.dimensionAddLoading')}
                        icon={<Plus />}
                        disabled={!data}
                        data-journey-add=""
                        onClick={() => {
                            if (data) openAdd(store, {journey: {dimensionId: current}});
                        }}
                    />
                }
            >
                {journeys.map(journey => (
                    <div key={journey.id} className="grid gap-1" data-journey={journey.id} data-journey-mode={journey.mode ?? undefined}>
                        <strong className="text-ui-sm text-fg-1">{title(journey)}</strong>
                        {hosts(journey).map((row, index) => (
                            <ListRow
                                key={row.key + index}
                                title={row.text}
                                trailing={<ArrowRight />}
                                onClick={() => {
                                    if (!openJourneyHost(store, row.host, journey.id)) notify(tf('sourceMissing'));
                                }}
                            />
                        ))}
                        {journey.mode === 'timed' && journey.entries[0] ? <JourneyCountdownSwitch store={store} journey={journey} /> : null}
                        {problems
                            .filter(problem => problem.journeyId === journey.id)
                            .map(problem => (
                                <p
                                    key={problem.code}
                                    role={problem.blocking ? 'alert' : 'status'}
                                    className={problem.blocking ? 'map-help text-danger-ink' : 'map-help text-warn'}
                                    data-journey-problem={problem.code}
                                >
                                    {journeyProblemText(project, problem)}
                                </p>
                            ))}
                    </div>
                ))}
                {!journeys.length ? <p className="map-help">{tj('empty')}</p> : null}
                {journeys.some(journey => journey.mode === 'one-way') ? (
                    <div className="grid gap-1 pt-2" data-dimension-onward="">
                        <div className="flex items-center justify-between gap-2">
                            <strong className="text-ui-sm">{tf('onward')}</strong>
                            <IconButton
                                size="icon-sm"
                                label={!data ? t('mapOutline.dimensionAddLoading') : tf('addOnward')}
                                icon={<Plus />}
                                disabled={!data}
                                onClick={() => setSuccessor(true)}
                            />
                        </div>
                        {onward.map((warp, index) => (
                            <ListRow
                                key={index}
                                title={tf('onwardRoute', {
                                    host: hostText(project, warp.host, warp.journey?.id),
                                    destination: warp.target ? dimensionName(project, warp.target) : t('mapShell.realityDimension')
                                })}
                                trailing={<ArrowRight />}
                                onClick={() => {
                                    if (!openJourneyHost(store, warp.host, warp.journey?.id)) notify(tf('sourceMissing'));
                                }}
                            />
                        ))}
                        {extraction ? (
                            <ListRow
                                title={tf('extraction', {room: roomTitle(project, extraction, store.doc.nativeTemplates)})}
                                trailing={<ArrowRight />}
                                onClick={() => void store.setSelection({type: 'room', id: extraction.id, roomId: extraction.id})}
                            />
                        ) : null}
                        {!onward.length && !extraction ? <p className="map-help">{tf('onwardMissing')}</p> : null}
                    </div>
                ) : null}
                <DimensionLandingsPanel store={store} dimensionId={current} />
                <DimensionWarpRules store={store} dimensionId={current} />
                <DialogShell
                    size="md"
                    open={successor}
                    onOpenChange={setSuccessor}
                    title={tf('addOnward')}
                    help={tf('onwardHelp')}
                    primary={{
                        label: tf('configureOnward'),
                        disabled: !destination || !data,
                        onClick: () => {
                            if (!data || !destination) return;
                            setSuccessor(false);
                            openAdd(store, {
                                journey: {
                                    dimensionId: destination === 'new' ? null : destination,
                                    initialEntryZoneId: project.zones.find(zone => zoneDimension(project, zone.id) === current)?.id
                                }
                            });
                        }
                    }}
                >
                    <ChoiceField
                        label={tf('destination')}
                        value={destination}
                        choices={[
                            ['new', tf('newDestination')],
                            ...project.native.dimensions
                                .filter(row => row.id !== current)
                                .map(row => [row.id, dimensionName(project, row.id)] as [string, string])
                        ]}
                        onCommit={setDestination}
                    />
                </DialogShell>
            </MapPanelSection>
        </div>
    );
}
