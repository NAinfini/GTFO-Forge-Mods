import {
    Component,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ErrorInfo,
    type MutableRefObject,
    type ReactNode
} from 'react';
import {
    ArrowLeftRight,
    Ban,
    Box,
    Check,
    CircleCheck,
    DoorClosed,
    DoorOpen,
    Flag,
    Globe,
    Layers3,
    Route,
    Shield,
    ShieldCheck,
    TriangleAlert,
    Waypoints
} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import {DialogShellBody, openDialogShell, type DialogFrameProps} from '../../../shared/editor/dialog-shell.tsx';
import {activeModal} from '../../../shared/ui/dialog-navigation.ts';
import type {MapViewSlice} from '../state/map-view.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {DoorwayChooser, doorwayLabel} from './map-doorway-chooser.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {Pager} from '../../../shared/ui/pager.tsx';
import {FilterBar, type FilterTag} from '../../../shared/ui/filter-bar.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {SearchInput} from '../../../shared/ui/search-input.tsx';
import {MapSelectField as SelectField} from '../inspector/map-select-field.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {SimpleTooltip, Tooltip, TooltipContent, TooltipTrigger} from '../../../shared/ui/tooltip.tsx';
import type {RoomPlacement} from '../../../forge/map/map-placement.ts';
import {placeRoomTemplate} from '../../../forge/map/commands/map-room-commands.ts';
import {roomDoorProfile} from '../../../forge/room/room-door-match.ts';
import {roomAltitudeStep, roomDropConnections, roomDropText} from '../../../forge/map/map-room-altitude.ts';
import {roomProfiles} from '../../../forge/map/map-room-layout.ts';
import {HeightStepper} from '../inspector/map-room-altitude.tsx';
import {dedicatedObjectiveRoom} from '../../../forge/map/map-objective-checks.ts';
import {MapPreviewThumbnail} from '../viewport/map-preview-thumbnail.tsx';
import {RoomPreview} from '../viewport/map-room-preview.tsx';
import {
    PAGE_SIZE,
    candidateRows,
    loadRoomChoice,
    defaultDoorKind,
    defaultEntrance,
    doorwayCounts,
    environmentOptions,
    evidenceDetail,
    filterFields,
    newZoneRequest,
    openingLabel,
    placementVeto,
    pickerCandidates,
    representativeTemplates,
    resolveTargetZone,
    selectionPlan,
    sizeLabel,
    targetZoneItems,
    templatePage,
    templatePrefabName,
    templateRole,
    templateShapeLabel,
    templateTitle,
    terrainName,
    zoneBoundaryDoor,
    zoneItems,
    type AttachVerdict,
    type NativeRoomChoice,
    type NativeRoomPreparation,
    type RoomFilterState,
    type RoomPickerCreation,
    type RoomPickerExpansion,
    type RoomPickerTemplate,
    type RoomRole,
    type ZoneOption
} from './map-room-picker-model.ts';
import type {RoomPreviewSource} from '../../../shared/render/map-room-viewer.ts';
import type {MapProject, MapRoomConnection, NativeMapProject} from '../../../forge/map/map-types.ts';
import {attachBulkheadLayer, freeBulkheadLayer} from '../../../forge/map/map-objective-layers.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {layerNameKeys} from './map-canvas-menus.tsx';
import './map-room-picker.css';
import {errorMessage} from '../../../forge/json.ts';
import {readPublicData} from '../../../forge/public-data.ts';

export type {NativeRoomChoice} from './map-room-picker-model.ts';

const failure = (error: unknown): string => errorMessage(error);

/** 门型的图标：无门是直通、普通门是小门、安全门 / Apex 门是区域边界、隔离门通往另一个目标层。 */
const doorIcons: Record<MapRoomConnection['kind'], ReactNode> = {
    none: <ArrowLeftRight />,
    weak: <DoorClosed />,
    security: <ShieldCheck />,
    apex: <Shield />,
    bulkhead: <Layers3 />
};

export interface RoomPickerOptions {
    workspace?: MapViewSlice;
    browsePublished?: (signal: AbortSignal) => Promise<RoomPickerTemplate | null>;
    prepareTemplate?: (template: RoomPickerTemplate) => Promise<NativeRoomPreparation | null | undefined>;
    /** 候选房能不能接上：`zoneId` 是新房间要接的区域（新建子区域时是它的父区域），`doorKind` 是从出口加房间时选的门型。 */
    attachVerdict?: (template: RoomPickerTemplate, zoneId: string, doorKind: MapRoomConnection['kind'] | null, doorDrop?: number) => AttachVerdict | null;
    zones?: ZoneOption[];
    zoneId?: string;
    /** 作者点的是“新建区域”：弹窗一打开目标就是新子区域，`zoneId` 是它的父区域。 */
    newZone?: boolean;
    /** 打开时的用途筛选（例如只列反应堆或 HSU 激活这类目标专用房）。 */
    role?: RoomRole;
    saved?: RoomPickerTemplate[];
    selectedId?: string | null;
    entry?: boolean;
    expansion?: RoomPickerExpansion | null;
    creation?: RoomPickerCreation | null;
    /** 能不能「添加并继续接」：宿主加完这一间会从它的空出口再开一次选房。 */
    canContinue?: boolean;
    /** 接着上一间继续时沿用的门型；这个出口用不了它时照常取默认。 */
    initialDoorKind?: MapRoomConnection['kind'] | null;
    /** 接着上一间继续、还用 `selectedId` 那个模板时，先从上一间用的门洞进。 */
    initialDoorway?: string | null;
}

export async function chooseNativeRoom(
    signal: AbortSignal,
    templates: readonly RoomPickerTemplate[],
    onChoose: (template: RoomPickerTemplate, choice: NativeRoomChoice) => void | Promise<void>,
    options: RoomPickerOptions = {}
): Promise<void> {
    const workspace = options.workspace;
    if (workspace && !activeModal()) {
        signal.throwIfAborted();
        workspace.roomTool?.cancel();
        return new Promise<void>(resolve => {
            const life = new AbortController();
            const finish = () => {
                if (life.signal.aborted) return;
                life.abort();
                signal.removeEventListener('abort', finish);
                workspace.roomTool = null;
                workspace.roomPreview = null;
                workspace.emit();
                resolve();
            };
            signal.addEventListener('abort', finish, {once: true});
            workspace.roomTool = {
                fromRoomId: options.expansion?.roomId,
                cancel: finish,
                render: (canvas, status) => (
                    <RoomPickerDialog
                        {...options}
                        canvas={canvas}
                        toolStatus={status}
                        templates={templates}
                        onChoose={onChoose}
                        signal={life.signal}
                        finish={finish}
                    />
                )
            };
            workspace.emit();
        });
    }
    // 全站弹窗外壳的最宽一档；定高，换筛选、换页时框不跳。
    const className = 'map-room-dialog sm:h-[min(52rem,calc(100dvh-2rem))]' + (options.creation ? ' map-expedition-create-dialog' : '');
    await openDialogShell<void>(
        signal,
        (finish, life) => <RoomPickerDialog {...options} templates={templates} onChoose={onChoose} signal={life} finish={finish} />,
        {size: 'xl', className}
    );
}

interface RoomPickerDialogProps extends RoomPickerOptions {
    canvas?: ReactNode;
    toolStatus?: ReactNode;
    templates: readonly RoomPickerTemplate[];
    onChoose: (template: RoomPickerTemplate, choice: NativeRoomChoice) => void | Promise<void>;
    signal: AbortSignal;
    finish: (value: void | null) => void;
}

/** 隔离门接出去的房间放在哪：「次要层 · 区域 N 的第 1 间」。区域号由建层时的编号规则决定，
 *  在工程的副本上把这一层建出来读它的名字，不改作者的工程。 */
function bulkheadDestination(project: MapProject, sourceZoneId: string): string {
    const layer = freeBulkheadLayer(project);
    if (layer === null || !project.native || !sourceZoneId) return t('mapNativeLibrary.doorKindBulkhead');
    try {
        const copy = structuredClone(project) as NativeMapProject;
        const {rootZoneId} = attachBulkheadLayer(copy, {target: layer, sourceZoneId});
        return t('mapNativeLibrary.bulkheadDestination', {layer: t(layerNameKeys[layer]), zone: zoneTitle(copy, rootZoneId)});
    } catch {
        return t('mapNativeLibrary.doorKindBulkhead');
    }
}

/** 设置条里的一项：短标签（带 ⓘ）在左，控件在右，各项控件同高。 */
function Setting({
    label,
    help,
    className,
    children,
    ...props
}: {label: ReactNode; help?: string; className?: string; children: ReactNode} & Record<`data-${string}`, string>) {
    return (
        <div className={'map-room-setting' + (className ? ' ' + className : '')} {...props}>
            <span className="map-room-setting-label">
                {label}
                {help ? <FieldHelp text={help} /> : null}
            </span>
            {children}
        </div>
    );
}

/** 门口落差的结论：标签只写连接方式（平地 / 单落差楼梯…），落差数值在悬停提示里。 */
function DropChip({row}: {row: ReturnType<typeof roomDropConnections>[number]}) {
    const text = roomDropText(row);
    return (
        <SimpleTooltip label={text}>
            <span className="map-room-chip" data-chip="drop" data-room-drop={row.status} role="status" aria-label={text} tabIndex={0}>
                {row.status === 'native' ? <CircleCheck /> : <TriangleAlert />}
                {t('mapInspector.roomHeight.family' + row.family)}
            </span>
        </SimpleTooltip>
    );
}

function PickerFrame({toolStatus, ...props}: DialogFrameProps & {toolStatus?: ReactNode}) {
    if (!toolStatus) return <DialogShellBody {...props} />;
    const {title, actions, primary, note, onCancel, children} = props;
    return (
        <section className="map-room-tool" data-room-tool="" aria-label={title}>
            <header className="map-room-tool-bar">
                <h2 className="m-0 text-section font-semibold text-fg-1">{title}</h2>
                {actions}
                <div className="map-room-tool-note" aria-live="polite">
                    {note}
                </div>
                {toolStatus}
                <Button size="sm" variant="ghost" onClick={onCancel} data-room-cancel="">
                    {t('map.cancel')}
                </Button>
                {primary && (
                    <Button size="sm" onClick={primary.onClick} disabled={primary.disabled} disabledReason={primary.disabledReason} {...primary.data}>
                        {primary.label}
                    </Button>
                )}
            </header>
            {children}
        </section>
    );
}

function RoomPickerDialog({
    templates,
    canvas,
    toolStatus,
    workspace,
    onChoose,
    finish,
    signal,
    zones = [],
    zoneId = '',
    newZone = false,
    role = '',
    saved = [],
    selectedId = null,
    entry = false,
    expansion = null,
    creation = null,
    canContinue = false,
    initialDoorKind = null,
    initialDoorway = null,
    browsePublished,
    prepareTemplate = async () => undefined,
    attachVerdict
}: RoomPickerDialogProps) {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    // 对话框拥有自己的候选对象：准备状态永远不落到共享的原版目录上。
    const [candidates] = useState(() => pickerCandidates(templates, saved));
    const [name, setName] = useState(() => creation?.initialName || '');
    const [selected, setSelected] = useState<RoomPickerTemplate | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [previewError, setPreviewError] = useState<'load' | 'placement' | null>(null);
    const [placement, setPlacement] = useState<RoomPlacement | null>(null);
    const [placementReady, setPlacementReady] = useState(false);
    // 双击的意思是「就它了」。卡片选中后落点还在后台算，那一瞬间的确认不能就这么掉地上：
    // 记下这个意图，准备好了替作者提交。改选房间或改区域都会撤销它。
    const [confirmWanted, setConfirmWanted] = useState(false);
    const [reloadToken, setReloadToken] = useState(0);
    // 作者点选的入口门洞；没点时按 `defaultEntrance` 取。换房间清掉。
    const [doorway, setDoorway] = useState<string | null>(null);
    const browser = useRef<RoomBrowserHandles | null>(null),
        placementRequest = useRef(0),
        preparedChoice = useRef<NativeRoomPreparation | null>(null);
    const expansionRoom = expansion ? (expansion.project.rooms.find(room => room.id === expansion.roomId) ?? null) : null;
    // 从出口加房间时区域不由作者手选：门型决定（合同 §4.2.1）。无门 / 普通门留在出口所在的区域，
    // 安全门 / Apex 门以出口所在的区域为父、开一个新子区域。
    const doorOptions = expansion?.doorOptions && expansionRoom ? expansion.doorOptions : null;
    // 宿主只给一种门型（作者在入口就指定了门型，例如建目标层的隔离门）时直接用它，不让作者再点一次。
    const [doorKind, setDoorKind] = useState(() =>
        doorOptions?.length === 1 && doorOptions[0]!.available
            ? doorOptions[0]!.kind
            : doorOptions?.some(option => option.kind === initialDoorKind && option.available)
              ? initialDoorKind
              : defaultDoorKind(newZone ? doorOptions?.filter(option => zoneBoundaryDoor(option.kind)) : (doorOptions ?? undefined))
    );
    useLayoutEffect(() => {
        if (canvas && workspace && !signal.aborted) workspace.setRoomPreview(placementReady && doorKind !== 'bulkhead' ? placement : null);
    }, [workspace, signal, canvas, placementReady, placement, doorKind]);
    const doorZones = (kind: MapRoomConnection['kind'] | null) => ({
        target: zoneBoundaryDoor(kind) ? '' : expansionRoom!.zoneId,
        parent: expansionRoom!.zoneId
    });
    // 选“新子区域”时父区域默认就是当前区域：作者通常是在这个区域后面接下一个。
    const [targetZone, setTargetZone] = useState(() =>
        doorOptions ? (newZone ? '' : doorZones(doorKind).target) : newZone && expansion ? '' : resolveTargetZone(zones, zoneId, expansionRoom)
    );
    const [parentZone, setParentZone] = useState(() => (doorOptions ? doorZones(doorKind).parent : resolveTargetZone(zones, zoneId, expansionRoom)));
    const [doorName, setDoorName] = useState('');
    const [heightDifference, setHeightDifference] = useState(0);
    // 门的大小（4×4 / 8×4）：作者在加房间时就挑；落点算出来之后才知道这对门洞接得上哪几种。
    const profileOf = expansion?.roomProfile ?? roomProfiles([...templates]);
    const heightStep = expansionRoom ? roomAltitudeStep(profileOf(expansionRoom)) : selected ? roomAltitudeStep(roomDoorProfile(selected)) : null;
    // 高差按门到门算（两扇门洞的高度差），和游戏选连接件看的一致；0 就是两扇门自动对齐，不是两间房同高。
    const altitude = heightDifference;
    // 名字框留空时入口门就叫占位里写的这个名字，不落回领域层的默认名。
    const defaultDoorName = t('mapNativeLibrary.newZoneDefaultDoor', {n: zones.length + 1});
    const verdictOf = (template: RoomPickerTemplate): AttachVerdict | null =>
        expansion && attachVerdict
            ? attachVerdict(template, targetZone || parentZone, doorOptions ? doorKind : targetZone ? null : 'security', altitude)
            : null;
    /** 门型本身的否决：出口一种门型都选不了。 */
    const doorVeto = (template: RoomPickerTemplate | null): string => {
        if (!doorOptions || !template || doorKind) return '';
        if (targetZone === '') return t('mapNativeLibrary.zoneDoorUnchosen');
        return t(doorOptions.find(option => option.reason)?.reason ?? 'mapNativeLibrary.exitDoorClosed');
    };
    // 区域规则看的是新房间真正接在后面的那个区域：新子区域时是它的父区域，而不是列表里的第一个区域。
    const ruleZone = targetZone || parentZone;
    const vetoOf = (template: RoomPickerTemplate | null) =>
        placementVeto(template, {expansion, zones, targetZoneId: ruleZone, templates, verdict: template ? verdictOf(template) : null}) || doorVeto(template);
    /** 这次接房用的门洞；undefined 是这间房接不上，或者不接在别的房间后面。 */
    const doorwayOf = (template: RoomPickerTemplate): string | undefined => {
        const verdict = verdictOf(template);
        if (!verdict) return undefined;
        return doorway && verdict.fitDoorways.has(doorway) ? doorway : defaultEntrance(verdict, template.id === selectedId ? initialDoorway : null);
    };
    const plan = selectionPlan({
        expansion: !!expansion,
        busy,
        selected,
        placement,
        placementReady,
        target: targetZone,
        parent: parentZone,
        doorName,
        veto: previewError ? error : vetoOf(selected)
    });
    // 一次放置只有一个释放路径：新的候选、区域或关闭都会连同它的请求令牌一起退掉这份落点，
    // 慢一步的准备既不能复活上一轮，也不能点亮确认按钮。
    function discardPlacement() {
        placementRequest.current++;
        setPlacement(null);
        setPlacementReady(false);
        preparedChoice.current = null;
        setConfirmWanted(false);
    }
    const reload = () => {
        discardPlacement();
        setError('');
        setPreviewError(null);
        setReloadToken(value => value + 1);
    };
    /** 候选文档的预览源。区域规则否决的房间只显示证据；其余按当前区域规则准备成严格引用，
     *  候选文档就是提交文档。 */
    async function getPreview(template: RoomPickerTemplate): Promise<RoomPreviewSource> {
        const request = placementRequest.current;
        if (!expansion) return template;
        if (vetoOf(template)) return template;
        const prepared = await prepareTemplate(template);
        if (signal.aborted || request !== placementRequest.current) return template;
        const veto = vetoOf(template);
        if (veto) throw Error(veto);
        if (!prepared?.source) throw Error('This room template has no prepared reference source, so it cannot be placed.');
        const entering = doorwayOf(template);
        const zone = newZoneRequest({expansion: true, target: targetZone, parent: parentZone, doorName: doorName.trim() || defaultDoorName});
        // 与 `room.add` 同一个落位函数、同一顺序。
        const next = placeRoomTemplate(
            expansion.project,
            prepared.source,
            {
                from: expansion.doorwayId ? {roomId: expansion.roomId, doorwayId: expansion.doorwayId} : null,
                kind: doorKind,
                ...(entering ? {doorway: entering} : {}),
                zoneId: zone ? null : targetZone,
                newZone: zone ?? undefined,
                defaults: expansion.defaults,
                doorDrop: altitude
            },
            profileOf
        );
        preparedChoice.current = prepared;
        setPlacement(next);
        return {name: t('mapNativeLibrary.expansionPreview'), project: next.project};
    }
    async function browse() {
        if (!browsePublished || busy) return;
        setBusy(true);
        setError('');
        try {
            const template = await browsePublished(signal);
            if (template && !signal.aborted) browser.current?.add(template);
        } catch (value) {
            if (!signal.aborted) notify(failure(value), {id: 'map-room-browse-error'});
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }
    async function submit(continueFrom = false) {
        if (busy || !selected || !browser.current?.isSelected(selected)) return;
        if (plan.addDisabled) {
            setConfirmWanted(plan.preparing);
            return;
        }
        setConfirmWanted(false);
        setBusy(true);
        setError('');
        const value = selected,
            request = placementRequest.current;
        try {
            const loaded = expansion && preparedChoice.current ? value : await loadRoomChoice(value, prepareTemplate);
            if (signal.aborted || request !== placementRequest.current || !browser.current?.isSelected(value)) return;
            await onChoose(loaded, {placement, prepared: preparedChoice.current, name: name.trim(), doorKind: doorOptions ? doorKind : null, continueFrom});
            finish(undefined);
            if (!expansion && !creation) notify(t('mapNativeLibrary.roomAdded'), {type: 'success', id: 'map-room-add-success'});
            // 调用方可能拒绝这次提交（例如工程已被改过）：对话框留着，作者能改完再提交一次。
        } catch (error) {
            if (!signal.aborted && request === placementRequest.current && browser.current?.isSelected(value)) setError(failure(error));
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }
    // 等到的就是这一下：落点到位，把那次双击补提交上。
    useEffect(() => {
        if (confirmWanted && !plan.addDisabled) void submit();
    });
    const targetItems = () => targetZoneItems(zones, !!expansion);
    const rejection = vetoOf(selected);
    const selectedVerdict = selected ? verdictOf(selected) : null;
    // 隔离门开的是一个新目标层：新房间是那一层第一个区域的第 1 间，不是当前区域里的下一间（B5）。
    const selectionDestination =
        expansion && doorKind === 'bulkhead'
            ? bulkheadDestination(expansion.project, expansionRoom?.zoneId ?? '')
            : placement
              ? t('mapNativeLibrary.placementTargetZone', {zone: zoneTitle(placement.project, placement.zoneId)})
              : expansion
                ? t('mapNativeLibrary.placementTargetZone', {zone: zones.find(zone => zone.id === targetZone)?.name ?? t('mapNativeLibrary.newZoneTitle')})
                : '';
    const pickedDoor = selected ? doorwayOf(selected) : undefined;
    // 「添加并继续接」从刚接上的房间再接一间：它至少还要剩一个出口。
    const noMoreExits = !pickedDoor || !selectedVerdict?.exitsLeft(pickedDoor);
    const selectionLine = [selectionDestination, pickedDoor && selectedVerdict ? doorwayLabel(selectedVerdict.profile, pickedDoor) : '']
        .filter(Boolean)
        .join(' · ');
    // 确认按钮灰着时悬停说明原因；正在忙或还在准备落点时标签本身已说明，不再加。
    const disabledReason = busy || plan.preparing ? undefined : !selected ? t('mapNativeLibrary.confirmNeedsRoom') : rejection || undefined;
    const selectionStatus = error || plan.preparing ? '' : rejection;
    const heading = entry
        ? t('mapNativeLibrary.chooseStartingRoom')
        : expansion && targetZone === '' && !doorOptions
          ? t('mapNativeLibrary.newZoneTitle')
          : expansion
            ? t('mapNativeLibrary.addRoomToZone')
            : t('mapNativeLibrary.addRoom');
    // 门型的结果由区域下拉自己显示（同区 / 新区域），隔离门的去处写在底栏；说明都在 ⓘ 里，不另占一行。
    const drop = placement ? (roomDropConnections(placement.project, profileOf).find(row => row.roomId === placement.roomId) ?? null) : null;
    const context = creation || expansion;
    const exit = expansion?.exit ?? null;
    const changeDoor = (kind: MapRoomConnection['kind'] | null) => {
        if (!kind) return;
        const next = doorZones(kind);
        setDoorKind(kind);
        setTargetZone(next.target);
        setParentZone(next.parent);
        reload();
    };
    const settings = context ? (
        <div className="map-room-context" data-room-settings="">
            {exit ? (
                <p className="map-room-from" data-room-from="">
                    <Waypoints aria-hidden="true" />
                    <span className="min-w-0">
                        {t('mapNativeLibrary.fromExit', {room: exit.room, side: exit.side ? t('mapCanvas.exitSide.' + exit.side) : ''})}
                    </span>
                    <SimpleTooltip label={t('mapNativeLibrary.openingHelp')}>
                        <span className="map-room-chip" data-opening={exit.doorSizes.join(' ') || 'unknown'}>
                            {t('mapNativeLibrary.openingChip', {size: openingLabel(exit.doorSizes)})}
                        </span>
                    </SimpleTooltip>
                    <span className="map-room-chip" data-terrain={exit.terrain ?? 'unknown'}>
                        {terrainName(exit.terrain)}
                    </span>
                </p>
            ) : null}
            <div className="map-room-settings">
                {creation ? (
                    <Setting label={creation.label} className="map-room-setting-name">
                        <Input
                            aria-label={creation.label}
                            value={name}
                            autoComplete="off"
                            autoFocus
                            disabled={busy}
                            placeholder={creation.placeholder}
                            onChange={event => setName(event.target.value)}
                        />
                    </Setting>
                ) : null}
                {!canvas && doorOptions && doorKind !== 'bulkhead' ? (
                    <Setting label={t('mapNativeLibrary.settingZone')} className="map-room-destination">
                        <SelectField
                            id="map-room-target"
                            label={t('mapNativeLibrary.addToZone')}
                            value={targetZone}
                            disabled={busy}
                            items={[
                                {
                                    value: expansionRoom!.zoneId,
                                    label: zones.find(zone => zone.id === expansionRoom!.zoneId)?.name ?? '',
                                    disabled: !doorOptions.some(option => option.available && (option.kind === 'none' || option.kind === 'weak'))
                                },
                                {
                                    value: '',
                                    label: t('mapNativeLibrary.newSubZone'),
                                    disabled: !doorOptions.some(option => option.available && zoneBoundaryDoor(option.kind))
                                }
                            ]}
                            onValueChange={value => {
                                if (value !== '') {
                                    changeDoor(defaultDoorKind(doorOptions.filter(option => option.kind === 'none' || option.kind === 'weak')));
                                    return;
                                }
                                // 新子区域的门没有默认：作者选了安全门或 Apex 门才能添加。
                                setDoorKind(null);
                                setTargetZone('');
                                setParentZone(expansionRoom!.zoneId);
                                reload();
                            }}
                        />
                    </Setting>
                ) : null}
                {doorOptions ? (
                    <Setting label={t('mapNativeLibrary.doorKind')} help={t('mapNativeLibrary.doorKindHelp')} data-door-kinds="">
                        <ToggleGroup
                            variant="segmented"
                            aria-label={t('mapNativeLibrary.doorKind')}
                            value={doorKind ? [doorKind] : []}
                            disabled={busy}
                            onValueChange={(value: string[]) => changeDoor((value[0] ?? null) as MapRoomConnection['kind'] | null)}
                        >
                            {doorOptions.map(option => {
                                const item = (
                                    <ToggleGroupItem
                                        key={option.kind}
                                        value={option.kind}
                                        disabled={!option.available}
                                        className={option.reason ? 'flex-1' : undefined}
                                        data-door-kind={option.kind}
                                    >
                                        {doorIcons[option.kind]}
                                        {t('mapNativeLibrary.doorKinds.' + option.kind)}
                                    </ToggleGroupItem>
                                );
                                return option.reason ? (
                                    <SimpleTooltip key={option.kind} label={t(option.reason)}>
                                        <span className="flex" tabIndex={0}>
                                            {item}
                                        </span>
                                    </SimpleTooltip>
                                ) : (
                                    item
                                );
                            })}
                        </ToggleGroup>
                    </Setting>
                ) : null}
                {expansion && doorKind !== 'bulkhead' ? (
                    <Setting
                        label={t('mapNativeLibrary.settingHeight')}
                        help={
                            t('mapInspector.roomHeight.' + (expansionRoom ? 'placementHelp' : 'help')) +
                            ' ' +
                            t('mapInspector.roomHeight.badge', {height: altitude})
                        }
                    >
                        <HeightStepper
                            label={t('mapInspector.roomHeight.' + (expansionRoom ? 'relative' : 'title'))}
                            value={heightDifference}
                            step={heightStep}
                            altitude={altitude}
                            onCommit={value => {
                                setHeightDifference(value);
                                reload();
                            }}
                        />
                        {drop ? <DropChip row={drop} /> : null}
                    </Setting>
                ) : null}
                {expansion && !doorOptions ? (
                    <Setting
                        label={t('mapNativeLibrary.settingZone')}
                        help={t('mapNativeLibrary.addToZoneHelp') + ' ' + t(plan.hintKey)}
                        className="map-room-destination"
                    >
                        <SelectField
                            searchable
                            id="map-room-target"
                            label={t('mapNativeLibrary.addToZone')}
                            items={targetItems()}
                            value={targetZone}
                            disabled={busy}
                            onValueChange={value => {
                                setTargetZone(value);
                                reload();
                            }}
                        />
                    </Setting>
                ) : null}
                {expansion && !doorOptions && !plan.parentHidden ? (
                    <Setting label={t('mapNativeLibrary.parentZone')}>
                        <SelectField
                            searchable
                            id="map-room-parent"
                            label={t('mapNativeLibrary.parentZone')}
                            items={zoneItems(zones)}
                            value={parentZone}
                            disabled={busy}
                            onValueChange={value => {
                                setParentZone(value);
                                reload();
                            }}
                        />
                    </Setting>
                ) : null}
                {expansion && !plan.doorNameHidden ? (
                    <Setting label={t('mapNativeLibrary.entryDoorName')} className="map-room-setting-name">
                        <Input
                            aria-label={t('mapNativeLibrary.entryDoorName')}
                            value={doorName}
                            autoComplete="off"
                            disabled={busy}
                            placeholder={defaultDoorName}
                            onChange={event => {
                                setDoorName(event.target.value);
                                reload();
                            }}
                        />
                    </Setting>
                ) : null}
            </div>
            {selected && selectedVerdict?.profile.entrance ? (
                <p className="m-0 text-ui-sm text-fg-2" data-room-entrance-note="">
                    {t('mapNativeLibrary.entranceNote')}
                </p>
            ) : null}
            {selected && selectedVerdict?.profile.exitMarks?.length ? (
                <p className="m-0 text-ui-sm text-fg-2" data-room-exit-note="">
                    {t('mapNativeLibrary.exitNote')}
                </p>
            ) : null}
        </div>
    ) : null;
    const note = (
        <span className="map-room-selection grid min-w-0 gap-1" aria-busy={plan.preparing}>
            {selectionLine && !error && !selectionStatus ? (
                <SimpleTooltip label={selectionLine}>
                    <span className="truncate text-fg-2" data-room-destination="">
                        {selectionLine}
                    </span>
                </SimpleTooltip>
            ) : null}
            {error ? (
                <span className="text-danger-ink" role="alert">
                    {error}
                </span>
            ) : null}
            {previewError === 'load' ? (
                <Button size="sm" variant="secondary" className="justify-self-start" onClick={reload}>
                    {t('mapNativeLibrary.retry')}
                </Button>
            ) : null}
            {selectionStatus ? (
                <span role={rejection ? 'alert' : 'status'} className={rejection ? 'text-warn' : 'text-fg-3'}>
                    {selectionStatus}
                </span>
            ) : null}
        </span>
    );
    const confirm = {
        label: plan.preparing
            ? t('mapNativeLibrary.preparingRoom')
            : creation?.confirmLabel || (entry ? t('mapNativeLibrary.useStartingRoom') : t('mapNativeLibrary.addRoom')),
        disabled: plan.addDisabled,
        disabledReason: plan.addDisabled ? disabledReason : undefined,
        onClick: () => void submit(),
        data: {'data-room-add': ''}
    };
    // 门型、高差和确认挨在一起：接一间房的最后几步不用在窗口四角来回跑。
    const actionRow = canvas ? (
        <div className="map-room-actions" data-room-actions="">
            <div className="min-w-0 flex-1 text-ui-sm" aria-live="polite">
                {note}
            </div>
            {canContinue && doorKind !== 'bulkhead' ? (
                <Button
                    variant="secondary"
                    disabled={plan.addDisabled || noMoreExits}
                    disabledReason={plan.addDisabled ? disabledReason : noMoreExits ? t('mapNativeLibrary.noMoreExits') : undefined}
                    onClick={() => void submit(true)}
                    data-room-add-continue=""
                >
                    {t('mapNativeLibrary.addAndContinue')}
                </Button>
            ) : null}
            <Button onClick={confirm.onClick} disabled={confirm.disabled} disabledReason={confirm.disabledReason} {...confirm.data}>
                {confirm.label}
            </Button>
        </div>
    ) : null;
    return (
        <PickerFrame
            toolStatus={toolStatus}
            title={heading}
            flush
            onCancel={() => finish(null)}
            actions={
                browsePublished ? (
                    <IconButton
                        size="icon-sm"
                        icon={<Globe />}
                        label={t('publishedProjects.browse')}
                        data-browse-published="room"
                        disabled={busy}
                        onClick={() => void browse()}
                    />
                ) : null
            }
            note={canvas ? null : note}
            primary={canvas ? undefined : confirm}
        >
            {creation ? settings : null}
            <RoomBrowser
                canvas={canvas}
                settings={
                    creation ? null : (
                        <>
                            {settings}
                            {actionRow}
                        </>
                    )
                }
                doorwayId={pickedDoor}
                media={
                    selected && selectedVerdict?.fitDoorways.size ? (
                        <DoorwayChooser
                            key={selected.id}
                            planPath={selected.layoutPreview}
                            profile={selectedVerdict.profile}
                            usable={[...selectedVerdict.fitDoorways.keys()]}
                            chosen={pickedDoor ?? null}
                            disabled={busy}
                            onChoose={id => {
                                setDoorway(id);
                                reload();
                            }}
                        />
                    ) : null
                }
                controller={browser}
                templates={candidates}
                terrain={expansionRoom ? templates.find(row => expansionRoom.reference?.id === 'forge.native.room:' + row.id)?.environment : undefined}
                selectedId={selectedId}
                roles={!entry}
                initialRole={role}
                focusSearch={!creation}
                reloadToken={reloadToken}
                emptyNote={doorOptions && !doorKind ? t('mapNativeLibrary.chooseDoorKindFirst') : undefined}
                getVerdict={verdictOf}
                getBlockedReason={vetoOf}
                getPreview={getPreview}
                prepare={prepareTemplate}
                onSelect={template => {
                    discardPlacement();
                    if (template?.id !== selected?.id) setDoorway(null);
                    setError('');
                    setPreviewError(null);
                    setSelected(template);
                }}
                onPrepared={() => setPlacementReady(true)}
                onPrepareError={(reason, stage) => {
                    setError(reason);
                    setPreviewError(stage);
                    setConfirmWanted(false);
                }}
                onConfirm={() => void submit()}
            />
        </PickerFrame>
    );
}

interface RoomBrowserHandles {
    add: (template: RoomPickerTemplate) => void;
    /** 确认前后都核对当前选择；筛掉、改选或关闭后，旧的异步提交不得再落地。 */
    isSelected: (template: RoomPickerTemplate) => boolean;
}
export interface RoomBrowserProps {
    canvas?: ReactNode;
    templates: readonly RoomPickerTemplate[];
    selectedId?: string | null;
    /** 扩建时按用途筛（全部 / 能继续接 / 反应堆或 HSU 激活房）；选起始电梯时不需要。 */
    roles?: boolean;
    initialRole?: RoomRole;
    /** 打开时把焦点放到搜索框（新建关卡那种先填名字的入口不放）。 */
    focusSearch?: boolean;
    /** 卡片上额外的一句事实（选起始电梯时：同地形有几种撤离模块）。 */
    getNote?: (template: RoomPickerTemplate) => string;
    getVerdict?: (template: RoomPickerTemplate) => AttachVerdict | null;
    getBlockedReason?: (template: RoomPickerTemplate) => string;
    getPreview?: (template: RoomPickerTemplate) => Promise<RoomPreviewSource>;
    /** 还没准备好的候选（本机或档案里的自建房间）先经它准备成完整工程，再取预览。 */
    prepare?: (template: RoomPickerTemplate) => Promise<NativeRoomPreparation | null | undefined>;
    /** `null`：当前选择不再符合筛选或连接条件，必须由作者重新选择。 */
    onSelect?: (template: RoomPickerTemplate | null) => void;
    onPrepared?: () => void;
    reference?: RoomPickerTemplate;
    /** 出口所在那间房的地形（`environment`）：同一套地形的排在前面。 */
    terrain?: string;
    summary?: ReactNode;
    onPrepareError?: (reason: string, stage: 'load' | 'placement') => void;
    media?: ReactNode;
    doorwayId?: string;
    settings?: ReactNode;
    /** 双击卡片：直接确认头一下已经选中的那间，不必再走一趟页脚按钮。 */
    onConfirm?: () => void;
    /** 选中那一间的详情下面再放的内容（替换模板时的朝向和连接）。 */
    details?: (template: RoomPickerTemplate) => ReactNode;
    /** 同一家族的变体只列一个代表（需要收起变体时设为 true）；默认 false，全部原版地形各自独立可选。 */
    families?: boolean;
    /** 打开时没有指定的那间就先选上第一间能用的（加房间时）；替换模板时由作者自己点，设为 false。 */
    autoPick?: boolean;
    /** 目标区域、父区域或新区域名字变了就加一：当前卡片的放置预览必须跟着重做。 */
    reloadToken?: number;
    /** 一间能接的都没有时代替「没有能接上的房间」的那句（出口还没选门型时，原因是还没选门型）。 */
    emptyNote?: string;
    controller?: MutableRefObject<RoomBrowserHandles | null>;
}

/** 卡片上的一个事实标签：门洞、出口数、目标专用房各有颜色与图标。 */
function Chip({kind, icon, children, title}: {kind: string; icon?: ReactNode; children: ReactNode; title?: string}) {
    const chip = (
        <span className="map-room-chip" data-chip={kind}>
            {icon}
            {children}
        </span>
    );
    return title ? <SimpleTooltip label={title}>{chip}</SimpleTooltip> : chip;
}

/** 房间浏览器自己出错时只换掉这一块：弹窗、工程与页面都还在，作者可以重试或关掉弹窗。 */
class RoomBrowserBoundary extends Component<{children: ReactNode}, {error: Error | null}> {
    state = {error: null as Error | null};
    static getDerivedStateFromError(error: unknown) {
        return {error: error instanceof Error ? error : Error(String(error))};
    }
    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error('Room browser could not render', error, info.componentStack);
    }
    render() {
        if (!this.state.error) return this.props.children;
        return (
            <div className="map-room-browser grid place-content-center justify-items-center gap-2 p-6 text-center" role="alert" data-room-browser-error="">
                <p className="m-0 text-ui text-fg-1">{t('mapNativeLibrary.browserFailed')}</p>
                <p className="m-0 max-w-[48ch] text-ui-sm text-fg-3 [overflow-wrap:anywhere]">{this.state.error.message}</p>
                <Button size="sm" variant="secondary" onClick={() => this.setState({error: null})}>
                    {t('mapNativeLibrary.retry')}
                </Button>
            </div>
        );
    }
}

/** 房间模板浏览器：用途、环境与搜索筛选、分页与缩略图列表；接不上的按原因归组。 */
export function RoomBrowser(props: RoomBrowserProps) {
    return (
        <RoomBrowserBoundary>
            <RoomBrowserContent {...props} />
        </RoomBrowserBoundary>
    );
}

interface Picked {
    template: RoomPickerTemplate;
    token: number;
}
function RoomBrowserContent({
    templates,
    canvas,
    selectedId = null,
    roles = true,
    initialRole = '',
    focusSearch = true,
    getNote,
    getVerdict = () => null,
    getBlockedReason = template => template.unavailable ?? '',
    getPreview,
    prepare,
    onSelect = () => {},
    onPrepared = () => {},
    onPrepareError,
    onConfirm = () => {},
    reloadToken = 0,
    emptyNote,
    controller,
    media,
    reference,
    terrain: near = reference?.environment,
    summary,
    doorwayId,
    settings,
    details,
    families = false,
    autoPick = true
}: RoomBrowserProps) {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [showAllVariants, setShowAllVariants] = useState(!families);
    const [extraTemplates, setExtraTemplates] = useState<RoomPickerTemplate[]>([]);
    const [officialLevels, setOfficialLevels] = useState<string[]>([]);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [officialLevel, setOfficialLevel] = useState('');
    const [levelRetry, setLevelRetry] = useState(0);
    const [terrain, setTerrain] = useState<{code: string; prefabs: ReadonlySet<string> | null} | null>(null);
    const levelPrefabs = terrain?.code === officialLevel ? terrain.prefabs : null;
    const waitingForLevel = !!officialLevel && terrain?.code !== officialLevel;
    const levelFailed = !!officialLevel && !waitingForLevel && !levelPrefabs;
    const all = useMemo(() => {
        const base = showAllVariants ? [...templates] : representativeTemplates(templates, selectedId);
        for (const extra of extraTemplates) if (!base.some(row => row.id === extra.id)) base.push(extra);
        return base;
    }, [templates, showAllVariants, selectedId, extraTemplates]);
    const repCount = useMemo(() => representativeTemplates(templates, selectedId).length, [templates, selectedId]);
    useEffect(() => {
        const abort = new AbortController();
        void readPublicData<{rundowns?: {levels?: {code?: string}[]}[]}>('data/level-guides/index.json', abort.signal)
            .then(doc => {
                const codes = (doc.rundowns ?? []).flatMap(r =>
                    (r.levels ?? []).map(l => l.code).filter((c): c is string => typeof c === 'string' && c.length > 0)
                );
                if (!abort.signal.aborted) setOfficialLevels(codes);
            })
            .catch(error => {
                if (!abort.signal.aborted) notify(failure(error), {id: 'map-room-level-index'});
            });
        return () => abort.abort();
    }, []);
    useEffect(() => {
        setTerrain(null);
        if (!officialLevel) return;
        const abort = new AbortController();
        void readPublicData<{pieces?: {prefab?: string}[]}>(`data/level-guides/terrain/${encodeURIComponent(officialLevel)}.json`, abort.signal)
            .then(doc => {
                if (abort.signal.aborted) return;
                const set = new Set<string>();
                for (const piece of doc.pieces ?? []) {
                    const base = piece.prefab
                        ?.split(/[\\/]/)
                        .pop()
                        ?.replace(/\.prefab$/i, '')
                        .toLowerCase();
                    if (base) set.add(base);
                }
                setTerrain({code: officialLevel, prefabs: set});
            })
            .catch(() => {
                if (!abort.signal.aborted) setTerrain({code: officialLevel, prefabs: null});
            });
        return () => abort.abort();
    }, [officialLevel, levelRetry]);
    const pickToken = useRef(0);
    const [filters, setFilters] = useState<RoomFilterState>({role: initialRole, query: '', environment: '', footprint: '', generation: ''});
    const {role, query, environment, footprint, generation} = filters;
    const fields = useMemo(() => filterFields(all), [all, reloadToken]);
    const rows = waitingForLevel || levelFailed ? [] : candidateRows(all, filters, getVerdict, levelPrefabs, near);
    const ready: RoomPickerTemplate[] = [],
        blocked: RoomPickerTemplate[] = [];
    const reasons = new Map<RoomPickerTemplate, string>();
    for (const row of rows) {
        const reason = getBlockedReason(row);
        if (reason) {
            blocked.push(row);
            reasons.set(row, reason);
        } else ready.push(row);
    }
    const [choice, setPicked] = useState<Picked | null>(() => {
        const initial = ready.find(row => row.id === selectedId) ?? (autoPick ? ready[0] : undefined);
        return initial ? {template: initial, token: ++pickToken.current} : null;
    });
    const [page, setPage] = useState(0);
    const [showBlocked, setShowBlocked] = useState(false);
    const hasGroups = !emptyNote && blocked.length > 0;
    const blockedShown = hasGroups && (showBlocked || !ready.length);
    const [preview, setPreview] = useState<RoomPickerTemplate | null>(null);
    const callbacks = useRef({getVerdict, getBlockedReason, getPreview, prepare, onSelect, onPrepared, onPrepareError, onConfirm});
    callbacks.current = {getVerdict, getBlockedReason, getPreview, prepare, onSelect, onPrepared, onPrepareError, onConfirm};
    const results = useRef<HTMLDivElement>(null),
        selection = useRef(0);
    const picked = choice && ready.includes(choice.template) ? choice : null;
    const selectedPick = useRef<Picked | null>(picked);
    const preparationFailed = useRef(false);
    // 详情加载会原地补全模板；确认时重算当前筛选，不能只拿渲染时的同一对象身份作保证。
    const eligible = useRef<(template: RoomPickerTemplate) => boolean>(() => false);
    const canSelect = (template: RoomPickerTemplate, next: RoomFilterState) =>
        !waitingForLevel &&
        !levelFailed &&
        all.includes(template) &&
        candidateRows([template], next, callbacks.current.getVerdict, levelPrefabs).length > 0 &&
        !callbacks.current.getBlockedReason(template);
    eligible.current = template => canSelect(template, filters);
    // 事件里立即作废旧请求，不等 effect：慢一步的详情、落点和双击确认都不能复活已筛掉的房间。
    const clearSelection = () => {
        selectedPick.current = null;
        selection.current++;
        preparationFailed.current = false;
        setPicked(null);
        setPreview(null);
        callbacks.current.onSelect(null);
    };
    const select = (template: RoomPickerTemplate) => {
        // 双击的第二下不重启准备；失败后仍允许点同一张卡重试。
        if (selectedPick.current?.template === template && !preparationFailed.current) return;
        clearSelection();
        setPicked({template, token: ++pickToken.current});
    };
    const changeFilters = (next: RoomFilterState) => {
        if (picked && !canSelect(picked.template, next)) clearSelection();
        setFilters(next);
        setPage(0);
        setShowBlocked(false);
    };
    const add = (template: RoomPickerTemplate) => {
        const candidate = all.find(row => row.id === template.id) ?? template;
        setExtraTemplates(current => (current.some(row => row.id === candidate.id) ? current : [...current, candidate]));
        setOfficialLevel('');
        setFilters({role: '', query: candidate.name, environment: '', footprint: '', generation: ''});
        setPage(0);
        setShowBlocked(false);
        select(candidate);
    };
    // 外部区域或门型变化也可能排除当前房间；不替作者换到第一间，放宽筛选后也不恢复旧选择。
    useLayoutEffect(() => {
        if (choice && !picked) {
            clearSelection();
            return;
        }
        selectedPick.current = picked;
    }, [choice, picked]);
    useLayoutEffect(() => {
        if (!controller) return;
        controller.current = {add, isSelected: template => selectedPick.current?.template === template && eligible.current(template)};
        return () => {
            controller.current = null;
        };
    });
    // 一次选择（含区域改变后的重做）只有一个令牌：关闭、重开或改选都会废掉慢一步的那一轮。
    useEffect(() => {
        if (!picked) return;
        preparationFailed.current = false;
        const current = ++selection.current,
            live = () => current === selection.current && selectedPick.current === picked;
        const active = () => {
            if (!live()) return false;
            if (eligible.current(picked.template)) return true;
            clearSelection();
            return false;
        };
        callbacks.current.onSelect(picked.template);
        const buildPreview = callbacks.current.getPreview;
        if (!buildPreview) return;
        void (async () => {
            let stage: 'load' | 'placement' = 'load';
            try {
                const loaded = await loadRoomChoice(picked.template, callbacks.current.prepare);
                if (!active()) return;
                // 选中就把这一份候选文档准备好（扩建要算落点）：确认按钮等的就是它。
                stage = 'placement';
                await buildPreview(loaded);
                if (!active()) return;
                callbacks.current.onPrepared();
            } catch (error) {
                if (!active()) return;
                preparationFailed.current = true;
                const reason = stage === 'load' ? t('mapNativeLibrary.roomPreviewFailed') + failure(error) : failure(error);
                if (callbacks.current.onPrepareError) callbacks.current.onPrepareError(reason, stage);
                else notify(reason, {id: 'map-native-room-error'});
            }
        })();
        return () => {
            selection.current++;
        };
    }, [picked, reloadToken]);
    const list = blockedShown ? blocked : ready;
    const {page: currentPage, pages, offset} = templatePage(list.length, page);
    const visible = list.slice(offset, offset + PAGE_SIZE);
    useLayoutEffect(() => {
        results.current?.scrollTo(0, 0);
        results.current?.querySelector('.map-room-options')?.scrollTo(0, 0);
    }, [filters, page, officialLevel, blockedShown, showAllVariants]);
    const clear = () => {
        setOfficialLevel('');
        changeFilters({...filters, role: initialRole, environment: '', footprint: '', generation: ''});
    };
    const change = (key: 'query' | 'environment' | 'footprint' | 'generation') => (value: string) => changeFilters({...filters, [key]: value});
    const environments = useMemo(() => environmentOptions(all), [all, reloadToken, language]);
    const environmentItems = [{value: '', label: t('mapNativeLibrary.allEnvironments')}, ...environments];
    const generationItems = [
        {value: '', label: t('mapNativeLibrary.anyGenerationCapability')},
        {value: 'native', label: t('mapNativeLibrary.wholeNativePrefab')},
        {value: 'constructed', label: t('roomEditorPage.blankGenerated')},
        {value: 'partial', label: t('mapNativeLibrary.partialPreviewOnly')},
        {value: 'unknown', label: t('mapNativeLibrary.generationUnknown')}
    ];
    // 筛选：搜索框旁一个「筛选」按钮，条件点开再选；生效的条件以可移除的小标签排在下面。
    const roleItems: [RoomRole, string, ReactNode][] = [
        ['', t('mapNativeLibrary.roleAll'), null],
        ['continue', t('mapNativeLibrary.roleContinue'), <Route key="continue" />]
    ];
    if (initialRole === 'reactor' || initialRole === 'hsu-activation')
        roleItems.push([initialRole, t('mapNativeLibrary.dedicatedRoom.' + initialRole), <Flag key={initialRole} />]);
    const tags: FilterTag[] = [];
    if (environment)
        tags.push({
            key: 'environment',
            label: environmentItems.find(item => item.value === environment)?.label ?? environment,
            onRemove: () => change('environment')('')
        });
    if (roles && role && role !== initialRole)
        tags.push({key: 'role', label: roleItems.find(item => item[0] === role)?.[1] ?? role, onRemove: () => changeFilters({...filters, role: initialRole})});
    if (footprint) tags.push({key: 'footprint', label: t('mapNativeLibrary.maximumSize') + ' ' + footprint + ' m', onRemove: () => change('footprint')('')});
    if (officialLevel)
        tags.push({
            key: 'officialLevel',
            label: t('mapNativeLibrary.officialLevelTag', {code: officialLevel}),
            onRemove: () => {
                setOfficialLevel('');
                setPage(0);
            }
        });
    if (generation)
        tags.push({
            key: 'generation',
            label: generationItems.find(item => item.value === generation)?.label ?? generation,
            onRemove: () => change('generation')('')
        });
    const facts = (candidate: RoomPickerTemplate, verdict: AttachVerdict | null) => {
        if (candidate.pending)
            return (
                <span className="map-room-chips">
                    <span className="map-room-chip-plain">{t('mapNativeLibrary.checkOnSelect')}</span>
                </span>
            );
        const doorSize = doorwayId ? verdict?.fitDoorways.get(doorwayId) : undefined;
        const kind = templateRole(candidate),
            {available} = doorwayCounts(candidate, verdict),
            dedicated = dedicatedObjectiveRoom(candidate.sourcePrefab ?? '');
        return (
            <span className="map-room-chips">
                {dedicated ? (
                    <Chip kind="objective" icon={<Flag />} title={t('mapNativeLibrary.dedicatedRoomHelp')}>
                        {t('mapNativeLibrary.dedicatedRoom.' + dedicated)}
                    </Chip>
                ) : null}
                {doorSize !== undefined ? (
                    <SimpleTooltip label={t('mapNativeLibrary.openingHelp')}>
                        <span className="map-room-chip" data-chip="opening" data-opening={doorSize ?? 'unknown'}>
                            <DoorOpen />
                            {t('mapNativeLibrary.openingChip', {size: openingLabel(doorSize)})}
                        </span>
                    </SimpleTooltip>
                ) : null}
                {kind === 'entry' ? null : (
                    <Chip kind={available > 1 ? 'continue' : 'dead-end'} icon={available > 1 ? <Route /> : <Ban />}>
                        {available > 1 ? t('mapNativeLibrary.continueExits', {count: available - 1}) : t('mapNativeLibrary.deadEnd')}
                    </Chip>
                )}
                {kind === 'entry' && <span className="map-room-chip-plain">{sizeLabel(candidate)}</span>}
            </span>
        );
    };
    const optionBody = (candidate: RoomPickerTemplate, reason?: string) => {
        const note = reason ? null : getNote?.(candidate);
        return (
            <>
                <MapPreviewThumbnail template={candidate} />
                <span
                    className="map-room-option-body"
                    title={reason ? undefined : [templateTitle(candidate), templatePrefabName(candidate)].filter(Boolean).join(' · ')}
                >
                    <strong>{templateTitle(candidate)}</strong>
                    {reason ? (
                        <span className="map-room-reason">{reason}</span>
                    ) : (
                        <span>{[templateShapeLabel(candidate), sizeLabel(candidate)].filter(Boolean).join(' · ')}</span>
                    )}
                    {note && <span className="map-room-option-status">{note}</span>}
                </span>
            </>
        );
    };
    const option = (candidate: RoomPickerTemplate) => {
        const verdict = callbacks.current.getVerdict(candidate);
        const selected = picked?.template.id === candidate.id;
        return (
            <button
                key={candidate.id}
                type="button"
                role="option"
                aria-selected={selected}
                className="map-room-option"
                data-selected={selected}
                data-template-id={candidate.id}
                data-role={templateRole(candidate)}
                data-attach={verdict ? (verdict.fitDoorways.size ? 'connects' : (verdict.reason ?? 'no-fitting-room')) : undefined}
                onClick={() => select(candidate)}
                onDoubleClick={() => {
                    if (selectedPick.current?.template === candidate) callbacks.current.onConfirm();
                }}
            >
                {optionBody(candidate)}
                <span className="map-room-selected-mark" aria-hidden="true">
                    {selected ? <Check /> : null}
                </span>
            </button>
        );
    };
    const blockedOption = (candidate: RoomPickerTemplate) => {
        const reason = reasons.get(candidate)!;
        return (
            <Tooltip key={candidate.id}>
                <TooltipTrigger
                    render={
                        <div
                            role="listitem"
                            tabIndex={0}
                            aria-disabled="true"
                            aria-description={reason}
                            className="map-room-option"
                            data-blocked=""
                            data-template-id={candidate.id}
                            data-role={templateRole(candidate)}
                        />
                    }
                >
                    {optionBody(candidate, reason)}
                    <span className="map-room-selected-mark" aria-hidden="true">
                        <Ban />
                    </span>
                </TooltipTrigger>
                <TooltipContent side="top" layout="rich">
                    {reason}
                </TooltipContent>
            </Tooltip>
        );
    };
    const pickedVerdict = picked ? callbacks.current.getVerdict(picked.template) : null;
    const inspected = picked?.template ?? reference;
    const in3d = !!preview && preview === inspected;
    return (
        <div className="map-room-browser">
            <section className="map-room-browser-list">
                <FilterBar
                    className="map-room-filters"
                    open={filtersOpen}
                    onOpenChange={setFiltersOpen}
                    tags={tags}
                    onClear={clear}
                    search={
                        <SearchInput
                            className="map-room-search"
                            value={query}
                            onValueChange={change('query')}
                            autoFocus={focusSearch}
                            label={t('mapNativeLibrary.searchTemplates')}
                            clearLabel={t('mapNativeLibrary.clear')}
                            placeholder={t('mapNativeLibrary.searchByName')}
                            count={
                                emptyNote || hasGroups || waitingForLevel || levelFailed ? undefined : (
                                    <span role="status" className="shrink-0 text-ui-sm tabular-nums text-fg-3">
                                        {t('mapNativeLibrary.templateCount', {count: ready.length})}
                                    </span>
                                )
                            }
                        />
                    }
                    controls={
                        repCount < templates.length || officialLevels.length || fields.environment || roles || fields.footprint || fields.generation ? (
                            <>
                                {repCount < templates.length ? (
                                    <PropertyRow label={t('mapNativeLibrary.variantMode')} width="wide">
                                        <ToggleGroup
                                            variant="segmented"
                                            size="sm"
                                            aria-label={t('mapNativeLibrary.variantMode')}
                                            value={[showAllVariants ? 'all' : 'rep']}
                                            onValueChange={(value: string[]) => {
                                                if (value[0]) {
                                                    setShowAllVariants(value[0] === 'all');
                                                    setPage(0);
                                                }
                                            }}
                                        >
                                            <ToggleGroupItem value="all" data-variant-filter="all">
                                                {t('mapNativeLibrary.variantAll', {count: templates.length})}
                                            </ToggleGroupItem>
                                            <ToggleGroupItem value="rep" data-variant-filter="rep">
                                                {t('mapNativeLibrary.variantRep', {count: repCount})}
                                            </ToggleGroupItem>
                                        </ToggleGroup>
                                    </PropertyRow>
                                ) : null}
                                {officialLevels.length ? (
                                    <PropertyRow label={t('mapNativeLibrary.officialLevel')} width="wide">
                                        <SelectField
                                            inline
                                            searchable
                                            label={t('mapNativeLibrary.officialLevel')}
                                            items={[
                                                {value: '', label: t('mapNativeLibrary.allOfficialLevels')},
                                                ...officialLevels.map(code => ({value: code, label: code}))
                                            ]}
                                            value={officialLevel}
                                            onValueChange={value => {
                                                if (value === officialLevel) return;
                                                setFiltersOpen(false);
                                                if (value) clearSelection();
                                                setOfficialLevel(value);
                                                setShowBlocked(false);
                                                setPage(0);
                                            }}
                                        />
                                    </PropertyRow>
                                ) : null}
                                {fields.environment ? (
                                    <PropertyRow label={t('mapNativeLibrary.environment')} width="wide">
                                        <SelectField
                                            inline
                                            searchable
                                            label={t('mapNativeLibrary.environment')}
                                            items={environmentItems}
                                            value={environment}
                                            onValueChange={change('environment')}
                                        />
                                    </PropertyRow>
                                ) : null}
                                {roles ? (
                                    <PropertyRow label={t('mapNativeLibrary.roleFilter')} width="wide">
                                        <ToggleGroup
                                            variant="segmented"
                                            size="sm"
                                            aria-label={t('mapNativeLibrary.roleFilter')}
                                            value={[role || 'all']}
                                            onValueChange={(value: string[]) => {
                                                if (value[0]) changeFilters({...filters, role: (value[0] === 'all' ? '' : value[0]) as RoomRole});
                                            }}
                                        >
                                            {roleItems.map(([value, label, icon]) => (
                                                <ToggleGroupItem key={value || 'all'} value={value || 'all'} data-role-filter={value || 'all'}>
                                                    {icon}
                                                    {label}
                                                </ToggleGroupItem>
                                            ))}
                                        </ToggleGroup>
                                    </PropertyRow>
                                ) : null}
                                {fields.footprint ? (
                                    <PropertyRow label={t('mapNativeLibrary.maximumSize')}>
                                        <Input
                                            inline
                                            type="number"
                                            min={1}
                                            step={1}
                                            value={footprint}
                                            placeholder={t('mapNativeLibrary.any')}
                                            className="text-right tabular-nums"
                                            onChange={event => change('footprint')(event.target.value)}
                                        />
                                    </PropertyRow>
                                ) : null}
                                {fields.generation ? (
                                    <PropertyRow label={t('mapNativeLibrary.generationCapability')} width="wide">
                                        <SelectField
                                            inline
                                            label={t('mapNativeLibrary.generationCapability')}
                                            items={generationItems}
                                            value={generation}
                                            onValueChange={change('generation')}
                                        />
                                    </PropertyRow>
                                ) : null}
                            </>
                        ) : null
                    }
                />
                {hasGroups && (
                    <ToggleGroup
                        variant="segmented"
                        size="sm"
                        aria-label={t('mapNativeLibrary.roomTemplates')}
                        className="map-room-availability"
                        value={[blockedShown ? 'blocked' : 'ready']}
                        onValueChange={value => {
                            if (!value[0]) return;
                            if (value[0] === 'blocked' && picked) clearSelection();
                            setShowBlocked(value[0] === 'blocked');
                            setPage(0);
                        }}
                    >
                        <ToggleGroupItem value="ready" disabled={!ready.length} data-ready-rooms="">
                            <Check />
                            {t('mapNativeLibrary.readyTemplates', {count: ready.length})}
                        </ToggleGroupItem>
                        <ToggleGroupItem value="blocked" data-blocked-rooms="">
                            <Ban />
                            {t('mapNativeLibrary.blockedToggle', {count: blocked.length})}
                        </ToggleGroupItem>
                    </ToggleGroup>
                )}
                <div className="map-room-results" ref={results} tabIndex={0} aria-label={t('mapNativeLibrary.roomTemplates')}>
                    {levelFailed ? (
                        <div className="flex items-center gap-2 p-3 text-ui-sm text-warn" role="alert">
                            {t('mapNativeLibrary.levelFailed', {level: officialLevel})}
                            <Button size="sm" variant="secondary" onClick={() => setLevelRetry(n => n + 1)}>
                                {t('mapNativeLibrary.retry')}
                            </Button>
                        </div>
                    ) : waitingForLevel || emptyNote || !rows.length ? (
                        <p className="m-0 p-3 text-ui-sm text-fg-2" role="status">
                            {waitingForLevel ? t('mapNativeLibrary.levelLoading', {level: officialLevel}) : emptyNote || t('mapNativeLibrary.noMatchingRooms')}
                        </p>
                    ) : (
                        <div
                            key={blockedShown ? 'blocked' : 'ready'}
                            className="map-room-options"
                            role={blockedShown ? 'list' : 'listbox'}
                            aria-label={t('mapNativeLibrary.roomTemplates')}
                        >
                            {visible.map(blockedShown ? blockedOption : option)}
                        </div>
                    )}
                    {!emptyNote && pages > 1 ? (
                        <div className="map-room-pager flex items-center justify-center gap-2 py-1">
                            <Pager
                                mode="pages"
                                page={currentPage}
                                pages={pages}
                                onPageChange={setPage}
                                label={t('mapNativeLibrary.templatePages')}
                                previousLabel={t('mapNativeLibrary.previousPage')}
                                nextLabel={t('mapNativeLibrary.nextPage')}
                                pageLabel={value => String(value + 1)}
                            />
                        </div>
                    ) : null}
                </div>
            </section>
            {canvas && <div className="map-room-tool-canvas">{canvas}</div>}
            <aside className="map-room-browser-details" aria-label={inspected ? templateTitle(inspected) : undefined}>
                {inspected ? (
                    <>
                        <div className="map-room-details-head">
                            <div className="min-w-0">
                                <h3 title={templatePrefabName(inspected)}>{templateTitle(inspected)}</h3>
                                <div title={evidenceDetail(inspected, pickedVerdict)}>{summary ?? facts(inspected, pickedVerdict)}</div>
                            </div>
                            <Button
                                variant="secondary"
                                size="sm"
                                aria-pressed={in3d}
                                onClick={() => setPreview(in3d ? null : inspected)}
                                disabled={!!inspected.unavailable || !!inspected.pending}
                            >
                                <Box />
                                {in3d ? t('mapNativeLibrary.backToRoom') : t('mapShell.openIn3d')}
                            </Button>
                        </div>
                        <div className="map-room-details-media" data-view={in3d ? '3d' : 'room'}>
                            {in3d ? <RoomPreview template={inspected} doorwayId={doorwayId} /> : (media ?? <MapPreviewThumbnail template={inspected} />)}
                        </div>
                        {picked && details?.(inspected)}
                    </>
                ) : (
                    <p className="m-auto p-4 text-ui text-fg-3">{t('mapNativeLibrary.confirmNeedsRoom')}</p>
                )}
                {settings}
            </aside>
        </div>
    );
}
