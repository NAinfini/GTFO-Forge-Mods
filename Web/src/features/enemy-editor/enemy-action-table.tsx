// 敌人的动作表：每组原版动作一行，三种来源：游戏、我的、社区。选了就只放它；游戏的动画机照常跑，攻击时机和判定不变。
import {useMemo} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {
    ENEMY_ACTION_SLOTS,
    enemyActionCatalog,
    enemyActionName,
    enemyActionRefusalText,
    enemyCustomActions,
    ENEMY_DEATH_WINDOW,
    type EnemyActionSlot
} from '../../forge/enemy/enemy-actions.ts';
import {showActionPickerDialog, type ActionSourceEnemy} from '../animation/animation-picker-dialog.tsx';
import type {EnemyEdit} from './enemy-editing.ts';

function ActionRow({
    work,
    slot,
    enemies,
    enemy,
    note
}: {
    work: EnemyEdit;
    slot: EnemyActionSlot;
    enemies: readonly ActionSourceEnemy[];
    enemy: number | null;
    note?: string;
}) {
    const choice = work.draft.actions?.[slot],
        label = t('enemy.actions.slot.' + slot);
    const pick = async () => {
        const picked = await showActionPickerDialog({
            signal: new AbortController().signal,
            name: label,
            enemies,
            enemy,
            ...(choice ? {current: choice} : {}),
            carried: enemyCustomActions(work.draft.actions)
        });
        if (picked) await work.setAction(slot, picked);
    };
    return (
        <PropertyRow
            label={label}
            changed={!!choice}
            original={choice ? t('enemy.actions.original') : undefined}
            restoreLabel={t('enemy.restoreField', {field: label})}
            onRestore={() => work.clearAction(slot)}
            {...editorField('action.' + slot)}
        >
            <span className="grid min-w-0 gap-0.5">
                <Button variant="outline" size="sm" className="min-w-0 truncate" data-enemy-action={slot} onClick={() => void pick()}>
                    {choice ? enemyActionName(choice) : t('enemy.actions.original')}
                </Button>
                {note && (
                    <small className="text-ui-sm text-fg-3" data-enemy-action-note={slot}>
                        {note}
                    </small>
                )}
            </span>
        </PropertyRow>
    );
}

export function EnemyActionTable({work}: {work: EnemyEdit}) {
    const profile = work.sources.profile,
        prototype = work.currentPrototype();
    const own = useMemo(() => enemyActionCatalog(prototype.actions), [prototype]);
    const enemies = useMemo(
        () =>
            profile.prototypes.flatMap((row): ActionSourceEnemy[] => {
                const catalog = enemyActionCatalog(row.actions);
                // 骨架对不上的敌人自己换不了，它的原版片段照样能放到别的身体上。
                return catalog.refusal !== 'no-humanoid-body' && catalog.enemy && catalog.clips.length
                    ? [{id: catalog.enemy, name: row.displayName, clips: catalog.clips}]
                    : [];
            }),
        [profile]
    );
    if (own.refusal)
        return (
            <PanelSection title={t('enemy.section.replaceAction')} data-enemy-section="replaceAction">
                <PanelWarning data-enemy-action-unavailable="">{enemyActionRefusalText(own.refusal)}</PanelWarning>
            </PanelSection>
        );
    return (
        <PanelSection title={t('enemy.section.replaceAction')} help={t('enemy.actions.help')} data-enemy-section="replaceAction">
            {ENEMY_ACTION_SLOTS.map(slot => (
                <ActionRow
                    key={slot}
                    work={work}
                    slot={slot}
                    enemies={enemies}
                    enemy={own.enemy}
                    {...(slot === 'death'
                        ? {note: t('enemy.actions.deathWindow', {min: ENEMY_DEATH_WINDOW.min.toFixed(1), max: ENEMY_DEATH_WINDOW.max.toFixed(1)})}
                        : {})}
                />
            ))}
        </PanelSection>
    );
}
