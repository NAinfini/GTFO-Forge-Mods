// 换底座：把这件作品的改动带到另一只原版敌人身上，存成一件新作品（新身份），原作品不动。
// 社区来源（publication）跟着带过去；新底座没有的字段、部位或外形带不过去，在弹窗里逐项写明。
import * as React from 'react';
import {ChevronRight} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {baseChoices, currentChoice, rebaseEnemy, type Rebased} from './enemy-rebase-draft.ts';
import {prototypeName} from './enemy-choice-labels.ts';
import {ENEMY_DIALOGS, type EnemyEdit} from './enemy-editing.ts';
import {enemySourceName} from './enemy-source-label.tsx';
import {EnemyTestBadge} from './enemy-test-conclusion.tsx';
import {errorMessage} from '../../forge/json.ts';

/** 换底座弹窗：一屏——新底座、新作品的名字、带得过去几项、带不过去的逐项列出，一个主按钮「创建新作品」。 */
export function RebaseDialog({work, onCreated}: {work: EnemyEdit; onCreated: (key: string) => void}) {
    const open = work.ui.dialog?.id === ENEMY_DIALOGS.rebase,
        profile = work.sources.profile,
        prototype = work.currentPrototype();
    const choices = React.useMemo(() => baseChoices(profile), [profile]);
    const [choice, setChoice] = React.useState('');
    const [name, setName] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const target = choice || currentChoice(work.draft, prototype),
        [prototypeId, variantId] = target.split('|') as [string, string];
    const label = choices.find(row => row.value === target)?.label ?? '';
    React.useEffect(() => {
        if (open) {
            setChoice('');
            setName('');
        }
    }, [open]);
    const finalName = name || t('enemy.rebase.defaultName', {name: work.draft.name, base: label});
    const same = target === currentChoice(work.draft, prototype);
    let result: Rebased | null = null,
        problem: string | null = null;
    if (open && !same)
        try {
            result = rebaseEnemy(work.sources, work.draft, prototypeId, variantId, finalName);
        } catch (error) {
            problem = errorMessage(error);
        }
    const create = () => {
        if (!result || busy) return;
        setBusy(true);
        void work.ui.workspace
            .import(result.draft, result.draft.origin)
            .then(key => {
                work.ui.openDialog(null);
                onCreated(key);
            }, work.ui.report)
            .finally(() => setBusy(false));
    };
    return (
        <DialogShell
            open={open}
            onOpenChange={next => work.ui.openDialog(next ? ENEMY_DIALOGS.rebase : null)}
            size="md"
            title={t('enemy.rebase.title')}
            primary={{
                label: t('enemy.rebase.create'),
                onClick: create,
                disabled: !result || busy,
                disabledReason: same ? t('enemy.rebase.sameBase') : (problem ?? undefined),
                data: {'data-action': 'rebase-create'}
            }}
        >
            {open && (
                <div className="grid min-w-0 gap-3" data-enemy-rebase="">
                    <PropertyRow label={t('enemy.rebase.base')} width="wide">
                        <SelectField inline searchable label={t('enemy.rebase.base')} value={target} items={choices} onValueChange={setChoice} />
                    </PropertyRow>
                    <PropertyRow label={t('enemy.rebase.name')} width="wide">
                        <Input
                            value={same ? name : finalName}
                            placeholder={same ? work.draft.name : undefined}
                            aria-label={t('enemy.rebase.name')}
                            onChange={event => setName(event.currentTarget.value)}
                        />
                    </PropertyRow>
                    {result && (
                        <p className="m-0 text-ui text-fg-1" data-rebase-summary="">
                            {result.dropped.length
                                ? t('enemy.rebase.summaryDropped', {carried: result.carried, dropped: result.dropped.length})
                                : t('enemy.rebase.summary', {carried: result.carried})}
                        </p>
                    )}
                    {result && result.dropped.length > 0 && (
                        <ul className="m-0 grid max-h-48 list-none gap-0.5 overflow-y-auto p-0" data-rebase-dropped={result.dropped.length}>
                            {result.dropped.map((row, index) => (
                                <li key={index} className="flex min-w-0 items-baseline gap-2 text-ui-sm">
                                    <span className="min-w-0 truncate text-fg-1">{row.label}</span>
                                    <span className="shrink-0 text-fg-3">· {row.reason}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {same && (
                        <p className="m-0 text-ui-sm text-fg-3" data-rebase-hint="">
                            {t('enemy.rebase.sameBase')}
                        </p>
                    )}
                    {problem && (
                        <p className="m-0 text-ui-sm text-danger-ink" role="alert">
                            {problem}
                        </p>
                    )}
                </div>
            )}
        </DialogShell>
    );
}

/** 作品概览的「来源」行：「基于 白皮（休眠）」，点它换底座；右边是最近一次游戏测试的结论灯，点开看完整结论。 */
export function EnemySourceRow({work}: {work: EnemyEdit}) {
    const prototype = work.currentPrototype(),
        source = enemySourceName(prototype, work.draft) ?? prototypeName(prototype);
    return (
        <div className="flex min-w-0 items-center gap-2" data-enemy-source="">
            <span className="shrink-0 text-ui-sm text-fg-3">{t('enemy.rebase.source')}</span>
            <button
                type="button"
                data-action="rebase"
                aria-haspopup="dialog"
                onClick={() => work.ui.openDialog(ENEMY_DIALOGS.rebase)}
                className="flex min-w-0 items-center gap-0.5 rounded-control px-1 text-ui font-medium text-fg-1 outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
            >
                <span className="min-w-0 truncate" title={t('common.basedOn.vanilla', {name: source})}>
                    {source}
                </span>
                <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-fg-4" />
            </button>
            <span className="ml-auto">
                <EnemyTestBadge documentKey={work.ui.documentKey} />
            </span>
        </div>
    );
}
