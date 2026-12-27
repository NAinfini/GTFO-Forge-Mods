import {useEffect, useState} from 'react';
import type {CapabilityGraphContract, GraphParameter, GraphPort, JsonValue} from '../../forge/contracts.ts';
import {enumMembersOf, portLiteralMembers} from '../../forge/graph-schema.ts';
import {nodeOptionLabel, nodeTerm} from '../../forge/logic-node-copy.ts';
import {isTickUnit, secondsText, ticksFromSeconds} from '../../forge/tick-time.ts';
import {SelectField} from '../../shared/ui/select.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {LogicTextField} from './logic-text-field.tsx';
import {isTextResource} from '../../forge/text-resource.ts';
import {logicText as text} from './logic-copy.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {LogicNotice} from './logic-errors.ts';

/** A typed input literal edits exactly like a parameter of the same value contract. `meta` is the card's resolved
 *  contract, which can narrow an enum input's members (an option comparison offers equal and not equal only). */
export const literalField = (port: GraphPort, meta?: Pick<CapabilityGraphContract, 'inputs'>): GraphParameter => ({
    id: port.id,
    type: port.type === 'policy' ? 'recipient-policy' : (port.type as GraphParameter['type']),
    role: 'structural',
    required: !port.optional,
    ...(port.schema && port.type === 'enum' ? {set: port.schema as GraphParameter['set'], values: portLiteralMembers(port, meta)} : {}),
    ...(port.resourceKind === undefined ? {} : {resourceKind: port.resourceKind}),
    ...(port.unit === undefined ? {} : {unit: port.unit}),
    ...(port.minimum === undefined ? {} : {minimum: port.minimum}),
    ...(port.maximum === undefined ? {} : {maximum: port.maximum})
});

export type CardFieldKind = 'boolean' | 'enum' | 'number' | 'text';

/** The value editor on an option row. A choice lands as soon as it is picked; typed text lands on Enter or when the field
 *  is left, Esc puts the value back, and a number that does not read as one is refused and put back. Each landing is one
 *  edit in the undo history. Keys typed here stay here, so Delete and the arrows edit the field, not the editor around it.
 *
 *  Enter blurs, because leaving the value in the field would keep the browser's own undo for the text box and the editor
 *  would never see Ctrl Z, so the edit the author just made could not be taken back. A time field (`unit` tick) reads and
 *  writes seconds through the one tick-rate constant; the document keeps ticks. */
export function CardField({
    field,
    kind,
    value,
    label,
    placeholder = '—',
    disabled,
    onChange,
    onError
}: {
    field: GraphParameter;
    kind: CardFieldKind;
    value: JsonValue | undefined;
    label: string;
    placeholder?: string;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
}) {
    const time = isTickUnit(field.unit);
    const shown = value === undefined ? '' : time && typeof value === 'number' ? secondsText(value) : typeof value === 'string' ? value : JSON.stringify(value);
    const [draft, setDraft] = useState(shown);
    useEffect(() => setDraft(shown), [shown]);
    const unset = field.required ? [] : [{value: '', label: text('unset')}];
    const data = {'data-card-field': field.id, 'data-card-field-kind': kind};
    if (kind === 'text' && isTextResource(value))
        return (
            <span {...data} onKeyDown={event => event.stopPropagation()}>
                <LogicTextField label={label} disabled={disabled} value={value} onChange={next => onChange(next as unknown as JsonValue)} />
            </span>
        );
    if (kind === 'boolean' || kind === 'enum') {
        const items =
            kind === 'boolean'
                ? ['true', 'false'].map(member => ({value: member, label: nodeTerm('option', 'boolean.' + member)}))
                : enumMembersOf(field).map(member => ({value: member, label: nodeOptionLabel(field, member)}));
        return (
            <span className="inline-flex w-full min-w-0 [&>*]:w-full [&>*]:min-w-0" {...data} onKeyDown={event => event.stopPropagation()}>
                <SelectField
                    label={label}
                    disabled={disabled}
                    value={value === undefined ? '' : String(value)}
                    items={[...unset, ...items]}
                    onValueChange={next => onChange(next === '' ? undefined : kind === 'boolean' ? next === 'true' : next)}
                />
            </span>
        );
    }
    function commit() {
        const raw = draft.trim();
        if (raw === shown.trim()) return;
        if (!raw) {
            onChange(undefined);
            return;
        }
        if (kind === 'number') {
            const number = Number(raw);
            if (!Number.isFinite(number) || (field.type === 'integer' && !time && !Number.isInteger(number))) {
                setDraft(shown);
                onError(new LogicNotice(shell(field.type === 'integer' ? 'cardValueInteger' : 'cardValueNumber', {value: raw})));
                return;
            }
            onChange(time ? ticksFromSeconds(number) : number);
            return;
        }
        onChange(draft);
    }
    return (
        <span className="inline-flex w-full min-w-0 [&>*]:w-full [&>*]:min-w-0" {...data}>
            <Input
                aria-label={label}
                disabled={disabled}
                value={draft}
                placeholder={placeholder}
                spellCheck={false}
                inputMode={kind === 'number' ? 'decimal' : undefined}
                data-card-input={field.id}
                onChange={event => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={event => {
                    event.stopPropagation();
                    if (event.nativeEvent.isComposing) return;
                    // Enter leaves the field and leaving it lands the value, so the value lands once.
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        event.currentTarget.blur();
                    } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setDraft(shown);
                        requestAnimationFrame(() => (event.target as HTMLInputElement).blur());
                    }
                }}
            />
        </span>
    );
}
