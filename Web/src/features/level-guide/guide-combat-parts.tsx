import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import type {GuideCombatEnemy, GuideCombatField, GuideCombatText} from './guide-combat-data.ts';
import {guideEnemyAimNote, guideEnemyPartStats, guideEnemyStatsCopy, guideEnemyVariantGroups} from './guide-enemy-stats.ts';
import {formatNumber} from '../../shared/i18n/format.ts';

// 战斗数值的展示部件：攻略的数值目录与工具箱的伤害计算器共用同一种数值格、同一张敌人详情。

export const combatNumber = (value: number) => (Number.isFinite(value) ? formatNumber(value, {maximumSignificantDigits: 6}) : '');
export const combatPanel = 'rounded-control border border-line bg-panel';
/** 槽位的颜色与图上、四人配装里一致：主武器青、特殊武器琥珀、工具绿、近战红。 */
export const combatSlotTone: Record<string, 'info' | 'warn' | 'ok' | 'danger'> = {main: 'info', special: 'warn', tool: 'ok', melee: 'danger'};
export const combatFieldValue = (field: GuideCombatField) =>
    field.value === null
        ? ''
        : (typeof field.value === 'number'
              ? combatNumber(field.value)
              : typeof field.value === 'boolean'
                ? t('levelGuide.reference.' + (field.value ? 'yes' : 'no'))
                : field.value) + (field.unit ? ' ' + field.unit : '');

const known = (field: GuideCombatField) => field.value !== null && (typeof field.value !== 'number' || Number.isFinite(field.value));
/** 一组数值。`missing`：读不到的项照样列出并写成无数据；不传则不列。 */
export function CombatFields({fields, missing = false}: {fields: readonly GuideCombatField[]; missing?: boolean}) {
    return (
        <dl className="m-0 grid grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))] gap-x-6 gap-y-3">
            {fields
                .filter(field => missing || known(field))
                .map(field => (
                    <div key={field.id} className="min-w-0">
                        <dt className="mb-0.5 text-ui-sm text-fg-3">{localText(field.label)}</dt>
                        <dd className={cn('m-0 font-mono text-ui tabular-nums', known(field) ? 'text-fg-1' : 'text-fg-3')}>
                            {known(field) ? combatFieldValue(field) : t('levelGuide.reference.noData')}
                        </dd>
                    </div>
                ))}
        </dl>
    );
}

export function CombatNotes({notes}: {notes: readonly GuideCombatText[]}) {
    return notes.length ? (
        <div className="grid gap-2">
            {notes.map((note, index) => (
                <p key={index} className="m-0 text-ui leading-[1.65] text-fg-2">
                    {localText(note)}
                </p>
            ))}
        </div>
    ) : null;
}

/** 一个敌人的全部数值：形态（生命值不同的分开列）、系数、出处说明与各命中部位。 */
export function CombatEnemyDetails({enemy, missing = false}: {enemy: GuideCombatEnemy; missing?: boolean}) {
    const variants = guideEnemyVariantGroups(enemy),
        parts = guideEnemyPartStats(enemy),
        aimNote = guideEnemyAimNote(enemy);
    return (
        <>
            {variants.length > 1 ? (
                <section>
                    <h3 className="m-0 mb-1 text-ui font-semibold">{localText(guideEnemyStatsCopy.variants)}</h3>
                    <p className="mb-3 mt-0 text-ui-sm leading-[1.65] text-fg-2">{localText(guideEnemyStatsCopy.variantHelp)}</p>
                    <div className="grid gap-3">
                        {variants.map(variant => (
                            <div key={variant.ids.join('-')} className="rounded-control border border-line p-3">
                                <h4 className="mb-3 mt-0 text-ui font-semibold">
                                    {localText(variant.name)}
                                    {variant.health !== null && ' · ' + combatNumber(variant.health) + ' HP'}
                                </h4>
                                <CombatFields fields={variant.fields} missing={missing} />
                            </div>
                        ))}
                    </div>
                </section>
            ) : (
                <CombatFields fields={enemy.fields} missing={missing} />
            )}
            <p className="m-0 text-ui-sm leading-[1.65] text-fg-2">{localText(guideEnemyStatsCopy.coefficientHelp)}</p>
            {aimNote && <p className="m-0 text-ui leading-[1.65] text-fg-2">{localText(aimNote)}</p>}
            <CombatNotes notes={enemy.notes} />
            {parts.length > 0 && (
                <section className="border-t border-line pt-4">
                    <h3 className="m-0 mb-1 text-ui font-semibold">{localText(guideEnemyStatsCopy.parts)}</h3>
                    <p className="mb-3 mt-0 text-ui-sm leading-[1.65] text-fg-2">{localText(guideEnemyStatsCopy.partHelp)}</p>
                    <div className="grid gap-3">
                        {parts.map(part => (
                            <div key={part.id} className="rounded-control border border-line p-3">
                                <h4 className="mb-3 mt-0 text-ui font-semibold">{localText(part.name)}</h4>
                                <CombatFields fields={part.fields} missing={missing} />
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </>
    );
}
