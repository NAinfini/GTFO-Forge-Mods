import * as React from 'react';
import {createPortal, flushSync} from 'react-dom';
import {
    ArrowLeft,
    ChevronDown,
    ChevronRight,
    Ellipsis,
    FileUp,
    ListChecks,
    LoaderCircle,
    Maximize2,
    Minimize2,
    Monitor,
    PanelLeftOpen,
    PanelRightOpen,
    Play,
    Redo2,
    RefreshCw,
    Undo2,
    Upload,
    X
} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../i18n/i18n.ts';
import {ReadOnlyScope} from '../ui/read-only.tsx';
import {cn} from '../lib/utils.ts';
import {chordParts} from '../lib/shortcuts.ts';
import {Button, IconButton} from '../ui/button.tsx';
import {StatusPage} from '../ui/status-page.tsx';
import {Kbd, KbdGroup} from '../ui/kbd.tsx';
import {dismiss, notify} from '../ui/toast.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, MenuActionItems} from '../ui/menu.tsx';
import {PageLoading} from '../ui/loading-state.tsx';
import {isEditableTarget} from '../ui/viewport-input/use-viewport-input.ts';
import {ShortcutTable, type ShortcutLabels} from '../ui/viewport-input/shortcut-sheet.tsx';
import {GESTURE_TOKENS, SHORTCUT_GROUPS, SHORTCUT_ROW_IDS, type ShortcutSection} from '../ui/viewport-input/shortcuts.ts';
import {IconTile} from '../visual/pieces.tsx';
import {contentLooks} from '../visual/kinds.ts';
import {hueScope, type HueTone} from '../visual/tone.ts';
import {BehaviorOverlay} from './behavior-overlay.tsx';
import {EditorDock, PROBLEMS_TAB, useDock, type DockState} from './bottom-panel.tsx';
import {commandSections, useEditorCommands, type EditorCommand} from './commands.ts';
import type {EditorContext, EditorDefinition, LayoutTier} from './definition.ts';
import {DialogShell} from './dialog-shell.tsx';
import {useDocumentLoad, useSaveState, type EditorDocumentSource, type SaveState} from './document.ts';
import {useRemovedResourcesNotice} from '../ui/removed-resources.tsx';
import {SaveIndicator, useEditorLeaveGuard} from './save-state.tsx';
import {ExportStepper, exportMenuDestinations, type ExportDestinationId} from './export-stepper.tsx';
import {runDestination} from './export-run.ts';
import {ExportReload, installNotice, reloadProblems} from './export-reload.tsx';
import type {ReloadOutcome} from '../desktop-host.ts';
import {errorMessage} from '../../forge/json.ts';
import {PackTestImportDialog} from './pack-test-import.tsx';
import {useEditorPresence} from './editor-presence.ts';
import {Slot, useHost} from './editor-slot.tsx';
import {createEditHistory} from './history.ts';
import {commitDocument} from './document-drafts.ts';
import {InspectorColumn, focusEditorField, type InspectorPageId} from './inspector.tsx';
import {LibraryPanel, ModeBar, type EditorMode, type ModePage} from './library.tsx';
import {PanelFailure} from './workshop-inspector.tsx';
import {ProblemList, problemCounts, type EditorProblem, type ProblemField} from './problems.tsx';
import {nextSelection, pruneSelection, type SelectMode} from './selection.ts';
import {EditorReactContext, InternalsContext, type EditorShellInternals, type ViewportRegistration} from './context.ts';
import {columnWidths, layoutTier, layoutTokens, mergedWidth} from './layout.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';

export {useEditor, useEditorShellInternals} from './use-editor.ts';

/** 「检查」大面板的宽度：比检查器宽，放得下区域总表与路线图；仍受视口至少 640px 的限制。 */
const CHECK_WIDTH = 560;

// 编辑器外壳（规范 §3.3）。编辑器只交一份定义，其余都在这里：
//   顶栏 44（顶边 2px 工坊色线）：← 返回 · 工坊图标方块 · 工坊 / 作品名 · 保存灯 · 撤销 重做 ｜ 工坊动作（最多两个次要按钮：
//   「已改 N」与「用在哪 N」，放进关卡在「用在哪」的浮层里）· 导出（唯一主按钮）· ⋯
//   撤销与重做跟着作品名和保存状态（它们改的就是这件作品），每一档都在，手机只读时不画。
//   左侧栏页签栏 56 · 左侧栏 · 视口（至少 640）+ 底栏 · 检查器 340 · 检查器模式栏 56：每条模式栏紧贴它切换的那一栏，
//   只有一页的那一侧不画。
//   底栏 28 只在视口那一列，兼作状态栏：左边是「问题 N」和工坊的表格页，右边是等宽读数（bottom-panel.tsx）。
//   检查器在没有可看的页时显示定义给的作品概览（`overview`）。
// 宽度按编辑区自己的宽度分档（layout.ts）：宽、中三栏；合并档左侧栏并入检查器栏（「左侧栏页名｜属性」分段切换）；
// 叠放档左侧栏和检查器放到视口下方；手机只读。没有抽屉、没有浮层。
// 换档不重挂内容：左侧栏、检查器和视口各自渲染进一个固定的 DOM 节点（portal），换档只是把节点挪进新的格子，
// 展开状态、搜索和视口里的 3D 场景都留着。
// 面板宽度、开合和当前模式是读者的习惯，不进撤销栈，只记在这台浏览器里（`forge.editor.<工坊>.*`）。

function useLanguage(): string {
    return React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
}

// ---- 读者习惯：只记在这台浏览器 ----
const prefKey = (kind: string, name: string) => `forge.editor.${kind}.${name}`;
function readPref(kind: string, name: string): string | null {
    try {
        return localStorage.getItem(prefKey(kind, name));
    } catch {
        return null;
    }
}
function writePref(kind: string, name: string, value: string): void {
    try {
        localStorage.setItem(prefKey(kind, name), value);
    } catch {
        /* 存不下就只记这一次 */
    }
}
function usePref<T>(kind: string, name: string, parse: (text: string | null) => T, format: (value: T) => string): [T, (value: T) => void] {
    const [value, setValue] = React.useState(() => parse(readPref(kind, name)));
    const set = React.useCallback(
        (next: T) => {
            setValue(next);
            writePref(kind, name, format(next));
        },
        [kind, name, format]
    );
    return [value, set];
}
const parseOpen = (text: string | null) => text !== '0';
const parseClosedStart = (text: string | null) => text === '1';
const formatOpen = (value: boolean) => (value ? '1' : '0');
const formatText = (value: string) => value;
const parseText = (text: string | null) => text ?? '';
const formatWidth = (value: number) => String(Math.round(value));
function parseWidth(fallback: number) {
    return (text: string | null) => {
        const value = Number(text);
        return text && Number.isFinite(value) && value > 0 ? value : fallback;
    };
}

const noModes: readonly never[] = [];

// ---- 全屏：编辑区铺满窗口（站点导航与页头让开），同时请浏览器进入全屏 ----
// 进入全屏的是整个页面（documentElement）而不是外壳节点，挂在 body 上的弹窗、菜单、提示和通知照常显示；外壳只换成
// fixed 铺满，DOM 不挪，视口里的 3D 场景与两侧栏的状态都留着。Chromium 锁住 Esc，Esc 照旧归编辑器（关弹窗、退一层、
// 清选中），长按 Esc 退出浏览器全屏；浏览器自己退出全屏时编辑区跟着复原。浏览器不给全屏时编辑区仍铺满窗口。
type KeyboardLock = {lock?: (keys: string[]) => Promise<void>; unlock?: () => void};
const keyboardLock = () => (navigator as Navigator & {keyboard?: KeyboardLock}).keyboard;
function leaveBrowserFullscreen() {
    keyboardLock()?.unlock?.();
    if (globalThis.document.fullscreenElement) void globalThis.document.exitFullscreen().catch(() => {} /* 已不在全屏或浏览器不让退：无需处理 */);
}
function useFullscreen(): [boolean, () => void] {
    const [on, setOn] = React.useState(false);
    const onRef = React.useRef(on);
    onRef.current = on;
    React.useEffect(() => {
        const doc = globalThis.document;
        const onChange = () => {
            if (!doc.fullscreenElement && onRef.current) {
                keyboardLock()?.unlock?.();
                setOn(false);
            }
        };
        doc.addEventListener('fullscreenchange', onChange);
        return () => {
            doc.removeEventListener('fullscreenchange', onChange);
            if (onRef.current) leaveBrowserFullscreen();
        };
    }, []);
    const toggle = React.useCallback(() => {
        const doc = globalThis.document;
        if (onRef.current) {
            onRef.current = false;
            setOn(false);
            leaveBrowserFullscreen();
            return;
        }
        onRef.current = true;
        setOn(true);
        if (!doc.fullscreenElement)
            void doc.documentElement
                .requestFullscreen?.({navigationUI: 'hide'})
                .then(() => (onRef.current ? keyboardLock()?.lock?.(['Escape']) : leaveBrowserFullscreen()))
                .catch(() => {
                    /* 浏览器不给全屏：编辑区仍铺满窗口 */
                });
    }, []);
    return [on, toggle];
}

function modalOpen(): boolean {
    return globalThis.document.querySelector('[data-slot=dialog-content],[data-slot=alert-dialog-content]') != null;
}

// ---- 保存前的输入检查（显式 Ctrl+S 时，被拒的输入框留着自己的草稿） ----
type SaveInput = {element: HTMLElement; id: string; field: string | null; index: number};
const inputSelector = 'input,textarea,select,[contenteditable=true],[role=textbox],[role=combobox]';
function saveInput(element: HTMLElement): SaveInput {
    const field = element.closest<HTMLElement>('[data-editor-field]');
    return {
        element,
        id: element.id,
        field: field?.getAttribute('data-editor-field') ?? null,
        index: field ? [...field.querySelectorAll(inputSelector)].indexOf(element) : -1
    };
}
function sameSaveInput(previous: SaveInput, element: HTMLElement): boolean {
    const next = saveInput(element);
    return (
        previous.element === element ||
        (!!previous.id && previous.id === next.id) ||
        (previous.field !== null && previous.field === next.field && previous.index >= 0 && previous.index === next.index)
    );
}
const refusedSaveInput = (element: HTMLElement) => element.matches('[data-refused]') || element.closest('[data-slot=number-field][data-refused]') !== null;
const acceptedSaveInput = (element: HTMLElement) =>
    element.matches('[data-commit-accepted]') || element.closest('[data-slot=number-field][data-commit-accepted]') !== null;

/** A failed explicit save remembers only which control refused it; that control still owns its draft.
 * Removing/replacing the control is not evidence that its input was repaired, so only validation or an
 * explicit retry clears the notice. */
function useSaveInput<D>(root: React.RefObject<HTMLElement | null>, source: EditorDocumentSource<D>) {
    const [refusal, setRefusal] = React.useState<SaveInput | null>(null);
    const current = React.useRef(refusal);
    const set = React.useCallback((next: SaveInput | null) => {
        current.current = next;
        setRefusal(next);
    }, []);
    const owned = React.useCallback(
        (element: HTMLElement) =>
            !!root.current &&
            element.closest('[data-slot=editor-shell]') === root.current &&
            !element.closest('[data-slot=dialog-content],[data-slot=alert-dialog-content]'),
        [root]
    );
    const otherRefusal = React.useCallback(
        () =>
            [...(root.current?.querySelectorAll<HTMLElement>(inputSelector) ?? [])].find(
                element => owned(element) && isEditableTarget(element) && refusedSaveInput(element)
            ),
        [owned, root]
    );
    const pending = React.useCallback((): SaveState | undefined => {
        if (!current.current) return;
        const state = source.saveState();
        if (state.status === 'error' || state.status === 'invalid')
            return {...state, message: [t('editorShell.saveState.unapplied'), state.message].filter(Boolean).join('\n')};
        return {...state, status: 'pending', message: state.status === 'pending' && state.message ? state.message : t('editorShell.saveState.unapplied')};
    }, [source]);
    const prepare = React.useCallback(() => {
        const active = globalThis.document.activeElement;
        if (!modalOpen() && active instanceof HTMLElement && owned(active) && isEditableTarget(active)) {
            const attempted = saveInput(active);
            flushSync(() => active.blur());
            const control = active.isConnected
                ? active
                : [...(root.current?.querySelectorAll<HTMLElement>(inputSelector) ?? [])].find(element => owned(element) && sameSaveInput(attempted, element));
            if (control && owned(control)) {
                if (refusedSaveInput(control)) {
                    if (!current.current) set(saveInput(control));
                } else if (current.current && sameSaveInput(current.current, control) && (current.current.element === control || acceptedSaveInput(control)))
                    set(null);
                control.focus({preventScroll: true});
            }
        }
        if (!current.current) {
            const refused = otherRefusal();
            if (refused) set(saveInput(refused));
        }
        return pending();
    }, [owned, otherRefusal, pending, root, set]);
    React.useEffect(() => {
        if (!refusal || !root.current) return;
        const observer = new MutationObserver(() => {
            const entry = current.current;
            if (!entry || !entry.element.isConnected || !owned(entry.element) || refusedSaveInput(entry.element)) return;
            const next = otherRefusal();
            set(next ? saveInput(next) : null);
        });
        observer.observe(root.current, {subtree: true, childList: true, attributes: true, attributeFilter: ['data-refused']});
        return () => observer.disconnect();
    }, [refusal, root, owned, otherRefusal, set]);
    return React.useMemo(() => ({prepare, current: pending}), [prepare, pending]);
}

/** The save state is read here, not in the shell: every edit passes through pending, saving and saved. */
function LiveSaveIndicator({
    source,
    inputs,
    ...props
}: Omit<React.ComponentProps<typeof SaveIndicator>, 'state'> & {
    source: Pick<EditorDocumentSource<unknown>, 'subscribe' | 'saveState'>;
    inputs: {current(): SaveState | undefined};
}) {
    const stored = useSaveState(source);
    return <SaveIndicator state={inputs.current() ?? stored} {...props} />;
}

export interface EditorShellProps<D> {
    definition: EditorDefinition<D>;
    className?: string;
}

/** 一个编辑器。先读作品：读的时候是外壳形状的骨架，读不出来写出原因并给「重试」。 */
export function EditorShell<D>({definition, className}: EditorShellProps<D>) {
    useLanguage();
    useEditorPresence();
    const load = useDocumentLoad(definition.document);
    useRemovedResourcesNotice(load.state === 'ready' ? load.document : null);
    if (load.state === 'ready') return <LoadedEditor definition={definition} initial={load.document} className={className} />;
    const look = contentLooks[definition.kind];
    return (
        <div
            data-slot="editor-shell"
            data-state={load.state}
            role="region"
            aria-label={definition.label}
            aria-busy={load.state === 'loading' || undefined}
            {...hueScope(look.tone as HueTone)}
            className={cn('flex h-full min-h-0 w-full min-w-0 flex-col bg-page text-ui text-fg-1', className)}
        >
            {load.state === 'loading' ? (
                <PageLoading editor label={t('loading.opening')} className="flex-1" />
            ) : (
                <>
                    <header className="flex h-topbar shrink-0 items-center gap-1 border-b border-line bg-chrome px-2 shadow-[inset_0_2px_0_var(--ui-hue-current)]">
                        <IconButton label={definition.back.label} icon={<ArrowLeft />} onClick={definition.back.run} />
                        <h1 className="m-0 truncate text-ui font-normal text-fg-2">{definition.label}</h1>
                    </header>
                    <StatusPage
                        size="area"
                        kind="failed"
                        title={t('editorShell.loadFailed')}
                        body={load.reason}
                        actions={
                            <>
                                <Button onClick={load.retry}>
                                    <RefreshCw />
                                    {t('common.action.retry')}
                                </Button>
                                <Button variant="outline" onClick={definition.back.run}>
                                    <ArrowLeft />
                                    {definition.back.label}
                                </Button>
                            </>
                        }
                    />
                </>
            )}
        </div>
    );
}

/** 把列宽拖窄拖宽的那条线；双击回到默认宽度，方向键每次 8px（Shift 32px）。 */
function ColumnHandle({
    side,
    width,
    min,
    max,
    fallback,
    onWidth,
    onPreview,
    label
}: {
    side: 'left' | 'right';
    width: number;
    min: number;
    max: number;
    fallback: number;
    onWidth: (width: number) => void;
    onPreview: (width: number) => void;
    label: string;
}) {
    // 拖动中只直接改两栏的宽度（`onPreview`），松手才落进状态和这台浏览器的偏好：外壳不跟着每个指针事件重渲染。
    const drag = React.useRef<{x: number; width: number; next?: number} | null>(null);
    const clamp = (next: number) => Math.round(Math.min(max, Math.max(min, next)));
    const set = (next: number) => onWidth(clamp(next));
    const sign = side === 'left' ? 1 : -1;
    return (
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuenow={Math.round(width)}
            aria-valuemin={min}
            aria-valuemax={max}
            tabIndex={0}
            data-slot="editor-column-handle"
            className="relative z-[2] w-px shrink-0 cursor-col-resize touch-none bg-line outline-none hover:bg-accent focus-visible:bg-accent after:absolute after:inset-y-0 after:-left-1 after:w-2"
            onDoubleClick={() => set(fallback)}
            onKeyDown={event => {
                const step = event.shiftKey ? 32 : 8;
                if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    set(width + step * sign);
                } else if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    set(width - step * sign);
                }
            }}
            onPointerDown={event => {
                drag.current = {x: event.clientX, width};
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
                const start = drag.current;
                if (!start) return;
                start.next = clamp(start.width + (event.clientX - start.x) * sign);
                onPreview(start.next);
            }}
            onLostPointerCapture={() => {
                // 松手和被打断都走到这里：拖到哪就留在哪。
                const next = drag.current?.next;
                drag.current = null;
                if (next !== undefined) onWidth(next);
            }}
        />
    );
}

function LoadedEditor<D>({definition, initial, className}: {definition: EditorDefinition<D>; initial: D; className?: string}) {
    const language = useLanguage();
    const source = definition.document,
        kind = definition.kind;
    const look = contentLooks[kind];
    const root = React.useRef<HTMLDivElement>(null);
    const tokens = React.useMemo(() => layoutTokens(), []);
    const inspectorColumn = React.useRef<HTMLDivElement>(null);

    // ---- 两侧的页：左侧栏页（问题页另放进底部栏）与检查器的模式，各自的模式栏贴着自己那一栏 ----
    const checkPanel = definition.checkPanel;
    const leftPages = React.useMemo(() => definition.library.filter(page => page.id !== checkPanel), [definition.library, checkPanel]);
    const problemPage = checkPanel ? definition.library.find(page => page.id === checkPanel) : undefined;
    const modes = definition.modes ?? noModes;
    const hasLeft = leftPages.length > 0,
        leftRail = leftPages.length > 1,
        rightRail = modes.length > 1;
    const shape = React.useMemo(() => ({leftRail, left: hasLeft, rightRail}), [leftRail, hasLeft, rightRail]);
    const [storedPage, setStoredPage] = usePref<string>(kind, 'mode', parseText, formatText);
    const [temporaryPage, setTemporaryPage] = React.useState<string | null>(null);
    const leftPage = leftPages.find(page => page.id === (temporaryPage ?? storedPage)) ?? leftPages[0];
    const [leftAttempt, retryLeft] = React.useReducer((value: number) => value + 1, 0);
    const [storedMode, setStoredMode] = usePref<string>(kind, 'inspector.mode', parseText, formatText);
    const mode = modes.find(page => page.id === storedMode) ?? modes[0];
    const currentMode = mode?.id ?? leftPage?.id ?? null;
    const onMode = definition.onMode;
    React.useEffect(() => {
        if (currentMode) onMode?.(currentMode);
    }, [currentMode, onMode]); // eslint-disable-line react-hooks/exhaustive-deps

    // ---- 宽度与分档 ----
    const [width, setWidth] = React.useState(0);
    React.useLayoutEffect(() => {
        const node = root.current;
        if (!node) return;
        const update = () => {
            const next = node.getBoundingClientRect().width;
            if (next > 0) setWidth(next);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(node);
        window.addEventListener('resize', update);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', update);
        };
    }, []);
    const measured = width > 0;
    const tier: LayoutTier = measured ? layoutTier(width, shape, tokens) : 'wide';
    const tierRef = React.useRef(tier);
    tierRef.current = tier;
    const columnsTier = tier === 'wide' || tier === 'medium';
    const leftClosedByDefault = definition.leftDefault === 'closed';
    const [pinnedLeft, pinLeft] = usePref(kind, 'left.open', leftClosedByDefault ? parseClosedStart : parseOpen, formatOpen);
    const leftOpen = pinnedLeft || temporaryPage !== null;
    const [inspectorOpen, setInspectorOpen] = usePref(kind, 'inspector.open', parseOpen, formatOpen);
    const [leftWidth, setLeftWidth] = usePref(
        kind,
        'left.width',
        React.useMemo(() => parseWidth(tokens.left), [tokens]),
        formatWidth
    );
    const [inspectorWidth, setInspectorWidth] = usePref(
        kind,
        'inspector.width',
        React.useMemo(() => parseWidth(tokens.inspector), [tokens]),
        formatWidth
    );
    /** 合并档与窄叠放里检查器栏现在显示哪一页。 */
    const [mergedView, setMergedView] = React.useState<'mode' | 'inspector'>('inspector');

    // ---- 作品与历史 ----
    const [document, setDocument] = React.useState<D>(initial);
    const documentRef = React.useRef(initial);
    const [history] = React.useState(() => createEditHistory<D, unknown>());
    const historyStatus = React.useSyncExternalStore(history.subscribe, history.status, history.status);
    const viewport = React.useRef<ViewportRegistration | null>(null);
    const [viewportShortcuts, setViewportShortcuts] = React.useState<ShortcutSection[]>([]);

    // ---- 选中（不进撤销栈；作品里已经没有的对象自动去掉） ----
    const [rawSelection, setRawSelection] = React.useState<readonly string[]>([]);
    const selection = React.useMemo(() => pruneSelection(rawSelection, id => definition.describe(document, id) != null), [rawSelection, document, definition]);
    const selectionRef = React.useRef(selection);
    selectionRef.current = selection;
    const setSelection = React.useCallback((next: readonly string[]) => {
        selectionRef.current = next;
        setRawSelection(next);
    }, []);

    const [page, setPage] = React.useState<InspectorPageId | null>(null);
    const [exportOpen, setExportOpen] = React.useState(false);
    // A page command opens the dialog on one destination (site_publish): it starts there, and the author confirms in it.
    const [exportFirst, setExportFirst] = React.useState<ExportDestinationId | undefined>();
    const [installing, setInstalling] = React.useState(false);
    const [installAnswer, setInstallAnswer] = React.useState<ReloadOutcome | null>(null);
    const [testImportOpen, setTestImportOpen] = React.useState(false);
    const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
    const [overlay, setOverlay] = React.useState<string | null>(null);
    const [fullscreen, toggleFullscreen] = useFullscreen();
    const overlayOpener = React.useRef<HTMLElement | null>(null);

    const saveInputs = useSaveInput(root, source);
    const backupTarget = definition.export.destinations.backup;
    const backup = React.useMemo(
        () => (backupTarget && !backupTarget.unavailable ? () => backupTarget.run(documentRef.current, null).then(() => undefined) : undefined),
        [backupTarget]
    );
    useEditorLeaveGuard(source, backup, saveInputs);
    const problems = React.useMemo(() => definition.check(document), [definition, document]);
    const inspectorRef = React.useRef<HTMLElement>(null);
    const libraryRef = React.useRef<HTMLDivElement>(null);
    const definitionRef = React.useRef(definition);
    definitionRef.current = definition;
    const contextRef = React.useRef<EditorContext<D> | null>(null);
    const [locateRequest, setLocateRequest] = React.useState<{field: string; area: 'library' | 'inspector' | 'dock'; serial: number} | null>(null);

    const commit = React.useCallback(
        (next: D) => {
            documentRef.current = next;
            setDocument(next);
            source.write(next);
        },
        [source]
    );
    const latest = React.useCallback(() => documentRef.current, []);
    /** 助手占住作品时的编组；null 是没有占住。 */
    const heldGroup = React.useRef<string | null>(null);
    const holdEdits = React.useCallback((group: string | null) => {
        heldGroup.current = group;
    }, []);
    const refuseWhileHeld = React.useCallback((group?: string) => {
        if (heldGroup.current === null || group === heldGroup.current) return false;
        notify(t('assistant.held'), {type: 'info', id: 'assistant-held'});
        return true;
    }, []);
    const edit = React.useCallback(
        (change: (value: D) => D, options?: {merge?: string; group?: string}) => {
            if (refuseWhileHeld(options?.group)) return false;
            const before = documentRef.current,
                next = change(before);
            let after: D;
            try {
                after = commitDocument(before, next);
            } catch (error) {
                notify((error as Error).message, {id: 'edit-refused'});
                return false;
            }
            if (Object.is(before, after)) return true;
            history.record({
                before,
                after,
                selection: selectionRef.current,
                view: viewport.current?.view?.capture(),
                merge: options?.merge,
                group: options?.group
            });
            commit(after);
            return true;
        },
        [history, commit, refuseWhileHeld]
    );
    const editRef = React.useRef(edit);
    editRef.current = edit;
    const restore = React.useCallback(
        (step: {document: D; selection: readonly string[]; view: unknown} | undefined) => {
            if (!step) return;
            commit(step.document);
            setSelection(step.selection);
            if (step.view !== undefined) viewport.current?.view?.restore(step.view);
        },
        [commit, setSelection]
    );
    const undo = React.useCallback(() => {
        if (!refuseWhileHeld()) restore(history.undo());
    }, [history, restore, refuseWhileHeld]);
    const redo = React.useCallback(() => {
        if (!refuseWhileHeld()) restore(history.redo());
    }, [history, restore, refuseWhileHeld]);
    const save = React.useCallback(() => {
        if (!saveInputs.prepare()) void settled(source.save()); // 失败已写入保存状态，由保存指示器呈现
    }, [source, saveInputs]);
    const select = React.useCallback(
        (ids: string | readonly string[] | null, selectMode: SelectMode = 'replace') => {
            const list = ids == null ? [] : typeof ids === 'string' ? [ids] : ids;
            setSelection(nextSelection(selectionRef.current, list, selectMode));
        },
        [setSelection]
    );

    // ---- 底部栏（工坊页由本轮上下文给出，见下方 useDock） ----
    const dockRef = React.useRef<DockState | null>(null);
    // 顶栏「检查」：有检查页的工坊在右栏打开大面板（暂代检查器），没有的打开底部栏「问题」页。
    const [checkOpen, setCheckOpen] = React.useState(false);

    const dismissTemporaryPage = React.useCallback(() => {
        setTemporaryPage(null);
        setLocateRequest(request => (request?.area === 'library' ? null : request));
    }, []);
    const setLeftOpen = React.useCallback(
        (open: boolean) => {
            dismissTemporaryPage();
            pinLeft(open);
        },
        [dismissTemporaryPage, pinLeft]
    );
    const revealInspector = React.useCallback(() => {
        setInspectorOpen(true);
        if (tierRef.current === 'merge' || tierRef.current === 'stack') setMergedView('inspector');
    }, [setInspectorOpen]);
    const openCheck = React.useCallback(() => {
        if (!checkPanel) {
            dockRef.current?.show(PROBLEMS_TAB);
            return;
        }
        setCheckOpen(true);
        revealInspector();
    }, [checkPanel, revealInspector]);
    /** 把某一页带到眼前：检查器的模式展开检查器，左侧栏的页展开左侧栏。 */
    const bringLibrary = React.useCallback(
        (id: string, temporary = false) => {
            if (id === checkPanel) {
                openCheck();
                return;
            }
            if (modes.some(page => page.id === id)) {
                setStoredMode(id);
                revealInspector();
                return;
            }
            if (temporary && leftClosedByDefault) setTemporaryPage(id);
            else {
                setStoredPage(id);
                setLeftOpen(true);
            }
            if (tierRef.current === 'merge' || tierRef.current === 'stack') setMergedView('mode');
        },
        [checkPanel, openCheck, modes, setStoredMode, revealInspector, setStoredPage, setLeftOpen, leftClosedByDefault]
    );
    const showLibrary = React.useCallback((id: string) => bringLibrary(id, true), [bringLibrary]);
    const locate = React.useCallback(
        (field: ProblemField) => {
            setOverlay(null);
            setCheckOpen(false);
            setSelection(field.object ? [field.object] : []);
            const context = contextRef.current,
                target = context ? (definitionRef.current.fieldPanel?.(field.field, context) ?? null) : null;
            if (target && target === checkPanel) {
                dockRef.current?.show(PROBLEMS_TAB);
                setLocateRequest(current => ({field: field.field, area: 'dock', serial: (current?.serial ?? 0) + 1}));
                return;
            }
            if (target) showLibrary(target);
            else {
                // 检查器内容随模式变的工坊：字段所在的模式先切过去，再在检查器里找它。
                const fieldMode = context ? (definitionRef.current.fieldMode?.(field.field, context) ?? null) : null;
                if (fieldMode) setStoredMode(fieldMode);
                setPage(field.page);
                revealInspector();
            }
            setLocateRequest(current => ({field: field.field, area: target ? 'library' : 'inspector', serial: (current?.serial ?? 0) + 1}));
        },
        [showLibrary, revealInspector, checkPanel, openCheck, setSelection, setStoredMode]
    );
    // 字段要等那一栏换好页才在树上，所以逐帧找，最多等半秒左右。
    React.useEffect(() => {
        if (!locateRequest) return;
        let tries = 0,
            frame = 0;
        const container = () =>
            locateRequest.area === 'library'
                ? libraryRef.current
                : locateRequest.area === 'dock'
                  ? (root.current?.querySelector<HTMLElement>('[data-slot=editor-dock]') ?? null)
                  : inspectorRef.current;
        // 没有左侧栏的模式把表单放在中央区：检查器里找不到时再到中央区找。
        const viewport = () => (locateRequest.area === 'inspector' ? (root.current?.querySelector<HTMLElement>('[data-slot=editor-viewport]') ?? null) : null);
        const attempt = () => {
            if (focusEditorField(container(), locateRequest.field) || focusEditorField(viewport(), locateRequest.field) || ++tries > 30) return;
            frame = requestAnimationFrame(attempt);
        };
        frame = requestAnimationFrame(attempt);
        return () => cancelAnimationFrame(frame);
    }, [locateRequest]);
    const openBehavior = React.useCallback(
        (target: string) => {
            if (!definition.behaviorHost) return;
            overlayOpener.current = globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
            setOverlay(target);
        },
        [definition]
    );
    const closeBehavior = React.useCallback(() => {
        setOverlay(null);
        const opener = overlayOpener.current;
        overlayOpener.current = null;
        requestAnimationFrame(() => {
            if (opener?.isConnected) opener.focus();
        });
    }, []);
    // 「装进游戏」（只在本地工坊）：装进上次用的游戏档案，不开窗口，结果写在通知里。还没选过档案、或有必须修改的问题时，
    // 打开导出窗口的那一项：在那里选档案、点问题去改。
    const installWaiting = React.useRef(false);
    const installNow = React.useCallback(async () => {
        const id = 'install-game',
            reload = definitionRef.current.export.destinations.reload;
        if (!reload?.ready || installWaiting.current) return;
        const unapplied = saveInputs.prepare();
        if (unapplied) return void notify(unapplied.message!, {id, title: t('editorShell.installFailed')});
        const openDialog = () => {
            setExportFirst('reload');
            setExportOpen(true);
        };
        installWaiting.current = true;
        setInstalling(true);
        try {
            if (!(await reload.ready())) return openDialog();
            const {export: definition, check} = definitionRef.current;
            const outcome = await runDestination(
                definition,
                'reload',
                documentRef.current,
                check,
                new AbortController().signal,
                change => void editRef.current(change),
                undefined,
                ({steps, step}) =>
                    notify([reload.effect?.(documentRef.current), steps[step]].filter(Boolean).join('\n'), {
                        type: 'info',
                        id,
                        title: t('editorShell.installing'),
                        timeout: 60000
                    })
            );
            if (!outcome.ok) {
                dismiss(id);
                if (outcome.code === 'BLOCKED') openDialog();
                else if (outcome.code === 'WAITING') notify(outcome.message, {type: 'info', id});
                else notify(outcome.message, {id, title: t('editorShell.installFailed')});
                return;
            }
            const {type, title, message, detail} = installNotice(outcome.receipt);
            const answer = outcome.receipt.reload;
            notify(message, {
                type,
                id,
                title,
                action: detail && answer ? {label: t('editorShell.exportSeeProblems'), onClick: () => setInstallAnswer(answer)} : undefined
            });
        } catch (error) {
            notify(errorMessage(error), {id, title: t('editorShell.installFailed')});
        } finally {
            installWaiting.current = false;
            setInstalling(false);
        }
    }, [saveInputs]);
    const reveal = React.useCallback(
        (area: 'viewport' | 'inspector' | 'check') => {
            if (area === 'check') openCheck();
            else if (area === 'inspector') {
                dismissTemporaryPage();
                setCheckOpen(false);
                revealInspector();
            }
        },
        [openCheck, revealInspector, dismissTemporaryPage]
    );
    const context = React.useMemo<EditorContext<D>>(
        () => ({
            kind,
            document,
            latest,
            edit,
            seal: history.seal,
            selection,
            select,
            showPage: setPage,
            locate,
            openBehavior,
            closeBehavior,
            problems,
            tier,
            showLibrary,
            reveal,
            mode: currentMode
        }),
        [kind, document, latest, edit, history, selection, select, locate, openBehavior, closeBehavior, problems, tier, showLibrary, reveal, currentMode]
    );
    contextRef.current = context;
    const panel = definition.bottomPanel?.(context) ?? null;
    const dock = useDock(kind, panel);
    dockRef.current = dock;
    const dockFolded = React.useRef(false);
    React.useEffect(() => {
        if (definition.placing && dockRef.current?.open) {
            dockFolded.current = true;
            dockRef.current.setOpen(false);
        } else if (!definition.placing && dockFolded.current) {
            dockFolded.current = false;
            dockRef.current?.setOpen(true);
        }
    }, [definition.placing]);

    // The viewport reads these through a ref: save follows the pending save input, so listing it would give every viewport a new context after each edit.
    const actions = React.useRef({undo, redo, save, source});
    actions.current = {undo, redo, save, source};
    const internals = React.useMemo<EditorShellInternals>(
        () => ({
            undo: () => actions.current.undo(),
            redo: () => actions.current.redo(),
            save: () => actions.current.save(),
            persist: async () => {
                const current = actions.current.source;
                // 存不上的原因记在保存状态里，这里只看结果。
                await settled(current.save());
                return current.saveState();
            },
            holdEdits,
            viewportLayoutReady: measured,
            exports: {
                has: destination => !!definitionRef.current.export.destinations[destination],
                open: destination => {
                    setExportFirst(destination);
                    setExportOpen(true);
                },
                run: (destination, signal, identity) =>
                    runDestination(
                        definitionRef.current.export,
                        destination,
                        documentRef.current,
                        definitionRef.current.check,
                        signal,
                        change => void editRef.current(change),
                        identity
                    )
            },
            openShortcuts: () => setShortcutsOpen(true),
            captureView: () => viewport.current?.view?.capture(),
            restoreView: view => viewport.current?.view?.restore(view),
            registerViewport: entry => {
                viewport.current = entry;
                setViewportShortcuts(entry.shortcuts);
                return () => {
                    if (viewport.current === entry) {
                        viewport.current = null;
                        setViewportShortcuts([]);
                    }
                };
            }
        }),
        [holdEdits, measured]
    );

    const toggleLeft = React.useCallback(() => {
        if (tierRef.current === 'merge' || tierRef.current === 'stack') {
            setMergedView(view => (view === 'mode' ? 'inspector' : 'mode'));
            return;
        }
        setLeftOpen(!leftOpen);
    }, [leftOpen, setLeftOpen]);
    const toggleInspector = React.useCallback(() => {
        if (tierRef.current === 'merge' || tierRef.current === 'stack') {
            setMergedView(view => (view === 'inspector' && hasLeft ? 'mode' : 'inspector'));
            return;
        }
        setInspectorOpen(!inspectorOpen);
    }, [hasLeft, inspectorOpen, setInspectorOpen]);

    // ---- 命令表：外壳的几条加编辑器自己的，一份给按键与「?」表 ----
    const commands = React.useMemo<readonly EditorCommand[]>(() => {
        const editGroup = t('editorShell.groupEdit'),
            work = t('editorShell.groupWork'),
            view = t('editorShell.groupView');
        const own: EditorCommand[] = [
            {
                id: `editor.${kind}.undo`,
                label: t('common.action.undo'),
                group: editGroup,
                shortcuts: ['Ctrl+Z'],
                disabledReason: historyStatus.canUndo ? undefined : t('editorShell.nothingToUndo'),
                run: undo
            },
            {
                id: `editor.${kind}.redo`,
                label: t('common.action.redo'),
                group: editGroup,
                shortcuts: ['Ctrl+Shift+Z', 'Ctrl+Y'],
                disabledReason: historyStatus.canRedo ? undefined : t('editorShell.nothingToRedo'),
                run: redo
            },
            {id: `editor.${kind}.save`, label: t('common.action.save'), group: work, shortcuts: ['Ctrl+S'], inFields: true, run: save}
        ];
        if (definition.canvasTool) return own;
        if (temporaryPage)
            own.push({
                id: `editor.${kind}.dismissPanel`,
                label: t('editorShell.toggleLeft'),
                group: view,
                shortcuts: ['Escape'],
                run: () => {
                    dismissTemporaryPage();
                    setMergedView('inspector');
                }
            });
        own.push(
            {id: `editor.${kind}.check`, label: t('common.check'), group: work, run: openCheck},
            ...(definition.export.destinations.reload
                ? [
                      {
                          id: `editor.${kind}.install`,
                          label: t('editorShell.destination.reload'),
                          group: work,
                          shortcuts: ['F5'],
                          inFields: true,
                          run: () => void installNow()
                      }
                  ]
                : []),
            {id: `editor.${kind}.export`, label: t('common.action.export'), group: work, run: () => setExportOpen(true)},
            ...(hasLeft ? [{id: `editor.${kind}.left`, label: t('editorShell.toggleLeft'), group: view, shortcuts: ['['], run: toggleLeft}] : []),
            {id: `editor.${kind}.inspector`, label: t('editorShell.toggleInspector'), group: view, shortcuts: [']'], run: toggleInspector},
            {
                id: `editor.${kind}.dock`,
                label: t('editorShell.toggleDock'),
                group: view,
                shortcuts: ['`'],
                run: () => dockRef.current?.setOpen(!dockRef.current.open)
            },
            {id: `editor.${kind}.fullscreen`, label: t('editorShell.fullscreen'), group: view, shortcuts: ['\\'], run: toggleFullscreen},
            {id: `editor.${kind}.shortcuts`, label: t('editorShell.shortcuts'), group: view, shortcuts: ['?'], run: () => setShortcutsOpen(true)},
            // F2：把光标放进右栏抬头的名字里（有名字框的对象都一样）。
            {
                id: `editor.${kind}.rename`,
                label: t('editorShell.viewportRow.rename'),
                group: editGroup,
                shortcuts: ['F2'],
                run: () => {
                    const name = root.current?.querySelector<HTMLInputElement>('[data-slot="editor-inspector-header"] input:not(:disabled)');
                    name?.focus();
                    name?.select();
                }
            }
        );
        // Alt+数字：按顺序切到各页（检查器的模式，左侧栏的页，最后是检查页）；所有工坊同一个规则，工坊自己不再登记。
        const pages = [...(modes.length > 1 ? modes : []), ...leftPages, ...(problemPage ? [problemPage] : [])].slice(0, 9);
        pages.forEach((page, index) =>
            own.push({
                id: `editor.${kind}.page.${page.id}`,
                label: t('editorShell.showPage', {page: page.label}),
                group: view,
                shortcuts: [`Alt+${index + 1}`],
                run: () => bringLibrary(page.id)
            })
        );
        return [...own, ...(definition.commands?.(context) ?? [])];
        // language 让命令文字随语言换。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        kind,
        historyStatus,
        undo,
        redo,
        save,
        openCheck,
        installNow,
        hasLeft,
        toggleLeft,
        toggleInspector,
        toggleFullscreen,
        bringLibrary,
        definition,
        context,
        language,
        temporaryPage,
        dismissTemporaryPage
    ]);
    const tool = definition.canvasTool;
    useEditorCommands(commands);

    // ---- Esc：没有弹出层时清选中 ----
    const escape = React.useRef({selection, overlay, tool});
    escape.current = {selection, overlay, tool};
    React.useEffect(() => {
        const listOpen = () => globalThis.document.querySelector('.ui-dropdown-popup[data-open]') != null;
        function clearSelection(event: KeyboardEvent) {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || modalOpen() || listOpen() || escape.current.overlay != null) return;
            if (escape.current.tool) {
                event.preventDefault();
                escape.current.tool.cancel();
                return;
            }
            if (isEditableTarget(event.target) || !escape.current.selection.length) return;
            setSelection([]);
            event.preventDefault();
        }
        window.addEventListener('keydown', clearSelection);
        return () => window.removeEventListener('keydown', clearSelection);
    }, [setSelection]);

    // ---- 各块内容 ----
    const primary = selection.at(-1);
    const header = definition.header ? definition.header(context) : primary == null ? null : definition.describe(document, primary);
    const pages = definition.inspector(context);
    const checkPending = problems.some(row => row.readState === 'loading');
    const counts = problemCounts(checkPending ? [] : problems),
        problemTotal = counts.blocker + counts.warning;
    const problemTone = counts.blocker ? 'danger' : counts.warning ? 'warn' : 'ok';
    const locateProblem = (problem: EditorProblem) => {
        if (problem.field) locate(problem.field);
    };
    const railPages = (pages: readonly EditorMode<EditorContext<D>>[]): ModePage[] =>
        pages.map(({id, label, icon, badge, railLabel}) => ({id, label, icon, railLabel, badge: badge?.(context) ?? null}));
    const librarySearch = definition.librarySearch?.(context);
    const packTest = definition.export.packTest;
    const exportExtras = definition.exportMenu?.(context) ?? [];
    const exportVariant = definition.export.destinations.reload ? 'outline' : 'default';
    const phone = tier === 'phone';
    React.useLayoutEffect(() => {
        if (phone) tool?.cancel();
    }, [phone, tool]);
    const compact = tier === 'stack' || phone;
    const mergedColumnTier = tier === 'merge' || (tier === 'stack' && (leftClosedByDefault || width < 600));
    // 「检查」大面板放不下时临时收起左侧栏（偏好里的开合不变，面板关掉就回来）。
    const checkShown = checkOpen && !!problemPage;
    const railWidth = (shape.leftRail ? tokens.rail : 0) + (shape.rightRail ? tokens.rail : 0);
    const checkNeedsRoom = checkShown && columnsTier && width < railWidth + leftWidth + CHECK_WIDTH + tokens.viewportMin;
    const leftShown = hasLeft && !phone && !!leftPage?.render && (columnsTier ? leftOpen && !checkNeedsRoom : true);
    const inspectorShown = columnsTier ? inspectorOpen : true;
    const columnsFor = (left: number, inspector: number) =>
        columnWidths(
            width,
            {...shape, leftOpen: leftShown, inspectorOpen: inspectorShown},
            {left, inspector: checkShown ? Math.max(inspector, CHECK_WIDTH) : inspector},
            checkShown ? {...tokens, inspectorMax: Math.max(tokens.inspectorMax, CHECK_WIDTH)} : tokens
        );
    const columns = columnsFor(leftWidth, inspectorWidth);
    /** 拖列宽的过程：两栏按同一套算法得出的宽度直接写到它们的格子上，松手后状态里是同一个数。 */
    const previewColumns = (left: number, inspector: number) => {
        const next = columnsFor(left, inspector);
        if (leftShown) leftHost.parentElement!.style.width = next.left + 'px';
        if (inspectorColumn.current) inspectorColumn.current.style.width = next.inspector + 'px';
    };
    const selectedName = header?.name ?? undefined;

    // 三块常驻内容各自一个固定节点。
    const leftHost = useHost('left'),
        inspectorHost = useHost('inspector'),
        viewportHost = useHost('viewport');
    const leftContent = leftPage?.render ? (
        <div ref={libraryRef} data-slot="editor-library-content" className="flex min-h-0 flex-1 flex-col">
            <LibraryPanel
                label={leftPage.label}
                showLabel={!mergedColumnTier}
                search={librarySearch}
                scrollKey={leftPage.id}
                actions={leftPage.actions?.(context)}
                onClose={columnsTier ? () => setLeftOpen(false) : undefined}
            >
                {/* A remembered page that fails falls back to the first page with a notice, so reopening the editor cannot crash on it again. */}
                <PanelFailure
                    key={leftPage.id + ':' + leftAttempt}
                    retry={retryLeft}
                    onFailure={
                        leftPage.id === leftPages[0]?.id
                            ? undefined
                            : () => {
                                  notify(t('editorShell.panelFailedBack', {name: leftPage.label, first: leftPages[0]!.label}), {id: 'editor-panel-failed'});
                                  if (temporaryPage) setTemporaryPage(leftPages[0]!.id);
                                  else setStoredPage(leftPages[0]!.id);
                              }
                    }
                >
                    {leftPage.render(context)}
                </PanelFailure>
            </LibraryPanel>
        </div>
    ) : null;
    const inspectorContent =
        checkOpen && problemPage ? (
            <section data-slot="check-column" aria-label={problemPage.label} className="flex h-full min-h-0 flex-col bg-panel">
                <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line pr-1 pl-3">
                    <h2 className="m-0 min-w-0 flex-1 truncate text-ui font-medium text-fg-1">{problemPage.label}</h2>
                    <IconButton size="icon-sm" label={t('common.action.close')} icon={<X />} data-slot="check-close" onClick={() => setCheckOpen(false)} />
                </div>
                <div className="min-h-0 flex-1 overflow-auto overscroll-contain">{problemPage.render?.(context)}</div>
            </section>
        ) : (
            <InspectorColumn
                ref={inspectorRef}
                header={header}
                more={Math.max(0, selection.length - 1)}
                pages={pages}
                page={page}
                onPage={setPage}
                subject={primary ?? null}
                overview={definition.overview?.(context)}
                onCollapse={columnsTier ? () => setInspectorOpen(false) : undefined}
            />
        );
    const problemContent = () =>
        definition.problemsPage ? (
            <div className="p-2">{definition.problemsPage(context)}</div>
        ) : definition.checkTools ? (
            <div data-slot="editor-check-tools" className="flex flex-wrap gap-1.5 p-2">
                {definition.checkTools(context)}
            </div>
        ) : (
            <ProblemList problems={problems} onLocate={locateProblem} className="p-2" />
        );
    // 底部栏右端读数：工坊自己的，没有就只在选了东西时写几个。
    const readouts = phone ? null : definition.status ? (
        definition.status(context)
    ) : selection.length > 0 ? (
        <span>{t('editorShell.selectedCount', {count: selection.length})}</span>
    ) : null;
    const viewportContent = (
        <EditorDock
            kind={kind}
            dock={dock}
            suspended={!!tool}
            panel={panel}
            readouts={readouts}
            problems={{count: problemTotal, tone: problemTone, pending: checkPending, render: problemContent}}
        >
            <div data-slot="editor-viewport" className="relative isolate size-full min-h-0 min-w-0 overflow-hidden bg-stage">
                {definition.viewport(context)}
            </div>
        </EditorDock>
    );

    const historyButtons = (
        <div className="flex items-center" role="group" aria-label={t('editorShell.history')}>
            <IconButton
                size="icon-sm"
                label={t('common.action.undo')}
                icon={<Undo2 />}
                disabled={!historyStatus.canUndo}
                onClick={undo}
                shortcut={<Chord chord="Ctrl+Z" />}
            />
            <IconButton
                size="icon-sm"
                label={t('common.action.redo')}
                icon={<Redo2 />}
                disabled={!historyStatus.canRedo}
                onClick={redo}
                shortcut={<Chord chord="Ctrl+Shift+Z" />}
            />
        </div>
    );
    const saveIndicator = (
        <LiveSaveIndicator
            source={source}
            inputs={saveInputs}
            compact={compact}
            onRetry={() => void settled(source.retry())}
            onBackup={backup}
            onDiscardSetAside={source.discardSetAside}
        />
    );
    const moreItems = !!packTest || exportExtras.length > 0;
    const name = definition.name(document) || t('editorShell.untitled');

    // 合并档与窄叠放：栏顶的分段切换「左侧栏页名｜属性」；左侧栏页底下一行「已选：X › 属性」。
    // 没有左栏内容的页（地图工坊的「房间与区域」就是画布上的结构图）和宽屏一样不占这一栏：不出页签，只显示属性。
    const mergedLeft = hasLeft && !!leftPage?.render;
    const mergedColumn = (
        <div data-slot="editor-merged-column" className="flex h-full min-h-0 w-full min-w-0 flex-col bg-panel">
            {mergedLeft && (
                <div role="tablist" aria-label={t('editorShell.panels')} className="flex h-9 shrink-0 items-stretch gap-1 border-b border-line bg-chrome p-1">
                    {(['mode', 'inspector'] as const).map(view => (
                        <button
                            key={view}
                            type="button"
                            role="tab"
                            aria-selected={mergedView === view}
                            data-merged-view={view}
                            onClick={() => setMergedView(view)}
                            className="flex-1 truncate rounded-control px-2 text-ui-sm text-fg-3 outline-none hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-focus aria-selected:bg-raised aria-selected:font-medium aria-selected:text-fg-1 aria-selected:shadow-[inset_0_-2px_0_var(--ui-accent)]"
                        >
                            {view === 'mode' ? leftPage?.label : t('editorShell.inspector')}
                        </button>
                    ))}
                </div>
            )}
            <div className={cn('flex min-h-0 flex-1 flex-col', (!mergedLeft || mergedView !== 'mode') && 'hidden')}>
                <Slot host={leftHost} className="flex-1" />
            </div>
            <div className={cn('flex min-h-0 flex-1 flex-col', mergedLeft && mergedView !== 'inspector' && 'hidden')}>
                <Slot host={inspectorHost} className="flex-1" />
            </div>
            {mergedLeft && mergedView === 'mode' && selectedName && (
                <button
                    type="button"
                    data-slot="editor-merged-selected"
                    onClick={() => setMergedView('inspector')}
                    className="flex h-statusbar shrink-0 items-center gap-1.5 border-t border-line bg-chrome px-3 text-left text-ui-sm text-fg-2 hover:text-fg-1"
                >
                    <span className="min-w-0 flex-1 truncate">{t('editorShell.selectedLine', {name: selectedName})}</span>
                    <span className="flex shrink-0 items-center text-accent-ink">
                        {t('editorShell.inspector')}
                        <ChevronRight className="size-3.5" />
                    </span>
                </button>
            )}
        </div>
    );

    // 两条模式栏各贴自己那一栏：左侧栏的页签栏在最左，检查器的模式栏在最右。
    // 左边：点亮的是现在看得到的那一页，再点它收起左侧栏。右边：模式一直作用在检查器与中央区，当前模式一直亮着，再点它收起检查器。
    const leftBar = (active: string | null, onSelect: (id: string) => void) =>
        leftRail ? <ModeBar side="left" pages={railPages(leftPages)} active={active} onSelect={onSelect} /> : null;
    const rightBar = (onSelect: (id: string) => void) =>
        rightRail ? <ModeBar side="right" pages={railPages(modes)} active={mode?.id ?? null} onSelect={onSelect} /> : null;
    const body = (() => {
        if (!measured) return <div className="min-h-0 flex-1" />;
        if (tool && !phone) return tool.render(<Slot host={viewportHost} className="flex-1" />, saveIndicator);
        // 手机只读：视口在上、只读的检查器在下；检查器的模式只是换着看，模式栏照常在最右。
        if (phone)
            return (
                <div className="flex min-h-0 flex-1">
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                        <Slot host={viewportHost} className="basis-[55%]" />
                        <fieldset disabled data-slot="editor-read-only" className="m-0 flex min-h-0 basis-[45%] flex-col border-0 border-t border-line p-0">
                            <Slot host={inspectorHost} className="flex-1" />
                        </fieldset>
                    </div>
                    {rightBar(bringLibrary)}
                </div>
            );
        if (tier === 'stack')
            return (
                <div className="flex min-h-0 flex-1">
                    {leftBar(mergedColumnTier && mergedView !== 'mode' ? null : (leftPage?.id ?? null), bringLibrary)}
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                        <Slot host={viewportHost} className="basis-[55%]" />
                        <div className="flex min-h-0 basis-[45%] border-t border-line">
                            {mergedColumnTier ? (
                                mergedColumn
                            ) : (
                                <>
                                    {hasLeft && <Slot host={leftHost} className="w-1/2 border-r border-line" />}
                                    <Slot host={inspectorHost} className="flex-1" />
                                </>
                            )}
                        </div>
                    </div>
                    {rightBar(bringLibrary)}
                </div>
            );
        if (tier === 'merge')
            return (
                <div className="flex min-h-0 flex-1">
                    {leftBar(mergedView === 'mode' ? (leftPage?.id ?? null) : null, id => {
                        if (mergedView === 'mode' && id === leftPage?.id) setMergedView('inspector');
                        else bringLibrary(id);
                    })}
                    <Slot host={viewportHost} className="flex-1" />
                    <div className="flex shrink-0 flex-col border-l border-line" style={{width: mergedWidth(width, shape, tokens)}}>
                        {mergedColumn}
                    </div>
                    {rightBar(bringLibrary)}
                </div>
            );
        return (
            <div className="flex min-h-0 flex-1">
                {leftBar(leftShown || (leftPage && !leftPage.render) ? (leftPage?.id ?? null) : null, id => {
                    if (leftShown && id === leftPage?.id) setLeftOpen(false);
                    else bringLibrary(id);
                })}
                {hasLeft && !leftRail && !leftShown && (
                    <div data-slot="editor-left-collapsed" className="flex w-strip shrink-0 flex-col items-center border-r border-line bg-chrome py-1.5">
                        <IconButton
                            size="icon-sm"
                            label={t('editorShell.expandLeft')}
                            shortcut={<kbd className="ml-1.5 font-mono text-fg-3">[</kbd>}
                            icon={<PanelLeftOpen />}
                            tooltipSide="right"
                            onClick={() => setLeftOpen(true)}
                        />
                    </div>
                )}
                {leftShown && (
                    <>
                        <Slot host={leftHost} className="shrink-0" style={{width: columns.left}} />
                        <ColumnHandle
                            side="left"
                            width={columns.left}
                            min={tokens.leftMin}
                            max={tokens.leftMax}
                            fallback={tokens.left}
                            onWidth={setLeftWidth}
                            onPreview={value => previewColumns(value, inspectorWidth)}
                            label={t('editorShell.resizeLeft')}
                        />
                    </>
                )}
                <Slot host={viewportHost} className="flex-1" />
                {inspectorShown ? (
                    <>
                        <ColumnHandle
                            side="right"
                            width={columns.inspector}
                            min={tokens.inspectorMin}
                            max={tokens.inspectorMax}
                            fallback={tokens.inspector}
                            onWidth={setInspectorWidth}
                            onPreview={value => previewColumns(leftWidth, value)}
                            label={t('editorShell.resizeInspector')}
                        />
                        <div ref={inspectorColumn} className="flex min-h-0 shrink-0 flex-col" style={{width: columns.inspector}}>
                            <Slot host={inspectorHost} className="flex-1" />
                        </div>
                    </>
                ) : (
                    !rightRail && (
                        <div
                            data-slot="editor-inspector-collapsed"
                            className="flex w-strip shrink-0 flex-col items-center border-l border-line bg-chrome py-1.5"
                        >
                            <IconButton
                                size="icon-sm"
                                label={t('editorShell.expandInspector')}
                                shortcut={<kbd className="ml-1.5 font-mono text-fg-3">]</kbd>}
                                icon={<PanelRightOpen />}
                                tooltipSide="left"
                                onClick={() => setInspectorOpen(true)}
                            />
                        </div>
                    )
                )}
                {rightBar(id => {
                    if (inspectorShown && id === mode?.id) setInspectorOpen(false);
                    else bringLibrary(id);
                })}
            </div>
        );
    })();

    // 外壳根用 overflow-clip：栏里的元素被 scrollIntoView 时不会把整个外壳滚上去。
    return (
        <EditorReactContext.Provider value={context as EditorContext<unknown>}>
            <InternalsContext.Provider value={internals}>
                <div
                    ref={root}
                    data-slot="editor-shell"
                    data-kind={kind}
                    data-tier={tier}
                    data-fullscreen={fullscreen || undefined}
                    role="region"
                    aria-label={definition.label}
                    {...hueScope(look.tone as HueTone)}
                    className={cn(
                        'relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-clip bg-page text-ui text-fg-1',
                        className,
                        fullscreen && 'fixed inset-0 z-(--ui-z-workspace) h-dvh w-dvw'
                    )}
                >
                    <header
                        data-slot="editor-topbar"
                        className={cn(
                            'flex h-topbar shrink-0 items-center border-b border-line bg-chrome shadow-[inset_0_2px_0_var(--ui-hue-current)]',
                            tool && 'hidden',
                            compact ? 'gap-0.5 px-1' : 'gap-1.5 px-2'
                        )}
                    >
                        <IconButton label={definition.back.label} icon={<ArrowLeft />} onClick={definition.back.run} />
                        {!compact && <IconTile icon={look.icon} tone={look.tone} size="sm" />}
                        <nav aria-label={t('editorShell.breadcrumb')} className={cn('flex shrink items-center gap-1.5 px-1', compact ? 'min-w-16' : 'min-w-0')}>
                            <h1 data-slot="editor-title" className={compact ? 'sr-only' : 'm-0 shrink-0 text-ui font-normal text-fg-3'}>
                                {definition.label}
                            </h1>
                            {!compact && (
                                <span aria-hidden="true" className="text-fg-4">
                                    /
                                </span>
                            )}
                            {definition.breadcrumb ? (
                                definition.breadcrumb(context)
                            ) : (
                                <span aria-current="page" className="min-w-0 truncate font-medium text-fg-1">
                                    {name}
                                </span>
                            )}
                        </nav>
                        {!tool && saveIndicator}
                        {!phone && historyButtons}
                        <span className="min-w-2 flex-1" />
                        {/* 手机只读：工坊动作（用在哪、放进关卡、已改）都是改作品的入口，不画。 */}
                        {definition.toolbar && !phone && (
                            <div data-slot="editor-toolbar" className="flex min-w-0 shrink items-center gap-1 overflow-x-auto [scrollbar-width:none]">
                                {definition.toolbar(context)}
                            </div>
                        )}
                        {checkPanel && (
                            <Button
                                size="sm"
                                variant={checkOpen ? 'secondary' : 'ghost'}
                                data-slot="editor-check-button"
                                aria-pressed={checkOpen}
                                aria-label={compact ? t('common.check') : undefined}
                                onClick={() => (checkOpen ? setCheckOpen(false) : openCheck())}
                            >
                                <ListChecks />
                                {!compact && t('common.check')}
                            </Button>
                        )}
                        {definition.export.destinations.reload && !phone && (
                            <Button
                                size="sm"
                                data-slot="editor-install"
                                title={[t('editorShell.destination.reload') + ' (F5)', definition.export.destinations.reload.effect?.(document)]
                                    .filter(Boolean)
                                    .join('\n')}
                                aria-label={compact ? t('editorShell.destination.reload') : undefined}
                                disabled={installing || definition.export.destinations.reload.loading !== undefined}
                                disabledReason={installing ? undefined : definition.export.destinations.reload.loading}
                                onClick={() => void installNow()}
                            >
                                {installing ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : <Play />}
                                {!compact && t(installing ? 'editorShell.installing' : 'editorShell.destination.reload')}
                            </Button>
                        )}
                        {/* 手机只读：导出与「⋯」里的导出、试装都不画。导出是一个分裂按钮：主体打开导出，
                            右边的下拉直接打开同一个导出确认并选好那一项（下载安装包、发布到社区、下载备份）。有「装进游戏」时它是次按钮。 */}
                        {!phone && (
                            <span data-slot="editor-export-group" className="inline-flex">
                                <Button
                                    size="sm"
                                    variant={exportVariant}
                                    data-slot="editor-export"
                                    className="rounded-r-none"
                                    onClick={() => setExportOpen(true)}
                                    aria-label={compact ? t('common.action.export') : undefined}
                                >
                                    <Upload />
                                    {!compact && t('common.action.export')}
                                </Button>
                                <DropdownMenu>
                                    <DropdownMenuTrigger
                                        render={
                                            <IconButton
                                                size="icon-sm"
                                                variant={exportVariant}
                                                className={cn('rounded-l-none', exportVariant === 'default' ? 'border-l-primary-ink/30' : '-ml-px')}
                                                label={t('editorShell.exportMenu')}
                                                data-slot="editor-export-menu"
                                                icon={<ChevronDown />}
                                            />
                                        }
                                    />
                                    <DropdownMenuContent align="end" className="min-w-44">
                                        {exportMenuDestinations
                                            .filter(id => definition.export.destinations[id])
                                            .map(id => (
                                                <DropdownMenuItem
                                                    key={id}
                                                    data-export-menu={id}
                                                    onClick={() => {
                                                        setExportFirst(id);
                                                        setExportOpen(true);
                                                    }}
                                                >
                                                    {t(id === 'reload' ? 'editorShell.installElsewhere' : 'editorShell.destination.' + id)}
                                                </DropdownMenuItem>
                                            ))}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </span>
                        )}
                        {moreItems && !phone && (
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    render={<IconButton size="icon-sm" label={t('editorShell.moreActions')} data-slot="editor-more" icon={<Ellipsis />} />}
                                />
                                <DropdownMenuContent align="end" className="min-w-48">
                                    {packTest && (
                                        <DropdownMenuItem data-action="work-import-pack-test" onClick={() => setTestImportOpen(true)}>
                                            <FileUp />
                                            {t('editorShell.testImport')}
                                        </DropdownMenuItem>
                                    )}
                                    {exportExtras.length > 0 && (
                                        <>
                                            {packTest && <DropdownMenuSeparator />}
                                            <MenuActionItems actions={exportExtras} />
                                        </>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        <IconButton
                            size="icon-sm"
                            label={t('editorShell.fullscreen')}
                            data-slot="editor-fullscreen"
                            aria-pressed={fullscreen}
                            icon={fullscreen ? <Minimize2 /> : <Maximize2 />}
                            shortcut={<Chord chord="\" />}
                            onClick={toggleFullscreen}
                        />
                    </header>
                    {phone && (
                        <p
                            data-slot="editor-read-only-note"
                            role="note"
                            className="m-0 flex h-statusbar shrink-0 items-center gap-1.5 border-b border-line bg-info-soft px-3 text-ui-sm text-fg-1"
                        >
                            <Monitor aria-hidden="true" className="size-3.5 shrink-0 text-info-ink" />
                            <span className="min-w-0 truncate">{t('editorShell.phoneReadOnly')}</span>
                        </p>
                    )}
                    {body}
                    {leftContent && createPortal(leftContent, leftHost)}
                    {createPortal(<ReadOnlyScope reason={phone ? t('editorShell.phoneReadOnly') : null}>{inspectorContent}</ReadOnlyScope>, inspectorHost)}
                    {createPortal(viewportContent, viewportHost)}
                    {overlay != null && definition.behaviorHost && (
                        <BehaviorOverlay
                            hostName={definition.behaviorHost.hostName(document, overlay)}
                            saveState={saveIndicator}
                            history={historyButtons}
                            onBack={closeBehavior}
                        >
                            {definition.behaviorHost.render(overlay, context)}
                        </BehaviorOverlay>
                    )}
                    <ExportStepper
                        open={exportOpen}
                        onOpenChange={open => {
                            setExportOpen(open);
                            if (!open) setExportFirst(undefined);
                        }}
                        first={exportFirst}
                        definition={definition.export}
                        document={document}
                        workKind={definition.kind}
                        check={definition.check}
                        onLocate={locateProblem}
                        onEdit={edit}
                    />
                    {installAnswer && (
                        <DialogShell
                            open
                            onOpenChange={() => setInstallAnswer(null)}
                            title={t('editorShell.destination.reload')}
                            size="md"
                            primary={{label: t('editorShell.exportFinish'), onClick: () => setInstallAnswer(null)}}
                            hideCancel
                        >
                            <ExportReload
                                reload={installAnswer}
                                problems={reloadProblems(installAnswer, definition.export.reloadLocator?.(document))}
                                onLocate={problem => {
                                    setInstallAnswer(null);
                                    locateProblem(problem);
                                }}
                            />
                        </DialogShell>
                    )}
                    {packTest && <PackTestImportDialog open={testImportOpen} onOpenChange={setTestImportOpen} />}
                    <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} commands={commands} viewport={viewportShortcuts} />
                    {definition.assistant?.(context)}
                </div>
            </InternalsContext.Provider>
        </EditorReactContext.Provider>
    );
}

function Chord({chord}: {chord: string}) {
    return (
        <KbdGroup>
            {chordParts(chord).map(part => (
                <Kbd key={part}>{part}</Kbd>
            ))}
        </KbdGroup>
    );
}

function viewportLabels(): ShortcutLabels {
    return {
        groups: Object.fromEntries(SHORTCUT_GROUPS.map(group => [group, t('editorShell.viewportGroup.' + group)])) as ShortcutLabels['groups'],
        rows: Object.fromEntries(SHORTCUT_ROW_IDS.map(id => [id, t('editorShell.viewportRow.' + id)])),
        tokens: Object.fromEntries(GESTURE_TOKENS.map(token => [token, t('editorShell.gesture.' + token)])) as ShortcutLabels['tokens'],
        or: t('editorShell.or')
    };
}

/** 「?」快捷键表：命令表里有按键的命令，加上视口的操作（有视口登记时）。 */
const ShortcutsDialog = React.memo(
    function ShortcutsDialog({
        open,
        onOpenChange,
        commands,
        viewport
    }: {
        open: boolean;
        onOpenChange: (open: boolean) => void;
        commands: readonly EditorCommand[];
        viewport: ShortcutSection[];
    }) {
        const sections = commandSections(commands);
        return (
            <DialogShell open={open} onOpenChange={onOpenChange} title={t('editorShell.shortcuts')} size="lg">
                <div className="grid gap-5">
                    <div className="grid gap-5 sm:grid-cols-2">
                        {sections.map(section => (
                            <section key={section.group} data-shortcut-group={section.group} className="min-w-0">
                                <h3 className="mb-1.5 text-ui-sm font-medium text-fg-2">{section.group}</h3>
                                <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
                                    {section.commands.map(command => (
                                        <div
                                            key={command.id}
                                            data-shortcut={command.id}
                                            className="col-span-2 grid grid-cols-subgrid items-center border-b border-line py-1.5 last:border-b-0"
                                        >
                                            <dt className="truncate text-ui text-fg-2">{command.label}</dt>
                                            <dd className="m-0 flex flex-wrap items-center justify-end gap-1.5">
                                                {command.shortcuts!.map((chord, index) => (
                                                    <React.Fragment key={chord}>
                                                        {index > 0 && <span className="text-ui-sm text-fg-4">{t('editorShell.or')}</span>}
                                                        <Chord chord={chord} />
                                                    </React.Fragment>
                                                ))}
                                            </dd>
                                        </div>
                                    ))}
                                </dl>
                            </section>
                        ))}
                    </div>
                    {viewport.length > 0 && <ShortcutTable sections={viewport} labels={viewportLabels()} />}
                </div>
            </DialogShell>
        );
    },
    (before, after) => !before.open && !after.open && before.onOpenChange === after.onOpenChange
);
