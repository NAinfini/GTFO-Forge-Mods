import {Languages, Trash2} from 'lucide-react';
import {readTextResource, singleTextResource, textLanguages, type TextLanguage, type TextResourceContract, textLanguageOf} from '../../forge/text-resource.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '../../shared/ui/collapsible.tsx';
import {Textarea} from '../../shared/ui/input.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../shared/ui/menu.tsx';
import {SelectField} from '../../shared/ui/select.tsx';

/** 多语言文字（牌子、提示、标签、计数模板）。只有一种语言时就是一个输入框；有几种语言时每种一节，只展开当前语言（站点语言有这一种就用它，
 *  否则是主语言），其余折叠，标题行写出开头几个字。不会自动翻译。 */
export function LogicTextField({
    value,
    label,
    disabled = false,
    onChange
}: {
    value: TextResourceContract | undefined;
    label: string;
    disabled?: boolean;
    onChange: (value: TextResourceContract) => void;
}) {
    const locale = useLanguage();
    const own: TextLanguage = textLanguageOf(locale);
    const text = value === undefined ? singleTextResource('', own) : readTextResource(value);
    const name = (language: TextLanguage) => t('logic.textLanguage.' + language);
    // The main language leads; the others follow in the game's order.
    const present = [text.primaryLanguage, ...textLanguages.filter(language => language !== text.primaryLanguage && Object.hasOwn(text.texts, language))];
    const write = (language: TextLanguage, copy: string) => onChange({...text, texts: {...text.texts, [language]: copy}});
    const expanded = Object.hasOwn(text.texts, own) ? own : text.primaryLanguage;
    const area = (language: TextLanguage) => (
        <Textarea
            rows={3}
            aria-label={present.length > 1 ? label + ' · ' + name(language) : label}
            disabled={disabled}
            spellCheck={false}
            value={text.texts[language] ?? ''}
            onChange={event => write(language, event.target.value)}
        />
    );
    const adding = (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <IconButton
                        label={t('logic.textAddLanguage')}
                        icon={<Languages aria-hidden="true" className="size-4" />}
                        disabled={disabled}
                        size="icon-sm"
                    />
                }
            />
            <DropdownMenuContent align="end">
                {textLanguages.map(language => (
                    <DropdownMenuItem key={language} disabled={present.includes(language)} onClick={() => write(language, '')}>
                        {name(language)}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
    if (present.length === 1)
        return (
            <div className="flex min-w-0 items-start gap-1" data-text-resource-field="">
                <div className="min-w-0 flex-1">{area(present[0])}</div>
                {adding}
            </div>
        );
    return (
        <div className="flex min-w-0 flex-col gap-1" data-text-resource-field="">
            <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 whitespace-nowrap text-ui-sm text-fg-3">{t('logic.textPrimary')}</span>
                    <SelectField
                        label={t('logic.textPrimary')}
                        disabled={disabled}
                        value={text.primaryLanguage}
                        items={present.map(language => ({value: language, label: name(language)}))}
                        onValueChange={primary => onChange({...text, primaryLanguage: primary as TextLanguage})}
                    />
                </span>
                {adding}
            </div>
            {present.map(language => (
                <Collapsible key={language} defaultOpen={language === expanded} data-text-language={language}>
                    <div className="flex items-center gap-1">
                        <CollapsibleTrigger className="min-h-8 flex-1">
                            <span className="font-medium text-fg-1">{name(language)}</span>
                            <span className="ml-2 min-w-0 truncate text-ui-sm text-fg-4">{(text.texts[language] ?? '').split('\n')[0]}</span>
                        </CollapsibleTrigger>
                        {language !== text.primaryLanguage && (
                            <IconButton
                                label={t('logic.textRemoveLanguage', {language: name(language)})}
                                icon={<Trash2 aria-hidden="true" className="size-3.5" />}
                                disabled={disabled}
                                size="icon-sm"
                                onClick={() => {
                                    const texts = {...text.texts};
                                    delete texts[language];
                                    onChange({...text, texts});
                                }}
                            />
                        )}
                    </div>
                    <CollapsibleContent>
                        <div className="px-0.5 pb-1.5 pt-0.5">{area(language)}</div>
                    </CollapsibleContent>
                </Collapsible>
            ))}
        </div>
    );
}
