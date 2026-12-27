import {useContext, useId, useMemo, type ComponentProps} from 'react';
import type {JsonValue} from '../../forge/contracts.ts';
import {forgeVariableCapabilityIds} from '../../forge/variable-lowering.ts';
import {messageEndView, messageLabel} from '../../forge/map/map-connection-model.ts';
import {messageIndex} from '../../forge/map/map-message-index.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Input} from '../../shared/ui/input.tsx';
import {HostLevelContext} from './logic-address-field.tsx';
import {FieldRow} from './logic-structured-fields.tsx';

/** The name of a message a card sends (`emit`), waits for or receives. Any text is a name; the compiler spells it for the game. */
export const isMessageParameter = (capabilityId: string, parameterId: string) =>
    parameterId === 'message' &&
    (capabilityId === forgeVariableCapabilityIds.emit ||
        capabilityId === forgeVariableCapabilityIds.messageReceived ||
        capabilityId === forgeVariableCapabilityIds.wait);

type Row = Omit<ComponentProps<typeof FieldRow>, 'children' | 'below'>;
const text = (key: string, params?: Record<string, unknown>) => t('logic.message.' + key, params);

/** A text box that suggests the names already used in this level, and under it who sends or who listens, so a misspelt
 *  name is seen at once. Outside a level (a behavior edited on its own) it is a plain text box. */
export function MessageField({
    capabilityId,
    value,
    label,
    disabled,
    onChange,
    row
}: {
    capabilityId: string;
    value: JsonValue | undefined;
    label: string;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    row: Row;
}) {
    const project = useContext(HostLevelContext),
        list = useId();
    const index = useMemo(() => (project ? messageIndex(project) : null), [project]);
    const current = typeof value === 'string' ? value.trim().normalize('NFC') : '',
        sends = capabilityId === forgeVariableCapabilityIds.emit;
    const found = index?.rows.find(entry => entry.text === current);
    // A built-in name is shown as its words; typing those words back picks the built-in again.
    const pick = (typed: string) => index?.rows.find(entry => messageLabel(entry.text) === typed)?.text ?? typed;
    const others = found && project ? (sends ? found.receivers : found.senders).map(end => messageEndView(project, end).label) : [];
    const note =
        !index || !current
            ? null
            : others.length
              ? text(sends ? 'sendsTo' : 'heardFrom', {names: [...new Set(others)].join(t('glance.listSeparator'))})
              : text(sends ? 'nobodyListens' : 'nobodySends');
    return (
        <FieldRow
            {...row}
            below={
                note ? (
                    <p className="m-0 px-1 text-ui-sm leading-snug text-fg-3 [overflow-wrap:anywhere]" data-message-note={others.length ? 'linked' : 'alone'}>
                        {note}
                    </p>
                ) : null
            }
        >
            <Input
                inline
                disabled={disabled}
                type="text"
                list={index ? list : undefined}
                value={typeof value === 'string' ? messageLabel(value) : ''}
                spellCheck={false}
                aria-label={label}
                placeholder={t('logic.unset')}
                onChange={event => onChange(event.target.value === '' ? undefined : pick(event.target.value))}
            />
            {index ? (
                <datalist id={list}>
                    {index.rows.map(entry => (
                        <option key={entry.text} value={messageLabel(entry.text)} />
                    ))}
                </datalist>
            ) : null}
        </FieldRow>
    );
}
