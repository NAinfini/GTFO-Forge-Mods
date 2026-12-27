// 敌人工坊底部栏的「问题」页，顶栏的「已改 N」，以及「全部还原」。改动列表本身在 enemy-panels。
import {GitCompareArrows} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {ProblemList, type EditorProblem} from '../../shared/editor/problems.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {PanelBody} from '../../shared/ui/panel-section.tsx';
import {showUndoToast} from '../../shared/ui/toast.tsx';
import type {EnemyEdit} from './enemy-editing.ts';
import {enemyChangeCount} from './enemy-panels.tsx';
import {locateEnemyProblem} from './enemy-locate.ts';

/** 全部还原：不再问一遍，做完给一条可以撤销的提示。 */
export function resetAllWithUndo(work: EnemyEdit) {
    work.resetAll();
    showUndoToast({message: t('enemy.resetAllDone'), undoLabel: t('common.action.undo'), onUndo: work.ui.undo});
}

/** 底部栏「改动」页与模式表格页的键。 */
export const CHANGES_TAB = 'changes',
    TABLE_TAB = 'table';

/** 顶栏「已改 N」：打开底部栏的「改动」页。没有改动时只剩图标。 */
export function ChangesButton({work}: {work: EnemyEdit}) {
    const count = enemyChangeCount(work);
    return (
        <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            aria-label={count ? t('enemy.toolbar.changed', {count}) : t('enemy.toolbar.unchanged')}
            data-action="open-changes"
            data-changed={count || undefined}
            onClick={() => work.ui.setDock({open: true, tab: CHANGES_TAB})}
        >
            <GitCompareArrows aria-hidden="true" className={count ? 'text-accent-ink' : undefined} />
            <span className={count ? undefined : 'hidden sm:inline'}>{count ? t('enemy.toolbar.changed', {count}) : t('enemy.toolbar.unchanged')}</span>
        </Button>
    );
}

export function ProblemsPage({work, problems}: {work: EnemyEdit; problems: readonly EditorProblem[]}) {
    return (
        <PanelBody className="p-2" data-enemy-problems="">
            <ProblemList
                problems={problems}
                onLocate={problem => {
                    if (problem.field) locateEnemyProblem(work, problem.field);
                }}
            />
        </PanelBody>
    );
}
