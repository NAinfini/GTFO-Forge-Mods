/** Read during resize delivery; write the shared layout variable in one owned frame. */
export function observeHeaderHeight(node: HTMLElement, style: CSSStyleDeclaration): () => void {
    let pending: number | null = null,
        closed = false;
    const update = () => {
        pending = null;
        if (closed) return;
        const height = node.getBoundingClientRect().height;
        if (!Number.isFinite(height) || height <= 0) return;
        const value = height + 'px';
        if (style.getPropertyValue('--ui-shell-header-h') !== value) style.setProperty('--ui-shell-header-h', value);
    };
    const observer = new ResizeObserver(() => {
        if (!closed && pending === null) pending = requestAnimationFrame(update);
    });
    // The observer's first delivery measures the header once it has been laid out; measuring here would force the page's
    // first layout inside the render that mounts the shell. Until then the variable falls back to its CSS default, the header's height.
    style.removeProperty('--ui-shell-header-h');
    observer.observe(node);
    return () => {
        if (closed) return;
        closed = true;
        observer.disconnect();
        if (pending !== null) cancelAnimationFrame(pending);
        pending = null;
    };
}
