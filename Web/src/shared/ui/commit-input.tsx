import {useEffect, useState} from 'react';
import {Input} from './input.tsx';
import {cn} from '../lib/utils.ts';

/** 一段文字：失焦或回车时写入，Esc 恢复；`problem` 为真时标红不写。 */
export function CommitInput({
    value,
    label,
    disabled,
    problem,
    commit,
    className
}: {
    value: string;
    label?: string;
    disabled?: boolean;
    problem: (text: string) => boolean | string | null;
    commit: (text: string) => void;
    className?: string;
}) {
    const [text, setText] = useState(value);
    useEffect(() => {
        setText(value);
    }, [value]);
    const reason = text === value ? null : problem(text);
    const done = () => {
        if (text === value) return;
        if (!reason) commit(text);
        else setText(value);
    };
    return (
        <Input
            inline
            aria-label={label}
            value={text}
            disabled={disabled}
            aria-invalid={!!reason || undefined}
            title={typeof reason === 'string' ? reason : undefined}
            onChange={event => setText(event.target.value)}
            onBlur={done}
            className={cn('h-field min-w-0', className)}
            onKeyDown={event => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    setText(value);
                }
            }}
        />
    );
}
