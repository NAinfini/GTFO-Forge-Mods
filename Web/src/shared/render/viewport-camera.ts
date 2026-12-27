import {Box3, EventDispatcher, MathUtils, OrthographicCamera, PerspectiveCamera, Plane, Raycaster, Sphere, Spherical, Vector2, Vector3} from 'three';
import type {TransformControls} from 'three/addons/controls/TransformControls.js';
import {bindViewportInput} from '../ui/viewport-input/use-viewport-input.ts';
import type {Hit, Point, ViewportAction} from '../ui/viewport-input/actions.ts';

export interface ViewportCameraOptions {
    mode: 'scene' | 'model';
    /** A scene with an existing shared input binding forwards its actions to handleAction. */
    input?: boolean;
    hitTest?: (point: Point) => Hit;
    hasSelection?: () => boolean;
    orbitTarget?: () => Vector3 | null;
    onAction?: (action: ViewportAction) => void;
    onFrame?: (target: 'selection' | 'all') => void;
}
type Camera = PerspectiveCamera | OrthographicCamera;
type CameraEvents = {change: {}; start: {}; end: {}};

/** The only Three.js camera input adapter. No inertia: releasing a button stops immediately. */
export class ViewportCamera extends EventDispatcher<CameraEvents> {
    readonly target = new Vector3();
    enabled = true;
    rotateSpeed = 1;
    zoomSpeed = 1;
    minDistance = 0.001;
    maxDistance = Infinity;
    speed = 8;
    isNavigating = false;
    private readonly offset = new Vector3();
    private readonly right = new Vector3();
    private readonly up = new Vector3();
    private readonly direction = new Vector3();
    private readonly anchor = new Vector3();
    private readonly after = new Vector3();
    private readonly oldPosition = new Vector3(Infinity, Infinity, Infinity);
    private readonly spherical = new Spherical();
    private readonly plane = new Plane();
    private readonly raycaster = new Raycaster();
    private readonly pointer = new Vector2();
    private flight = {forward: 0, right: 0, up: 0, fast: false};
    private lastTime = 0;
    private binding: ReturnType<typeof bindViewportInput> | undefined;
    private transform: TransformControls | undefined;
    private releaseTransform: (() => void) | undefined;
    private disposed = false;

    constructor(
        public camera: Camera,
        readonly element: HTMLElement,
        readonly options: ViewportCameraOptions
    ) {
        super();
        if (options.input !== false)
            this.binding = bindViewportInput(element, {
                mode: '3d',
                camera: options.mode,
                boxSelect: false,
                hitTest: point =>
                    this.transform?.axis ? {kind: 'handle', id: 'transform', axis: this.transform.axis} : (options.hitTest?.(point) ?? {kind: 'empty'}),
                hasSelection: () => options.hasSelection?.() ?? false,
                onAction: action => {
                    if (!this.handleAction(action)) options.onAction?.(action);
                }
            });
    }
    get isMoving(): boolean {
        return this.enabled && (this.flight.forward !== 0 || this.flight.right !== 0 || this.flight.up !== 0);
    }
    setCamera(camera: Camera): void {
        this.camera = camera;
        this.update();
    }

    handleAction(action: ViewportAction): boolean {
        if (action.type === 'navigate') {
            this.isNavigating = action.active;
            if (!action.active) this.flight = {forward: 0, right: 0, up: 0, fast: false};
            this.lastTime = 0;
            this.dispatchEvent({type: action.active ? 'start' : 'end'});
            return true;
        }
        if (action.type === 'cancel' || (action.type === 'move' && action.phase === 'cancel')) this.cancelTransform();
        if (action.type === 'focus') {
            this.options.onFrame?.(action.target);
            return true;
        }
        if (action.type === 'zoom' && this.transform?.axis) return true;
        if (!this.enabled)
            return (
                action.type === 'orbit' ||
                action.type === 'look' ||
                action.type === 'pan' ||
                action.type === 'zoom' ||
                action.type === 'fly' ||
                action.type === 'flySpeed'
            );
        const camera = this.camera;
        switch (action.type) {
            case 'orbit': {
                const pivot = this.options.orbitTarget?.();
                if (pivot) this.target.copy(pivot);
                this.spherical.setFromVector3(this.offset.copy(camera.position).sub(this.target));
                const scale = (2 * Math.PI * this.rotateSpeed) / Math.max(1, this.element.clientHeight);
                this.spherical.theta -= action.dx * scale;
                this.spherical.phi -= action.dy * scale;
                this.spherical.makeSafe();
                camera.position.copy(this.target).add(this.offset.setFromSpherical(this.spherical));
                break;
            }
            case 'look': {
                if (this.options.mode !== 'scene') return true;
                const distance = Math.max(camera.position.distanceTo(this.target), 1);
                this.spherical.setFromVector3(this.offset.copy(this.target).sub(camera.position));
                // Mouse look like a first-person game: dragging up looks up (screen y grows downward, phi grows downward).
                this.spherical.theta -= action.dx * 0.002 * this.rotateSpeed;
                this.spherical.phi += action.dy * 0.002 * this.rotateSpeed;
                this.spherical.makeSafe();
                this.spherical.radius = distance;
                this.target.copy(camera.position).add(this.offset.setFromSpherical(this.spherical));
                break;
            }
            case 'pan': {
                camera.updateMatrixWorld();
                const height =
                    camera instanceof PerspectiveCamera
                        ? 2 * camera.position.distanceTo(this.target) * Math.tan(MathUtils.degToRad(camera.fov / 2))
                        : (camera.top - camera.bottom) / camera.zoom;
                const scale = height / Math.max(1, this.element.clientHeight);
                this.right.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(-action.dx * scale);
                this.up.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(action.dy * scale);
                this.offset.copy(this.right).add(this.up);
                camera.position.add(this.offset);
                this.target.add(this.offset);
                break;
            }
            case 'zoom':
                this.zoom(Math.pow(action.factor, this.zoomSpeed), action.at);
                break;
            case 'fly':
                this.flight = {forward: action.forward, right: action.right, up: action.up, fast: action.fast};
                this.lastTime = 0;
                this.dispatchEvent({type: 'change'});
                return true;
            case 'flySpeed':
                this.speed = MathUtils.clamp(this.speed * action.factor, 0.1, 1000);
                return true;
            default:
                return false;
        }
        this.update();
        return true;
    }

    private intersect(point: Point | null, out: Vector3): boolean {
        const width = Math.max(1, this.element.clientWidth),
            height = Math.max(1, this.element.clientHeight);
        this.pointer.set(point ? (point.x / width) * 2 - 1 : 0, point ? 1 - (point.y / height) * 2 : 0);
        this.camera.updateMatrixWorld();
        this.raycaster.setFromCamera(this.pointer, this.camera);
        return this.raycaster.ray.intersectPlane(this.plane, out) !== null;
    }
    private zoom(factor: number, point: Point | null): void {
        const camera = this.camera,
            zoomTarget = this.options.orbitTarget?.() ?? this.target;
        camera.getWorldDirection(this.direction);
        this.plane.setFromNormalAndCoplanarPoint(this.direction, zoomTarget);
        const hasAnchor = this.intersect(point, this.anchor);
        if (camera instanceof OrthographicCamera) {
            camera.zoom = MathUtils.clamp(camera.zoom * factor, 0.0001, 100000);
            camera.updateProjectionMatrix();
            if (hasAnchor && this.intersect(point, this.after)) {
                this.offset.copy(this.anchor).sub(this.after);
                camera.position.add(this.offset);
                this.target.add(this.offset);
            }
        } else {
            const distance = camera.position.distanceTo(zoomTarget),
                next = MathUtils.clamp(distance / factor, this.minDistance, this.maxDistance);
            if (distance === 0) return;
            if (!hasAnchor) this.anchor.copy(zoomTarget);
            const ratio = next / distance;
            camera.position.sub(this.anchor).multiplyScalar(ratio).add(this.anchor);
            this.target.sub(this.anchor).multiplyScalar(ratio).add(this.anchor);
        }
    }

    /** Called by the existing demand-render loop; returns true only while flight needs another frame. */
    update(deltaSeconds?: number): boolean {
        if (this.disposed) return false;
        const camera = this.camera,
            f = this.flight,
            moving = this.enabled && (f.forward !== 0 || f.right !== 0 || f.up !== 0);
        if (moving) {
            const now = performance.now(),
                delta = deltaSeconds ?? (this.lastTime ? Math.min((now - this.lastTime) / 1000, 0.05) : 0);
            this.lastTime = now;
            camera.updateMatrixWorld();
            camera.getWorldDirection(this.direction);
            this.right.setFromMatrixColumn(camera.matrixWorld, 0);
            this.offset.copy(this.direction).multiplyScalar(f.forward).addScaledVector(this.right, f.right);
            this.offset.y += f.up;
            this.offset.normalize().multiplyScalar(delta * this.speed * (f.fast ? 3 : 1));
            camera.position.add(this.offset);
            this.target.add(this.offset);
        } else this.lastTime = 0;
        const oldX = camera.quaternion.x,
            oldY = camera.quaternion.y,
            oldZ = camera.quaternion.z,
            oldW = camera.quaternion.w;
        camera.lookAt(this.target);
        camera.updateMatrixWorld();
        if (
            !this.oldPosition.equals(camera.position) ||
            oldX !== camera.quaternion.x ||
            oldY !== camera.quaternion.y ||
            oldZ !== camera.quaternion.z ||
            oldW !== camera.quaternion.w
        ) {
            this.oldPosition.copy(camera.position);
            this.dispatchEvent({type: 'change'});
        }
        return moving;
    }
    frame(box: Box3): void {
        if (box.isEmpty()) return;
        const sphere = box.getBoundingSphere(new Sphere()),
            radius = Math.max(0.001, sphere.radius),
            camera = this.camera;
        this.direction.copy(camera.position).sub(this.target);
        if (this.direction.lengthSq() === 0) this.direction.set(0.7, 0.5, 1);
        this.direction.normalize();
        if (camera instanceof PerspectiveCamera) {
            const half = Math.atan(Math.tan(MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
            const distance = (radius / Math.sin(half)) * 1.15;
            camera.position.copy(sphere.center).addScaledVector(this.direction, distance);
            camera.near = Math.max(0.0001, radius / 1000);
            camera.far = Math.max(radius * 100, distance + radius * 4);
            camera.updateProjectionMatrix();
            this.minDistance = radius * 0.01;
            this.maxDistance = distance * 20;
        } else {
            camera.position.copy(sphere.center).addScaledVector(this.direction, Math.max(radius * 3, 1));
            camera.zoom = Math.min((camera.right - camera.left) / (radius * 2.3), (camera.top - camera.bottom) / (radius * 2.3));
            camera.updateProjectionMatrix();
        }
        this.target.copy(sphere.center);
        this.update();
    }

    /** TransformControls owns left/touch pointers; all cancellation restores its starting pose. */
    bindTransform(transform: TransformControls): () => void {
        this.releaseTransform?.();
        this.transform = transform;
        const element = this.element,
            touches = new Set<number>();
        let touchCamera = false,
            restoreEnabled = true;
        const up = (event: PointerEvent) => {
            if (event.pointerType !== 'touch') return;
            touches.delete(event.pointerId);
            if (touchCamera && touches.size === 0) {
                touchCamera = false;
                transform.enabled = restoreEnabled;
                transform.axis = null;
            }
        };
        const down = (event: PointerEvent) => {
            if (event.pointerType === 'touch') {
                touches.add(event.pointerId);
                if (touches.size > 1) {
                    if (!touchCamera) restoreEnabled = transform.enabled;
                    this.cancelTransform();
                    touchCamera = true;
                    transform.enabled = false;
                }
                if (touchCamera) return;
            }
            if (event.button !== 0 && event.pointerType !== 'touch') return;
            if (this.isNavigating) {
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            if (!transform.enabled || !transform.object) return;
            const rect = element.getBoundingClientRect();
            // TransformControls 只读 pointer 的 x、y（NDC 坐标）与 button；它的类型写成 PointerEvent，这里直接给 NDC。
            transform.pointerHover({
                x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
                y: 1 - ((event.clientY - rect.top) / rect.height) * 2,
                button: 0
            } as unknown as PointerEvent);
        };
        const drag = (event: {value: unknown}) => {
            this.enabled = !event.value;
        };
        const key = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && transform.dragging) {
                this.cancelTransform();
                this.binding?.controller.blur();
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        };
        const blur = () => {
            touches.clear();
            if (touchCamera) {
                touchCamera = false;
                transform.enabled = restoreEnabled;
                transform.axis = null;
            }
            this.cancelTransform();
            this.stop();
        };
        const focusOut = (event: FocusEvent) => {
            if (!element.contains(event.relatedTarget as Node | null)) blur();
        };
        const hidden = () => {
            if (document.hidden) blur();
        };
        element.addEventListener('pointerdown', down, true);
        element.addEventListener('pointerup', up, true);
        element.addEventListener('pointercancel', up, true);
        element.addEventListener('keydown', key, true);
        transform.addEventListener('dragging-changed', drag);
        window.addEventListener('blur', blur);
        element.addEventListener('focusout', focusOut);
        document.addEventListener('visibilitychange', hidden);
        const cancelPointer = () => {
            if (transform.dragging) this.cancelTransform();
        };
        element.addEventListener('pointercancel', cancelPointer);
        element.addEventListener('lostpointercapture', cancelPointer);
        let active = true;
        const release = () => {
            if (!active) return;
            active = false;
            element.removeEventListener('pointerdown', down, true);
            element.removeEventListener('pointerup', up, true);
            element.removeEventListener('pointercancel', up, true);
            element.removeEventListener('keydown', key, true);
            transform.removeEventListener('dragging-changed', drag);
            window.removeEventListener('blur', blur);
            element.removeEventListener('focusout', focusOut);
            document.removeEventListener('visibilitychange', hidden);
            element.removeEventListener('pointercancel', cancelPointer);
            element.removeEventListener('lostpointercapture', cancelPointer);
            if (this.transform === transform) this.transform = undefined;
        };
        this.releaseTransform = release;
        return release;
    }
    private cancelTransform(): void {
        const transform = this.transform;
        if (!transform?.dragging) return;
        transform.reset();
        transform.pointerUp(new PointerEvent('pointerup', {button: 0}));
        this.enabled = true;
    }
    stop(): void {
        this.cancelTransform();
        this.binding?.controller.blur();
        this.flight = {forward: 0, right: 0, up: 0, fast: false};
        this.lastTime = 0;
        if (this.isNavigating) {
            this.isNavigating = false;
            this.dispatchEvent({type: 'end'});
        }
    }
    dispose(): void {
        this.stop();
        this.releaseTransform?.();
        this.binding?.dispose();
        this.disposed = true;
    }
}
