import {useEffect, useState, type KeyboardEvent} from 'react';
import {Input, Textarea} from '../../../shared/ui/input.tsx';

/** 文本字段：打字只改草稿，失焦或回车才写进作品；作品从外面变了（撤销、重做）草稿跟上。`inline` 时是一行属性的控件。 */
export function CommitField({
    id,
    label,
    value,
    multiline,
    maxLength,
    required,
    inline,
    className,
    onCommit
}: {
    id?: string;
    label: string;
    value: string;
    multiline?: boolean;
    maxLength?: number;
    required?: boolean;
    inline?: boolean;
    className?: string;
    onCommit: (value: string) => boolean;
}) {
    const [draft, setDraft] = useState(value);
    useEffect(() => {
        setDraft(value);
    }, [value]);
    const commit = () => {
        if (draft === value) return;
        if (required && !draft.trim()) {
            setDraft(value);
            return;
        }
        if (!onCommit(draft)) setDraft(value);
    };
    const keys = (event: KeyboardEvent) => {
        if (event.key === 'Enter' && !multiline) {
            event.preventDefault();
            commit();
        }
        if (event.key === 'Escape') setDraft(value);
    };
    return multiline ? (
        <Textarea
            id={id}
            aria-label={label}
            placeholder={label}
            value={draft}
            maxLength={maxLength}
            className={className}
            onChange={event => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={keys}
        />
    ) : (
        <Input
            id={id}
            inline={inline}
            aria-label={inline ? undefined : label}
            value={draft}
            maxLength={maxLength}
            required={required}
            autoComplete="off"
            className={className}
            onChange={event => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={keys}
        />
    );
}
