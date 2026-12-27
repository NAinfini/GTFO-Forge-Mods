// 导出向导里的「去改」：每条阻断项说清是哪个对象、什么问题，并给一个按钮直接跳到那里。
// 关卡里的问题跳到那一关的那个字段（不在当前打开的那一关时先打开它），装备问题跳到 Rundown 的装备页，
// 主菜单位置跳到 Rundown 概览里那张卡。导出窗口里不显示作者诊断详情和内部坐标。
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {useExportClose} from '../../../shared/editor/export-stepper.tsx';
import {useEditor} from '../../../shared/editor/shell.tsx';
import type {EditorProblem, ProblemField} from '../../../shared/editor/problems.tsx';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {rundownPackageInfo} from '../../../forge/map/rundown-package.ts';
import type {MapState} from '../state/map-state.ts';
import {FreeMenuSlotButton} from '../library/menu-slot-grid.tsx';
import {isMapEquipmentField} from '../review/map-equipment-problems.ts';
import {rundownProblemField, openRundownProblem} from '../review/map-problem-navigation.ts';

/** Rundown 概览里导出阻断项要跳去的卡：主菜单位置。 */
type RundownOverviewTarget = 'rundown-menu-slot';

/** 打开 Rundown 概览，等那张卡出现后滚到眼前并聚焦它的第一个输入。最多等半秒多一点，和外壳找字段的做法一致。 */
function openRundownOverviewCard(state: MapState, target: RundownOverviewTarget): void {
    state.openRundownPage('general');
    let tries = 0;
    const attempt = () => {
        const card = document.getElementById(target);
        if (card) {
            card.scrollIntoView({block: 'center', behavior: 'smooth'});
            (card.matches('input,button,textarea') ? card : card.querySelector<HTMLElement>('input,button'))?.focus({preventScroll: true});
            return;
        }
        if (++tries < 40) requestAnimationFrame(attempt);
    };
    requestAnimationFrame(attempt);
}

/** 关卡问题的去处：先看是哪一关的问题，不在当前打开的那一关就先打开那一关；装备问题去装备页。 */
function locateExportProblem(state: MapState, editor: {locate: (field: ProblemField) => void}, problem: {id: string; field: ProblemField}): void {
    const rundown = state.doc.rundown;
    if (!rundown) return;
    const {field} = problem;
    if (isMapEquipmentField(field.field)) {
        state.openRundownPage('equipment');
        return;
    }
    const levelId = rundown.expeditions.find(level => problem.id.startsWith(level.id + ':'))?.id;
    if (levelId && state.doc.expeditionId !== levelId) {
        openRundownProblem(state, rundown, rundownProblemField(levelId, field).field);
        return;
    }
    state.adoptShellSelection(field.object);
    editor.locate(field);
}

interface ExportDocument {
    state: MapState;
    documentKey: string;
    revision: number;
}
const current = ({state, documentKey, revision}: ExportDocument) =>
    !state.closed && !state.signal.aborted && state.doc.documentId === documentKey && state.doc.revision === revision;

/** 一条阻断项后面的「去改」。点它先关掉导出窗口，再跳到问题所在的字段。 */
function GoFixButton({document, problem, field, label}: {document: ExportDocument; problem: EditorProblem; field: ProblemField; label: string}) {
    const close = useExportClose(),
        editor = useEditor<MapRundown>();
    return (
        <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            data-export-fix={problem.id}
            onClick={() => {
                if (!current(document)) return;
                close();
                locateExportProblem(document.state, editor, {id: problem.id, field});
            }}
        >
            {label}
        </Button>
    );
}

/** 去 Rundown 概览选主菜单位置。 */
function GoOverviewButton({state, target, label}: {state: MapState; target: RundownOverviewTarget; label: string}) {
    const close = useExportClose();
    return (
        <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            data-export-package-edit={target}
            onClick={() => {
                if (state.closed || state.signal.aborted) return;
                close();
                openRundownOverviewCard(state, target);
            }}
        >
            {label}
        </Button>
    );
}

/**
 * 导出窗口里的问题列表：去掉作者诊断详情（内部坐标和原始数据），多关卡时在位置前写上关卡名，
 * 带字段的问题统一换成「去改」按钮（按关卡走，不靠当前打开的是哪一页）。
 */
export function presentExportProblems(problems: readonly EditorProblem[], rundown: MapRundown, document: ExportDocument): EditorProblem[] {
    return problems.map(({diagnostics: _diagnostics, ...problem}) => {
        const level = rundown.expeditions.find(entry => problem.id.startsWith(entry.id + ':'));
        const where =
            rundown.expeditions.length > 1 && level && !problem.where?.startsWith(level.project.name)
                ? [level.project.name, problem.where].filter(Boolean).join(' · ')
                : problem.where;
        const repair = problem.fixAction;
        const field = repair ? (repair.kind === 'field' ? repair.field : undefined) : problem.field;
        const label = repair?.kind === 'field' ? repair.label : t('mapExport.goFix');
        const {field: _field, fixAction: _repair, ...rest} = problem;
        const base: EditorProblem = {...rest, ...(where ? {where} : {})};
        if (field) return {...base, fixAction: {kind: 'content', content: <GoFixButton document={document} problem={problem} field={field} label={label} />}};
        return repair ? {...base, fixAction: repair} : base;
    });
}

/** 安装包信息没填好的阻断项：主菜单位置游戏包和社区发布都要。团队名、包名与版本在「方式」一步的安装包信息里填，
 *  不在检查里拦（拦下会让那一步进不去），导出时不合格由 packageExportRequest 报出。 */
export function packageProblems(rundown: MapRundown, state: MapState): EditorProblem[] {
    const info = rundownPackageInfo(rundown),
        rows: EditorProblem[] = [];
    if (info.menuMissing)
        rows.push({
            id: 'rundown:menu-slot',
            severity: 'blocker',
            message: t('mapExport.package.menuSlotMissing'),
            where: t('mapExport.package.whereMenuSlot'),
            fixAction: {
                kind: 'content',
                content: (
                    <span className="flex flex-wrap gap-2">
                        <FreeMenuSlotButton state={state} />
                        <GoOverviewButton state={state} target="rundown-menu-slot" label={t('mapExport.package.goMenuSlot')} />
                    </span>
                )
            }
        });
    return rows;
}
