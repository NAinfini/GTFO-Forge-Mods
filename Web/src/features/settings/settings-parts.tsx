import type {ReactNode} from 'react';
import type {LucideIcon} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {setPreference, type Preferences} from '../../shared/lib/preferences.ts';
import {cn} from '../../shared/lib/utils.ts';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {Slider} from '../../shared/ui/slider.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';

// 设置页各段共用的零件：一段一张卡片，一项一行，改了立刻生效。

export function update(key: keyof Preferences, value: unknown) {
    try {
        setPreference(key, value);
    } catch {
        notify(t('settings.storageError'));
    }
}

/** 设置页的一段。`id` 是锚点：别处的入口用 /settings#<id> 直接落到这一段。 */
export function Group({id, icon: Icon, title, status, children}: {id: string; icon: LucideIcon; title: string; status?: ReactNode; children: ReactNode}) {
    return (
        <section id={id} className="min-w-0 scroll-mt-4 rounded-overlay border border-line bg-panel px-6 py-5 max-[600px]:px-4">
            <h2 className="m-0 mb-1 flex items-center gap-2.5 text-section text-fg-1">
                <Icon aria-hidden="true" className="size-5 shrink-0 text-fg-3" />
                {title}
                {status && <span className="ml-auto">{status}</span>}
            </h2>
            <div className="divide-y divide-line">{children}</div>
        </section>
    );
}
/** 一项设置一行：左边名字，右边控件。名字下面的 `sub` 是这一项现在的值或状态；右边不是单个控件时不给 `id`。 */
export function Row({id, label, help, sub, children}: {id?: string; label: string; help?: string; sub?: ReactNode; children?: ReactNode}) {
    return (
        <div className="flex min-h-14 items-center justify-between gap-6 py-2.5">
            <span className={cn('grid min-w-0 gap-0.5', sub && 'flex-1')}>
                <span className="flex min-w-0 items-center gap-1.5">
                    {id ? (
                        <label id={id + '-label'} htmlFor={id} className="text-ui text-fg-1">
                            {label}
                        </label>
                    ) : (
                        <span className="text-ui text-fg-1">{label}</span>
                    )}
                    {help && <FieldHelp text={help} label={t('sharedUi.help.label')} />}
                </span>
                {sub && <span className="min-w-0 text-ui-sm text-fg-3 wrap-anywhere">{sub}</span>}
            </span>
            {children}
        </div>
    );
}
export function Choice<T extends string | number>({
    id,
    value,
    items,
    disabled,
    onChange
}: {
    id: string;
    value: T;
    items: readonly {value: T; label: string}[];
    disabled?: boolean;
    onChange: (value: T) => void;
}) {
    return (
        <ToggleGroup
            id={id}
            variant="segmented"
            aria-labelledby={id + '-label'}
            disabled={disabled}
            value={[String(value)]}
            onValueChange={([next]) => next !== undefined && onChange(items.find(item => String(item.value) === next)!.value)}
            className="shrink-0"
        >
            {items.map(item => (
                <ToggleGroupItem key={item.value} value={String(item.value)} className="px-3">
                    {item.label}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}
export function Speed({id, label, value, onChange}: {id: string; label: string; value: number; onChange: (value: number) => void}) {
    return (
        <Row id={id} label={label}>
            <span className="flex w-52 min-w-0 items-center gap-3">
                <Slider value={value} min={0.25} max={2} step={0.25} thumbLabels={[label]} onValueChange={next => onChange(Number(next))} />
                <output className="w-11 shrink-0 text-right font-mono text-ui-sm text-fg-2 tabular-nums">{value}×</output>
            </span>
        </Row>
    );
}
