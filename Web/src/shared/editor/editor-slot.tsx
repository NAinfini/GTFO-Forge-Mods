import * as React from 'react';
import {cn} from '../lib/utils.ts';

/** 换栏时移动同一个挂载点，保留输入草稿和画布。 */
export function useHost(name: string): HTMLDivElement {
    const [host] = React.useState(() => {
        const node = globalThis.document.createElement('div');
        node.dataset.editorHost = name;
        node.className = 'flex min-h-0 min-w-0 flex-1 flex-col';
        return node;
    });
    return host;
}
export function Slot({
    host,
    target,
    className,
    style
}: {
    host: HTMLDivElement;
    target?: HTMLDivElement | null;
    className?: string;
    style?: React.CSSProperties;
}) {
    const ref = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        const cell = target ?? ref.current!;
        cell.appendChild(host);
        return () => {
            if (host.parentNode === cell) cell.removeChild(host);
        };
    }, [host, target]);
    return target ? null : <div ref={ref} style={style} className={cn('flex min-h-0 min-w-0 flex-col', className)} />;
}
