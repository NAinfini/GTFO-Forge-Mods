import type {DragEvent} from 'react';

/** 透明的 1×1 图：原生拖拽残影换成它，浏览器就不再画那张半透明、按缩放截下来的模糊截图。
 *  在浏览器里加载模块时就建好（没加载完的图会让浏览器退回默认残影）；没有 DOM 的环境里不建。 */
let blank: HTMLImageElement | null = null;
const blankImage = (): HTMLImageElement => {
    if (!blank) {
        blank = new Image();
        blank.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    }
    return blank;
};
if (typeof Image !== 'undefined') blankImage();

/** 拖拽时指针下是一个清晰、带高亮边框的图标副本，跟着指针走；被拖的原图标变淡，一眼看出正在拖哪一个。
 *  放下、取消或拖出窗口后松手都会收走副本。 */
export function startDragPreview(event: DragEvent<Element>): void {
    // 有 data-drag-art 的（放置格子的缩略图框）整块复制，保持方形；否则复制里面的模型图标。
    const source = event.currentTarget,
        art = source.querySelector('[data-drag-art],.map-object-icon,img') ?? source;
    const preview = document.createElement('div');
    preview.className = 'map-drag-preview';
    preview.setAttribute('aria-hidden', 'true');
    preview.append(art.cloneNode(true));
    document.body.append(preview);
    source.setAttribute('data-dragging', '');
    const move = (next: {clientX: number; clientY: number}): void => {
        preview.style.transform = `translate(${next.clientX}px,${next.clientY}px)`;
        // 房间命中由 dragover 的目标处理器更新；等该处理器执行后再读，避免拖影落后一个事件。
        queueMicrotask(() => {
            if (!preview.isConnected) return;
            const target = document.elementFromPoint(next.clientX, next.clientY);
            const marked = target?.closest<HTMLElement>('[data-drop-valid]');
            preview.dataset.valid = String(marked ? marked.dataset.dropValid === 'true' : !!target?.closest('[data-drop-target="true"]'));
        });
    };
    const stop = (): void => {
        preview.remove();
        source.removeAttribute('data-dragging');
        document.removeEventListener('dragover', move, true);
        document.removeEventListener('drop', stop, true);
        document.removeEventListener('dragend', stop, true);
    };
    move(event);
    document.addEventListener('dragover', move, true);
    document.addEventListener('drop', stop, true);
    document.addEventListener('dragend', stop, true);
    event.dataTransfer.setDragImage(blankImage(), 0, 0);
}
