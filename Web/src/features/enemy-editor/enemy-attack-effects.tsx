// 攻击附带效果：每种效果是一份官方可拆模板挂在这只敌人上。开关挂上或摘掉那一份，行里只露基本数值，
// 其余数值与攻击方式开关在「打开」后的行为里改。挂上的就是普通的行为引用，与「附加效果 +」里挂的同一份。
import {SquarePen} from 'lucide-react';
import type {BehaviorLibrary} from '../../forge/behavior-library.ts';
import {
    ENEMY_ATTACK_EFFECTS as EFFECTS,
    ENEMY_DAMAGED_REGENERATION_TEMPLATE as DAMAGED_REGENERATION,
    ENEMY_REGENERATION_TEMPLATE as REGENERATION,
    mountedEffects,
    type EnemyAttackEffect as AttackEffect,
    type MountedEffect as Mounted
} from '../../forge/enemy/enemy-attack-effects.ts';
import {behaviorInputTargetValue, writeBehaviorInputValue, type GraphDocument} from '../../forge/graph-document.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyGroup, PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {BehaviorInputField} from '../logic/logic-inspector.tsx';
import {templateChoice, type BehaviorTarget} from '../logic/behavior-fit.ts';
import {behaviorInputLabel, forgeTemplates} from '../logic/template-catalog.ts';
import {deepCopyForgeJson, errorMessage} from '../../forge/json.ts';

export interface AttackEffectHost {
    library: BehaviorLibrary | undefined;
    target: BehaviorTarget;
    disabled: boolean;
    attach: (document: GraphDocument, id?: string) => Promise<string>;
    remove: (referenceId: string) => void;
    replace: (document: GraphDocument) => void;
    open: (referenceId: string) => void;
}

export function EnemyAttackEffects(host: AttackEffectHost) {
    const mounted = mountedEffects(host.library);
    const fail = (error: unknown) => notify(errorMessage(error), {id: 'enemy-attack-effect-error'});
    const mount = (templateId: string, id?: string) => {
        const template = forgeTemplates().find(row => row.id === templateId);
        if (!template) {
            fail(templateId);
            return;
        }
        const choice = templateChoice(template, host.target);
        if (!choice.document) {
            fail(choice.problem);
            return;
        }
        void host.attach(choice.document, id).catch(fail);
    };
    return (
        <PanelSection title={t('enemy.attackEffects.title')} help={t('enemy.attackEffects.help')} data-enemy-attack-effects="">
            {EFFECTS.map(effect => {
                const current = mounted.find(row => effect.templates.includes(row.templateId));
                const toggle = (on: boolean) => {
                    if (on) mount(effect.templates[0]);
                    else if (current) host.remove(current.referenceId);
                };
                const head = (
                    <PropertyRow label={t(`enemy.attackEffects.${effect.key}`)}>
                        <span className="flex items-center gap-1">
                            {current && (
                                <IconButton
                                    size="icon-xs"
                                    label={t('enemy.attackEffects.open')}
                                    icon={<SquarePen />}
                                    disabled={host.disabled}
                                    onClick={() => host.open(current.referenceId)}
                                />
                            )}
                            <Switch inline checked={!!current} disabled={host.disabled} onCheckedChange={toggle} />
                        </span>
                    </PropertyRow>
                );
                // 关着的效果只有一行开关；开着的效果是一张卡，开关当标题，它的数值缩进在下面。
                if (!current)
                    return (
                        <div key={effect.key} data-enemy-attack-effect={effect.key}>
                            {head}
                        </div>
                    );
                return (
                    <PropertyGroup key={effect.key} data-enemy-attack-effect={effect.key} data-effect-on="" head={head}>
                        <EffectValues effect={effect} mounted={current} host={host} onError={fail} />
                        {effect.key === 'regeneration' && (
                            <PropertyRow label={t('enemy.attackEffects.interrupt')}>
                                <Switch
                                    inline
                                    checked={current.templateId === DAMAGED_REGENERATION}
                                    disabled={host.disabled}
                                    onCheckedChange={on => mount(on ? DAMAGED_REGENERATION : REGENERATION, current.referenceId)}
                                />
                            </PropertyRow>
                        )}
                    </PropertyGroup>
                );
            })}
        </PanelSection>
    );
}

function EffectValues({effect, mounted, host, onError}: {effect: AttackEffect; mounted: Mounted; host: AttackEffectHost; onError: (error: unknown) => void}) {
    const {document} = mounted;
    const change = (inputId: string, value: JsonValue | undefined) => {
        const next = deepCopyForgeJson(document),
            input = next.inputs?.find(row => row.id === inputId);
        if (!input) return;
        try {
            for (const item of input.targets) writeBehaviorInputValue(next, item, value);
        } catch (error) {
            onError(error);
            return;
        }
        host.replace(next);
    };
    return (
        <>
            {effect.basic.map(id => {
                const input = document.inputs?.find(row => row.id === id),
                    steps = effect.steps?.[id];
                if (!input) return null;
                const value = behaviorInputTargetValue(document, input.targets[0]);
                return (
                    <div key={id} data-enemy-attack-effect-value={id}>
                        {steps ? (
                            <PropertyRow label={behaviorInputLabel(input)}>
                                <SelectField
                                    inline
                                    label={behaviorInputLabel(input)}
                                    value={String(value)}
                                    disabled={host.disabled}
                                    items={steps.map(([step, key]) => ({value: String(step), label: t(`enemy.attackEffects.${key}`)}))}
                                    onValueChange={next => change(id, Number(next))}
                                />
                            </PropertyRow>
                        ) : (
                            <BehaviorInputField
                                document={document}
                                input={input}
                                value={value}
                                disabled={host.disabled}
                                onChange={next => change(id, next)}
                                onError={onError}
                            />
                        )}
                    </div>
                );
            })}
        </>
    );
}
