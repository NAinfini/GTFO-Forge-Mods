import {Shield, UserRound} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {playerColor, playerLabel} from '../../shared/level-guide/guide-players.tsx';
import type {MapStep} from './map-steps.ts';
import {PrimitiveLegend} from './guide-primitive-legend.tsx';

const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.guidePage.' + key, values);
/** 当前步骤最多列 3 个动作标签，一眼看完。 */
const TAG_LIMIT = 3;
/** 标签只读结构化分工和补给搬运声明；不解析文案。 */
function stepRoles(step: Pick<MapStep, 'motion'>): {player: number; role: 'carry' | 'guard' | 'code'}[] {
    const roles = new Map<number, 'carry' | 'guard' | 'code'>();
    for (const group of step.motion.groups) {
        const role = group.role ?? (group.carry ? 'carry' : null);
        if (role) for (const player of group.players) roles.set(player, role);
    }
    return [...roles].map(([player, role]) => ({player, role}));
}
/** 这一步的分工（谁搬、谁守、谁读码）。 */
export function GuideStepRoles({step}: {step: MapStep}) {
    const roles = stepRoles(step);
    if (!roles.length) return null;
    return (
        <ul className="gm-step-roles" aria-label={tr('roles')}>
            {roles.map(({player, role}) => (
                <li key={player}>
                    <span style={{background: playerColor(player)}}>{playerLabel(player)}</span>
                    {role === 'guard' ? <Shield aria-hidden="true" /> : <UserRound aria-hidden="true" />}
                    {tr('role.' + role)}
                </li>
            ))}
        </ul>
    );
}
/** 这一步要做的几类动作（最多 3 个标签）。 */
export function GuideStepStatus({step}: {step: MapStep}) {
    return (
        <div className="gm-step-status" data-guide-step-status="">
            <PrimitiveLegend acts={step.motion.acts} limit={TAG_LIMIT} />
        </div>
    );
}
