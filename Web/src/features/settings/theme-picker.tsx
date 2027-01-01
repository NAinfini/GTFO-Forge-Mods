import {useSyncExternalStore} from 'react';
import {Radio} from '@base-ui/react/radio';
import {RadioGroup} from '@/shared/ui/radio-group.tsx';
import {t} from '../../shared/i18n/i18n.ts';

const themeSnapshot = () => document.documentElement.dataset.themePreference || 'dark';
const subscribeTheme = (callback: () => void) => {
    window.addEventListener('forge-theme-changed', callback);
    return () => window.removeEventListener('forge-theme-changed', callback);
};

// Fixed swatches of the two real themes; they describe the themes, so they are not theme tokens themselves.
const swatch: Record<string, string[]> = {dark: ['#0C1013', '#171E22', '#F2A93B', '#38444A'], light: ['#F4F5F1', '#FFFFFF', '#845808', '#D7DCD5']};
const paint = (theme: string, index: number) =>
    theme === 'system' ? `linear-gradient(105deg,${swatch.dark[index]} 0 49%,${swatch.light[index]} 51% 100%)` : swatch[theme][index];
/** 深色、浅色、跟随系统三张小样，点了立刻换。 */
export function ThemePicker({labelledBy}: {labelledBy: string}) {
    const theme = useSyncExternalStore(subscribeTheme, themeSnapshot);
    return (
        <RadioGroup
            aria-labelledby={labelledBy}
            value={theme}
            onValueChange={value => window.dispatchEvent(new CustomEvent('forge-theme-request', {detail: value}))}
            className="grid w-full grid-cols-3 gap-3 max-[600px]:gap-2"
        >
            {['dark', 'light', 'system'].map(value => (
                <Radio.Root
                    key={value}
                    value={value}
                    data-slot="radio-group-item"
                    className="group grid min-w-0 cursor-pointer gap-2 rounded-md border border-line bg-page p-2 text-left outline-none transition-colors duration-(--ui-dur-fast) hover:border-accent hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-checked:border-accent data-checked:bg-accent-soft max-[600px]:p-1.5"
                >
                    <span
                        aria-hidden="true"
                        className="grid h-[90px] grid-cols-[22px_1fr] grid-rows-3 gap-2 rounded-sm border p-3 max-[600px]:h-14 max-[600px]:grid-cols-[10px_1fr] max-[600px]:gap-1 max-[600px]:p-1.5"
                        style={{background: paint(value, 0), borderColor: value === 'system' ? '#38444A' : swatch[value][3]}}
                    >
                        <span className="row-span-3 rounded-[3px]" style={{background: paint(value, 1)}} />
                        {[2, 3, 3].map((index, key) => (
                            <i key={key} className="block rounded-[3px]" style={{background: paint(value, index)}} />
                        ))}
                    </span>
                    <span className="px-0.5 pb-0.5 text-ui-sm font-semibold text-fg-2 group-data-checked:text-fg-1">{t('settings.' + value)}</span>
                </Radio.Root>
            ))}
        </RadioGroup>
    );
}
