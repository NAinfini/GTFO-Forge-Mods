import {t} from '../../../shared/i18n/i18n.ts';
import {PanelBody, PanelSection, PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {enemyRuleMaximumCount, mapEnemyRules, setEnemyRuleAttached, type MapEnemyRule} from '../../../forge/map/map-spawn-rules.ts';
import type {MapState} from '../state/map-state.ts';
import {enemyGroupSettingChoices} from './map-enemy-group-settings.tsx';
import {CheckField, NumberInput} from './map-fields.tsx';

/** 规则的名字：敌群类型与难度（区域里按这两项认同一条规则）。 */
export function enemyRuleName(rule: Pick<MapEnemyRule, 'groupType' | 'difficulty'>): string {
    const label = (field: string, value: number) =>
        enemyGroupSettingChoices('EnemyGroup', field, value).find(row => row.value === String(value))?.label ?? String(value);
    return label('Type', rule.groupType) + ' · ' + label('Difficulty', rule.difficulty);
}

/** 随机敌人规则的属性：不限只数时生成的每一只都挂行为；限定后只给其中几只挂。行为在「触发」页。 */
export function EnemyRuleInspector({store}: {store: MapState}) {
    const project = store.doc.project!,
        rule = mapEnemyRules(project).find(row => row.id === store.sel.selection?.id);
    if (!rule) return <PanelWarning>{t('mapInspector.noEnemyRule')}</PanelWarning>;
    const ruleId = rule.id,
        count = rule.expected,
        attached = rule.attached ?? count;
    const write = (setting: {count: number; attached: number} | null) => store.change(next => setEnemyRuleAttached(next, ruleId, setting));
    return (
        <PanelBody>
            <PanelSection>
                <CheckField
                    label={t('mapInspector.enemyRuleLimit')}
                    help={t('mapInspector.enemyRuleLimitHelp')}
                    checked={count !== null}
                    onCommit={enabled => write(enabled ? {count: 1, attached: 1} : null)}
                />
                {count !== null ? (
                    <>
                        <NumberInput
                            label={t('mapInspector.enemyRuleCount')}
                            value={count}
                            min={1}
                            max={enemyRuleMaximumCount}
                            integer
                            onCommit={value => write({count: value, attached: Math.min(attached ?? value, value)})}
                        />
                        <NumberInput
                            label={t('mapInspector.enemyRuleAttached')}
                            value={attached ?? count}
                            min={0}
                            max={count}
                            integer
                            onCommit={value => write({count, attached: value})}
                        />
                    </>
                ) : null}
            </PanelSection>
        </PanelBody>
    );
}
