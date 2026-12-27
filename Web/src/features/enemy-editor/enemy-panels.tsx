// 敌人工坊里按「分组」看字段的部分：各组的图标与类别色，以及「与原版的差别」。
// 「与原版的差别」弹窗按组列出每一项改动，行尾逐项还原，点一行跳到它所在的地方。
import {BellRing, Bone, Egg, Eye, Footprints, HeartPulse, Palette, PersonStanding, Ruler, Swords, Volume2, Workflow} from 'lucide-react';
import type {ReactNode} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {ChangeList, type ChangeListGroup} from '../../shared/editor/change-list.tsx';
import {groupLabel, type EnemyEdit, type EnemyPanel} from './enemy-editing.ts';
import {locateEnemyProblem} from './enemy-locate.ts';
import {differenceRows, type DifferenceRow} from './enemy-difference.tsx';
import {AbilityIcon} from './enemy-abilities.tsx';

const ENEMY_PANEL_ICONS: Record<EnemyPanel, ReactNode> = {
    parts: <Bone />,
    durability: <HeartPulse />,
    size: <Ruler />,
    movement: <Footprints />,
    attack: <Swords />,
    senses: <Eye />,
    wake: <BellRing />,
    sound: <Volume2 />,
    action: <PersonStanding />,
    spawn: <Egg />,
    appearance: <Palette />
};
/** 每个分组的类别色：「与原版的差别」里的组名用它认。 */
const ENEMY_PANEL_TONES: Record<EnemyPanel, string> = {
    parts: 'text-fg-2',
    durability: 'text-ok-ink',
    size: 'text-info-ink',
    movement: 'text-info-ink',
    attack: 'text-danger-ink',
    senses: 'text-accent-ink',
    wake: 'text-warn',
    sound: 'text-accent-ink',
    action: 'text-accent-ink',
    spawn: 'text-ok-ink',
    appearance: 'text-accent-ink'
};

// ---- 与原版的差别 ----

/** 「已改 N 项」的数。 */
export function enemyChangeCount(work: EnemyEdit): number {
    return differenceRows(work).length;
}

/** 「与原版的差别」：和原版不一样的每一项，按所在的组分节；节名旁一键还原这一组，行尾逐项还原。点一行跳到它所在的地方。 */
export function ChangesBody({work, disabled = false}: {work: EnemyEdit; disabled?: boolean}) {
    const rows = differenceRows(work);
    const locate = (row: DifferenceRow) => {
        work.ui.openDialog(null);
        locateEnemyProblem(work, row.field);
    };
    const order = [
        ...(['parts', 'durability', 'size', 'movement', 'attack', 'senses', 'wake', 'sound', 'action', 'spawn', 'appearance'] as const),
        'behaviors' as const
    ];
    const groups: ChangeListGroup[] = order.map(group => {
        const title = group === 'behaviors' ? t('enemy.behaviorPage') : groupLabel(group);
        return {
            id: group,
            title,
            icon: group === 'behaviors' ? <Workflow /> : ENEMY_PANEL_ICONS[group],
            tone: group === 'behaviors' ? undefined : ENEMY_PANEL_TONES[group],
            restoreLabel: t('enemy.restoreGroup', {group: title}),
            onRestore: () => (group === 'behaviors' ? work.clearBehaviors() : work.resetGroup(group)),
            rows: rows
                .filter(row => row.group === group)
                .map(row => ({
                    id: row.id,
                    label: row.label,
                    original: row.original,
                    value: row.changed,
                    swatch: row.swatch,
                    originalSwatch: row.originalSwatch,
                    icon: row.ability !== undefined ? <AbilityIcon type={row.ability} /> : undefined,
                    onLocate: () => locate(row),
                    locateLabel: t('enemy.locateField', {field: row.label}),
                    onRestore: () => row.reset(),
                    restoreLabel: t('enemy.restoreField', {field: row.label})
                }))
        };
    });
    return <ChangeList groups={groups} disabled={disabled} data-enemy-changes="" />;
}
