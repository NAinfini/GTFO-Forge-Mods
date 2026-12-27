import type {RoomSession} from './room-session.ts';
import {BlankRoomSettings, BlankRoomTools, BuildPanel, OpeningSettings, PieceSettings} from './blank-room-panel.tsx';
import type {BlankRoomTool} from '../../forge/room/blank-room-tools.ts';
import type {BlankRoomPiece} from '../../forge/room/blank-room-design.ts';
import {
    defaultBlankRoomSnap,
    isStructuralPiece,
    movePartArgs,
    sameComponentPieces,
    sameKindPieces,
    sharedComponent,
    snapBlankRoomPieces,
    type BlankRoomSnapSettings
} from './blank-room-edit.ts';
import {hostFirst, roomCommandFailureText, runRoomCommand, runRoomSteps, transformSteps} from './room-command-run.ts';
import type {CommandStep} from '../../forge/lib/page-commands.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import {RoomAssistantLink} from './room-assistant-link.tsx';
import {roomObjectName} from './room-part-names.ts';
import {RoomAddDialog} from './room-add-dialog.tsx';
import {MarkerSettings, PlacementPanel, PlacementPicker, type PlacementPick, markerLabel, placementKind, placementName} from './room-placement-editor.tsx';
import {placementPose} from '../../forge/room/room-placement.ts';
import {toneColor} from '../../shared/visual/tone.ts';
import {areaName} from './room-labels.ts';
import {DecorationSettings} from './room-model-attachments.tsx';
import {RoomComponentFilterButton, RoomComponentFilterChips} from './room-component-filters.tsx';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {roomComponentCatalog, roomComponentById, filterRoomComponents, type RoomComponentEntry} from '../../forge/room/room-component-catalog.ts';
import {
    blankRoomKindLabel,
    blankRoomOpeningOfSceneId,
    blankRoomOpeningSceneId,
    blankRoomPlaceholderSceneId,
    blankRoomSceneParts,
    type BlankRoomSceneKind,
    type BlankRoomScenePart
} from './blank-room-scene.ts';
import {blankRoomDetailKinds, blankRoomPieceBox, blankRoomPieceKind, blankRoomPieceKinds, type BlankRoomPieceKind} from '../../forge/room/blank-room-parts.ts';
import {blankRoomSpaces} from '../../forge/room/blank-room-spaces.ts';
import {blankRoomDoorWarnings} from '../../forge/room/blank-room-door-fit.ts';
import {blankRoomNewPiece} from '../../forge/room/room-component-add.ts';
import {ComponentReplacePicker, componentKind} from './room-surface.tsx';
import {roomComponentName} from './room-component-picker.tsx';
import {mapControl, mapControlText} from '../../forge/map/map-fields.ts';

import * as React from 'react';
import {UseInLevelButton} from '../../shared/editor/use-in-level.tsx';
import {
    Box,
    Boxes,
    Component,
    Copy,
    Crosshair,
    DoorClosed,
    DoorOpen,
    Eye,
    EyeOff,
    FlipHorizontal,
    FlipVertical,
    Grid3X3,
    Group,
    Hammer,
    Layers,
    Link2,
    Lock,
    MapPin,
    PackagePlus,
    Plus,
    Replace,
    Scan,
    ScanSearch,
    Trash2,
    Ungroup,
    Unlink2,
    Unlock
} from 'lucide-react';
import {mirrorRoomLocal} from '../../forge/room/room-part-transform.ts';
import {RoomModelExportError} from '../../forge/room/room-model-export.ts';
import {exportRoomToModelWork} from './room-model-work.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {EditorShell} from '../../shared/editor/shell.tsx';
import type {InspectorPage, SelectedObject} from '../../shared/editor/inspector.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import type {EditorContext, EditorDefinition} from '../../shared/editor/definition.ts';
import type {EditorCommand} from '../../shared/editor/commands.ts';
import {copiedSelection, copySelection} from '../../shared/editor/selection.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {Tree, useTreeHeight, type TreeMenuItem} from '../../shared/ui/tree.tsx';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuActionItems, type MenuAction} from '../../shared/ui/menu.tsx';
import {PanelBody, PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {validateResourceTransform} from '../../forge/resource-schema.ts';
import type {ResourceReference, ResourceTransform} from '../../forge/resource-contracts.ts';
import {
    emptyRoomArchive,
    makeRoomRecord,
    roomIdentity,
    validateRoomDocument,
    type RoomDefinitionRecord,
    type RoomDocument,
    type RoomLibraryArchive
} from '../../forge/room/room-library-model.ts';
import {mergeRoomArchives, portableRoomArchive} from '../../forge/room/room-library-sources.ts';
import {blankRoomRecipeProblemMessage, roomExportReadiness, roomExportBlockerMessage, type RoomDecorationUse} from '../../forge/room/room-export-readiness.ts';
import {modelAttachmentSourceName} from '../../shared/editor/model-source-picker.tsx';
import {roomDecorationUses, usePlacedModelCatalog} from './room-decoration-use.ts';
import {doorwayOpenings, roomDoorProfile, type RoomDoorProfile} from '../../forge/room/room-door-match.ts';
import {resolveRoomBoundaries, type RoomBoundaryPreview} from '../../forge/room/room-boundaries.ts';
import {blankRoomExitPose, blankRoomResourceKey, type BlankRoomGroup} from '../../forge/room/blank-room-design.ts';
import {RoomMarkerPrototypeError} from '../../forge/room/room-marker-prototypes.ts';
import {blankRoomMarkers} from '../../forge/room/blank-room-recipe.ts';
import {blankRoomAttachedPieces, blankRoomAttachProblem} from '../../forge/room/blank-room-attach.ts';
import {blankRoomGroupPieces, blankRoomOuterGroup, blankRoomPieceUnit} from '../../forge/room/blank-room-groups.ts';
import {shiftMovers} from './room-selection-shift.ts';
import {SelectionMove} from './room-selection-move.tsx';
import {decorationScenePart} from './room-live-transform.ts';
import {loadRoomComponentPieces} from '../../forge/room/room-component-pieces.ts';
import {translationToStand} from '../../shared/render/view-placement.ts';
import {
    copyVerdict,
    deleteVerdict,
    groupPiecesVerdict,
    isolateVerdict,
    lockVerdict,
    pieceVerdict,
    selectionFacts,
    selectionSceneIds,
    selectionSummary,
    ungroupPiecesVerdict,
    visibilityVerdict,
    type Verdict,
    no,
    yes
} from './room-selection.ts';
import {reportWorkCaptureFailure, workCaptures} from '../../forge/storage/work-captures.ts';
import {WhereUsed} from '../where-used/where-used-button.tsx';
import {RoomPlayerMessage, roomErrorText, roomPartTree, type RoomPartNode} from './room-editor-library.ts';
import {createRoomDraftSource} from './room-draft-source.ts';
import type {RoomBlankGuides, RoomSceneMode, RoomSceneSnap, RoomSceneSpace, RoomSceneStatus} from './room-editor-scene.ts';
import {RoomEditorCanvas, type RoomCanvasApi, type RoomCanvasTelemetry, type RoomPlacing} from './room-editor-canvas.tsx';
import './room-editor.css';
import {errorMessage} from '../../forge/json.ts';
import {useSession} from '../../shared/api/queries.ts';
import {CommunityFields, publishToCommunity} from '../../shared/editor/export-destinations.tsx';
import {createCommunityDraft, roomPublication, type CommunityDraft} from '../../shared/editor/community-draft.ts';
import type {LibraryProject} from '../../shared/storage/project-library.ts';

// 房间编辑器（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD）：共享编辑器外壳里的一间房，按它自己的零件清单编辑。改动自动存成
// 这间房唯一的一份草稿，存作品文件时才固定成不可变版本；房间只经地图进游戏。

/** A structure-tree row: a piece or opening of the room. */
type TreePart = {id: string; parent: string | null; resource?: ResourceReference; kind?: BlankRoomSceneKind; componentId?: string};
type PartGroup = {
    kind: 'group';
    group: 'class' | 'custom' | 'category' | 'family' | 'links' | 'link';
    id: string;
    ownerId?: string;
    label: string;
    count: number;
    children: PartTreeNode[];
    add?: 'openings' | 'stairs';
    /** 只读的一行：连接口、区域或装饰模型（secondary 是行尾的小字）。 */
    link?: {kind: 'connector' | 'area' | 'decoration'; id: string; secondary: string};
};
type PartTreeNode = RoomPartNode<TreePart> | PartGroup;
/** A blank room group's tree row is `room-blank-group:<group id>` (group ids hold no colon; a trailing one only breaks a tie). */
const blankGroupRowPrefix = 'room-blank-group:';
/** `piece` and `opening` belong to a blank room: a placed component, or an exit or interior door. */
type Selected = {kind: 'room'} | {kind: 'connector' | 'piece' | 'opening' | 'decoration' | 'marker' | 'placeholder'; id: string};
/** Saves pieces and attached models of the room as one model of the Model workshop; the box is what the viewport measured for them. */
function exportRoomObjects(view: RoomView, document: RoomDocument, pieces: readonly BlankRoomPiece[], decorations: readonly string[]) {
    const box = view.canvas.current?.scene()?.partBounds([...pieces.map(piece => piece.id), ...decorations.map(decorationScenePart)]) ?? null;
    return exportRoomToModelWork(view.session, document, pieces, decorations, box);
}
const decorationOfScenePart = (id: string) => /^room-decoration:(.+):\d+$/.exec(id)?.[1] ?? null;
const isPartGroup = (node: PartTreeNode): node is PartGroup => 'kind' in node && node.kind === 'group';

const emptyStatus: RoomSceneStatus = {parts: 0, loaded: 0, loading: 0, failed: 0, unavailable: 0, sources: 0};
const initialTelemetry: RoomCanvasTelemetry = {snapDisabled: false};
const treeNodeCount = (roots: readonly RoomPartNode<TreePart>[]) => {
    let total = 0;
    const pending = [...roots];
    while (pending.length) {
        const node = pending.pop()!;
        total++;
        for (const child of node.children ?? []) pending.push(child);
    }
    return total;
};
const blankCache = new WeakMap<object, {language: string; parts: readonly BlankRoomScenePart[]}>();
/** A blank room's pieces and openings as the scene draws them (labels only; no models); none for a native room. */
function blankSceneParts(document: RoomDocument): readonly BlankRoomScenePart[] {
    const build = document.build;
    if (!build) return [];
    const language = getLanguage(),
        cached = blankCache.get(build);
    if (cached?.language === language) return cached.parts;
    const parts = blankRoomSceneParts(build, []);
    blankCache.set(build, {language, parts});
    return parts;
}
/** The label of a blank room's piece or opening, by its own id or its scene id. */
const placeholderName = (document: RoomDocument, id: string) =>
    document.build?.placeholders?.find(row => blankRoomPlaceholderSceneId(row.id) === id)?.name ?? id;
const blankLabel = (document: RoomDocument, id: string) => blankSceneParts(document).find(part => part.id === id || part.opening === id)?.label ?? id;
/** Every part the scene shows for this document: the room's pieces and openings. */
const sceneIds = (document: RoomDocument): string[] => blankSceneParts(document).map(part => part.id);
/** The scene id a selected object is drawn as. */
const sceneIdOf = (selected: Selected & {id: string}) =>
    selected.kind === 'opening' ? blankRoomOpeningSceneId(selected.id) : selected.kind === 'decoration' ? decorationScenePart(selected.id) : selected.id;

// ---- 打开一间房 ----

function roomEditorDoorProfile(document: RoomDocument, session: RoomSession): RoomDoorProfile {
    const record = session.archive.rooms.find(row => row.document.id === document.id);
    return roomDoorProfile(record ? {...document, sourcePrefab: blankRoomResourceKey(record.reference.id, record.reference.revision)} : document);
}

/** 文件字节来自明确的一份文档，不把“保存没抛错”当成已存下当前改动。 */
function roomDocumentError(document: RoomDocument): string | null {
    try {
        validateRoomDocument(document);
        return null;
    } catch (error) {
        return roomErrorText(error, document.name.trim() ? 'roomEditorPage.saveInvalid' : 'roomEditorPage.problemName');
    }
}
interface RoomFileSnapshot {
    record: RoomDefinitionRecord;
    archive: RoomLibraryArchive;
    savedOnly: boolean;
}
async function roomSnapshotArchive(
    session: RoomSession,
    document: RoomDocument,
    stored: RoomLibraryArchive = session.archive
): Promise<Omit<RoomFileSnapshot, 'savedOnly'>> {
    const record = await makeRoomRecord(document),
        joined = mergeRoomArchives(...(stored === session.archive ? [stored] : [session.archive, stored]), {...emptyRoomArchive(), rooms: [record]});
    const archive = portableRoomArchive(joined, [record.reference], session.base);
    archive.heads = [structuredClone(record.reference)];
    return {record, archive};
}
/** 确认区与下载共用同一份快照；在确认以后不能再换读另一个本机版本。 */
function RoomBackupDetails({document, prepare}: {document: RoomDocument; prepare: (document: RoomDocument, refresh?: boolean) => Promise<RoomFileSnapshot>}) {
    const [state, setState] = React.useState<{document: RoomDocument; snapshot?: RoomFileSnapshot; error?: string} | null>(null);
    const [attempt, setAttempt] = React.useState(0);
    React.useEffect(() => {
        let live = true;
        void prepare(document, true).then(
            snapshot => {
                if (live) setState({document, snapshot});
            },
            error => {
                if (live) setState({document, error: error instanceof Error ? error.message : t('roomEditorPage.downloadFailed')});
            }
        );
        return () => {
            live = false;
        };
    }, [document, prepare, attempt]);
    const current = state?.document === document ? state : null,
        savedOnly = React.useMemo(() => roomDocumentError(document) !== null, [document]);
    return (
        <div className="grid gap-1" data-room-backup-kind={savedOnly ? 'saved' : 'current'}>
            <p className="m-0 text-ui-sm" role={savedOnly ? 'alert' : undefined}>
                {t(savedOnly ? 'roomEditorPage.backupSavedOnly' : 'roomEditorPage.backupCurrent')}
            </p>
            {current?.snapshot && (
                <p className="m-0 text-ui-sm text-fg-3" data-room-backup-name="">
                    {t('roomEditorPage.backupSnapshotName', {name: current.snapshot.record.document.name})}
                </p>
            )}
            {!current && <LoadingCard label={t('roomEditorPage.backupPreparing')} className="min-h-0 py-2" />}
            {current?.error && (
                <>
                    <p className="m-0 text-ui-sm text-danger-ink" role="alert">
                        {current.error}
                    </p>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            setState(null);
                            setAttempt(value => value + 1);
                        }}
                    >
                        {t('common.action.retry')}
                    </Button>
                </>
            )}
        </div>
    );
}

/** 「发布到社区」一行下面：与备份同一份快照作为社区条目，填标题、说明和公开同意。 */
function RoomCommunityDetails({
    document,
    prepare,
    draft
}: {
    document: RoomDocument;
    prepare: (document: RoomDocument, refresh?: boolean) => Promise<RoomFileSnapshot>;
    draft: CommunityDraft;
}) {
    const [state, setState] = React.useState<{document: RoomDocument; item?: LibraryProject; error?: string} | null>(null);
    React.useEffect(() => {
        let live = true;
        void (async () => {
            try {
                const item = await roomPublication((await prepare(document, true)).archive);
                if (live) setState({document, item});
            } catch (error) {
                if (live) setState({document, error: errorMessage(error)});
            }
        })();
        return () => {
            live = false;
        };
    }, [document, prepare]);
    const current = state?.document === document ? state : null;
    if (!current) return <LoadingCard label={t('roomEditorPage.backupPreparing')} className="min-h-0 py-2" />;
    const item = current.item;
    return item ? (
        <CommunityFields draft={draft} item={() => item} />
    ) : (
        <p className="m-0 text-ui-sm text-danger-ink" role="alert">
            {current.error}
        </p>
    );
}

// ---- 视图状态（不进撤销栈） ----

function createTelemetryStore() {
    let value = initialTelemetry;
    const {subscribe, emit} = createListeners();
    return {
        get: () => value,
        set(next: RoomCanvasTelemetry) {
            if (next.snapDisabled === value.snapDisabled) return;
            value = next;
            emit();
        },
        subscribe
    };
}
/** 视口悬停到结构树的那一半：exact 是指针下的零件。只有正渲染的行订阅。 */
type HoverMark = '' | 'exact';
function createHoverStore() {
    let exact: string | null = null;
    const {subscribe, emit} = createListeners();
    return {
        set(next: string | null) {
            exact = next;
            emit();
        },
        subscribe,
        mark(id: string): HoverMark {
            return id === exact ? 'exact' : '';
        }
    };
}
type HoverStore = ReturnType<typeof createHoverStore>;

interface RoomView {
    session: RoomSession;
    tool: RoomSceneMode;
    setTool: (tool: RoomSceneMode) => void;
    space: RoomSceneSpace;
    setSpace: (space: RoomSceneSpace) => void;
    /** The room's snapping: structural and small steps, vertical step, rotation step; Shift turns it off while held. */
    blankSnap: BlankRoomSnapSettings;
    setBlankSnap: (snap: BlankRoomSnapSettings) => void;
    /** The component being placed on the canvas, or null. */
    placing: {entry: RoomComponentEntry; drag: boolean} | null;
    setPlacing: (next: {entry: RoomComponentEntry; drag: boolean} | null) => void;
    /** 正在点放的摆放位类别，或 null。 */
    placingMarker: PlacementPick | null;
    setPlacingMarker: (next: PlacementPick | null) => void;
    hidden: ReadonlySet<string>;
    setHidden: (next: ReadonlySet<string>) => void;
    /** 「只显示选中」生效时：进入前的隐藏集合，和这次隐藏出来的集合；隐藏集合不再等于后者就不算还在隔离里。 */
    isolation: {before: ReadonlySet<string>; applied: ReadonlySet<string>} | null;
    setIsolation: (next: RoomView['isolation']) => void;
    locked: ReadonlySet<string>;
    setLocked: (next: ReadonlySet<string>) => void;
    /** Parts the viewport could not show, one message each: they go to the problem list. */
    setLoadIssues: (issues: readonly string[]) => void;
    status: RoomSceneStatus;
    setStatus: (status: RoomSceneStatus) => void;
    canvas: React.RefObject<RoomCanvasApi | null>;
    telemetry: ReturnType<typeof createTelemetryStore>;
    hover: HoverStore;
    boundaryPreviews: ReadonlyMap<string, RoomBoundaryPreview>;
    setBoundaryPreview: (doorwayId: string, preview: RoomBoundaryPreview | null) => void;
    /** 刷怪空间：画布上显示与否、底部抽屉开着与否、抽屉里选中的那一块。只是看的状态，不进撤销栈。 */
    /** 「换成…」的选择框：要换的是哪几件零件、它们是哪几种；null 是没开。 */
    replacing: Replacing | null;
    setReplacing: (next: Replacing | null) => void;
}
interface Replacing {
    ids: readonly string[];
    kinds: readonly BlankRoomPieceKind[];
}
const RoomViewContext = React.createContext<RoomView | null>(null);
function useRoomView(): RoomView {
    const value = React.useContext(RoomViewContext);
    if (!value) throw Error('Room view outside the room editor');
    return value;
}

// ---- 检查 ----

/** 检查列表：房间名之外，全部来自导出共用的判定（`roomExportReadiness`），零件原因逐个可定位。 */
function roomProblems(document: RoomDocument, name: (id: string) => string, decorationUse: ReadonlyMap<string, RoomDecorationUse>): EditorProblem[] {
    const problems: EditorProblem[] = [];
    if (!document.name.trim())
        problems.push({id: 'name', severity: 'blocker', message: t('roomEditorPage.problemName'), field: {object: null, page: 'settings', field: 'name'}});
    else {
        const invalid = roomDocumentError(document);
        if (invalid) problems.push({id: 'invalid', severity: 'blocker', message: invalid});
    }
    for (const blocker of roomExportReadiness(document, decorationUse).blockers) {
        if (blocker.kind === 'decoration') {
            for (const id of blocker.parts) {
                const attachment = document.modelAttachments!.find(row => row.id === id)!,
                    use = decorationUse.get(id)!,
                    model = modelAttachmentSourceName(attachment.source);
                problems.push({
                    id: 'decoration:' + id,
                    severity: 'blocker',
                    message: t(use.state === 'unbound' ? 'roomEditorPage.problemDecorationUnbound' : 'roomEditorPage.problemDecorationUnusable', {
                        model,
                        part: use.parts.join('、')
                    }),
                    where: model
                });
            }
        } else if (blocker.kind === 'door') {
            // 问题指到那个门洞：点一下就选中它，右栏是它自己的字段。
            const location = blocker.problem.location;
            problems.push({
                id: 'door:' + location.id + ':' + blocker.problem.reason,
                severity: 'blocker',
                message: roomExportBlockerMessage(blocker, document.name, name),
                where: blankLabel(document, location.id),
                field: {object: location.id, page: 'settings', field: 'opening'}
            });
        } else if (blocker.kind === 'blank') {
            // The first piece or line it names, else the room summary.
            const target = blocker.problem.pieces[0],
                kind = target ? selectionOf(document, target).kind : 'room';
            problems.push({
                id: 'blank:' + blocker.problem.code,
                severity: 'blocker',
                message: roomExportBlockerMessage(blocker, document.name, name),
                field:
                    kind === 'piece'
                        ? {object: target!, page: 'settings', field: 'transform'}
                        : kind === 'opening'
                          ? {object: target!, page: 'settings', field: 'opening'}
                          : {object: null, page: 'settings', field: 'summary'}
            });
        } else problems.push({id: 'no-parts', severity: 'blocker', message: t('roomEditorPage.problemNoParts')});
    }
    // 摆放位要有游戏里的标记块：一类摆放位在游戏里一个能用的标记块都没有才拦。
    if (document.build?.markers?.length) {
        const markers = document.build.markers;
        try {
            blankRoomMarkers(document.build, document.name);
        } catch (error) {
            if (!(error instanceof RoomMarkerPrototypeError)) throw error;
            const marker = markers.find(row => row.category === error.category);
            problems.push({
                id: 'marker-source:' + error.category,
                severity: 'blocker',
                message: t('roomEditorPage.placement.noSource', {kind: placementName(error.category)}),
                where: marker ? markerLabel(markers, marker) : undefined,
                field: {object: marker?.id ?? null, page: 'settings', field: 'marker'}
            });
        }
    }
    // Not a game refusal: an interior door line with no wall on it lets both sides hear and walk into each other.
    if (document.build)
        for (const warning of blankRoomDoorWarnings(document.build))
            problems.push({
                id: 'open-line:' + warning.id,
                severity: 'warning',
                message: t('roomEditorPage.blankOpenDoorLine', {number: warning.number, metres: warning.metres}),
                field: {object: warning.id, page: 'settings', field: 'opening'}
            });
    return problems;
}

/** One height for every row of the part tree and the whole-room row above it. */
const roomTreeRowHeight = 32;

// ---- 编辑器 ----

export function RoomEditor({session, onBack, backLabel}: {session: RoomSession; onBack: () => void; backLabel?: string}) {
    const naming = useModelPartNames(),
        partCatalog = usePlacedModelCatalog();
    const source = React.useMemo(() => createRoomDraftSource(session.store, session.document, session.draft), [session]);
    // 开了很久的标签页回到前台时先核对库里的草稿：别处改过就提示，不再用旧内容自动保存。
    React.useEffect(() => {
        const page = window.document,
            check = () => page.visibilityState === 'visible' && void source.check().catch(() => undefined);
        window.addEventListener('focus', check);
        page.addEventListener('visibilitychange', check);
        return () => {
            window.removeEventListener('focus', check);
            page.removeEventListener('visibilitychange', check);
        };
    }, [source]);
    const [tool, setTool] = React.useState<RoomSceneMode>('select'),
        [space, setSpace] = React.useState<RoomSceneSpace>('local');
    const [status, setStatus] = React.useState<RoomSceneStatus>(emptyStatus);
    const [blankSnap, setBlankSnap] = React.useState<BlankRoomSnapSettings>(defaultBlankRoomSnap),
        [placing, setPlacing] = React.useState<RoomView['placing']>(null);
    const [hidden, setHidden] = React.useState<ReadonlySet<string>>(() => new Set()),
        [isolation, setIsolation] = React.useState<RoomView['isolation']>(null),
        [locked, setLocked] = React.useState<ReadonlySet<string>>(() => new Set());
    const [boundaryPreviews, setBoundaryPreviews] = React.useState<ReadonlyMap<string, RoomBoundaryPreview>>(() => new Map());
    const setBoundaryPreview = React.useCallback(
        (doorwayId: string, preview: RoomBoundaryPreview | null) =>
            setBoundaryPreviews(current => {
                const next = new Map(current);
                if (preview) next.set(doorwayId, preview);
                else next.delete(doorwayId);
                return next;
            }),
        []
    );
    const canvas = React.useRef<RoomCanvasApi | null>(null);
    const [telemetry] = React.useState(createTelemetryStore),
        [hover] = React.useState(createHoverStore);
    const [replacing, setReplacing] = React.useState<RoomView['replacing']>(null);
    const [placingMarker, setPlacingMarker] = React.useState<PlacementPick | null>(null);
    const [loadIssues, setLoadIssues] = React.useState<readonly string[]>([]);
    const view = React.useMemo<RoomView>(
        () => ({
            session,
            tool,
            setTool,
            space,
            setSpace,
            blankSnap,
            setBlankSnap,
            placing,
            setPlacing,
            placingMarker,
            setPlacingMarker,
            hidden,
            setHidden,
            isolation,
            setIsolation,
            locked,
            setLocked,
            setLoadIssues,
            status,
            setStatus,
            canvas,
            telemetry,
            hover,
            boundaryPreviews,
            setBoundaryPreview,
            replacing,
            setReplacing
        }),
        [
            session,
            tool,
            space,
            blankSnap,
            placing,
            placingMarker,
            hidden,
            isolation,
            locked,
            status,
            telemetry,
            hover,
            boundaryPreviews,
            setBoundaryPreview,
            replacing
        ]
    );
    const viewRef = React.useRef(view);
    viewRef.current = view;
    const name = roomObjectName;
    const [lifetime] = React.useState(() => new AbortController());
    React.useEffect(() => () => lifetime.abort(), [lifetime]);
    const signedIn = !!useSession().data;
    const [communityDraft] = React.useState(createCommunityDraft);
    const [dialog, setDialog] = React.useState<RoomDialog>(null),
        [placementShown, setPlacementShown] = React.useState(false);

    // 离开这间房：离开拦截只有外壳那一处，它先把改动存好（存不上就问作者），存好了才走到这里截卡片图。
    React.useEffect(() => {
        source.leaving = async () => {
            const document = source.latest(),
                scene = canvas.current?.scene();
            // 改过的房间重截；没改过但还没有图的（刚新建就离开）也补一张，地图工坊的房间列表要用。
            if (
                !scene ||
                lifetime.signal.aborted ||
                (!source.touched() &&
                    (await workCaptures.list('room').then(
                        rows => rows.has(document.id),
                        () => true
                    )))
            )
                return;
            const current = () => !lifetime.signal.aborted && source.latest() === document && source.saveState().status === 'saved';
            const heights = document.connectors.map(connector => connector.position[1]);
            // 和原版房间的缩略图一样，从最高的门口往上 3.5 米处切掉房顶。
            await scene
                .capture(heights.length ? Math.max(...heights) + 3.5 : null)
                .then(image => (image && current() ? workCaptures.put('room', document.id, image) : undefined))
                .catch(error => reportWorkCaptureFailure('room', document.id, error));
        };
        return () => {
            source.leaving = undefined;
        };
    }, [source, lifetime]);
    // 卸载时（换页、热更新）剩下的改动照样落盘。
    React.useEffect(
        () => () => {
            void settled(source.save()); // 卸载时的保存失败已写入保存状态，草稿仍在
        },
        [source]
    );
    React.useEffect(() => {
        setBoundaryPreviews(new Map());
    }, [session.id]);

    const prepareFile = React.useMemo(() => {
        let captured: {document: RoomDocument; work: Promise<RoomFileSnapshot>} | null = null;
        return (document: RoomDocument, refresh = false): Promise<RoomFileSnapshot> => {
            // 每次重新确认都重读；点击下载只取该次确认已经捕获的快照。
            if (!refresh && captured?.document === document) return captured.work;
            const work = (async () => {
                const savedOnly = roomDocumentError(document) !== null;
                try {
                    // 非法输入留在编辑器；旧版备份只读，不能把旧内容写回当前草稿。
                    const snapshot = savedOnly ? await session.store.open(session.id) : document;
                    // 另一标签页可能在本页打开后引入新来源；先固定文档，再取它可用的本机闭包。
                    const stored = savedOnly ? await session.store.archive() : session.archive;
                    return {...(await roomSnapshotArchive(session, snapshot, stored)), savedOnly};
                } catch (error) {
                    throw new RoomPlayerMessage(roomErrorText(error, savedOnly ? 'roomEditorPage.backupSavedUnavailable' : 'roomEditorPage.downloadFailed'));
                }
            })();
            captured = {document, work};
            return work;
        };
    }, [session]);
    /** 正常导出仍固定一个版本；写盘失败与可独立下载的文件快照分开。 */
    const saveSnapshot = React.useCallback(
        async (document: RoomDocument, record: RoomDefinitionRecord) => {
            const invalid = roomDocumentError(document);
            if (invalid) throw new RoomPlayerMessage(invalid);
            await source.save();
            const state = source.saveState();
            if (state.status !== 'saved') throw new RoomPlayerMessage(state.message ?? t('roomEditorPage.saveFailed'));
            if (source.latest() !== document) throw new RoomPlayerMessage(t('roomEditorPage.exportChanged'));
            const saved = await session.store.freeze(session.id);
            if (source.latest() !== document || roomIdentity(saved.reference) !== roomIdentity(record.reference))
                throw new RoomPlayerMessage(t('roomEditorPage.exportChanged'));
        },
        [session, source]
    );

    /** The export dialog's backup and site_backup: the frozen room as a backup file on this computer. */
    const backupRoom = async (document: RoomDocument) => {
        const snapshot = await prepareFile(document);
        if (!snapshot.savedOnly)
            await saveSnapshot(document, snapshot.record).catch(error => {
                notify(errorMessage(error), {id: 'room-backup-snapshot'});
            });
        lifetime.signal.throwIfAborted();
        await (await import('./room-assistant.ts')).downloadRoomBackup(snapshot.archive, snapshot.record.document.name);
    };
    const definition = React.useMemo<EditorDefinition<RoomDocument>>(
        () => ({
            kind: 'room',
            label: t('roomEditorPage.editor'),
            back: {label: backLabel ?? t('roomEditorPage.backToLibrary'), run: onBack},
            name: document => document.name,
            document: source,
            toolbar: context => (
                <>
                    <WhereUsed target={{kind: 'room', referenceId: context.document.id}} />
                    <UseInLevelButton
                        prepare={async () => {
                            await source.save();
                            if (source.saveState().status !== 'saved') throw new RoomPlayerMessage(t('roomEditorPage.saveFailed'));
                            const record = await session.store.freeze(session.id);
                            return {kind: 'room', ...record.reference, name: record.document.name};
                        }}
                    />
                </>
            ),
            check: document => [
                ...roomProblems(document, id => blankLabel(document, id), roomDecorationUses(document.modelAttachments, partCatalog)),
                // 视口读不出来的零件：视口只给一行计数和重试，每件一条放在这里。
                ...loadIssues.map((message, index): EditorProblem => ({id: 'load:' + index, severity: 'warning', message}))
            ],
            describe: (document, id) => describe(document, id, name),
            header: context => roomHeader(context, viewRef, name),
            // 三种模式：零件、搭建、摆放位。
            library: [
                {
                    id: 'structure',
                    label: t('roomEditorPage.mode.parts'),
                    railLabel: t('roomEditorPage.mode.partsShort'),
                    icon: <Component />,
                    render: context => (
                        <StructurePage
                            context={context}
                            onAdd={category => setDialog(category === 'openings' ? 'add-openings' : category === 'stairs' ? 'tool:stairs' : 'add')}
                        />
                    )
                },
                {
                    id: 'build',
                    label: t('roomEditorPage.mode.build'),
                    railLabel: t('roomEditorPage.mode.buildShort'),
                    icon: <Hammer />,
                    render: context => <BuildPanel context={context} onTool={tool => setDialog(`tool:${tool}`)} onOpening={() => setDialog('add-openings')} />
                },
                {
                    id: 'placement',
                    label: t('roomEditorPage.placement.title'),
                    railLabel: t('roomEditorPage.mode.placementShort'),
                    icon: <MapPin />,
                    badge: context =>
                        context.document.build?.markers?.length
                            ? {count: context.document.build.markers.length, kind: 'items' as const, tone: 'neutral' as const}
                            : null,
                    render: context => (
                        <PlacementPanel
                            context={context}
                            onAdd={() => setDialog('add-placement')}
                            onFly={id => flyToMarker(context.document, id, viewRef.current)}
                        />
                    )
                }
            ],
            assistant: context => (
                <RoomAssistantLink
                    context={context}
                    source={source}
                    signal={lifetime.signal}
                    backup={backupRoom}
                    frame={ids => viewRef.current.canvas.current?.scene()?.frame(ids)}
                    drawn={id => !!viewRef.current.canvas.current?.scene()?.partBounds([id])}
                    exportModel={async (document, ids) => {
                        const pieces = (document.build?.parts ?? []).filter(piece => ids.includes(piece.id)),
                            decorations = ids.filter(id => document.modelAttachments?.some(row => row.id === id));
                        try {
                            return (await exportRoomObjects(viewRef.current, document, pieces, decorations)).model.name;
                        } catch (error) {
                            throw error instanceof RoomModelExportError
                                ? new RoomPlayerMessage(t('roomEditorPage.exportModelError.' + error.code, {part: error.part ?? ''}))
                                : error;
                        }
                    }}
                />
            ),
            leftDefault: 'open',
            onMode: id => setPlacementShown(id === 'placement'),
            inspector: context =>
                inspectorPages(context, ids => {
                    const build = context.document.build;
                    if (build)
                        viewRef.current.setReplacing({
                            ids,
                            kinds: [...new Set(build.parts.filter(piece => ids.includes(piece.id)).map(piece => blankRoomPieceKind(piece)))]
                        });
                }),
            viewport: context => <RoomViewport context={context} dialog={dialog} onDialogChange={setDialog} placementShown={placementShown} />,
            commands: context => roomCommands(context, viewRef),
            export: {
                // 房间只经地图进游戏：这里存作品文件或发布到社区；没有导出前的额外步骤。
                steps: () => [],
                destinations: {
                    backup: {
                        details: document => <RoomBackupDetails document={document} prepare={prepareFile} />,
                        run: backupRoom
                    },
                    // 发布的是固定下来的这一版：先落盘并固定，再把同一份快照交给社区。
                    community: {
                        unavailable: signedIn ? undefined : t('workshop.publish.signIn'),
                        details: document => <RoomCommunityDetails document={document} prepare={prepareFile} draft={communityDraft} />,
                        run: async document => {
                            const snapshot = await prepareFile(document);
                            await saveSnapshot(document, snapshot.record);
                            lifetime.signal.throwIfAborted();
                            await publishToCommunity(communityDraft, await roomPublication(snapshot.archive), lifetime.signal);
                        }
                    }
                }
            },
            status: context => <RoomStatus context={context} />,
            // 一笔撤销只换了零件表里的几项，其余共用：按零件数估，不按整份房间的 JSON 长度。
            historyMeasure: document => (document.build?.parts.length ?? 0) * 16 + 4096
        }),
        [
            session,
            source,
            onBack,
            backLabel,
            name,
            prepareFile,
            saveSnapshot,
            lifetime,
            dialog,
            placementShown,
            loadIssues,
            partCatalog,
            signedIn,
            communityDraft
        ]
    );
    React.useEffect(() => {
        if (naming.status === 'error')
            notify(t('modelWorkshop.namesUnavailable'), {
                id: 'room-part-names',
                action: {label: t('common.action.retry'), onClick: () => void naming.refetch()}
            });
    }, [naming.status]);

    return (
        <RoomViewContext.Provider value={view}>
            <main
                className="flex size-full min-h-0 flex-col overflow-hidden"
                data-room-editor-page="true"
                data-room-mode="editor"
                data-room-project-id={session.id}
            >
                <EditorShell definition={definition} className="room-editor" />
            </main>
        </RoomViewContext.Provider>
    );
}

function selectionOf(document: RoomDocument, id: string | undefined): Selected {
    if (!id) return {kind: 'room'};
    const build = document.build;
    if (build) {
        if (build.parts.some(piece => piece.id === id)) return {kind: 'piece', id};
        if ([...build.exits, ...(build.interiorDoors ?? [])].some(row => row.id === id)) return {kind: 'opening', id};
        if (build.markers?.some(row => row.id === id)) return {kind: 'marker', id};
        if (build.placeholders?.some(row => blankRoomPlaceholderSceneId(row.id) === id)) return {kind: 'placeholder', id};
    }
    if (document.connectors.some(connector => connector.id === id)) return {kind: 'connector', id};
    if (document.modelAttachments?.some(row => row.id === id)) return {kind: 'decoration', id};
    return {kind: 'room'};
}
function describe(document: RoomDocument, id: string, name: (document: RoomDocument, id: string) => string): SelectedObject | null {
    const selected = selectionOf(document, id);
    if (selected.kind === 'piece') return {type: t('roomEditorPage.part'), name: blankLabel(document, id)};
    if (selected.kind === 'opening') return {type: openingKindLabel(document, id), name: blankLabel(document, id)};
    if (selected.kind === 'placeholder') return {type: blankRoomKindLabel('placeholder'), name: placeholderName(document, id)};
    if (selected.kind === 'connector')
        return {
            type: t('roomEditorPage.connector'),
            name: connectorName(document.connectors.find(connector => connector.id === id)!.name),
            facts: [t('roomEditorPage.readOnly')]
        };
    if (selected.kind === 'decoration') return {type: t('roomEditorPage.decoration'), name: name(document, id)};
    if (selected.kind === 'marker') {
        const markers = document.build!.markers!;
        return {type: t('roomEditorPage.placement.title'), name: markerLabel(markers, markers.find(row => row.id === id)!)};
    }
    return null;
}

const openingKindLabel = (document: RoomDocument, id: string) =>
    document.build?.interiorDoors?.some(row => row.id === id) ? t('roomEditorPage.componentName.interiorDoor') : blankRoomKindLabel('opening');
/** 右栏面板头：名字在这里直接改；定位、隔离、恢复原位、删除与解散组别都在「⋯」里。 */
function roomHeader(
    context: EditorContext<RoomDocument>,
    viewRef: React.RefObject<RoomView>,
    name: (document: RoomDocument, id: string) => string
): SelectedObject | null {
    const view = viewRef.current,
        document = context.document,
        selected = selectionOf(document, context.selection.at(-1));
    const many = selectionFacts(document, context.selection);
    // 多选：抬头写「已选 N 项」，名字是主选中那一项（后面有「+N」），菜单是整批动作。
    if (many.ids.length > 1)
        return {
            type: t('roomEditorPage.selection.title', {count: many.ids.length}),
            icon: <Boxes />,
            name: describe(document, many.ids.at(-1)!, name)?.name ?? '',
            menu: selectionActions(context, view).map(actionToMenu)
        };
    const frame: MenuAction = {
        id: 'frame',
        label: t('mapShell.cmdFrameView'),
        icon: <Scan />,
        shortcut: <Kbd>F</Kbd>,
        run: () => frameSelection(document, selected, view)
    };
    const teleportItem = (): MenuAction => actionToMenu(selectionActions(context, view).find(action => action.id === 'teleport')!);
    if (selected.kind === 'connector') {
        const portal = document.connectors.find(entry => entry.id === selected.id)!;
        return {
            type: t('roomEditorPage.connector'),
            icon: <DoorClosed />,
            name: connectorName(portal.name),
            facts: [t('roomEditorPage.readOnly')],
            menu: [frame]
        };
    }
    // A blank room's piece or opening: the same actions the tree menu lists.
    if (selected.kind === 'piece' || selected.kind === 'opening')
        return {
            type: selected.kind === 'piece' ? t('roomEditorPage.part') : openingKindLabel(context.document, selected.id),
            icon: selected.kind === 'piece' ? <Box /> : <DoorOpen />,
            name: blankLabel(document, selected.id),
            menu: selectionActions(context, view).map(actionToMenu)
        };
    if (selected.kind === 'placeholder')
        return {type: blankRoomKindLabel('placeholder'), icon: <Box />, name: placeholderName(document, selected.id), menu: [frame]};
    if (selected.kind === 'marker') {
        const markers = document.build!.markers!,
            marker = markers.find(row => row.id === selected.id)!,
            Icon = placementKind(marker.category).icon;
        return {
            type: t('roomEditorPage.placement.title'),
            icon: <Icon />,
            name: markerLabel(markers, marker),
            menu: [
                frame,
                {
                    id: 'delete',
                    label: t('roomEditorPage.placement.remove'),
                    icon: <Trash2 />,
                    shortcut: <Kbd>Delete</Kbd>,
                    danger: true,
                    data: {'data-room-marker-delete': ''},
                    run: () => removeSelected(context, selected)
                }
            ]
        };
    }
    if (selected.kind === 'decoration')
        return {
            type: t('roomEditorPage.decoration'),
            icon: <Box />,
            name: name(document, selected.id),
            menu: [
                frame,
                teleportItem(),
                {
                    id: 'delete',
                    label: t('roomEditorPage.modelAttachment.removeShort'),
                    icon: <Trash2 />,
                    shortcut: <Kbd>Delete</Kbd>,
                    danger: true,
                    run: () => removeSelected(context, selected)
                }
            ]
        };
    return {
        type: t('roomEditorPage.room'),
        icon: <DoorOpen />,
        name: document.name,
        rename: {
            value: document.name,
            label: mapControlText('room.name'),
            required: mapControl('room.name').required,
            maxLength: mapControl('room.name').maxLength ?? undefined,
            field: 'name',
            data: {'data-room-name-input': ''},
            onValueChange: next => {
                roomSteps(context, [{command: 'room.rename', args: {name: next}}], undefined, {merge: 'room:name'});
            },
            onCommit: context.seal
        },
        menu: [{...frame, label: t('roomEditorPage.frameRoom')}, ...showAllItem(view)]
    };
}
/** 「显示全部」：没有隐藏时不出现，所有右键菜单与「⋯」菜单共用。 */
const showAllItem = (view: RoomView): MenuAction[] =>
    view.hidden.size
        ? [
              {
                  id: 'show-all',
                  label: t('roomEditorPage.showAllParts'),
                  icon: <Eye />,
                  shortcut: <Kbd>Alt+H</Kbd>,
                  run: () => {
                      view.setHidden(new Set());
                      view.setIsolation(null);
                  }
              }
          ]
        : [];

// ---- 命令 ----

function roomCommands(context: EditorContext<RoomDocument>, viewRef: React.RefObject<RoomView>): EditorCommand[] {
    const view = () => viewRef.current,
        document = context.document,
        selected = selectionOf(document, context.selection.at(-1));
    const removable = selected.kind === 'piece' || selected.kind === 'opening' || selected.kind === 'decoration' || selected.kind === 'marker';
    const editGroup = t('editorShell.groupEdit'),
        viewGroup = t('editorShell.groupView');
    const tools: [RoomSceneMode, string, string][] = [
        ['select', t('roomEditorPage.toolSelect'), 'Q'],
        ['translate', t('roomEditorPage.toolMove'), 'W'],
        ['rotate', t('map.rotate'), 'E'],
        ['scale', t('map.scale'), 'R'],
        ['grab', t('roomEditorPage.toolGrab'), 'G']
    ];
    // 选了好几项时，取景和删除都按整批算。
    const many = context.selection.length > 1 ? selectionActions(context, view()) : null,
        manyAction = (id: string) => many?.find(action => action.id === id);
    // 单选一个锁定的零件：菜单里删除是灰的，Delete 快捷键也得一样不动。
    const lockedOne = selected.kind !== 'room' && view().locked.has(selected.id);
    const manyDelete = manyAction('delete'),
        manyFly = manyAction('fly');
    return [
        ...tools.map(
            ([value, label, key]): EditorCommand => ({id: 'room.tool.' + value, label, group: viewGroup, shortcuts: [key], run: () => view().setTool(value)})
        ),
        {
            id: 'room.axisSpace',
            label: t('roomEditorPage.axisSpace'),
            group: viewGroup,
            shortcuts: ['X'],
            run: () => view().setSpace(view().space === 'local' ? 'world' : 'local')
        },
        {
            id: 'room.frame',
            label: t('mapShell.cmdFrameView'),
            group: viewGroup,
            shortcuts: ['F'],
            run: () => {
                if (manyFly) manyFly.run();
                else frameSelection(document, selected, view());
            }
        },
        {id: 'room.frameRoom', label: t('roomEditorPage.frameRoom'), group: viewGroup, run: () => view().canvas.current?.scene()?.frame(null)},
        {
            id: 'room.isolate',
            label: t(isIsolated(view()) ? 'roomEditorPage.exitIsolation' : 'roomEditorPage.isolateSelection'),
            group: viewGroup,
            shortcuts: ['Shift+H'],
            disabledReason: isIsolated(view()) || isolatable(selected.kind) ? undefined : t('roomEditorPage.selectAPartFirst'),
            run: () => {
                const action = selectionActions(context, view()).find(row => row.id === 'isolate');
                if (action) action.run();
            }
        },
        // H 隐藏或显示、L 锁定或解锁：和选中项的菜单是同一批动作，做不了的原因照样提示。
        ...(
            [
                ['visibility', 'H'],
                ['lock', 'L']
            ] as const
        ).map(
            ([id, key]): EditorCommand => ({
                id: 'room.' + id,
                label: t(id === 'lock' ? 'roomEditorPage.selection.lock' : 'roomEditorPage.selection.hide'),
                group: id === 'lock' ? editGroup : viewGroup,
                shortcuts: [key],
                disabledReason: context.selection.length ? undefined : t('roomEditorPage.selection.detail.nothing'),
                run: () => runSelectionAction(context, view(), id)
            })
        ),
        {
            id: 'room.selectAll',
            label: t('editorShell.viewportRow.selectAll'),
            group: editGroup,
            shortcuts: ['Ctrl+A'],
            run: () => context.select(sceneIds(document).filter(id => !view().hidden.has(id)))
        },
        {
            id: 'room.clipboardCopy',
            label: t('editorShell.viewportRow.copy'),
            group: editGroup,
            shortcuts: ['Ctrl+C'],
            run: () => copySelection('room', context.selection)
        },
        {
            id: 'room.paste',
            label: t('editorShell.viewportRow.paste'),
            group: editGroup,
            shortcuts: ['Ctrl+V'],
            disabledReason: copiedSelection('room').length ? undefined : t('roomEditorPage.selection.detail.nothing'),
            run: () => runSelectionAction({...context, selection: copiedSelection('room')}, view(), 'copy')
        },
        {
            id: 'room.showAll',
            label: t('roomEditorPage.showAllParts'),
            group: viewGroup,
            shortcuts: ['Alt+H'],
            disabledReason: view().hidden.size ? undefined : t('roomEditorPage.nothingHidden'),
            run: () => {
                view().setHidden(new Set());
                view().setIsolation(null);
            }
        },
        {
            id: 'room.teleport',
            label: t('roomEditorPage.selection.teleport'),
            group: editGroup,
            shortcuts: ['T'],
            disabledReason: context.selection.length ? undefined : t('roomEditorPage.selection.detail.nothing'),
            run: () => {
                const action = selectionActions(context, view()).find(row => row.id === 'teleport');
                if (action?.verdict.ok) action.run();
                else if (action && !action.verdict.ok) notify(action.verdict.detail, {id: 'room-teleport'});
            }
        },
        {
            id: 'room.invert',
            label: t('roomEditorPage.selection.invert'),
            group: editGroup,
            shortcuts: ['Ctrl+I'],
            run: () =>
                selectionActions(context, view())
                    .find(row => row.id === 'invert')
                    ?.run()
        },
        {
            id: 'room.copy',
            label: t('roomEditorPage.selection.copy'),
            group: editGroup,
            shortcuts: ['Ctrl+D'],
            disabledReason: context.selection.length ? undefined : t('roomEditorPage.selection.detail.nothing'),
            run: () => {
                const action = selectionActions(context, view()).find(row => row.id === 'copy');
                if (action?.verdict.ok) action.run();
            }
        },
        {
            id: 'room.delete',
            label: t('roomEditorPage.removeSelectedObject'),
            variant: 'danger',
            group: editGroup,
            shortcuts: ['Delete', 'Backspace'],
            disabledReason: manyDelete
                ? manyDelete.verdict.ok
                    ? undefined
                    : manyDelete.verdict.detail
                : !removable
                  ? t('mapShell.nothingToDelete')
                  : lockedOne
                    ? t('roomEditorPage.selection.detail.locked')
                    : undefined,
            run: () => {
                if (manyDelete) manyDelete.run();
                else if (!lockedOne) removeSelected(context, selected);
            }
        }
    ];
}
/** 按 id 跑选中项的一个动作（菜单与快捷键同一份）：做不了就把原因告诉作者。 */
function runSelectionAction(context: EditorContext<RoomDocument>, view: RoomView, id: string) {
    const action = selectionActions(context, view).find(row => row.id === id);
    if (!action) return;
    if (action.verdict.ok) action.run();
    else notify(action.verdict.detail, {id: 'room-selection-action'});
}
/** Room commands as one edit (one undo step); a refusal is told to the author with its reason. The commands' results, or null. */
function roomSteps(
    context: Pick<EditorContext<RoomDocument>, 'edit'>,
    list: readonly CommandStep[],
    fallbackKey = 'roomEditorPage.editFailed',
    options: {merge?: string} = {}
): unknown[] | null {
    const run = runRoomSteps(context, list, options);
    if (run && !run.ok) notify(roomCommandFailureText(run, fallbackKey), {id: 'room-part-edit'});
    return run?.ok ? (run.value as unknown[]) : null;
}
/** Deletes objects through the room workshop's command; a refusal is told to the author. True when they are gone. */
function removeObjects(context: EditorContext<RoomDocument>, ids: readonly string[]): boolean {
    return !!roomSteps(context, [{command: 'room.removePart', args: {parts: ids}}], 'roomEditorPage.partDeleteRejected');
}
function removeSelected(context: EditorContext<RoomDocument>, selected: Selected) {
    if (selected.kind === 'room' || selected.kind === 'connector' || selected.kind === 'placeholder') return;
    if (removeObjects(context, [selected.id])) context.select(null);
}
// ---- 多选的对象动作 ----

/** One thing the author can do to the whole selection. `verdict` says whether it can be done now and, if not, why. */
interface SelectionAction {
    id: string;
    label: string;
    icon: React.ReactNode;
    verdict: Verdict;
    run: () => void;
    danger?: boolean;
    shortcut?: string;
}

/** The actions of whatever is selected, one thing or many: the structure tree's menu (also on right click), the right column's header
 *  menu and the multi-selection page all list these, so they always agree. */
function selectionActions(context: EditorContext<RoomDocument>, view: RoomView): SelectionAction[] {
    const document = context.document,
        design = document.build,
        facts = selectionFacts(document, context.selection);
    const sceneParts = selectionSceneIds(facts, decorationScenePart),
        hidden = sceneParts.length > 0 && sceneParts.every(id => view.hidden.has(id));
    const pieceIds = new Set(facts.pieces.map(piece => piece.id)),
        lockable = [...pieceIds];
    const locked = lockable.length > 0 && lockable.every(id => view.locked.has(id));
    const scene = () => view.canvas.current?.scene();
    const fly = () => {
        if (sceneParts.length) {
            scene()?.frame(sceneParts);
            return;
        }
        const portal = facts.connectors.length === 1 ? document.connectors.find(connector => connector.id === facts.connectors[0]) : undefined;
        if (portal) goToConnector(view, portal);
    };
    // 移到这里：选中的内容整体平移到人所在的位置（地面、视线表面或相机前方），相对位置和朝向不变；锁定和不能移动的不动，数量在提示里说清。
    const movers = (() => {
        const pieces = [...pieceIds].filter(id => !view.locked.has(id));
        return {
            pieces,
            decorations: facts.decorations,
            skipped: pieceIds.size - pieces.length + facts.openings.length + facts.connectors.length
        };
    })();
    const teleportCount = movers.pieces.length + movers.decorations.length;
    const teleport = () => {
        const sc = scene();
        if (!sc || !teleportCount) return;
        const sceneIds = [...movers.pieces, ...movers.decorations.map(decorationScenePart)];
        const box = sc.partBounds(sceneIds);
        if (!box) {
            notify(t('roomEditorPage.teleport.notLoaded'), {id: 'room-teleport'});
            return;
        }
        const place = sc.viewPlacement(sceneIds),
            offset = translationToStand(box, place.point);
        try {
            if (!roomSteps(context, transformSteps(document, shiftMovers(document, movers, offset)), 'roomEditorPage.transformRejected')) return;
        } catch (error) {
            notify(roomErrorText(error, 'roomEditorPage.transformRejected'), {id: 'room-part-edit'});
            return;
        }
        notify(t('roomEditorPage.teleport.' + place.kind), {id: 'room-teleport', type: 'success'});
        if (movers.skipped) notify(t('roomEditorPage.teleport.skipped', {count: movers.skipped}), {id: 'room-teleport-skipped', type: 'warning'});
    };
    const toggleHidden = () => {
        const next = new Set(view.hidden);
        for (const id of sceneParts)
            if (hidden) next.delete(id);
            else next.add(id);
        view.setHidden(next);
    };
    const toggleLocked = () => {
        const next = new Set(view.locked);
        for (const id of lockable)
            if (locked) next.delete(id);
            else next.add(id);
        view.setLocked(next);
    };
    const isolateSelection = () => toggleIsolation(document, new Set<string>([...pieceIds, ...facts.openings.map(blankRoomOpeningSceneId)]), view);
    const isolated = isIsolated(view);
    const mirror = (axis: 'x' | 'z') => {
        const at = axis === 'x' ? 0 : 2,
            box = scene()?.partBounds(sceneParts);
        const decorationRows = (document.modelAttachments ?? []).filter(row => facts.decorations.includes(row.id));
        const positions = decorationRows.map(row => row.transform.position[at]!);
        const centre = box ? (box.min[at]! + box.max[at]!) / 2 : positions.reduce((sum, value) => sum + value, 0) / positions.length;
        const looks = new Map<string, ResourceTransform>();
        for (const row of decorationRows) {
            const next = mirrorRoomLocal(row.transform, axis, centre);
            if (!next) {
                notify(t('roomEditorPage.mirrorRejected'), {id: 'room-mirror'});
                return;
            }
            looks.set(row.id, next);
        }
        const mirrored = {
            ...document,
            ...(document.modelAttachments
                ? {modelAttachments: document.modelAttachments.map(row => (looks.has(row.id) ? {...row, transform: looks.get(row.id)!} : row))}
                : {})
        };
        roomSteps(context, transformSteps(document, mirrored), 'roomEditorPage.transformRejected');
    };
    const exportModel = () => {
        exportRoomObjects(view, document, facts.pieces, facts.decorations)
            .then(({model, approximations}) =>
                notify(
                    t('roomEditorPage.exportedToModels', {name: model.name}) +
                        (approximations.length
                            ? ' ' +
                              t('roomEditorPage.exportedApproximate', {
                                  list: approximations.map(row => `${row.part} ${(row.deviation * 1000).toFixed(2)} mm`).join(', ')
                              })
                            : ''),
                    {
                        type: 'success',
                        timeout: 10000,
                        id: 'room-export-model',
                        action: {
                            label: t('roomEditorPage.openModels'),
                            onClick: () => {
                                window.location.assign('/model-workshop?model=' + encodeURIComponent(model.reference.id));
                            }
                        }
                    }
                )
            )
            .catch(error =>
                notify(
                    error instanceof RoomModelExportError
                        ? t('roomEditorPage.exportModelError.' + error.code, {part: error.part ?? ''})
                        : roomErrorText(error, 'roomEditorPage.exportModelError.failed'),
                    {id: 'room-export-model'}
                )
            );
    };
    const copy = () => {
        // Copies of pieces land one structural step along +X, so a copied wall continues the line.
        const done = roomSteps(context, [
            {command: 'room.copyParts', args: {parts: [...pieceIds, ...facts.openings, ...facts.decorations], step: view.blankSnap.structure}}
        ]);
        if (done) context.select((done[0] as {parts: string[]}).parts);
    };
    const remove = () => {
        if (removeObjects(context, [...pieceIds, ...facts.openings, ...facts.decorations])) context.select(null);
    };
    const mirrorOk = facts.ids.length > 0 && facts.ids.length === facts.decorations.length;
    const mirrorVerdict: Verdict = mirrorOk
        ? {ok: true}
        : !facts.ids.length
          ? {ok: false, reason: t('roomEditorPage.selection.reason.nothing'), detail: t('roomEditorPage.selection.detail.nothing')}
          : {ok: false, reason: t('roomEditorPage.selection.reason.mirrorOther'), detail: t('roomEditorPage.selection.detail.mirrorOther')};
    const exportOk = facts.ids.length > 0 && facts.ids.length === facts.pieces.length + facts.decorations.length;
    const exportVerdict: Verdict = exportOk
        ? {ok: true}
        : !facts.ids.length
          ? {ok: false, reason: t('roomEditorPage.selection.reason.nothing'), detail: t('roomEditorPage.selection.detail.nothing')}
          : {ok: false, reason: t('roomEditorPage.selection.reason.exportOther'), detail: t('roomEditorPage.selection.detail.exportOther')};
    const none: Verdict = facts.ids.length
        ? {ok: true}
        : {ok: false, reason: t('roomEditorPage.selection.reason.nothing'), detail: t('roomEditorPage.selection.detail.nothing')};
    const pieces = pieceVerdict(facts);
    const attachHost = design?.parts.find(piece => piece.id === context.selection.at(-1));
    const attachBelow = new Set(design && attachHost ? blankRoomAttachedPieces(design, attachHost.id) : []);
    const attachChildren = attachHost
        ? facts.pieces.filter(piece => piece.id !== attachHost.id && !attachBelow.has(piece.id) && piece.host !== attachHost.id).map(piece => piece.id)
        : [];
    const detachIds = facts.pieces.filter(piece => piece.host !== undefined).map(piece => piece.id);
    // 换成…, 对齐到格, 成组/解组, 全选同种, 全选同类 act on the room's pieces.
    const pieceActions: SelectionAction[] = design
        ? [
              {
                  id: 'replace',
                  label: t('roomEditorPage.selection.replace'),
                  icon: <Replace />,
                  verdict: pieces.ok && facts.pieces.some(piece => view.locked.has(piece.id)) ? no('locked') : pieces,
                  run: () => view.setReplacing({ids: [...pieceIds], kinds: [...new Set(facts.pieces.map(piece => blankRoomPieceKind(piece)))]})
              },
              {
                  id: 'snap',
                  label: t('roomEditorPage.selection.snap'),
                  icon: <Grid3X3 />,
                  verdict: pieces.ok && facts.pieces.some(piece => view.locked.has(piece.id)) ? no('locked') : pieces,
                  run: () => {
                      const {structure, small, vertical, rotate} = view.blankSnap;
                      roomSteps(
                          context,
                          transformSteps(document, {...document, build: snapBlankRoomPieces(design, pieceIds, {structure, small, vertical, rotate})})
                      );
                  }
              },
              {
                  id: 'group',
                  label: t('roomEditorPage.selection.group'),
                  icon: <Group />,
                  verdict: groupPiecesVerdict(facts),
                  run: () => {
                      // No name: the command names the group with the smallest unused number.
                      roomSteps(context, [{command: 'room.groupParts', args: {parts: [...pieceIds]}}]);
                  }
              },
              // Dissolves the outermost group of each selected piece: what was inside it moves up one level.
              {
                  id: 'ungroup',
                  label: t('roomEditorPage.selection.ungroup'),
                  icon: <Ungroup />,
                  verdict: ungroupPiecesVerdict(facts),
                  run: () => {
                      roomSteps(context, [
                          {
                              command: 'room.ungroupParts',
                              args: {objects: facts.pieces.filter(piece => blankRoomOuterGroup(design, piece)).map(piece => piece.id)}
                          }
                      ]);
                  }
              },
              // The last piece selected is the host; the other selected pieces (not already on it) hang on it and follow it from then on.
              {
                  id: 'attach',
                  label: t('roomEditorPage.selection.attach'),
                  icon: <Link2 />,
                  verdict: attachChildren.length ? yes : no('attachTwo'),
                  run: () => {
                      const problem = blankRoomAttachProblem(design, attachChildren, attachHost!.id);
                      if (problem) {
                          notify(t('roomEditorPage.attachProblem.' + problem), {id: 'room-attach'});
                          return;
                      }
                      roomSteps(context, [{command: 'room.attachPart', args: {parts: attachChildren, host: attachHost!.id}}]);
                  }
              },
              {
                  id: 'detach',
                  label: t('roomEditorPage.selection.detach'),
                  icon: <Unlink2 />,
                  verdict: detachIds.length ? yes : no('detachNone'),
                  run: () => {
                      roomSteps(context, [{command: 'room.attachPart', args: {parts: detachIds}}]);
                  }
              },
              {
                  id: 'same-component',
                  label: t('roomEditorPage.selection.sameComponent'),
                  icon: <ScanSearch />,
                  verdict: pieces,
                  run: () => context.select(sameComponentPieces(design, pieceIds).filter(id => !view.hidden.has(id)))
              },
              {
                  id: 'same-kind',
                  label: t('roomEditorPage.selection.sameKind'),
                  icon: <Layers />,
                  verdict: pieces,
                  run: () => context.select(sameKindPieces(design, pieceIds).filter(id => !view.hidden.has(id)))
              }
          ]
        : [];
    const showAll: SelectionAction[] = view.hidden.size
        ? [
              {
                  id: 'show-all',
                  label: t('roomEditorPage.showAllParts'),
                  icon: <Eye />,
                  shortcut: 'Alt+H',
                  verdict: yes,
                  run: () => {
                      view.setHidden(new Set());
                      view.setIsolation(null);
                  }
              }
          ]
        : [];
    const invert: SelectionAction = {
        id: 'invert',
        label: t('roomEditorPage.selection.invert'),
        icon: <FlipHorizontal />,
        shortcut: 'Ctrl+I',
        verdict: yes,
        run: () => {
            const picked = new Set(sceneParts);
            context.select(sceneIds(document).filter(id => !picked.has(id) && !view.hidden.has(id)));
        }
    };
    return [
        ...showAll,
        invert,
        {id: 'mirror-x', label: t('roomEditorPage.selection.mirrorX'), icon: <FlipHorizontal />, verdict: mirrorVerdict, run: () => mirror('x')},
        {id: 'mirror-z', label: t('roomEditorPage.selection.mirrorZ'), icon: <FlipVertical />, verdict: mirrorVerdict, run: () => mirror('z')},
        {id: 'export-model', label: t('roomEditorPage.selection.exportModel'), icon: <PackagePlus />, verdict: exportVerdict, run: exportModel},
        {id: 'fly', label: t('roomEditorPage.selection.fly'), icon: <Scan />, shortcut: 'F', verdict: none, run: fly},
        {
            id: 'teleport',
            label: t('roomEditorPage.selection.teleport'),
            icon: <Crosshair />,
            shortcut: 'T',
            verdict: teleportCount ? yes : facts.ids.length ? no('teleportNone') : no('nothing'),
            run: teleport
        },
        {id: 'copy', label: t('roomEditorPage.selection.copy'), icon: <Copy />, shortcut: 'Ctrl+D', verdict: copyVerdict(facts), run: copy},
        ...pieceActions,
        {
            id: 'visibility',
            label: t(hidden ? 'roomEditorPage.selection.show' : 'roomEditorPage.selection.hide'),
            icon: hidden ? <Eye /> : <EyeOff />,
            shortcut: 'H',
            verdict: visibilityVerdict(facts),
            run: toggleHidden
        },
        {
            id: 'isolate',
            label: t(isolated ? 'roomEditorPage.exitIsolation' : 'roomEditorPage.isolateSelection'),
            icon: <EyeOff />,
            shortcut: 'Shift+H',
            verdict: isolated ? yes : isolateVerdict(facts),
            run: isolateSelection
        },
        {
            id: 'lock',
            label: t(locked ? 'roomEditorPage.selection.unlock' : 'roomEditorPage.selection.lock'),
            icon: locked ? <Unlock /> : <Lock />,
            shortcut: 'L',
            verdict: lockVerdict(facts),
            run: toggleLocked
        },
        {
            id: 'delete',
            label: t('roomEditorPage.selection.delete'),
            icon: <Trash2 />,
            shortcut: 'Delete',
            danger: true,
            verdict: deleteVerdict(facts, view.locked),
            run: remove
        }
    ];
}
const actionToTreeItem = (action: SelectionAction): TreeMenuItem => ({
    id: action.id,
    label: action.label,
    icon: action.icon,
    shortcut: action.shortcut,
    danger: action.danger,
    disabled: !action.verdict.ok,
    ...(action.verdict.ok ? {} : {reason: action.verdict.reason, reasonDetail: action.verdict.detail}),
    run: action.run
});
const actionToMenu = (action: SelectionAction): MenuAction => ({
    id: action.id,
    label: action.label,
    icon: action.icon,
    shortcut: action.shortcut ? <Kbd>{action.shortcut}</Kbd> : undefined,
    danger: action.danger,
    disabled: !action.verdict.ok,
    ...(action.verdict.ok ? {} : {reason: action.verdict.reason, reasonDetail: action.verdict.detail}),
    run: action.run
});

function frameSelection(document: RoomDocument, selected: Selected, view: RoomView) {
    const scene = view.canvas.current?.scene();
    if (selected.kind === 'piece' || selected.kind === 'opening' || selected.kind === 'decoration' || selected.kind === 'placeholder') {
        scene?.frame(sceneIdOf(selected));
        return;
    }
    if (selected.kind === 'connector') {
        const portal = document.connectors.find(connector => connector.id === selected.id);
        if (portal) goToConnector(view, portal);
        return;
    }
    if (selected.kind === 'marker') {
        flyToMarker(document, selected.id, view);
        return;
    }
    scene?.frame(null);
}
/** 镜头走到摆放位跟前：站在它朝向的前方 4 米处回头看它。 */
function flyToMarker(document: RoomDocument, id: string, view: RoomView) {
    const marker = document.build?.markers?.find(row => row.id === id);
    if (!marker) return;
    const radians = (marker.yaw * Math.PI) / 180,
        forward = [Math.sin(radians), 0, Math.cos(radians)];
    view.canvas.current?.goTo(
        [marker.position[0] + forward[0]! * 4, marker.position[1], marker.position[2] + forward[2]! * 4],
        [-forward[0]!, -0.25, -forward[2]!]
    );
}
function goToConnector(view: RoomView, portal: RoomDocument['connectors'][number]) {
    view.canvas.current?.goTo([portal.position[0] - portal.outward[0] * 2, portal.position[1], portal.position[2] - portal.outward[2] * 2], portal.outward);
}
/** 只有这几类选中项能隔离；其余（房间、出口、装饰模型、摆放位……）`isolate` 不会设 keep，点了没效果，所以按钮要灰。 */
const isolatable = (kind: Selected['kind']) => kind === 'piece' || kind === 'opening';
function isolate(document: RoomDocument, selected: Selected, view: RoomView) {
    toggleIsolation(document, selected.kind === 'piece' || selected.kind === 'opening' ? new Set([sceneIdOf(selected)]) : null, view);
}
const sameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>) => left.size === right.size && [...left].every(id => right.has(id));
/** 「只显示选中」还在生效：隐藏集合就是它隐藏出来的那一份。 */
const isIsolated = (view: RoomView) => !!view.isolation && sameSet(view.hidden, view.isolation.applied);
/** 进入「只显示选中」（记下进入前的隐藏集合），或在已隔离时退出并恢复它。 */
function toggleIsolation(document: RoomDocument, keep: Set<string> | null, view: RoomView) {
    if (isIsolated(view)) {
        view.setHidden(view.isolation!.before);
        view.setIsolation(null);
        return;
    }
    if (!keep?.size) return;
    const applied = new Set(sceneIds(document).filter(id => !keep.has(id)));
    view.setIsolation({before: view.hidden, applied});
    view.setHidden(applied);
}

// ---- 视口 ----

type RoomDialog = 'add' | 'add-model' | 'add-openings' | 'add-placement' | `tool:${BlankRoomTool}` | null;

/** A blank room's canvas guides: every walkable cell coloured by its area, and the four exit slots (used or free). */
function blankGuides(design: NonNullable<RoomDocument['build']>): RoomBlankGuides {
    const spaces = blankRoomSpaces(design),
        index = new Map(spaces.areas.map((area, at) => [area.id, at]));
    return {
        cells: spaces.cells.map(cell => ({...cell, area: index.get(spaces.areaOf(cell.x, cell.z) ?? '') ?? -1})),
        exits: design.exits.map(exit => {
            const pose = blankRoomExitPose(exit);
            return {position: pose.position, outward: pose.outward, used: true};
        })
    };
}
/** 不用指针放置时的落点：可走格的中心、最低一层的地面；还没有地面就是原点。 */
function placingCentre(design: NonNullable<RoomDocument['build']>): [number, number, number] {
    const cells = blankRoomSpaces(design).cells;
    if (!cells.length) return [0, 0, 0];
    const mean = (pick: (cell: (typeof cells)[number]) => number) => Math.round((cells.reduce((sum, cell) => sum + pick(cell), 0) / cells.length) * 2) / 2;
    return [mean(cell => cell.x), Math.min(...cells.map(cell => cell.y)), mean(cell => cell.z)];
}
/** Gizmo snapping for a blank room: structural pieces step by the structural size, lights and props by the small one. */
function blankGizmoSnap(snap: BlankRoomSnapSettings, structural: boolean): RoomSceneSnap {
    return snap.enabled
        ? {translate: structural ? snap.structure : snap.small, vertical: snap.vertical, rotate: snap.rotate, scale: 0.1}
        : {translate: 0, rotate: 0, scale: 0};
}

function RoomViewport({
    context,
    dialog,
    onDialogChange,
    placementShown
}: {
    context: EditorContext<RoomDocument>;
    dialog: RoomDialog;
    onDialogChange: (dialog: RoomDialog) => void;
    placementShown: boolean;
}) {
    const view = useRoomView(),
        session = view.session,
        document = context.document,
        design = document.build,
        naming = useModelPartNames();
    const selected = selectionOf(document, context.selection.at(-1));
    const sceneSelected = React.useMemo(
        () => selectionSceneIds(selectionFacts(document, context.selection), decorationScenePart),
        [document, context.selection]
    );
    const boundaryProfile = React.useMemo(() => roomEditorDoorProfile(document, session), [document, session]);
    const selectedPiece = selected.kind === 'piece' ? design?.parts.find(piece => piece.id === selected.id) : undefined;
    // 空白房间里零件、装饰模型、门洞和房间门都能拖；声音边界在右栏按格线改。手机宽度整页只读，视口里也不能拖改。
    const phone = context.tier === 'phone';
    const selectedDoor =
        selected.kind === 'opening' && !!(design?.exits.some(exit => exit.id === selected.id) || design?.interiorDoors?.some(door => door.id === selected.id));
    const editable = !phone && (!!selectedPiece || selectedDoor || selected.kind === 'decoration');
    // 门和灯、小件一样走细格，转动不吸附：怎么摆是作者的事。
    const snap = selectedDoor
        ? {...blankGizmoSnap(view.blankSnap, false), rotate: 0}
        : blankGizmoSnap(view.blankSnap, !selectedPiece || isStructuralPiece(selectedPiece));
    const guides = React.useMemo(() => (design ? blankGuides(design) : null), [design]);
    const onHover = React.useCallback((id: string | null) => view.hover.set(id), [view.hover]);
    // 刚加的模型：目标地面点在加的那一刻取（作者当时看到的），模型零件加载完才知道包围盒，再把它底部贴地、水平居中放到那个点，选中并对准。
    const [dropping, setDropping] = React.useState<{id: string; target: [number, number, number]; at: number} | null>(null);
    React.useEffect(() => {
        if (!dropping) return;
        const scene = view.canvas.current?.scene();
        if (!scene || !document.modelAttachments?.some(row => row.id === dropping.id)) return;
        const box = scene.decorationBounds(dropping.id);
        if (!box && view.status.failed === 0 && Date.now() - dropping.at < 20000) {
            const timer = setTimeout(() => setDropping({...dropping}), 250);
            return () => clearTimeout(timer);
        }
        setDropping(null);
        const [x, y, z] = dropping.target;
        const offset: [number, number, number] = box ? [x - (box.min[0] + box.max[0]) / 2, y - box.min[1], z - (box.min[2] + box.max[2]) / 2] : [x, y, z];
        // 包围盒是在原点（单位变换）下量的：整体平移就是新的位置。
        const placed = document.modelAttachments.find(row => row.id === dropping.id)!.transform;
        roomSteps(
            context,
            [
                {
                    command: 'room.setTransform',
                    args: {object: dropping.id, position: offset.map(Math.fround), rotation: [...placed.rotation], scale: [...placed.scale]}
                }
            ],
            'roomEditorPage.transformRejected'
        );
        context.select(dropping.id);
        requestAnimationFrame(() => requestAnimationFrame(() => view.canvas.current?.scene()?.frameDecoration(dropping.id)));
    }, [dropping, document.modelAttachments, view.status]); // eslint-disable-line react-hooks/exhaustive-deps
    const commit = (id: string, next: ResourceTransform) => {
        try {
            validateResourceTransform(next);
        } catch {
            notify(t('roomEditorPage.transformRejected'), {id: 'room-transform'});
            return false;
        }
        const decoration = decorationOfScenePart(id);
        const placed = (object: string, local: ResourceTransform) =>
            !!roomSteps(
                context,
                [{command: 'room.setTransform', args: {object, position: [...local.position], rotation: [...local.rotation], scale: [...local.scale]}}],
                'roomEditorPage.transformRejected'
            );
        if (decoration) return placed(decoration, next);
        const openingId = blankRoomOpeningOfSceneId(id),
            door =
                openingId && (design?.exits.some(row => row.id === openingId) || design?.interiorDoors?.some(row => row.id === openingId))
                    ? openingId
                    : undefined;
        // A lone door or piece (several pieces selected together, a group included, are moved by commitMany): the room workshop's move command.
        const piece = design?.parts.find(row => row.id === id);
        if (door || piece) {
            const run = runRoomCommand(context, 'room.movePart', movePartArgs(door ?? id, next, !!door), door ? {merge: 'opening:' + door} : {});
            if (run && !run.ok) {
                notify(roomCommandFailureText(run, 'roomEditorPage.transformRejected'), {id: 'room-transform'});
                return false;
            }
            return true;
        }
        return false;
    };
    // 几个零件一起选中（组算一次选中）：一个把手整体动，每件各自写回自己的变换（落定规则和单件一样），一次编辑一步撤销。
    const groupable = React.useMemo(() => new Set((design?.parts ?? []).map(piece => piece.id)), [design]);
    const commitMany = (entries: readonly {id: string; local: ResourceTransform}[] | null) => {
        if (!entries || !design) {
            notify(t('roomEditorPage.transformRejected'), {id: 'room-transform'});
            return false;
        }
        const hostFirstOrder = hostFirst(design.parts);
        return !!roomSteps(
            context,
            entries
                .filter(({id}) => design.parts.some(row => row.id === id))
                .sort((a, b) => hostFirstOrder(a.id, b.id))
                .map(({id, local}) => ({command: 'room.movePart', args: movePartArgs(id, local, false)})),
            'roomEditorPage.transformRejected'
        );
    };
    // 放置中：一件组件跟着指针走，点一下放一件；拖着卡片进来的，松手放一件就结束。
    const placing = React.useMemo<RoomPlacing | null>(() => {
        const marker = view.placingMarker;
        // 点放摆放位：落点贴在地面上，按 0.5 米吸附；区域与朝向放下时自动推出，R 在自动朝向上再转 90°。
        if (design && marker)
            return {
                label: placementName(marker),
                centre: placingCentre(design),
                ghost: position => ({min: [position[0] - 0.4, position[1], position[2] - 0.4], max: [position[0] + 0.4, position[1] + 1.8, position[2] + 0.4]}),
                step: {horizontal: 0.5, vertical: 0},
                rotate: 90,
                drag: false,
                place: (position, yaw) => {
                    const run = runRoomCommand(context, 'room.addMarker', {category: marker, position, turn: yaw});
                    if (run?.ok) context.select((run.value as {marker: string}).marker);
                    else if (run) notify(roomCommandFailureText(run, 'roomEditorPage.editFailed'), {id: 'blank-room-invalid'});
                },
                end: () => view.setPlacingMarker(null)
            };
        const target = view.placing;
        if (!design || !target) return null;
        const {entry, drag} = target,
            structural = !blankRoomDetailKinds.has(componentKind(entry)),
            snapNow = view.blankSnap;
        const step = snapNow.enabled ? {horizontal: structural ? snapNow.structure : snapNow.small, vertical: snapNow.vertical} : {horizontal: 0, vertical: 0};
        return {
            label: roomComponentName(entry, undefined, naming.name),
            centre: placingCentre(design),
            ghost: (position, yaw) => blankRoomPieceBox(blankRoomNewPiece(design, entry, position, yaw, 'placing'), entry),
            step,
            rotate: snapNow.rotate,
            drag,
            place: (position, yaw, select) => {
                const run = runRoomCommand(context, 'room.addPiece', {component: entry.id, position, yaw});
                if (run?.ok) {
                    const placed = run.value as {piece: string; pieces?: string[]; withoutModel?: number; unpublished?: number};
                    if (select) context.select(placed.pieces ?? placed.piece);
                    // A split prefab never loses a part silently: what the editor cannot draw is named.
                    if (placed.pieces)
                        notify(
                            [
                                t('roomEditorPage.prefabPlaced', {count: placed.pieces.length}),
                                ...(placed.withoutModel ? [t('roomEditorPage.prefabPlacedWithoutModel', {count: placed.withoutModel})] : []),
                                ...(placed.unpublished ? [t('roomEditorPage.prefabPlacedUnpublished', {count: placed.unpublished})] : [])
                            ].join(' '),
                            {id: 'room-prefab-placed', type: 'info', timeout: 12000}
                        );
                } else if (run) notify(roomCommandFailureText(run, 'roomEditorPage.editFailed'), {id: 'blank-room-invalid'});
            },
            end: () => view.setPlacing(null)
        };
    }, [design, view.placing, view.placingMarker, view.blankSnap, naming.name]); // eslint-disable-line react-hooks/exhaustive-deps
    // 摆放位图钉：在视口里看得见、点得中、拖得动（拖动贴着地面走，松手才写进作品）。
    const pins = React.useMemo(
        () =>
            (design?.markers ?? []).map(marker => {
                const kind = placementKind(marker.category);
                return {
                    id: marker.id,
                    label: markerLabel(design!.markers!, marker),
                    icon: kind.icon,
                    color: toneColor[kind.tone],
                    category: marker.category,
                    position: marker.position,
                    yaw: marker.yaw
                };
            }),
        [design]
    );
    const movePin = (id: string, position: [number, number, number]) => {
        const marker = design?.markers?.find(row => row.id === id);
        if (!marker) return;
        const pose = placementPose(design!, position, marker.category);
        roomSteps(context, [{command: 'room.setMarker', args: {marker: id, position: [position[0], pose?.y ?? position[1], position[2]]}}]);
    };
    const objectOf = (sceneId: string) => decorationOfScenePart(sceneId) ?? blankRoomOpeningOfSceneId(sceneId) ?? sceneId;
    /** A click on a grouped piece selects its whole outermost group, the clicked piece last (the primary selection). */
    const withGroupMates = (id: string): string[] => (design ? blankRoomPieceUnit(design, id).sort((a, b) => (a === id ? 1 : b === id ? -1 : 0)) : [id]);
    const cannotIsolate = !isolatable(selected.kind);
    const viewActions: MenuAction[] = [
        {
            id: 'isolate',
            label: t(isIsolated(view) ? 'roomEditorPage.exitIsolation' : 'roomEditorPage.isolateSelection'),
            icon: <EyeOff />,
            disabled: cannotIsolate && !isIsolated(view),
            reason: cannotIsolate && !isIsolated(view) ? t('roomEditorPage.selectAPartFirst') : undefined,
            reasonDetail: cannotIsolate && !isIsolated(view) ? t('roomEditorPage.selectAPartFirst') : undefined,
            run: () => isolate(document, selected, view)
        },
        ...showAllItem(view),
        {id: 'frame-room', label: t('roomEditorPage.frameRoom'), icon: <Scan />, run: () => view.canvas.current?.scene()?.frame(null)}
    ];
    const replace = (entry: RoomComponentEntry) => {
        const target = view.replacing;
        if (!target) return;
        const run = runRoomCommand(context, 'room.replacePart', {parts: target.ids, component: entry.id});
        if (run?.ok) view.setReplacing(null);
        else if (run) notify(roomCommandFailureText(run, 'roomEditorPage.editFailed'), {id: 'blank-room-invalid'});
    };
    return (
        <div className="flex size-full min-h-0 min-w-0 flex-col">
            <div className="flex min-h-0 min-w-0 flex-1">
                <RoomEditorCanvas
                    document={document}
                    sources={session.sources}
                    language={getLanguage()}
                    editable={editable}
                    boundaryProfile={boundaryProfile}
                    boundaryPreviews={view.boundaryPreviews}
                    selection={
                        selected.kind === 'room'
                            ? selected
                            : selected.kind === 'connector'
                              ? {kind: selected.kind, id: selected.id}
                              : {kind: 'part', id: sceneIdOf(selected)}
                    }
                    hiddenParts={view.hidden}
                    onShowAll={() => view.setHidden(new Set())}
                    lockedParts={view.locked}
                    tool={view.tool}
                    space={view.space}
                    snap={snap}
                    blank={design && guides ? {guides, snap: view.blankSnap, onSnap: view.setBlankSnap, placing: phone ? null : placing} : undefined}
                    selectedIds={sceneSelected}
                    pins={pins}
                    floorView={placementShown || selected.kind === 'marker' || !!view.placingMarker}
                    selectedPin={selected.kind === 'marker' ? selected.id : null}
                    onPinSelect={id => context.select(id)}
                    onPinMove={phone ? undefined : movePin}
                    readOnly={phone}
                    onSelect={(next, mode) => {
                        // Shift or Ctrl click on a part toggles it in the selection; on empty space it changes nothing.
                        if (mode === 'toggle') {
                            if (next.kind === 'part') context.select(objectOf(next.id), 'toggle');
                            return;
                        }
                        // A click selects the whole group; a click inside what is selected steps into the group and picks that one piece.
                        const unit = next.kind === 'part' ? withGroupMates(objectOf(next.id)) : [];
                        context.select(
                            next.kind === 'part'
                                ? unit.length > 1 && context.selection.length > 0 && context.selection.every(id => unit.includes(id))
                                    ? objectOf(next.id)
                                    : unit
                                : null
                        );
                    }}
                    onCommit={commit}
                    groupable={groupable}
                    onCommitMany={commitMany}
                    onTool={view.setTool}
                    onSpace={view.setSpace}
                    onStatus={view.setStatus}
                    onLoadIssues={view.setLoadIssues}
                    onTelemetry={view.telemetry.set}
                    onHover={onHover}
                    api={view.canvas}
                    viewMenu={canvasActions => (
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="bg-popover/90" />}>
                                <Eye />
                                {t('editorShell.groupView')}
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <MenuActionItems actions={[...viewActions, ...canvasActions]} />
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                />
            </div>
            {design && view.replacing && (
                <ComponentReplacePicker
                    open
                    design={design}
                    pieces={view.replacing.ids}
                    kinds={view.replacing.kinds}
                    value={sharedComponent(design, view.replacing.ids)?.id ?? null}
                    onOpenChange={open => {
                        if (!open) view.setReplacing(null);
                    }}
                    onChoose={replace}
                />
            )}
            {design && (
                <RoomAddDialog
                    context={context}
                    design={design}
                    open={dialog === 'add' || dialog === 'add-model' || dialog === 'add-openings'}
                    category={dialog === 'add-model' ? 'model' : dialog === 'add-openings' ? 'openings' : undefined}
                    onOpenChange={open => onDialogChange(open ? 'add' : null)}
                    onOpeningAdded={id =>
                        requestAnimationFrame(() => requestAnimationFrame(() => view.canvas.current?.scene()?.frame(blankRoomOpeningSceneId(id))))
                    }
                    onPlace={(entry, drag) => {
                        view.setPlacingMarker(null);
                        view.setPlacing({entry, drag});
                        loadRoomComponentPieces([entry]).catch(error => {
                            view.setPlacing(null);
                            notify(roomErrorText(error, 'roomEditorPage.editFailed'), {id: 'blank-room-invalid'});
                        });
                    }}
                    onModelAdded={id => setDropping({id, target: view.canvas.current?.scene()?.dropTarget() ?? [0, 0, 0], at: Date.now()})}
                />
            )}
            {design && (
                <PlacementPicker
                    open={dialog === 'add-placement'}
                    onOpenChange={open => onDialogChange(open ? 'add-placement' : null)}
                    disabledReason={blankRoomSpaces(design).areas.length ? undefined : t('roomEditorPage.placement.needFloor')}
                    onPick={category => {
                        view.setPlacing(null);
                        view.setPlacingMarker(category);
                    }}
                />
            )}
            {design && (
                <DialogShell
                    open={!!dialog?.startsWith('tool:')}
                    onOpenChange={open => {
                        if (!open) onDialogChange(null);
                    }}
                    size="sm"
                    title={dialog?.startsWith('tool:') ? t('roomEditorPage.tools.' + dialog.slice(5)) : ''}
                >
                    {dialog?.startsWith('tool:') && (
                        <BlankRoomTools context={context} tool={dialog.slice(5) as BlankRoomTool} onDone={() => onDialogChange(null)} />
                    )}
                </DialogShell>
            )}
        </div>
    );
}

// ---- 左栏：结构 ----

function TreeNodeMark({id, kind, store, children}: {id: string; kind: 'part' | 'group'; store: HoverStore; children: React.ReactNode}) {
    const mark = React.useSyncExternalStore(store.subscribe, () => store.mark(id));
    return (
        <span data-room-node={id} data-room-node-kind={kind} data-scene-hover={mark || undefined} className="contents">
            {children}
        </span>
    );
}

function StructurePage({context, onAdd}: {context: EditorContext<RoomDocument>; onAdd: (category?: 'openings' | 'stairs') => void}) {
    const view = useRoomView(),
        session = view.session,
        document = context.document,
        language = getLanguage();
    const name = roomObjectName;
    // Decoration names come from the model library's names, which load after the page: the tree is rebuilt when they arrive.
    const partNames = useModelPartNames(!!document.modelAttachments?.length).data;
    const [query, setQuery] = React.useState('');
    const [tags, setTags] = React.useState<string[]>([]);
    const selected = selectionOf(document, context.selection.at(-1));
    // The tree rows are the room's pieces and openings, each a root of its own.
    const blank = blankSceneParts(document),
        blankLabels = React.useMemo(() => new Map(blank.map(part => [part.id, part.label])), [blank]);
    const blankParts = React.useMemo<TreePart[]>(
        () =>
            blank
                .filter(part => part.kind !== 'placeholder')
                .map(part => ({id: part.id, parent: null, kind: part.kind, ...(part.component ? {componentId: part.component} : {})})),
        [blank]
    );
    const partName = (id: string) => blankLabels.get(id) ?? name(document, id);
    const componentOf = (part: TreePart) => (part.componentId ? roomComponentById.get(part.componentId) : undefined);
    const structureComponents = React.useMemo(() => {
        const rows = new Map<string, RoomComponentEntry>();
        for (const part of blankParts) {
            const row = componentOf(part);
            if (row) rows.set(row.id, row);
        }
        return [...rows.values()];
    }, [blankParts]); // eslint-disable-line react-hooks/exhaustive-deps
    const partClasses = React.useMemo(() => {
        const needle = query.trim().toLowerCase(),
            searching = !!needle || tags.length > 0;
        const matching = new Set(filterRoomComponents(roomComponentCatalog, {query, tagIds: tags}).map(row => row.id));
        const tagged = new Set(filterRoomComponents(roomComponentCatalog, {tagIds: tags}).map(row => row.id));
        const match = searching
            ? (part: TreePart) => {
                  const row = componentOf(part);
                  return (
                      (row && matching.has(row.id)) ||
                      ((!tags.length || (!!row && tagged.has(row.id))) && (!needle || partName(part.id).toLowerCase().includes(needle)))
                  );
              }
            : undefined;
        // Partition by the catalog before linking parents, so a functional child never hides in an appearance branch.
        return (['functional', 'appearance', 'unknown'] as const).map(componentClass => ({
            componentClass,
            roots: roomPartTree<TreePart>(blankParts, match, part => (componentOf(part)?.class ?? 'unknown') === componentClass)
        }));
    }, [query, tags, blankParts, language]); // eslint-disable-line react-hooks/exhaustive-deps
    const partCount = React.useMemo(() => partClasses.reduce((count, row) => count + treeNodeCount(row.roots), 0), [partClasses]);
    // The author's groups first, nested as they are (a row stands for every piece under it), then a row per kind of loose
    // piece (floor, wall, light …) and one for the openings.
    const partGroups = React.useMemo((): PartGroup[] => {
        const ids = new Set(sceneIds(document));
        const syntheticId = (prefix: string, value: string) => {
            let id = prefix + value;
            while (ids.has(id)) id += ':';
            ids.add(id);
            return id;
        };
        const design = document.build;
        if (!design) return [];
        const groupOf = new Map(design.parts.map(piece => [piece.id, piece.group]));
        const roots = partClasses.flatMap(row => row.roots),
            interior = new Set((design.interiorDoors ?? []).map(door => blankRoomOpeningSceneId(door.id))),
            searching = !!query.trim() || tags.length > 0;
        const groupNode = (group: BlankRoomGroup): PartGroup[] => {
            const children: PartTreeNode[] = [
                ...(design.groups ?? []).filter(row => row.parent === group.id).flatMap(groupNode),
                ...roots.filter(root => groupOf.get(root.part.id) === group.id)
            ];
            return children.length
                ? [
                      {
                          kind: 'group',
                          group: 'category',
                          id: syntheticId(blankGroupRowPrefix, group.id),
                          label: group.name,
                          count: blankRoomGroupPieces(design, group.id).length,
                          children
                      }
                  ]
                : [];
        };
        const loose = roots.filter(root => groupOf.get(root.part.id) === undefined);
        return [
            ...(design.groups ?? []).filter(row => row.parent === undefined).flatMap(groupNode),
            ...([...blankRoomPieceKinds, 'interior-door', 'opening'] as const).flatMap((kind): PartGroup[] => {
                const children = loose.filter(root =>
                    kind === 'interior-door' ? interior.has(root.part.id) : root.part.kind === kind && !interior.has(root.part.id)
                );
                const add = kind === 'interior-door' ? 'openings' : kind === 'stairs' ? 'stairs' : undefined;
                return children.length || (add && !searching)
                    ? [
                          {
                              kind: 'group',
                              group: 'class',
                              id: syntheticId('room-piece-kind:', kind),
                              label: kind === 'interior-door' ? t('roomEditorPage.componentName.interiorDoor') : blankRoomKindLabel(kind),
                              count: children.length,
                              children,
                              add
                          }
                      ]
                    : [];
            })
        ];
    }, [partClasses, document, query, tags]);
    // 连接口、区域和装饰模型是树里的只读分组：搜索时收起，不和零件混在一起。
    const areaTargets = React.useMemo(() => {
        const result = new Map<string, [number, number, number]>();
        for (const area of document.layout.areas) {
            const target = session.sources.areaViewTarget(document, area);
            if (target) result.set(area.id, target);
        }
        return result;
    }, [document, session]);
    const treeData = React.useMemo<PartGroup[] | PartTreeNode[]>(() => {
        if (query.trim() || tags.length) return partGroups;
        const links = (
            group: string,
            label: string,
            kind: 'connector' | 'area' | 'decoration',
            items: {id: string; label: string; secondary: string}[]
        ): PartGroup[] =>
            items.length
                ? [
                      {
                          kind: 'group',
                          group: 'links',
                          id: 'room-links:' + group,
                          label,
                          count: items.length,
                          children: items.map(
                              item =>
                                  ({
                                      kind: 'group',
                                      group: 'link',
                                      id: 'link:' + group + ':' + item.id,
                                      label: item.label,
                                      count: 0,
                                      children: [],
                                      link: {kind, id: item.id, secondary: item.secondary}
                                  }) satisfies PartGroup
                          )
                      }
                  ]
                : [];
        return [
            ...partGroups,
            ...links(
                'connectors',
                t('roomEditorPage.connectors'),
                'connector',
                document.connectors.map(portal => ({id: portal.id, label: connectorName(portal.name), secondary: connectorRole(portal.kind)}))
            ),
            ...links(
                'areas',
                t('roomEditorPage.areas'),
                'area',
                document.layout.areas.map(area => ({id: area.id, label: areaName(area.name), secondary: t('roomEditorPage.areaBoundary')}))
            ),
            ...links(
                'decorations',
                t('roomEditorPage.modelAttachment.title'),
                'decoration',
                (document.modelAttachments ?? []).map(row => ({id: row.id, label: name(document, row.id), secondary: ''}))
            )
        ];
    }, [partGroups, query, tags, document, name, partNames]);
    const treeIndex = React.useMemo(() => {
        const nodes = new Map<string, PartTreeNode>(),
            pending: PartTreeNode[] = [...treeData];
        while (pending.length) {
            const node = pending.pop()!;
            nodes.set(isPartGroup(node) ? node.id : node.part.id, node);
            pending.push(...(node.children ?? []));
        }
        return nodes;
    }, [treeData]);
    // A category row (a piece kind or an author group) is not an object: it stands for every part under it, however deep. Links are objects.
    const categoryMembers = React.useMemo(() => {
        const result = new Map<string, string[]>();
        const leaves = (nodes: readonly PartTreeNode[], out: string[]): string[] => {
            for (const node of nodes) {
                if (isPartGroup(node)) {
                    if (!node.link) leaves(node.children, out);
                } else {
                    out.push(node.part.id);
                    if (node.children) leaves(node.children, out);
                }
            }
            return out;
        };
        const walk = (nodes: readonly PartTreeNode[]) => {
            for (const node of nodes) {
                if (isPartGroup(node)) {
                    if (!node.link && node.group !== 'links') result.set(node.id, leaves(node.children, []));
                    walk(node.children);
                } else if (node.children) walk(node.children);
            }
        };
        walk(treeData);
        return result;
    }, [treeData]);
    // 树上指着哪一行：零件行只点亮它自己，组别行把整组连同子零件一起点亮并闪烁。
    const treeHover = React.useRef<string | null>(null);
    const hoverFromTree = (id: string | null) => {
        if (id === treeHover.current) return;
        treeHover.current = id;
        const node = id ? treeIndex.get(id) : undefined,
            scene = view.canvas.current?.scene();
        if (!scene) return;
        if (!node) {
            scene.hover(null);
            return;
        }
        if (!isPartGroup(node)) {
            scene.hover([node.part.id]);
            return;
        }
        const ids: string[] = [],
            pending = [...node.children];
        while (pending.length) {
            const next = pending.pop()!;
            if (!isPartGroup(next)) ids.push(next.part.id);
            if (next.children) pending.push(...next.children);
        }
        scene.hover(ids, true);
    };
    React.useEffect(
        () => () => {
            treeHover.current = null;
            view.canvas.current?.scene()?.hover(null);
        },
        [view.canvas]
    );
    const toggle = (set: ReadonlySet<string>, apply: (next: ReadonlySet<string>) => void, id: string) => {
        const next = new Set(set);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        apply(next);
    };
    const treeIcon = (node: PartTreeNode) => (
        <TreeNodeMark id={isPartGroup(node) ? node.id : node.part.id} kind={isPartGroup(node) ? 'group' : 'part'} store={view.hover}>
            {isPartGroup(node) ? (
                node.link ? (
                    node.link.kind === 'connector' ? (
                        <DoorOpen className="text-info" />
                    ) : (
                        <Box className={node.link.kind === 'decoration' ? 'text-hue-model' : 'text-info'} />
                    )
                ) : (
                    <Boxes />
                )
            ) : node.children ? (
                <Boxes />
            ) : (
                <Box />
            )}
        </TreeNodeMark>
    );
    const treeMeta = (node: RoomPartNode<TreePart>) => {
        const id = node.part.id,
            isHidden = view.hidden.has(id),
            isLocked = view.locked.has(id);
        return (
            <span
                className="room-tree-actions flex items-center gap-0.5"
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
            >
                <IconButton
                    size="icon-xs"
                    data-room-fly
                    label={t('roomEditorPage.flyToPart', {name: partName(id)})}
                    icon={<Scan />}
                    onClick={() => view.canvas.current?.scene()?.frame(id)}
                />
                <IconButton
                    size="icon-xs"
                    label={isHidden ? t('roomEditorPage.showPart') : t('roomEditorPage.hidePart')}
                    icon={isHidden ? <EyeOff /> : <Eye />}
                    aria-pressed={isHidden}
                    onClick={() => toggle(view.hidden, view.setHidden, id)}
                />
                <IconButton
                    size="icon-xs"
                    label={isLocked ? t('roomEditorPage.unlockPart') : t('roomEditorPage.lockPart')}
                    icon={isLocked ? <Lock /> : <Unlock />}
                    aria-pressed={isLocked}
                    disabled={node.part.kind === 'opening'}
                    onClick={() => toggle(view.locked, view.setLocked, id)}
                />
            </span>
        );
    };
    /** 行的菜单（「…」、右键、Shift+F10、触控长按）：树先选中这一行（已经在选中里的行保持整批选中），菜单项作用于当前整批选中。
     *  灰着的项把原因放在行尾和提示里。连接口和区域行没有菜单。 */
    const partMenu = (node: PartTreeNode): TreeMenuItem[] => {
        // Connector and area rows have no menu; kind and group rows do, and it acts on all their parts (the tree selects them first).
        if (isPartGroup(node) && (node.group === 'links' || (node.link && node.link.kind !== 'decoration'))) return [];
        const actions = selectionActions(context, view),
            pick = (...ids: string[]) => actions.filter(action => ids.includes(action.id)).map(actionToTreeItem);
        return [
            ...pick('fly', 'copy', 'export-model', 'replace', 'snap'),
            'separator',
            ...pick('group', 'ungroup', 'same-component', 'same-kind', 'invert'),
            'separator',
            ...pick('visibility', 'isolate', 'show-all', 'lock'),
            'separator',
            ...pick('mirror-x', 'mirror-z'),
            'separator',
            ...pick('delete')
        ];
    };
    // 多选：树里选中的行就是编辑器的选中（最后一个是主选中）；点中的行换算成作品里的对象，归类行不是对象。
    const [treeSync, setTreeSync] = React.useState(0);
    const treeSelected = React.useMemo(() => {
        const rows: string[] = [];
        for (const id of context.selection) {
            const kind = selectionOf(document, id).kind;
            if (kind === 'piece') rows.push(id);
            else if (kind === 'opening') rows.push(blankRoomOpeningSceneId(id));
            else if (kind === 'connector') rows.push('link:connectors:' + id);
            else if (kind === 'decoration') rows.push('link:decorations:' + id);
        }
        return rows;
    }, [context.selection, document, treeSync]); // eslint-disable-line react-hooks/exhaustive-deps
    const selectRows = (rows: string[]) => {
        const next: string[] = [];
        let area: Link | undefined;
        for (const row of rows) {
            const node = treeIndex.get(row);
            if (!node) continue;
            if (isPartGroup(node)) {
                if (node.link) {
                    if (node.link.kind === 'area') area = node.link;
                    else next.push(node.link.id);
                }
                continue;
            }
            next.push(blankRoomOpeningOfSceneId(row) ?? row);
        }
        if (rows.length && !next.length) {
            // Only an area row or a kind row was clicked: the camera goes to the area, the selection stays, and the tree follows it again.
            if (area && rows.length === 1) selectLink(area);
            setTreeSync(count => count + 1);
            return;
        }
        context.select(next);
    };
    type Link = NonNullable<PartGroup['link']>;
    /** 点连接口、装饰模型就选中它；点区域把镜头带过去。 */
    const selectLink = (link: Link) => {
        if (link.kind === 'area') {
            const target = areaTargets.get(link.id);
            if (target) view.canvas.current?.goTo(target);
            return;
        }
        context.select(link.id);
    };
    const flyLink = (link: Link) => {
        if (link.kind === 'connector') {
            const portal = document.connectors.find(row => row.id === link.id);
            if (portal) goToConnector(view, portal);
        } else if (link.kind === 'area') {
            const target = areaTargets.get(link.id);
            if (target) view.canvas.current?.goTo(target);
        } else view.canvas.current?.scene()?.frame(decorationScenePart(link.id));
    };
    const linkMeta = (node: PartGroup) => {
        const link = node.link!;
        return (
            <span className="flex items-center gap-1" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
                {link.secondary && <span className="max-w-24 truncate text-ui-sm text-fg-3">{link.secondary}</span>}
                <IconButton
                    size="icon-xs"
                    data-room-go-to={link.kind}
                    label={t('roomEditorPage.flyToPart', {name: node.label})}
                    icon={<Scan />}
                    onClick={() => flyLink(link)}
                />
            </span>
        );
    };
    const [treeRef, treeHeight] = useTreeHeight();

    // 左栏：搜索、整间房一行，下面零件树与连接口两页切换（页签，不再是手写的手风琴与分隔线）。
    return (
        <div data-slot="room-structure" className="flex h-full min-h-0 min-w-0 flex-col">
            <div data-room-structure-toolbar="" className="flex shrink-0 items-center gap-1 px-2 pt-2 pb-1">
                <SearchInput
                    value={query}
                    onValueChange={setQuery}
                    label={t('roomEditorPage.searchParts')}
                    clearLabel={t('roomEditorPage.clearSearch')}
                    shortcutKey="/"
                    className="min-w-0 flex-1"
                    count={<span data-results={partCount}>{partCount.toLocaleString(language)}</span>}
                />
                <RoomComponentFilterButton compact rows={structureComponents} tags={tags} onTagsChange={setTags} />
                <IconButton
                    size="icon-sm"
                    className="max-[760px]:min-h-11 max-[760px]:min-w-11"
                    label={t('roomEditorPage.addDialog.title')}
                    icon={<Plus />}
                    onClick={() => onAdd()}
                />
            </div>
            <RoomComponentFilterChips tags={tags} onTagsChange={setTags} className="shrink-0 px-2 pb-2" />
            <div className="shrink-0 px-1 pb-1">
                <ListRow
                    className="h-8"
                    icon={<DoorOpen />}
                    title={t('roomEditorPage.roomRoot')}
                    trailing={sceneIds(document).length.toLocaleString(language)}
                    selected={selected.kind === 'room'}
                    onClick={() => context.select(null)}
                />
            </div>
            <div
                id="room-structure-parts"
                ref={treeRef}
                data-slot="room-structure-tree"
                className="min-h-0 flex-1 px-1 pt-1"
                onPointerOver={event => {
                    const row = event.target instanceof Element ? event.target.closest('[role="treeitem"]') : null;
                    hoverFromTree(row?.querySelector('[data-room-node]')?.getAttribute('data-room-node') ?? null);
                }}
                onPointerLeave={() => hoverFromTree(null)}
            >
                {treeHeight > 0 && (
                    <Tree<PartTreeNode>
                        data={treeData}
                        height={treeHeight}
                        rowHeight={roomTreeRowHeight}
                        label={t('roomEditorPage.parts')}
                        indent={14}
                        getId={node => (isPartGroup(node) ? node.id : node.part.id)}
                        getLabel={node => (isPartGroup(node) ? node.label : partName(node.part.id))}
                        getChildren={node => (isPartGroup(node) && node.group === 'link' ? null : node.children)}
                        getIcon={treeIcon}
                        getMeta={node =>
                            isPartGroup(node) ? (
                                node.link ? (
                                    linkMeta(node)
                                ) : (
                                    <span
                                        className="flex items-center gap-1"
                                        onPointerDown={event => event.stopPropagation()}
                                        onClick={event => event.stopPropagation()}
                                    >
                                        {node.count.toLocaleString(language)}
                                        {node.add && (
                                            <IconButton
                                                size="icon-xs"
                                                data-room-add-kind={node.add}
                                                label={t('roomEditorPage.addDialog.addTo', {name: node.label})}
                                                icon={<Plus />}
                                                onClick={() => onAdd(node.add)}
                                            />
                                        )}
                                    </span>
                                )
                            ) : (
                                treeMeta(node)
                            )
                        }
                        multiple
                        selectedIds={treeSelected}
                        onSelectIds={selectRows}
                        contextMenu
                        getCategory={node => (isPartGroup(node) ? (categoryMembers.get(node.id) ?? null) : null)}
                        isDimmed={node => !isPartGroup(node) && view.hidden.has(node.part.id)}
                        openByDefault={!!query.trim() || tags.length > 0}
                        getMenu={partMenu}
                        menuLabel={node => t('roomEditorPage.objectMenu', {name: isPartGroup(node) ? node.label : partName(node.part.id)})}
                    />
                )}
            </div>
        </div>
    );
}
/** 原版连接口的名字（Gate 2、SubGate AB 1）按玩家的说法念；认不出的写法原样显示。 */
function connectorName(name: string): string {
    const gate = /^gate\s*(\d*)$/i.exec(name.trim());
    if (gate) return t('roomEditorPage.connectorGate', {number: gate[1] ?? ''}).trim();
    const passage = /^sub\s*gate\s*([a-z]+)\s*(\d*)$/i.exec(name.trim());
    if (passage) return t('roomEditorPage.connectorPassage', {areas: passage[1]!.toUpperCase(), number: passage[2] ?? ''}).trim();
    return name;
}
const connectorRole = (kind: string) =>
    kind === 'external' ? t('roomEditorPage.externalConnection') : kind === 'internal' ? t('roomEditorPage.internalPassage') : t('roomEditorPage.unconfirmed');

// ---- 右栏 ----

function inspectorPages(context: EditorContext<RoomDocument>, replace: (ids: string[]) => void): InspectorPage[] {
    const selected = selectionOf(context.document, context.selection.at(-1));
    if (selectionFacts(context.document, context.selection).ids.length > 1) return [{id: 'settings', render: () => <MultiSelectSettings context={context} />}];
    if (selected.kind === 'piece')
        return [{id: 'settings', render: () => <PieceSettings context={context} id={selected.id} onReplace={() => replace([selected.id])} />}];
    if (selected.kind === 'opening') return [{id: 'settings', render: () => <OpeningSettings context={context} id={selected.id} />}];
    if (selected.kind === 'connector') return [{id: 'settings', render: () => <ConnectorSettings context={context} id={selected.id} />}];
    if (selected.kind === 'decoration') return [{id: 'settings', render: () => <DecorationSettings context={context} id={selected.id} />}];
    if (selected.kind === 'marker') return [{id: 'settings', render: () => <MarkerSettings context={context} id={selected.id} />}];
    return [{id: 'settings', render: () => <BlankRoomSettings context={context} />}];
}

/** 多选的右栏：选了什么、整批的公共状态（显示、锁定、样式）和整批动作。单个对象的字段（位置、名字……）只在选一项时出现。 */
function MultiSelectSettings({context}: {context: EditorContext<RoomDocument>}) {
    const view = useRoomView(),
        document = context.document,
        language = getLanguage();
    const facts = selectionFacts(document, context.selection),
        count = (value: number) => value.toLocaleString(language);
    const sceneParts = selectionSceneIds(facts, decorationScenePart);
    const hidden = sceneParts.filter(id => view.hidden.has(id)).length,
        lockable = facts.pieces.map(piece => piece.id),
        locked = lockable.filter(id => view.locked.has(id)).length;
    const state = (done: number, total: number, all: string, none: string, some: string) =>
        done === 0 ? none : done === total ? all : t(some, {count: done, total});
    return (
        <PanelBody data-room-multi="">
            <PanelSection title={t('roomEditorPage.selection.title', {count: facts.ids.length})} count={facts.ids.length}>
                {selectionSummary(facts).map(row => (
                    <PropertyRow key={row.label} label={row.label}>
                        <PropertyText>{count(row.count)}</PropertyText>
                    </PropertyRow>
                ))}
            </PanelSection>
            <SelectionMove
                context={context}
                decorationKey={decorationScenePart}
                movers={{pieces: lockable.filter(id => !view.locked.has(id)), decorations: [...facts.decorations]}}
            />
            <PanelSection title={t('roomEditorPage.selection.common')}>
                {sceneParts.length > 0 && (
                    <PropertyRow label={t('roomEditorPage.selection.shown')}>
                        <PropertyText>
                            {state(
                                hidden,
                                sceneParts.length,
                                t('roomEditorPage.selection.allHidden'),
                                t('roomEditorPage.selection.allShown'),
                                'roomEditorPage.selection.someHidden'
                            )}
                        </PropertyText>
                    </PropertyRow>
                )}
                {lockable.length > 0 && (
                    <PropertyRow label={t('roomEditorPage.selection.locked')}>
                        <PropertyText>
                            {state(
                                locked,
                                lockable.length,
                                t('roomEditorPage.selection.allLocked'),
                                t('roomEditorPage.selection.noneLocked'),
                                'roomEditorPage.selection.someLocked'
                            )}
                        </PropertyText>
                    </PropertyRow>
                )}
            </PanelSection>
            <PanelSection title={t('roomEditorPage.selection.actions')}>
                <div className="flex flex-wrap gap-2">
                    {selectionActions(context, view).map(action => {
                        const button = (
                            <Button
                                variant={action.danger ? 'destructive-ghost' : 'outline'}
                                size="sm"
                                disabled={!action.verdict.ok}
                                data-room-selection-action={action.id}
                                onClick={action.run}
                            >
                                {action.icon}
                                {action.label}
                            </Button>
                        );
                        return action.verdict.ok ? (
                            <React.Fragment key={action.id}>{button}</React.Fragment>
                        ) : (
                            <SimpleTooltip key={action.id} label={action.verdict.detail}>
                                <span className="inline-flex" tabIndex={0} aria-label={action.label + '. ' + action.verdict.detail}>
                                    {button}
                                </span>
                            </SimpleTooltip>
                        );
                    })}
                </div>
            </PanelSection>
        </PanelBody>
    );
}

function ConnectorSettings({context, id}: {context: EditorContext<RoomDocument>; id: string}) {
    const view = useRoomView(),
        portal = context.document.connectors.find(entry => entry.id === id);
    if (!portal) return null;
    // Unity 左手坐标：+X 东、−X 西、+Z 南、−Z 北（与空白房的出口边同一套叫法）。
    const outward = portal.outward[0] > 0.5 ? 'east' : portal.outward[0] < -0.5 ? 'west' : portal.outward[2] > 0.5 ? 'south' : 'north';
    const preview = view.boundaryPreviews.get(id),
        kind = preview ? (preview.gated ? 'gated' : 'open') : 'cap';
    const profile = roomEditorDoorProfile(context.document, view.session);
    const sizes = doorwayOpenings(profile.doors.find(door => door.id === id)).map(size => size.replace('x', '×'));
    const boundary = resolveRoomBoundaries(context.document.id, profile, view.boundaryPreviews).find(row => row.doorwayId === id);
    const setKind = (next: string) => {
        if (next === 'cap') {
            view.setBoundaryPreview(id, null);
            return;
        }
        view.setBoundaryPreview(id, {dropFamily: preview?.dropFamily ?? 0, direction: preview?.direction ?? 'level', gated: next === 'gated'});
    };
    const setFamily = (value: string) => {
        const dropFamily = Number(value) as RoomBoundaryPreview['dropFamily'];
        view.setBoundaryPreview(id, {
            dropFamily,
            direction: dropFamily === 0 ? 'level' : preview?.direction === 'up' || preview?.direction === 'down' ? preview.direction : 'up',
            gated: kind === 'gated'
        });
    };
    return (
        <PanelBody>
            <PanelSection>
                <PropertyRow label={t('roomEditorPage.role')}>
                    <PropertyText>{connectorRole(portal.kind)}</PropertyText>
                </PropertyRow>
                <PropertyRow label={t('roomEditorPage.outwardDirection')}>
                    <PropertyText>{t('roomEditorPage.blankSide.' + outward)}</PropertyText>
                </PropertyRow>
                <PropertyRow label={t('roomEditorPage.doorSize')}>
                    <PropertyText>{sizes.length ? sizes.join(' / ') : t('roomEditorPage.unknownValue')}</PropertyText>
                </PropertyRow>
            </PanelSection>
            {portal.kind === 'external' && (
                <PanelSection title={t('mapRoomViewer.roomPreview')}>
                    <PropertyRow label={t('roomEditorPage.role')} width="wide">
                        <SelectField
                            inline
                            label={t('roomEditorPage.role')}
                            value={kind}
                            onValueChange={setKind}
                            items={[
                                {value: 'cap', label: t('mapRoomViewer.boundaryWall')},
                                {value: 'gated', label: t('mapRoomViewer.boundaryDoor')},
                                {value: 'open', label: t('mapRoomViewer.boundaryPassage')}
                            ]}
                        />
                    </PropertyRow>
                    {preview && (
                        <>
                            <PropertyRow label={t('mapInspector.roomHeight.title')} width="wide">
                                <SelectField
                                    inline
                                    label={t('mapInspector.roomHeight.title')}
                                    value={String(preview.dropFamily)}
                                    onValueChange={setFamily}
                                    items={[0, 1, 2].map(value => ({value: String(value), label: t('mapInspector.roomHeight.family' + value)}))}
                                />
                            </PropertyRow>
                            {preview.dropFamily > 0 && (
                                <PropertyRow label={t('roomEditorPage.blankStairDirection')} width="wide">
                                    <SelectField
                                        inline
                                        label={t('roomEditorPage.blankStairDirection')}
                                        value={preview.direction}
                                        onValueChange={direction => view.setBoundaryPreview(id, {...preview, direction: direction as 'up' | 'down'})}
                                        items={[
                                            {value: 'up', label: t('mapRoomViewer.boundaryUp')},
                                            {value: 'down', label: t('mapRoomViewer.boundaryDown')}
                                        ]}
                                    />
                                </PropertyRow>
                            )}
                        </>
                    )}
                    {boundary?.reason && <PanelWarning>{t('mapRoomViewer.boundaryUnavailable')}</PanelWarning>}
                </PanelSection>
            )}
        </PanelBody>
    );
}

/** 状态栏：能不能进游戏（与导出同一个判定）、载入进度与视图；读数是作者的话，不写坐标原文。 */
function RoomStatus({context}: {context: EditorContext<RoomDocument>}) {
    const view = useRoomView();
    const {snapDisabled} = React.useSyncExternalStore(view.telemetry.subscribe, view.telemetry.get);
    const parts = usePlacedModelCatalog();
    const readiness = React.useMemo(
        () => roomExportReadiness(context.document, roomDecorationUses(context.document.modelAttachments, parts)),
        [context.document, parts]
    );
    const status = view.status,
        blocker = readiness.blockers[0];
    return (
        <>
            <span data-room-readiness={readiness.ready ? 'ready' : blocker?.kind} className={readiness.ready ? undefined : 'text-warn'}>
                {readiness.ready
                    ? t('roomEditorPage.statusRecipeReady')
                    : t('roomEditorPage.statusBlocked', {
                          reason:
                              blocker?.kind === 'no-parts'
                                  ? t('roomEditorPage.blockedNoParts')
                                  : blocker?.kind === 'door'
                                    ? t('roomEditorPage.blockedDoor')
                                    : blocker?.kind === 'blank'
                                      ? blankRoomRecipeProblemMessage(blocker.problem, id => blankLabel(context.document, id))
                                      : t('roomEditorPage.blockedDecoration', {count: blocker?.kind === 'decoration' ? blocker.parts.length : 0})
                      })}
            </span>
            {status.loaded < status.parts && <span>{t('roomEditorPage.partLoadCount', {loaded: status.loaded, total: status.parts})}</span>}
            <span className="max-[760px]:hidden">
                {snapDisabled
                    ? t('roomEditorPage.snapTemporarilyOff')
                    : view.blankSnap.enabled
                      ? t('roomEditorPage.snapMetres', {value: view.blankSnap.structure})
                      : t('roomEditorPage.snapOff')}
            </span>
        </>
    );
}
