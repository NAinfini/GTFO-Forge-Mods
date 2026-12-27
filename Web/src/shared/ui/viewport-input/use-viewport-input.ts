// React binding for the viewport input controller. The editor passes hit testing, selection state and an action
// handler; the hook owns every pointer, wheel, touch and keyboard listener.

import * as React from 'react';
import type {ViewportInputOptions} from './actions.ts';
import {ViewportInputController, type KeyInput, type PointerInput} from './controller.ts';
import {shortcutSheet, type ShortcutSection} from './shortcuts.ts';

export interface ViewportInput {
    /** The stage element: pointer, wheel, touch and context-menu input. Gets `touch-action: none`. */
    viewportRef: (element: HTMLElement | null) => void;
    /** Optional wider element (the whole editor) whose keyboard shortcuts apply; defaults to the stage. */
    keyboardRef: (element: HTMLElement | null) => void;
    /** The `?` sheet rows for this viewport, generated from the same table the keys are dispatched from. */
    shortcuts: ShortcutSection[];
}

export function isEditableTarget(target: EventTarget | null): boolean {
    if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
    if (target instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit', 'color', 'file', 'image'].includes(target.type);
    if (target instanceof HTMLButtonElement && target.getAttribute('aria-expanded') === 'false') return false;
    return target.getAttribute('role') === 'textbox' || target.getAttribute('role') === 'combobox';
}

function keyInput(event: KeyboardEvent): KeyInput {
    return {
        key: event.key,
        code: event.code,
        shift: event.shiftKey,
        ctrl: event.ctrlKey || event.metaKey,
        alt: event.altKey,
        repeat: event.repeat,
        editable: isEditableTarget(event.target)
    };
}

function bindPointerInput(controller: ViewportInputController, viewport: HTMLElement, keyboard: HTMLElement | null): () => void {
    const point = (event: {clientX: number; clientY: number}) => {
        const rect = viewport.getBoundingClientRect();
        return {x: event.clientX - rect.left, y: event.clientY - rect.top};
    };
    const pointer = (event: PointerEvent): PointerInput => ({
        id: event.pointerId,
        type: event.pointerType === 'touch' ? 'touch' : event.pointerType === 'pen' ? 'pen' : 'mouse',
        button: event.button,
        buttons: event.buttons,
        ...point(event),
        shift: event.shiftKey,
        ctrl: event.ctrlKey || event.metaKey,
        alt: event.altKey
    });
    let menuBlockedUntil = 0;
    // 3D 视口里拖动相机（右键转、中键平移）时锁定并隐藏鼠标：移动量来自锁定后的 movementX/Y，光标不会乱跑；
    // 松开按键、Esc（浏览器收回锁定）、失焦或取消都会解锁，光标回到按下的位置附近。
    let pressAt: {x: number; y: number} | null = null,
        locking = false;
    const isLocked = () => document.pointerLockElement === viewport;
    const unlock = () => {
        pressAt = null;
        locking = false;
        if (isLocked()) document.exitPointerLock();
    };
    const down = (event: PointerEvent) => {
        if (controller.options.mode === '3d' && event.button === 2) menuBlockedUntil = Infinity;
        if (event.pointerType !== 'touch' && !(keyboard ?? viewport).contains(document.activeElement)) viewport.focus({preventScroll: true});
        if (controller.pointerDown(pointer(event))) event.preventDefault();
        pressAt = event.pointerType === 'mouse' ? {x: event.clientX, y: event.clientY} : null;
        // 漫游锁定鼠标时浏览器不许再捕获指针（会抛 InvalidStateError），锁定本身已经把移动都送到这里。
        if (!document.pointerLockElement) viewport.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
        if (isLocked()) return;
        controller.pointerMove(pointer(event));
        if (locking || !pressAt || controller.options.mode !== '3d' || !controller.cameraDragging()) return;
        if (Math.hypot(event.clientX - pressAt.x, event.clientY - pressAt.y) < 3) return;
        locking = true;
        try {
            void Promise.resolve(viewport.requestPointerLock()).catch(() => {
                locking = false;
            });
        } catch {
            locking = false; /* 浏览器不给锁定时照常转视角，光标留在原处。 */
        }
    };
    const up = (event: PointerEvent) => {
        if (event.button === 2) menuBlockedUntil = performance.now() + 400;
        controller.pointerUp(pointer(event));
        unlock();
        if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    };
    // 锁定会让浏览器收回指针捕获，这一下的 lostpointercapture 不是取消。
    const lostCapture = (event: PointerEvent) => {
        if (locking || isLocked()) return;
        cancel(event);
    };
    const cancel = (event: PointerEvent) => {
        menuBlockedUntil = performance.now() + 400;
        unlock();
        controller.pointerCancel(pointer(event));
    };
    const leave = () => controller.pointerLeave();
    const wheel = (event: WheelEvent) => {
        const handled = controller.wheel({
            ...point(event),
            deltaX: event.deltaX,
            deltaY: event.deltaY,
            deltaMode: event.deltaMode,
            shift: event.shiftKey,
            ctrl: event.ctrlKey || event.metaKey
        });
        if (handled) event.preventDefault();
    };
    const dblclick = (event: MouseEvent) => controller.doubleClick(point(event));
    const contextmenu = (event: MouseEvent) => {
        if (controller.contextMenu(point(event))) event.preventDefault();
    };
    const blockMenu = (event: MouseEvent) => {
        if (performance.now() < menuBlockedUntil) event.preventDefault();
    };
    const blurMenu = () => {
        menuBlockedUntil = performance.now() + 400;
        unlock();
    };
    const lockedMove = (event: MouseEvent) => {
        if (isLocked()) controller.lockedMove(event.movementX, event.movementY);
    };
    let wasLocked = isLocked();
    const lockChanged = () => {
        const locked = isLocked();
        if (wasLocked && !locked) {
            locking = false;
            pressAt = null;
            controller.blur();
        }
        wasLocked = locked;
    };
    const lockError = () => {
        locking = false;
    };
    const previousTouchAction = viewport.style.touchAction;
    viewport.style.touchAction = 'none';
    if (!viewport.hasAttribute('tabindex')) viewport.tabIndex = 0;
    viewport.addEventListener('pointerdown', down);
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', up);
    viewport.addEventListener('pointercancel', cancel);
    viewport.addEventListener('lostpointercapture', lostCapture);
    viewport.addEventListener('pointerleave', leave);
    viewport.addEventListener('wheel', wheel, {passive: false});
    viewport.addEventListener('dblclick', dblclick);
    viewport.addEventListener('contextmenu', contextmenu);
    window.addEventListener('contextmenu', blockMenu, true);
    window.addEventListener('blur', blurMenu);
    document.addEventListener('mousemove', lockedMove);
    document.addEventListener('pointerlockchange', lockChanged);
    document.addEventListener('pointerlockerror', lockError);
    return () => {
        unlock();
        viewport.style.touchAction = previousTouchAction;
        viewport.removeEventListener('pointerdown', down);
        viewport.removeEventListener('pointermove', move);
        viewport.removeEventListener('pointerup', up);
        viewport.removeEventListener('pointercancel', cancel);
        viewport.removeEventListener('lostpointercapture', lostCapture);
        viewport.removeEventListener('pointerleave', leave);
        viewport.removeEventListener('wheel', wheel);
        viewport.removeEventListener('dblclick', dblclick);
        viewport.removeEventListener('contextmenu', contextmenu);
        window.removeEventListener('contextmenu', blockMenu, true);
        window.removeEventListener('blur', blurMenu);
        document.removeEventListener('mousemove', lockedMove);
        document.removeEventListener('pointerlockchange', lockChanged);
        document.removeEventListener('pointerlockerror', lockError);
    };
}

function bindKeyboardInput(controller: ViewportInputController, viewport: HTMLElement | null, keyboard: HTMLElement | null): (() => void) | undefined {
    const target = keyboard ?? viewport;
    if (!target) return;
    const down = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.isComposing) return;
        if (event.key === 'Escape' && viewport && document.pointerLockElement === viewport) {
            document.exitPointerLock();
            controller.blur();
            event.preventDefault();
            return;
        }
        if (controller.keyDown(keyInput(event))) event.preventDefault();
    };
    const up = (event: KeyboardEvent) => {
        if (controller.keyUp(keyInput(event))) event.preventDefault();
    };
    const blur = () => controller.blur();
    const hidden = () => {
        if (document.hidden) controller.blur();
    };
    target.addEventListener('keydown', down);
    target.addEventListener('keyup', up);
    target.addEventListener('focusout', focusOut);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', hidden);
    function focusOut(event: FocusEvent) {
        if (!target!.contains(event.relatedTarget as Node | null)) controller.blur();
    }
    return () => {
        target.removeEventListener('keydown', down);
        target.removeEventListener('keyup', up);
        target.removeEventListener('focusout', focusOut);
        window.removeEventListener('blur', blur);
        document.removeEventListener('visibilitychange', hidden);
    };
}

/** Non-React previews use exactly the same DOM bindings and controller as editor hooks. */
export function bindViewportInput(viewport: HTMLElement, options: ViewportInputOptions) {
    const controller = new ViewportInputController(options);
    const pointer = bindPointerInput(controller, viewport, null),
        keys = bindKeyboardInput(controller, viewport, null);
    return {
        controller,
        setOptions: (next: ViewportInputOptions) => controller.setOptions(next),
        dispose: () => {
            pointer();
            keys?.();
            controller.dispose();
        }
    };
}

export function useViewportInput(options: ViewportInputOptions): ViewportInput {
    const [controller] = React.useState(() => new ViewportInputController(options));
    React.useLayoutEffect(() => {
        controller.setOptions(options);
    });
    const [viewport, setViewport] = React.useState<HTMLElement | null>(null);
    const [keyboard, setKeyboard] = React.useState<HTMLElement | null>(null);

    React.useEffect(() => {
        if (!viewport) return;
        return bindPointerInput(controller, viewport, keyboard);
    }, [controller, viewport, keyboard]);
    React.useEffect(() => bindKeyboardInput(controller, viewport, keyboard), [controller, viewport, keyboard]);

    React.useEffect(() => () => controller.dispose(), [controller]);

    const {mode, graph, viewOnly, wheel, camera} = options;
    const shortcuts = React.useMemo(() => shortcutSheet(mode, {graph, viewOnly, wheel, camera}), [mode, graph, viewOnly, wheel, camera]);
    return {viewportRef: setViewport, keyboardRef: setKeyboard, shortcuts};
}
