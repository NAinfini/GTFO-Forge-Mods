import * as React from 'react';
import {cardVariants} from '@/shared/ui/card.tsx';
import {cn} from '@/shared/lib/utils.ts';
import type {LucideIcon} from 'lucide-react';
import type {Tone} from '@/shared/visual/tone.ts';
import {IconTile} from '@/shared/visual/pieces.tsx';
import {FieldHelp} from '@/shared/ui/field-help.tsx';
import {t} from '@/shared/i18n/i18n.ts';

// 设置与账号共用分区：图标、标题和说明，正文一行一件事。

type SettingsSectionProps = Omit<React.ComponentProps<'section'>, 'title'> & {
    title: React.ReactNode;
    /** 标题左边的图标，已经是渲染好的元素。 */
    icon?: React.ReactNode;
    /** 标题下面一句话，说明这一块管的是什么。 */
    description?: React.ReactNode;
    /** 整块的按钮，排在标题行右端。 */
    actions?: React.ReactNode;
    /** 目录跳到这一块时，边框点亮。 */
    current?: boolean;
};

function SettingsSection({title, icon, description, actions, current, className, children, ...props}: SettingsSectionProps) {
    const titleId = React.useId();
    return (
        <section
            data-slot="settings-section"
            aria-labelledby={titleId}
            data-current={current || undefined}
            className={cn(
                cardVariants({padding: 'none'}),
                'scroll-mt-20 gap-4 bg-panel p-[clamp(20px,3vw,32px)] shadow-e1 data-current:border-accent data-current:bg-accent-soft max-[600px]:p-5',
                className
            )}
            {...props}
        >
            <div className="flex min-w-0 items-start gap-3">
                {/* 分区不是内容种类：标题前的图标是中性的，帮读者认出这一块，不带含义色。 */}
                {icon && (
                    <span aria-hidden="true" className="mt-0.5 flex shrink-0 text-fg-3 [&>svg]:size-5">
                        {icon}
                    </span>
                )}
                <div className="grid min-w-0 flex-1 gap-1">
                    <h2 id={titleId} className="m-0 text-section text-fg-1">
                        {title}
                    </h2>
                    {description && <p className="m-0 max-w-[65ch] text-ui-sm text-fg-2">{description}</p>}
                </div>
                {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
            </div>
            <div className="grid min-w-0">{children}</div>
        </section>
    );
}

/** 块里一行之间的分隔：头尾不留多余的线和内边距。 */
const settingsRow = 'border-b border-line py-4 first:pt-0 last:border-b-0 last:pb-0';

type SettingsRowProps = React.ComponentProps<'div'> & {
    label: React.ReactNode;
    /** 控件的 id：整行的名字就是这个控件的 `<label>`。 */
    htmlFor?: string;
    /** 一句补充，放进名字旁的 ⓘ，不在名字下面常驻。 */
    help?: string;
};

/** 一件事一行：左边名字（有补充时带 ⓘ），右边一个控件。 */
function SettingsRow({label, htmlFor, help, className, children, ...props}: SettingsRowProps) {
    return (
        <div
            data-slot="settings-row"
            className={cn(
                settingsRow,
                'flex min-h-14 items-center justify-between gap-7 max-[760px]:gap-5 max-[600px]:flex-col max-[600px]:items-stretch max-[600px]:gap-3',
                className
            )}
            {...props}
        >
            <div className="flex min-w-0 items-center gap-1.5">
                <label htmlFor={htmlFor} className="text-ui font-semibold text-fg-1">
                    {label}
                </label>
                {help && <FieldHelp text={help} label={t('sharedUi.help.label')} />}
            </div>
            <div className="flex min-w-[150px] flex-[0_1_220px] justify-end max-[600px]:min-w-0 max-[600px]:flex-auto max-[600px]:justify-start [&>*]:w-full [&>*]:max-w-[220px] max-[600px]:[&>*]:max-w-none">
                {children}
            </div>
        </div>
    );
}

type SettingsBlockProps = Omit<React.ComponentProps<'div'>, 'title'> & {
    /** 小标题；等宽大写，后面拖一条蚀刻线，和站里其他小节抬头一个写法。 */
    title?: React.ReactNode;
    /** 小标题右端的一行状态，例如占用了多少空间。 */
    status?: React.ReactNode;
    /** 小标题前的图标：这一块管的是哪种东西。只有这一块对应一种内容（Rundown、装备、模型）时才给 tone，否则中性。 */
    icon?: LucideIcon;
    tone?: Tone;
};

/** 占满整行的一块：一段说明加一排按钮，控件排不进右边那一列时用它。 */
function SettingsBlock({title, status, icon, tone = 'neutral', className, children, ...props}: SettingsBlockProps) {
    return (
        <div data-slot="settings-block" className={cn(settingsRow, 'grid gap-2 py-6', className)} {...props}>
            {(title != null || status != null) && (
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                    {title != null && (
                        <h3
                            className={cn(
                                'm-0 flex shrink-0 items-center gap-2',
                                icon ? 'text-ui font-semibold text-fg-1' : 'font-mono text-eyebrow text-fg-3 uppercase'
                            )}
                        >
                            {icon && <IconTile icon={icon} tone={tone} size="sm" />}
                            {title}
                        </h3>
                    )}
                    <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-etch" />
                    {status != null && (
                        <span className="min-w-0 font-mono text-eyebrow text-fg-4 tabular-nums max-[600px]:w-full" data-field="usage">
                            {status}
                        </span>
                    )}
                </div>
            )}
            {children}
        </div>
    );
}

/** 一块里成排的按钮：窄屏时每个按钮自己占一行。 */
function SettingsActions({className, ...props}: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="settings-actions"
            className={cn(
                'mt-1 flex flex-wrap items-center gap-2 max-[600px]:items-stretch max-[600px]:[&>[data-slot=button]:not([data-size=icon])]:flex-[1_1_100%]',
                className
            )}
            {...props}
        />
    );
}

export {SettingsSection, SettingsRow, SettingsBlock, SettingsActions};
