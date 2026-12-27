// One described field drawn as a control (the equipment, enemy, behavior, Rundown and map editors share it). An editor
// describes a field — its kind, its value, its vanilla baseline and the notes under it — and this draws the row and the
// control. Unit conversions (frames ↔ seconds, degrees ↔ native), what counts as a change and how a value is written
// stay in each editor's adapter; a control only one editor has (draft inputs, colours, sound lists, pairs) is `custom`.
import type {ReactNode} from 'react';
import {Input} from '../ui/input.tsx';
import {NumberField, type NumberFieldProps} from '../ui/number-field.tsx';
import {PanelWarning, type PanelWarningProps} from '../ui/panel-section.tsx';
import {PropertyRow, PropertyText, type PropertyRowProps} from '../ui/property-row.tsx';
import {SelectField, type SelectItem} from '../ui/select.tsx';
import {Switch} from '../ui/switch.tsx';
import {cn} from '../lib/utils.ts';

/** The value side of a field, one entry per kind. */
export type FieldInput =
    | {kind: 'switch'; checked: boolean; onChange: (next: boolean) => void}
    /** A choice from a list; a boolean whose vanilla value is unknown is a three-way choice (original · on · off). */
    | {kind: 'choice'; value: string; items: SelectItem[]; searchable?: boolean; onChange: (next: string) => void}
    /** The shared number field: hard limits refuse with a reason, `suggested` only hints. */
    | ({kind: 'number'} & NumberFieldProps)
    /** Free text written as it is typed. */
    | {kind: 'text'; value: string; placeholder?: string; onChange: (next: string) => void}
    | {kind: 'readonly'; value: ReactNode; className?: string}
    | {kind: 'custom'; control: ReactNode};

/** The control alone, for a PropertyRow or a cell of a pair or table. `label` names choices and text for screen readers. */
export function FieldControl({
    input,
    label,
    disabled,
    id,
    name,
    labelledBy
}: {
    input: FieldInput;
    label?: string;
    disabled?: boolean;
    id?: string;
    name?: string;
    /** A cell outside a row: the ids of its row and column names. */
    labelledBy?: string;
}) {
    switch (input.kind) {
        case 'switch':
            return (
                <Switch
                    inline
                    id={id}
                    name={name}
                    checked={input.checked}
                    disabled={disabled}
                    {...(labelledBy ? {'aria-labelledby': labelledBy} : {})}
                    onCheckedChange={next => input.onChange(next)}
                />
            );
        case 'choice':
            return (
                <SelectField
                    inline
                    id={id}
                    name={name}
                    label={label ?? ''}
                    value={input.value}
                    items={input.items}
                    searchable={input.searchable}
                    disabled={disabled}
                    onValueChange={input.onChange}
                />
            );
        case 'number': {
            const {kind: _kind, ...props} = input;
            return (
                <NumberField
                    {...props}
                    inline
                    id={id ?? props.id}
                    name={name ?? props.name}
                    disabled={disabled ?? props.disabled}
                    aria-labelledby={labelledBy ?? props['aria-labelledby']}
                />
            );
        }
        case 'text':
            return (
                <Input
                    inline
                    id={id}
                    name={name}
                    disabled={disabled}
                    type="text"
                    value={input.value}
                    placeholder={input.placeholder}
                    spellCheck={false}
                    aria-label={label}
                    onChange={event => input.onChange(event.target.value)}
                />
            );
        case 'readonly':
            return <PropertyText className={input.className}>{input.value}</PropertyText>;
        case 'custom':
            return input.control;
    }
}

/** One sentence under a row: a problem (`danger`), a warning or a neutral hint. `data` marks it for locate and tests. */
export interface FieldNote {
    text: string;
    tone?: PanelWarningProps['tone'];
    data?: Record<`data-${string}`, string>;
}

export interface FieldRowProps extends Omit<PropertyRowProps, 'children'> {
    /** Attributes of the block that holds the row and its notes: the `editorField` id and the editor's own data marks. */
    wrapper?: Record<string, string | undefined>;
    wrapperClassName?: string;
    /** Falsy entries are skipped, so a note can be written as `problem && {…}`. */
    notes?: readonly (FieldNote | false | '' | null | undefined)[];
    /** Something an editor keeps under the row that is not a note (the map editor's inline error line). */
    below?: ReactNode;
    children: ReactNode;
}

/** A described field: label, ⓘ, changed mark with restore, the control, and its notes underneath. */
export function FieldRow({wrapper, wrapperClassName, notes, below, children, ...row}: FieldRowProps) {
    return (
        <div {...wrapper} className={cn('min-w-0', wrapperClassName)}>
            <PropertyRow {...row}>{children}</PropertyRow>
            {notes?.map(
                note =>
                    note && (
                        <PanelWarning key={note.text} tone={note.tone} {...note.data}>
                            {note.text}
                        </PanelWarning>
                    )
            )}
            {below}
        </div>
    );
}
