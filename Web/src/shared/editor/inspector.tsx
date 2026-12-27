import * as React from 'react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Ellipsis, PanelRightClose} from 'lucide-react';
import {IconButton} from '../ui/button.tsx';
import {Empty} from '../ui/empty.tsx';
import {FieldHelp} from '../ui/field-help.tsx';
import {Input} from '../ui/input.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuActionItems, type MenuAction} from '../ui/menu.tsx';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../ui/tabs.tsx';
import {useRevealActiveTab, useScrollMemory} from './scroll-memory.ts';

// 右栏：当前对象的唯一编辑处（FORGE-FRAMEWORK §3.6、§4.5 W1）。每种对象的页由编辑器定义给出，页名只有
// 这几种，文字在这里统一；三个工坊都用「设置 / 触发 / 关联」，设置分类在同一内容区切换。
// 设置多的对象在一页里分组，不另开页签。标题下标出类型和几条事实（随机或定点、所在区域……）。

export type InspectorPageId = 'appearance' | 'values' | 'abilities' | 'settings' | 'triggers' | 'relations';

interface InspectorSection {
    id: InspectorPageId;
    label: string;
    render: () => React.ReactNode;
}

export interface InspectorPage {
    id: InspectorPageId;
    render: () => React.ReactNode;
    /** 设置里的平级分类，外部字段定位仍使用分类的 id。 */
    sections?: readonly InspectorSection[];
    /** 页名后的数字，例如「触发」页上挂了几条。 */
    count?: number;
}

/** 抬头里直接改名：改了就生效（一串连续输入并成一笔撤销），失焦时 `onCommit` 封口。 */
interface InspectorRename {
    value: string;
    onValueChange: (value: string) => void;
    onCommit?: () => void;
    /** 输入框的读屏名字，例如「零件名称」。 */
    label: string;
    placeholder?: string;
    maxLength?: number;
    required?: boolean;
    disabled?: boolean;
    /** 刚新建的对象：抬头一出现就把光标放进名字里。 */
    autoFocus?: boolean;
    /** 问题定位指向的字段 id（`editorField`）。 */
    field?: string;
    /** 测试与页面样式的钩子，例如 `{'data-room-name-input':''}`。 */
    data?: Record<`data-${string}`, string>;
}

/** 右栏抬头：选中的是什么，以及对它整体能做的事。 */
export interface SelectedObject {
    /** 种类，例如「门」「终端」。 */
    type: string;
    name: string;
    /** 跟在种类后面的几条事实，例如「定点」「B2 区」。 */
    facts?: readonly string[];
    /** 种类的小图标。 */
    icon?: React.ReactNode;
    /** 给了就在抬头里直接改名，面板里不再另放名称字段。 */
    rename?: InspectorRename | React.ReactElement;
    /** 这是什么、做什么：名字旁一个说明标记，悬停或点开看；面板里不另放说明段落。 */
    help?: React.ReactNode;
    /** 抬头「⋯」里的对象动作：复制、删除、在 3D 中看、定位、恢复原版……危险项自动排在最后。 */
    menu?: readonly MenuAction[];
}

/** 字段的定位标记：问题里的字段 id 指向带这个属性的元素，点问题时外壳把它滚到眼前并聚焦。 */
const EDITOR_FIELD_ATTRIBUTE = 'data-editor-field';

/** 挂到字段外层元素上：`<div {...editorField('health')}>…</div>`。 */
export function editorField(id: string): {[EDITOR_FIELD_ATTRIBUTE]: string} {
    return {[EDITOR_FIELD_ATTRIBUTE]: id};
}

const FOCUSABLE = 'input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** 在右栏里找到字段、滚到中间、聚焦它能输入的那一格，并短暂标亮整行。找不到时返回 false。 */
export function focusEditorField(container: HTMLElement | null, field: string): boolean {
    if (!container) return false;
    const target = [...container.querySelectorAll<HTMLElement>('[' + EDITOR_FIELD_ATTRIBUTE + ']')].find(
        element => element.getAttribute(EDITOR_FIELD_ATTRIBUTE) === field
    );
    if (!target) return false;
    for (let parent = target.parentElement; parent && parent !== container; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    target.scrollIntoView({block: 'center'});
    // 先找能填的控件（输入框、下拉框），字段里排在前面的「参数说明」之类按钮不抢焦点。
    const control = target.matches(FOCUSABLE)
        ? target
        : (target.querySelector<HTMLElement>(
              'input:not([type=hidden]):not(:disabled),select:not(:disabled),textarea:not(:disabled),[role=combobox]:not([aria-disabled=true])'
          ) ?? target.querySelector<HTMLElement>(FOCUSABLE));
    control?.focus({preventScroll: true});
    target.dataset.located = 'true';
    window.setTimeout(() => {
        delete target.dataset.located;
    }, 1600);
    return true;
}

export interface InspectorColumnProps {
    header: SelectedObject | null;
    pages: readonly InspectorPage[];
    page: InspectorPageId | null;
    onPage: (page: InspectorPageId) => void;
    /** 更多选中的个数（多选时抬头写「+N」）。 */
    more?: number;
    className?: string;
    ref?: React.Ref<HTMLElement>;
    /** 给出时有「收起检查器」：有抬头在抬头右端，没有抬头在页签条右端或单独一条窄栏，选没选东西都能收。 */
    onCollapse?: () => void;
    /** 现在看的是哪个对象：每个页签记住自己的滚动位置，换了对象就都从顶上开始。 */
    subject?: string | null;
    /** 没有页可看（什么都没选）时的作品概览，由各工坊填；不给时写「没有选中东西」。 */
    overview?: React.ReactNode;
}

/** 右栏抬头（面板头）：图标、种类与事实一行、名字（可以直接改）、「⋯」对象菜单。面板顶部不放说明段落；
 *  对象级动作只在「⋯」里，面板里不再有整行文字按钮。 */
function InspectorHeader({header, more, collapse}: {header: SelectedObject; more: number; collapse?: React.ReactNode}) {
    const rename = header.rename;
    return (
        <header data-slot="editor-inspector-header" className="flex min-w-0 shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
            {header.icon != null && (
                <span
                    aria-hidden="true"
                    data-slot="editor-inspector-icon"
                    className="flex size-[22px] shrink-0 items-center justify-center rounded-key bg-raised text-fg-2 [&_svg:not([class*='size-'])]:size-3.5"
                >
                    {header.icon}
                </span>
            )}
            <div className="min-w-0 flex-1 @min-[400px]/inspector:flex @min-[400px]/inspector:items-center @min-[400px]/inspector:gap-2">
                <div
                    data-slot="editor-inspector-type"
                    className="truncate text-ui-sm text-fg-3 @min-[400px]/inspector:order-last @min-[400px]/inspector:max-w-[40%]"
                >
                    {[header.type, ...(header.facts ?? [])].join(' · ')}
                </div>
                <h2 className="m-0 flex min-w-0 flex-1 items-center gap-1.5 text-section text-fg-1">
                    {React.isValidElement(rename) ? (
                        rename
                    ) : rename ? (
                        <span className="min-w-0 flex-1" {...(rename.field ? editorField(rename.field) : {})}>
                            <Input
                                {...rename.data}
                                aria-label={rename.label}
                                value={rename.value}
                                placeholder={rename.placeholder}
                                maxLength={rename.maxLength}
                                required={rename.required}
                                disabled={rename.disabled}
                                autoFocus={rename.autoFocus}
                                aria-invalid={rename.required && !rename.value.trim() ? true : undefined}
                                onChange={event => rename.onValueChange(event.target.value)}
                                onBlur={rename.onCommit}
                                onKeyDown={event => {
                                    if (event.key === 'Enter') {
                                        event.currentTarget.blur();
                                    }
                                }}
                                className="-mx-1 h-7 w-[calc(100%+0.5rem)] border-transparent bg-transparent px-1 text-section font-semibold hover:border-line focus-visible:border-line-strong focus-visible:bg-raised disabled:opacity-100 aria-invalid:border-danger"
                            />
                        </span>
                    ) : (
                        <span className="min-w-0 truncate">{header.name}</span>
                    )}
                    {header.help != null && <FieldHelp text={header.help} />}
                    {more > 0 && <span className="shrink-0 text-ui-sm font-normal tabular-nums text-fg-3">{t('editorShell.moreSelected', {count: more})}</span>}
                </h2>
            </div>
            {header.menu != null && header.menu.length > 0 && (
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={<IconButton size="icon-sm" label={t('editorShell.moreActions')} icon={<Ellipsis />} data-slot="editor-inspector-menu" />}
                    />
                    <DropdownMenuContent align="end">
                        <MenuActionItems actions={header.menu} />
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {collapse}
        </header>
    );
}

/** 右栏本体：面板头、带文字的页签、一页的内容。滚动只发生在页内容里；页内容留 12px 边，标签与面板头左缘对齐。 */
export function InspectorColumn({header, pages, page, onPage, more = 0, className, ref, onCollapse, subject = null, overview}: InspectorColumnProps) {
    const current = pages.find(entry => entry.id === page) ?? pages.find(entry => entry.sections?.some(section => section.id === page)) ?? pages[0];
    const section = current?.sections?.find(entry => entry.id === page) ?? current?.sections?.[0];
    // 各页签共用一个滚动容器；每页（设置里的每个分类）记住自己的位置，换页签不把上一页的位置带过去。
    // 滚动容器是定位容器（relative）：表单控件里绝对定位的隐藏输入框跟着内容滚、被它裁掉，不再撑出外壳。
    const scroll = useScrollMemory<HTMLDivElement>(current ? current.id + (section ? '/' + section.id : '') : '', subject);
    const tabs = useRevealActiveTab<HTMLDivElement>(current?.id ?? '');
    // 收起键不靠抬头：什么都没选（没有抬头）时，有页签就放在页签条右端，没有页签就单独一条窄栏。
    const collapse = onCollapse && (
        <IconButton
            size="icon-sm"
            data-slot="editor-inspector-collapse"
            label={t('editorShell.collapseInspector')}
            icon={<PanelRightClose />}
            onClick={onCollapse}
        />
    );
    const pageTabs = current != null && pages.length > 1;
    return (
        <section
            ref={ref}
            data-slot="editor-inspector"
            aria-label={t('editorShell.inspector')}
            className={cn(
                '@container/inspector flex h-full min-h-0 w-full min-w-0 flex-col bg-panel [&_[data-located=true]]:rounded-control [&_[data-located=true]]:bg-accent-soft',
                className
            )}
        >
            {header && <InspectorHeader header={header} more={more} collapse={collapse} />}
            {!header && collapse && !pageTabs && (
                <div data-slot="editor-inspector-bar" className="flex h-9 shrink-0 items-center gap-2 border-b border-line pr-2 pl-3">
                    <h2 className="m-0 min-w-0 flex-1 truncate text-ui font-semibold text-fg-1">
                        {current ? t('editorShell.page.' + current.id) : t('editorShell.inspector')}
                    </h2>
                    {collapse}
                </div>
            )}
            {current ? (
                <Tabs
                    value={current.id}
                    onValueChange={value => {
                        const next = pages.find(entry => entry.id === value);
                        onPage(next?.sections?.[0]?.id ?? (value as InspectorPageId));
                    }}
                    className="flex min-h-0 flex-1 flex-col gap-0"
                >
                    {/* 只有一页时不画页签条：一个页签没有可切换的东西（行为工坊的右栏只有「设置」）。 */}
                    {pageTabs && (
                        <div className="flex min-w-0 shrink-0 items-center border-b border-line">
                            <TabsList
                                ref={tabs}
                                aria-label={t('editorShell.inspectorPages')}
                                className="min-w-0 flex-1 px-2 data-[orientation=horizontal]:border-b-0"
                            >
                                {pages.map(entry => (
                                    <TabsTrigger key={entry.id} value={entry.id}>
                                        {t('editorShell.page.' + entry.id)}
                                        {entry.count != null && entry.count > 0 && <span className="text-ui-sm tabular-nums text-fg-3">{entry.count}</span>}
                                    </TabsTrigger>
                                ))}
                            </TabsList>
                            {!header && collapse && <div className="flex shrink-0 items-center pr-2">{collapse}</div>}
                        </div>
                    )}
                    <TabsContent
                        ref={scroll.ref}
                        onScroll={scroll.onScroll}
                        value={current.id}
                        data-slot="editor-inspector-page"
                        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 focus-visible:-outline-offset-2"
                    >
                        {section && current.sections ? (
                            <Tabs size="sm" value={section.id} onValueChange={value => onPage(value as InspectorPageId)} className="min-w-0 gap-3">
                                <TabsList aria-label={t('editorShell.settingsSections')} className="w-full min-w-0 shrink-0 overflow-x-auto">
                                    {current.sections.map(entry => (
                                        <TabsTrigger key={entry.id} value={entry.id}>
                                            {entry.label}
                                        </TabsTrigger>
                                    ))}
                                </TabsList>
                                <TabsContent value={section.id} className="min-w-0">
                                    {section.render()}
                                </TabsContent>
                            </Tabs>
                        ) : (
                            current.render()
                        )}
                    </TabsContent>
                </Tabs>
            ) : overview != null ? (
                <div data-slot="editor-inspector-overview" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
                    {overview}
                </div>
            ) : (
                <Empty variant="inline" title={t('editorShell.nothingSelected')} />
            )}
        </section>
    );
}
