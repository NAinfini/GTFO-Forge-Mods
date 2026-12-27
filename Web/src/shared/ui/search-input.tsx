import * as React from 'react';
import {Search, X} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {Input} from './input.tsx';
import {InputGroup} from './input-group.tsx';

// The one search field of the site (FORGE-FRAMEWORK §3.6): a magnifier, the text, and a clear button
// that only exists while there is something to clear. Every list that filters uses this, instead of a
// bare `<input type="search">` with an icon placed on top of it.
// `shortcutKey` gives the field a key that focuses it from anywhere on the page — the convention is
// "/", and it is ignored while the reader is typing somewhere else.

type SearchInputProps = Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
    value: string;
    onValueChange: (value: string) => void;
    /** Accessible name of the field, e.g. "搜索房间". */
    label: string;
    /** Accessible name of the clear button, e.g. "清除搜索". */
    clearLabel: string;
    /** A key that moves focus here from anywhere on the page; "/" is the site's convention. */
    shortcutKey?: string;
    /** Sits between the field and the clear button, e.g. "12 个结果". */
    count?: React.ReactNode;
    className?: string;
};

function SearchInput({value, onValueChange, label, clearLabel, shortcutKey, count, className, disabled, ...props}: SearchInputProps) {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    React.useEffect(() => {
        if (!shortcutKey || disabled) return;
        function onKeyDown(event: KeyboardEvent) {
            if (event.key !== shortcutKey || event.ctrlKey || event.metaKey || event.altKey) return;
            // A key that focuses a field must not steal the key from someone who is already typing.
            const active = document.activeElement;
            if (active instanceof HTMLElement && (active.isContentEditable || active.matches('input,textarea,select'))) return;
            event.preventDefault();
            inputRef.current?.focus();
            inputRef.current?.select();
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [shortcutKey, disabled]);
    return (
        <InputGroup
            data-slot="search-input"
            disabled={disabled}
            className={cn('w-full', className)}
            leading={<Search aria-hidden="true" />}
            trailing={
                <>
                    {count}
                    {value !== '' && (
                        <button
                            type="button"
                            data-slot="search-input-clear"
                            aria-label={clearLabel}
                            disabled={disabled}
                            onClick={() => {
                                onValueChange('');
                                inputRef.current?.focus();
                            }}
                            className="flex size-5 items-center justify-center rounded-key text-fg-3 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent"
                        >
                            <X className="size-3.5" />
                        </button>
                    )}
                </>
            }
        >
            <Input
                ref={inputRef}
                type="search"
                aria-label={label}
                value={value}
                disabled={disabled}
                onChange={event => onValueChange(event.target.value)}
                className="[&::-webkit-search-cancel-button]:appearance-none"
                {...props}
            />
        </InputGroup>
    );
}

export {SearchInput};
