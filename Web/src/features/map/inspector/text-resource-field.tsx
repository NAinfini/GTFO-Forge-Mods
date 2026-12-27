import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Languages, Star, Trash2} from 'lucide-react';
import {
    readTextResource,
    singleTextResource,
    textLanguages,
    type TextLanguage,
    type TextResourceContract,
    textLanguageOf
} from '../../../forge/text-resource.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {setSignPreviewLanguage} from '../../../shared/render/sign-preview-language.ts';
import {Textarea} from '../../../shared/ui/input.tsx';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {GameColorBar, GameText} from '../../../shared/editor/game-text-color.tsx';
import {applyGameColor, hasGameColor} from '../../../forge/game-rich-text.ts';

/** One editor for sign text, messages, labels and counter templates: a segment per written language
 * (the starred one is the fallback when the game language has no text) and one text box for the open
 * segment. The open language is also the language the map preview shows. No translation is generated. */
export function TextResourceField({
    value,
    label,
    disabled = false,
    onChange,
    renderAfterText,
    colors = false
}: {
    value: TextResourceContract | undefined;
    label: string;
    disabled?: boolean;
    colors?: boolean;
    onChange: (value: TextResourceContract) => unknown;
    renderAfterText?: (text: string, onCommit: (text: string) => unknown) => ReactNode;
}) {
    const locale = useLanguage(),
        [adding, setAdding] = useState(false),
        [picked, setPicked] = useState<TextLanguage | null>(null),
        [draft, setDraft] = useState<string | null>(null);
    const text = value === undefined ? singleTextResource('', textLanguageOf(locale)) : readTextResource(value);
    const name = (language: TextLanguage) => t('logic.textLanguage.' + language);
    const present = textLanguages.filter(language => Object.hasOwn(text.texts, language));
    const active = picked !== null && present.includes(picked) ? picked : text.primaryLanguage;
    const write = (language: TextLanguage, copy: string) => onChange({...text, texts: {...text.texts, [language]: copy}});
    const input = useRef<HTMLTextAreaElement | null>(null);
    const copy = text.texts[active] ?? '';
    // 输入中显示的是键入的原文：提交的命令可能把首尾空白修掉，不能让修过的值回灌到正在打字的框里。失焦后再回到外部的值（撤销、助手改动照常刷新）。
    const shown = draft ?? copy;
    const paint = (color: string | null) => {
        const element = input.current;
        if (!element || disabled) return;
        const next = applyGameColor(copy, element.selectionStart, element.selectionEnd, color);
        if (write(active, next.text) === false) return;
        requestAnimationFrame(() => {
            element.focus();
            element.setSelectionRange(next.start, next.end);
        });
    };
    useEffect(() => {
        setSignPreviewLanguage(active);
    }, [active]);
    useEffect(() => () => setSignPreviewLanguage(null), []);
    return (
        <div className="flex min-w-0 flex-col gap-2" data-text-resource-field="">
            <div className="flex min-w-0 items-center gap-1.5">
                <ToggleGroup
                    variant="segmented"
                    size="sm"
                    className="min-w-0 flex-1 overflow-x-auto"
                    aria-label={label}
                    value={[active]}
                    disabled={disabled}
                    onValueChange={values => {
                        const next = values[0] as TextLanguage | undefined;
                        if (next) setPicked(next);
                    }}
                >
                    {present.map(language => (
                        <ToggleGroupItem key={language} value={language}>
                            {name(language)}
                            {language === text.primaryLanguage ? <Star aria-hidden="true" className="fill-current" /> : null}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                <IconButton
                    label={t('logic.textAddLanguage')}
                    icon={<Languages aria-hidden="true" className="size-4" />}
                    disabled={disabled}
                    onClick={() => setAdding(true)}
                />
            </div>
            <Textarea
                ref={input}
                rows={4}
                aria-label={label + ' · ' + name(active)}
                disabled={disabled}
                value={shown}
                spellCheck={false}
                onChange={event => {
                    const typed = event.target.value;
                    if (write(active, typed) !== false) setDraft(typed);
                }}
                onBlur={() => setDraft(null)}
            />
            {colors && !disabled ? <GameColorBar onColor={paint} /> : null}
            {colors && hasGameColor(copy) ? <GameText text={copy} data-text-color-preview="" /> : null}
            {renderAfterText?.(text.texts[active] ?? '', copy => write(active, copy))}
            {active !== text.primaryLanguage ? (
                <div className="flex items-center justify-end gap-1">
                    <IconButton
                        label={t('logic.textPrimary')}
                        icon={<Star aria-hidden="true" className="size-3.5" />}
                        size="icon-sm"
                        disabled={disabled}
                        onClick={() => onChange({...text, primaryLanguage: active})}
                    />
                    <IconButton
                        label={t('logic.textRemoveLanguage', {language: name(active)})}
                        icon={<Trash2 aria-hidden="true" className="size-3.5" />}
                        size="icon-sm"
                        disabled={disabled}
                        onClick={() => {
                            const texts = {...text.texts};
                            delete texts[active];
                            setPicked(null);
                            onChange({...text, texts});
                        }}
                    />
                </div>
            ) : null}
            <DialogShell size="md" open={adding} onOpenChange={setAdding} title={t('logic.textAddLanguage')}>
                <div className="flex flex-col gap-1 p-4">
                    {textLanguages.map(language => (
                        <Button
                            key={language}
                            variant="ghost"
                            className="justify-start"
                            disabled={present.includes(language)}
                            onClick={() => {
                                write(language, '');
                                setPicked(language);
                                setAdding(false);
                            }}
                        >
                            {name(language)}
                        </Button>
                    ))}
                </div>
            </DialogShell>
        </div>
    );
}
