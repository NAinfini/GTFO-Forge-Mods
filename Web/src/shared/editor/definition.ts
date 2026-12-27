import type * as React from 'react';
import type {DocumentKind} from '../storage/document-store.ts';
import type {MenuAction} from '../ui/menu.tsx';
import type {BehaviorHost} from './behavior-overlay.tsx';
import type {EditorBottomPanel} from './bottom-panel.tsx';
import type {EditorCommand} from './commands.ts';
import type {EditorDocumentSource} from './document.ts';
import type {ExportDefinition} from './export-stepper.tsx';
import type {InspectorPage, InspectorPageId, SelectedObject} from './inspector.tsx';
import type {EditorMode, LibraryPage} from './library.tsx';
import type {EditorProblem, ProblemField} from './problems.tsx';
import type {SelectMode} from './selection.ts';

// 编辑器定义（FORGE-FRAMEWORK §4.5 W1）：五个编辑器各声明一份，外壳、撤销、选中、问题、弹窗与导出确认都按
// 它生成。定义里只有这十样：种类、读写、检查、选中、左栏、右栏各页、画布或视口、命令、行为宿主、导出步骤
// （加上顶栏要的返回与状态栏的摘要）。定义要保持引用不变（useMemo），读写的 source 尤其如此——换了
// source 外壳就重新读一遍作品。

/** 作品种类。它同时是本机库名（document-store 的种类、房间库、组合模型库）与回收区里的分区键，名字沿用现有库，不改。 */
export type WorkKind = Exclude<DocumentKind, 'enemy-preset'> | 'room' | 'model';

/** 编辑区宽度的几档（layout.ts）：宽、中三栏都在（中档先压检查器再压左侧栏）；合并档左侧栏并入检查器栏；
 *  叠放档左侧栏与检查器放到视口下方，仍可编辑；手机（屏宽 < 600）只读。没有浮层和侧滑面板。 */
export type LayoutTier = 'wide' | 'medium' | 'merge' | 'stack' | 'phone';

interface EditOptions {
    /** 同一合并键、时间窗内的连续编辑并成一笔撤销（拖滑块、连按方向键）。 */
    merge?: string;
    /** 同一编组的编辑不论隔多久都是一笔撤销（助手的一轮）；助手运行期间只有带着当前编组的编辑能进来。 */
    group?: string;
}

/** 编辑器里一切内容拿到的上下文：作品、改作品、选中、定位。也可以在组件里用 `useEditor()` 取。 */
export interface EditorContext<D> {
    kind: WorkKind;
    document: D;
    /** 此刻最新的作品，只读：包含页面还没来得及重画的编辑（`document` 是上一次渲染时的样子）。一轮助手连续改作品时，下一步据此读到上一步的结果。 */
    latest: () => D;
    /** 改作品：给出新样子（不可变更新）。每次调用是一笔撤销，除非合并键把它并进上一笔。
     *  false：没有写进去（助手占着作品，或新样子含有存不下的值，已弹出提示），作品保持原样。 */
    edit: (change: (document: D) => D, options?: EditOptions) => boolean;
    /** 下一笔编辑不再并进上一笔：字段失焦、拖动松手时调用。 */
    seal: () => void;
    /** 当前选中（最后一个是主选中）；不在作品里的 id 已经去掉。 */
    selection: readonly string[];
    select: (ids: string | readonly string[] | null, mode?: SelectMode) => void;
    /** 切到右栏某一页，例如敌人点部位时切到对应分组所在的页。 */
    showPage: (page: InspectorPageId) => void;
    /** 定位到字段：选中对象、切页（右栏，或定义的 `fieldPanel` 指到的左栏页）、滚到字段并聚焦（问题列表点击走的就是它）。 */
    locate: (field: ProblemField) => void;
    /** 打开挂在 target 上的行为覆盖层（编辑器定义了 behaviorHost 时可用）。 */
    openBehavior: (target: string) => void;
    /** 关掉行为覆盖层回到宿主作品；外壳总会给出，编辑器自己拼的只读上下文可以不写。 */
    closeBehavior?: () => void;
    problems: readonly EditorProblem[];
    tier: LayoutTier;
    /** 切到某一页并把它带到眼前：左侧栏的页展开左侧栏（合并档切到这一页）；检查器的模式展开检查器（合并档切到「属性」）。 */
    showLibrary: (id: string) => void;
    /** 把一块带到眼前：`inspector` 展开检查器（合并档切到「属性」），`check` 打开底部栏「问题」页，`viewport` 什么都不收。
     *  三者都不收左侧栏：选中、添加、定位时左侧栏保持原样（展开状态、滚动位置、搜索都不变）。 */
    reveal: (area: 'viewport' | 'inspector' | 'check') => void;
    /** 现在的模式：有检查器模式时是它的 id，否则是左侧栏当前页的 id；都没有时是 null。检查器内容随模式变的工坊按它给页。
     *  外壳总会给出；编辑器自己拼的只读上下文可以不写。 */
    mode?: string | null;
}

/** A temporary task borrows the mounted canvas. The document and the saved panel layout stay with the editor. */
export interface EditorCanvasTool {
    render: (canvas: React.ReactNode, status: React.ReactNode) => React.ReactNode;
    cancel: () => void;
}

export interface EditorDefinition<D> {
    kind: WorkKind;
    /** 编辑器名，读者的话（面包屑第一段、整块区域的名字），例如「装备工坊」。 */
    label: string;
    /** 顶栏最左边的返回：回到作品库或上一层。 */
    back: {label: string; run: () => void};
    /** 作品名：面包屑最后一段。 */
    name: (document: D) => string;
    /** 读写。 */
    document: EditorDocumentSource<D>;
    /** 检查：这件作品现在的全部问题。外壳在作品变化后重算，顶栏「检查」、状态栏与导出确认共用。 */
    check: (document: D) => readonly EditorProblem[];
    /** 选中：把一个 id 说成右栏抬头；作品里已经没有这个对象时返回 null。 */
    describe: (document: D, id: string) => SelectedObject | null;
    /** 右栏的面板头：按当前选中给出（没有选中时是整件作品），可带图标、抬头改名与「⋯」对象菜单。
     *  不给时有选中才有面板头，内容就是 `describe` 的种类与名字。 */
    header?: (context: EditorContext<D>) => SelectedObject | null;
    /** 左侧栏各页：页签栏在最左、紧贴左侧栏，只切左侧栏这一页。只有一页时不画页签栏；给空表时没有左侧栏。 */
    library: readonly LibraryPage<EditorContext<D>>[];
    /** 检查器的模式：模式栏在最右、紧贴检查器，只切检查器（和中央区）显示什么，不动左侧栏。只有一种时不画；不给就没有。 */
    modes?: readonly EditorMode<EditorContext<D>>[];
    /** 左侧栏第一次打开时开着还是收起（不给是开着）；手动开合以后记住偏好。默认收起时，任务和问题定位临时借用左栏。 */
    leftDefault?: 'open' | 'closed';
    /** 当前模式（`EditorContext.mode`）变了就告诉编辑器（栏收起时也算停在这个模式），视口可以跟着模式换显示。 */
    onMode?: (id: string) => void;
    /** 右栏各页：按当前选中给出，没有选中时是整件作品的页；给空表时右栏显示 `overview`。 */
    inspector: (context: EditorContext<D>) => readonly InspectorPage[];
    /** 右栏没有页可看（什么都没选）时的作品概览：名字、几项事实、下一步能做什么。不给时写「没有选中东西」。 */
    overview?: (context: EditorContext<D>) => React.ReactNode;
    /** 中央的画布或视口。里面要接视口输入时用 `useEditorViewport`。 */
    viewport: (context: EditorContext<D>) => React.ReactNode;
    canvasTool?: EditorCanvasTool | null;
    /** 这个编辑器自己的命令；外壳已经有撤销、重做、保存、检查、导出、快捷键表与面板开合。 */
    commands?: (context: EditorContext<D>) => readonly EditorCommand[];
    /** 行为宿主：对象的「触发」页打开覆盖层时用。 */
    behaviorHost?: BehaviorHost<D, EditorContext<D>>;
    /** 导出步骤。 */
    export: ExportDefinition<D>;
    /** 顶栏「⋯」里追加的项（例如「下载 3D 模型」），排在外壳自己的「导入测试结果」之后；危险项排到最后。
     *  「导出」本身只有一个按钮，不带下拉。 */
    exportMenu?: (context: EditorContext<D>) => readonly MenuAction[];
    /** 底部栏里工坊自己的表格页（波次表、刷怪表……），排在外壳的「问题」页后面。 */
    bottomPanel?: (context: EditorContext<D>) => EditorBottomPanel | null;
    /** 底栏右端的等宽读数（选中数、吸附步长……）；保存状态在顶栏，问题在底栏左端。 */
    status?: (context: EditorContext<D>) => React.ReactNode;
    /** 这件作品交给全站聊天的助手（画出来什么也不显示，只在编辑器开着时把 `useAssistantLink` 挂上）。 */
    assistant?: (context: EditorContext<D>) => React.ReactNode;
    /** 面包屑最后一段；不给就是作品名。放得下下拉（地图在这里换关、新建、打开别的作品）。 */
    breadcrumb?: (context: EditorContext<D>) => React.ReactNode;
    /** 顶栏导出前的工坊动作，最多两个次要按钮（「已改 N」「用在哪 N」；地图是维度切换）。这里的 `UseInLevelButton`
     *  自动放进同一处 `WhereUsed` 的浮层底部，不单独占一个按钮。手机只读时不画。 */
    toolbar?: (context: EditorContext<D>) => React.ReactNode;
    /** 底部栏「问题」页的完整内容；不给时是默认问题列表。 */
    checkTools?: (context: EditorContext<D>) => React.ReactNode;
    /** 底部栏「问题」页自己的列表（地图带敌人版本更新等）；不给时用 `checkTools` 或默认问题列表。 */
    problemsPage?: (context: EditorContext<D>) => React.ReactNode;
    /** 一笔撤销记多少字节；不给就按整件作品的 JSON 长度。作品很大、每笔只改一小块时（地图的一关）给出只算
     *  改动那一块的量法，撤销深度才不被没改的部分挤掉。 */
    historyMeasure?: (document: D) => number;
    /** 这一页（左侧栏页 id）是顶栏「检查」打开的右侧大面板：它不进模式栏，打开时暂代检查器，关闭回到原选中。 */
    checkPanel?: string;
    /** 左栏面板区最上方的一条全局搜索（跨各页找，命中后切到那一页）；不给就没有。 */
    librarySearch?: (context: EditorContext<D>) => React.ReactNode;
    /** 字段在左栏哪一页（左栏页 id）；不在左栏（在右栏）时返回 null。给了它，`locate` 对左栏字段会切到那一页、
     *  把左栏带到眼前、滚到字段并聚焦；问题、改动列表与搜索的跳转都走这一条。 */
    fieldPanel?: (field: string, context: EditorContext<D>) => string | null;
    /** 字段在检查器里、但只在某个模式下出现时，定位前切到的模式（检查器模式 id）；不给或返回 null 就不切。 */
    fieldMode?: (field: string, context: EditorContext<D>) => string | null;
}
