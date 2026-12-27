import * as React from 'react';
import {cn} from '../lib/utils.ts';
import {Kbd} from './kbd.tsx';
import {ToggleGroup, ToggleGroupItem} from './toggle-group.tsx';
import {Toolbar, ToolbarSeparator} from './toolbar.tsx';

// 3D 视口上的两条工具条，装备、房间、模型（以及敌人）工坊共用同一位置和写法：
// 底部正中是变换工具（图标 + 名字 + 快捷键，视口窄了只留图标），后面跟吸附这类工具开关；
// 右上角是只动镜头或显示的视角条（视角、看全部、对比原版、视图菜单）。
// 两条都要放在带 `@container` 的视口容器里，窄屏按视口宽度而不是页面宽度收起文字。

export interface ViewportToolOption<T extends string> {
    value: T;
    label: string;
    icon: React.ReactNode;
    /** 单键快捷键，如 W。 */
    shortcut: string;
    disabled?: boolean;
}

export function ViewportTools<T extends string>({
    label,
    tools,
    value,
    onValueChange,
    children,
    className
}: {
    label: string;
    tools: readonly ViewportToolOption<T>[];
    value: T;
    onValueChange: (value: T) => void;
    /** 分隔线后面的开关，例如坐标轴、吸附。 */
    children?: React.ReactNode;
    className?: string;
}) {
    return (
        <Toolbar
            label={label}
            data-viewport-tools=""
            className={cn(
                'absolute bottom-3 left-1/2 z-(--ui-z-floating) max-w-[calc(100%-1.5rem)] -translate-x-1/2 bg-[color-mix(in_oklab,var(--ui-bg-chrome)_94%,transparent)] backdrop-blur-md',
                className
            )}
        >
            <ToggleGroup
                size="sm"
                variant="segmented"
                value={[value]}
                className="border-0 bg-transparent p-0"
                onValueChange={next => {
                    const chosen = next[0] as T | undefined;
                    if (chosen) onValueChange(chosen);
                }}
            >
                {tools.map(tool => (
                    <ToggleGroupItem
                        key={tool.value}
                        value={tool.value}
                        disabled={tool.disabled}
                        aria-label={tool.label}
                        aria-keyshortcuts={tool.shortcut}
                        data-viewport-tool={tool.value}
                        className="min-w-0 gap-1.5 px-2.5 @max-[760px]:gap-1 @max-[760px]:px-1.5"
                    >
                        {tool.icon}
                        <span className="@max-[760px]:hidden">{tool.label}</span>
                        <Kbd className="border-0 bg-transparent px-0 text-fg-3 shadow-none @max-[760px]:hidden">{tool.shortcut}</Kbd>
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
            {children != null && (
                <>
                    <ToolbarSeparator />
                    {children}
                </>
            )}
        </Toolbar>
    );
}

/** 右上角视角条。`after` 放在条外右侧（例如房间的视图菜单）。 */
export function ViewportViewBar({label, children, after, className}: {label: string; children: React.ReactNode; after?: React.ReactNode; className?: string}) {
    return (
        <div
            className={cn(
                'pointer-events-auto absolute top-3 right-3 z-(--ui-z-floating) flex max-w-[calc(100%-1.5rem)] shrink-0 items-center gap-2',
                className
            )}
            data-viewport-view-bar=""
        >
            <Toolbar label={label}>{children}</Toolbar>
            {after}
        </div>
    );
}
