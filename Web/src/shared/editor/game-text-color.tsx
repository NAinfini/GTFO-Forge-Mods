import {Eraser} from 'lucide-react';
import {useEffect, useRef, type ComponentProps, type MouseEvent} from 'react';
import {t} from '../i18n/i18n.ts';
import {IconButton} from '../ui/button.tsx';
import {gameTextColors, gameTextSpans} from '../../forge/game-rich-text.ts';

/** 游戏里的富文本：`<color=…>` 按颜色画出来，其余标签去掉。 */
export function GameText({text, className = 'map-door-lock-preview', ...props}: {text: string} & Omit<ComponentProps<'p'>, 'children'>) {
    return (
        <p className={className} {...props}>
            {gameTextSpans(text).map((part, index) => (
                <span key={index} style={part.color ? {color: part.color} : undefined}>
                    {part.text}
                </span>
            ))}
        </p>
    );
}

const keepSelection = (event: MouseEvent) => event.preventDefault();

/** 选中一段文字后点颜色：包上原版 `<color=…>` 标签；橡皮擦去掉选区里的颜色。自定义颜色在选色器关闭时应用。 */
export function GameColorBar({onColor}: {onColor: (color: string | null) => void}) {
    const picker = useRef<HTMLInputElement>(null),
        apply = useRef(onColor);
    apply.current = onColor;
    useEffect(() => {
        const input = picker.current;
        if (!input) return;
        const change = () => apply.current(input.value);
        input.addEventListener('change', change);
        return () => input.removeEventListener('change', change);
    }, []);
    return (
        <div role="group" aria-label={t('mapShell.textColor.label')} className="flex flex-wrap items-center gap-1" data-text-color-bar="">
            {gameTextColors.map(color => (
                <button
                    key={color.name}
                    type="button"
                    title={t('mapShell.textColor.' + color.name.replace('#', 'c'))}
                    aria-label={t('mapShell.textColor.' + color.name.replace('#', 'c'))}
                    data-text-color={color.name}
                    className="size-4 shrink-0 cursor-pointer rounded-full border border-line-strong outline-none focus-visible:outline-2 focus-visible:outline-accent"
                    style={{backgroundColor: color.css}}
                    onMouseDown={keepSelection}
                    onClick={() => onColor(color.name)}
                />
            ))}
            <input
                ref={picker}
                type="color"
                defaultValue="#ffffff"
                aria-label={t('mapShell.textColor.custom')}
                title={t('mapShell.textColor.custom')}
                data-text-color="custom"
                style={{width: 20, height: 20, padding: 0, flex: 'none'}}
                className="shrink-0 cursor-pointer rounded border border-line-strong bg-transparent"
            />
            <IconButton
                size="icon-xs"
                className="text-fg-3"
                icon={<Eraser />}
                label={t('mapShell.textColor.clear')}
                data-text-color="clear"
                onMouseDown={keepSelection}
                onClick={() => onColor(null)}
            />
        </div>
    );
}
