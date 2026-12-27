import {useContext, useState} from 'react';
import type {ForgeGraphNode, JsonValue} from '../../forge/contracts.ts';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {editorField} from '../../shared/editor/inspector.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyText} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {HostLevelContext} from './logic-address-field.tsx';
import {FieldRow} from './logic-structured-fields.tsx';
import {
    isObjectiveExtraTime,
    levelObjectiveChoices,
    objectiveExtraTimeTarget,
    objectiveFieldChoices,
    objectiveInputLayer,
    objectiveTargetHelp
} from './logic-objective-choices.ts';
import {resourceReferenceFromValue} from './resource-selection.ts';

const layerName = (value: JsonValue | undefined) =>
    typeof value === 'string' && ['main', 'secondary', 'third'].includes(value)
        ? t('mapNativeChecks.' + ({main: 'main', secondary: 'secondary', third: 'overload'} as const)[value as 'main' | 'secondary' | 'third'])
        : t(value === undefined ? 'logic.unset' : 'logic.objectiveChoice.unsupportedValue');
const detail = (text: string) => <p className="m-0 py-1 text-ui-sm leading-relaxed text-fg-2">{text}</p>;

/** Owns the three existing target values together, including invalid saved ones; it does not invent a global port. */
export function ObjectiveExtraTimeTargetField({
    node,
    target,
    recipient,
    disabled,
    onUseGlobal,
    onError
}: {
    node: ForgeGraphNode;
    target: ReturnType<typeof objectiveExtraTimeTarget>;
    recipient: {named: string; changed: boolean; listed: boolean | null; failed?: boolean};
    disabled: boolean;
    onUseGlobal: () => Promise<void>;
    onError: (error: unknown) => void;
}) {
    const project = useContext(HostLevelContext),
        [busy, setBusy] = useState(false);
    const reference = resourceReferenceFromValue(node.inputs?.objectives),
        recipientLayer = objectiveInputLayer(node.inputs);
    const chain = node.parameters.chain;
    const chainName =
        chain === -1
            ? t('logic.objectiveChoice.unspecifiedObjective')
            : typeof chain === 'number' && Number.isSafeInteger(chain) && chain >= 0
              ? ((project && recipientLayer ? levelObjectiveChoices(project, recipientLayer).find(row => row.value === String(chain))?.label : undefined) ??
                t('logic.objectiveChoice.savedObjective', {value: chain}))
              : t(chain === undefined ? 'logic.unset' : 'logic.objectiveChoice.unsupportedValue');
    return (
        <div className="grid gap-1" data-objective-extra-time-target={target.ready ? 'global' : 'review'}>
            <FieldRow label={t('logic.objectiveChoice.scope')}>
                <PropertyText>{t(target.ready ? 'logic.objectiveChoice.global' : 'logic.objectiveChoice.targetNeedsReview')}</PropertyText>
            </FieldRow>
            {detail(t('logic.objectiveChoice.extraTimeHelp'))}
            {target.ownsFields && !target.recipientConnected && reference && (
                <div
                    {...editorField('port:inputs:objectives')}
                    data-objective-recipient-availability={
                        recipient.failed
                            ? 'failed'
                            : recipient.listed === null
                              ? 'loading'
                              : recipient.listed === false
                                ? 'missing'
                                : recipient.changed
                                  ? 'changed'
                                  : 'current'
                    }
                    data-logic-resource-id={reference.id}
                    data-logic-resource-revision={reference.revision}
                >
                    {recipient.failed ? (
                        <PanelWarning>{t('logic.failure.unknown')}</PanelWarning>
                    ) : recipient.listed === null ? (
                        detail(t('logic.resourceLoading'))
                    ) : recipient.listed === false ? (
                        <PanelWarning>{t('logic.objectiveChoice.recipientUnavailable')}</PanelWarning>
                    ) : recipient.changed ? (
                        <PanelWarning>{t('logic.objectiveChoice.recipientChanged')}</PanelWarning>
                    ) : (
                        <FieldRow label={t('logic.objectiveChoice.savedRecipient')}>
                            <PropertyText>{recipient.named}</PropertyText>
                        </FieldRow>
                    )}
                </div>
            )}
            {!target.ready && (
                <>
                    {target.ownsFields && (
                        <>
                            <div {...editorField('parameter:chain')}>
                                <FieldRow label={t('logic.objectiveChoice.savedChain')}>
                                    <PropertyText>{chainName}</PropertyText>
                                </FieldRow>
                            </div>
                            {!target.recipientConnected && (
                                <div {...(!reference ? editorField('port:inputs:objectives') : {})}>
                                    <FieldRow label={t('logic.objectiveChoice.savedRecipient')}>
                                        <PropertyText>
                                            {node.inputs?.objectives === undefined
                                                ? t('logic.unset')
                                                : recipientLayer
                                                  ? layerName(recipientLayer)
                                                  : t('logic.objectiveChoice.unsupportedValue')}
                                        </PropertyText>
                                    </FieldRow>
                                </div>
                            )}
                        </>
                    )}
                    {target.exposed.length > 0 && <PanelWarning>{t('logic.objectiveChoice.exposedTarget')}</PanelWarning>}
                    {target.recipientConnected && <PanelWarning>{t('logic.objectiveChoice.connectedRecipient')}</PanelWarning>}
                    {(!target.shapeReady || (!target.recipientConnected && !target.ready)) && (
                        <PanelWarning>{t('logic.objectiveChoice.globalTargetRequired')}</PanelWarning>
                    )}
                </>
            )}
            {target.repairable && (
                <Button
                    size="sm"
                    variant="outline"
                    className="w-fit"
                    disabled={disabled || busy}
                    data-objective-use-global=""
                    onClick={() => {
                        if (busy || disabled) return;
                        setBusy(true);
                        void onUseGlobal()
                            .catch(onError)
                            .finally(() => setBusy(false));
                    }}
                >
                    {t('logic.objectiveChoice.useGlobal')}
                </Button>
            )}
        </div>
    );
}

/** A choice changes only its existing value; choosing a different layer never silently rewrites the recipient. */
export function ObjectiveChoiceField({
    capabilityId,
    field,
    value,
    label,
    help,
    menu,
    warning,
    warningTone,
    disabled,
    onChange,
    parameters,
    inputs
}: {
    capabilityId: string;
    field: string;
    value: JsonValue | undefined;
    label: string;
    help?: string;
    menu?: readonly MenuAction[];
    warning?: string;
    warningTone?: 'info';
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    parameters?: Record<string, JsonValue>;
    inputs?: Record<string, JsonValue>;
}) {
    const project = useContext(HostLevelContext),
        choices = objectiveFieldChoices(capabilityId, field, project, parameters, inputs);
    const current = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    const missing = current !== '' && !choices.some(row => row.value === current),
        targetHelp = field === 'chain' ? objectiveTargetHelp(capabilityId, parameters, inputs) : undefined;
    const global = isObjectiveExtraTime(capabilityId, inputs) && field === 'chain';
    return (
        <FieldRow
            label={label}
            help={help}
            menu={menu}
            warning={warning ?? (missing ? t('logic.objectiveChoice.unsupportedChoice', {value: current}) : undefined)}
            warningTone={warning ? warningTone : undefined}
            below={targetHelp && detail(targetHelp)}
        >
            {field === 'chain' && !choices.length && !current ? (
                <PropertyText className="text-fg-3">
                    {t(
                        !project
                            ? 'logic.addressPicker.chooseLevelFirst'
                            : !objectiveInputLayer(inputs)
                              ? 'logic.objectiveChoice.chooseLayer'
                              : 'mapNativeChecks.thisObjectiveLayerHasNoEnabledObjective'
                    )}
                </PropertyText>
            ) : (
                <SelectField
                    inline
                    searchable
                    label={label}
                    disabled={disabled}
                    value={current}
                    items={[
                        ...(!global ? [{value: '', label: t('logic.unset')}] : []),
                        ...choices,
                        ...(missing ? [{value: current, label: t('logic.objectiveChoice.unsupportedChoice', {value: current}), disabled: true}] : [])
                    ]}
                    onValueChange={next => onChange(next === '' ? undefined : field === 'chain' ? Number(next) : next)}
                />
            )}
        </FieldRow>
    );
}
