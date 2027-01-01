import * as THREE from 'three';
import {t} from '../i18n/i18n.ts';

// 作品预览图（U-STORAGE-UI）：从编辑器现有的 3D 视图截一张固定尺寸的 WebP，给选模板界面的卡片用。
// 画面由一台临时相机取景：沿屏幕相机（或调用方给的）方向看，把主体整个框进 4:3 画面，不动屏幕上的
// 相机与操纵器。截图画进固定尺寸的离屏目标并直接读像素，不改屏幕 canvas 的尺寸或内容。

/** 卡片预览区是 4:3；截图按这个尺寸存。 */
export const WORK_CAPTURE_WIDTH = 384,
    WORK_CAPTURE_HEIGHT = 288;
/** 先按两倍尺寸渲染再缩小，边缘更干净。 */
const OVERSAMPLE = 2;

export interface WorkShot {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    /** 屏幕上的相机：截图后用它把屏幕画回原样，也用它的视场与朝向取景。 */
    camera: THREE.Camera;
    /** 要框进画面的东西（世界坐标）。 */
    subject: THREE.Box3;
    /** 相机朝主体看的方向；不给就沿屏幕相机的朝向。 */
    direction?: THREE.Vector3;
    /** 截图时藏起来的辅助物：网格、选中框、变换把手。 */
    hide?: readonly THREE.Object3D[];
    /** 截图时的剖切面；不给就沿用渲染器当前的。 */
    clippingPlanes?: THREE.Plane[];
    /** The owning viewport's render path. When present it renders and reads the supplied RGBA buffer itself. */
    render?: (camera: THREE.Camera, width: number, height: number, pixels: Uint8Array) => void;
}

type CaptureRenderer = Pick<THREE.WebGLRenderer, 'getRenderTarget' | 'getActiveCubeFace' | 'getActiveMipmapLevel' | 'setRenderTarget'>;

/** Render off-screen without changing the visible canvas or its logical pixel viewport. */
export function withWorkCaptureTarget<T>(renderer: CaptureRenderer, target: THREE.WebGLRenderTarget, render: () => T): T {
    const previousTarget = renderer.getRenderTarget(),
        cubeFace = renderer.getActiveCubeFace(),
        mipmapLevel = renderer.getActiveMipmapLevel();
    try {
        renderer.setRenderTarget(target);
        return render();
    } finally {
        renderer.setRenderTarget(previousTarget, cubeFace, mipmapLevel);
    }
}

/** 从相机看向主体的方向：绕 Y 轴从 +Z 转 `angle`、抬高 `elevation`，与 review-camera 的 `frame` 同一约定。 */
export function orbitDirection(angle: number, elevation: number): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(angle) * Math.cos(elevation), Math.sin(elevation), Math.cos(angle) * Math.cos(elevation)).negate();
}

/** 把 `subject` 整个框进画面的临时相机：沿 `direction` 看，视场取屏幕相机的。 */
export function framingCamera(live: THREE.Camera, subject: THREE.Box3, direction: THREE.Vector3, aspect: number): THREE.PerspectiveCamera {
    const fov = live instanceof THREE.PerspectiveCamera ? live.fov : 40;
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.01, 1000);
    const center = subject.getCenter(new THREE.Vector3());
    camera.position.copy(center).addScaledVector(direction, -1);
    // Straight down has no level horizon: north (-Z) goes up, as on a map.
    if (Math.abs(direction.y) > 0.999) camera.up.set(0, 0, -1);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion),
        up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const vertical = Math.tan(THREE.MathUtils.degToRad(fov / 2)),
        horizontal = vertical * camera.aspect;
    // 每个角点都要落在视锥里：它离相机平面越近（沿视线的分量越小），需要的距离越远。
    let distance = 0;
    const corner = new THREE.Vector3();
    for (const x of [subject.min.x, subject.max.x])
        for (const y of [subject.min.y, subject.max.y])
            for (const z of [subject.min.z, subject.max.z]) {
                corner.set(x, y, z).sub(center);
                const depth = corner.dot(direction);
                distance = Math.max(distance, Math.abs(corner.dot(up)) / vertical - depth, Math.abs(corner.dot(right)) / horizontal - depth);
            }
    distance = Math.max(distance * 1.08, 0.1);
    const radius = subject.getSize(new THREE.Vector3()).length() / 2;
    camera.position.copy(center).addScaledVector(direction, -distance);
    camera.lookAt(center);
    // Just in front of the subject: a wall or a pipe between the camera and it is left out of the picture.
    camera.near = Math.max(0.01, distance - radius * 1.02);
    camera.far = distance + radius * 1.5 + 1;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return camera;
}

/** 截一张作品预览图。主体为空（台上没东西可截）时返回 null；画不出、截出空白或编码不成是失败，抛出原因。 */
export async function captureWorkShot(shot: WorkShot): Promise<Blob | null> {
    if (shot.subject.isEmpty()) return null;
    const direction = (shot.direction?.clone() ?? shot.camera.getWorldDirection(new THREE.Vector3())).normalize(),
        camera = framingCamera(shot.camera, shot.subject, direction, WORK_CAPTURE_WIDTH / WORK_CAPTURE_HEIGHT);
    const frame = await renderShot(shot, camera, WORK_CAPTURE_WIDTH * OVERSAMPLE, WORK_CAPTURE_HEIGHT * OVERSAMPLE);
    return encode(frame, frame.getContext('2d')!);
}

/** 用给定相机把场景画进离屏目标并读成一张 canvas；屏幕上的画面、相机和尺寸都不动。`overlays`：连同选中框、名牌等辅助物一起画。 */
export async function renderShot(
    shot: Omit<WorkShot, 'subject' | 'direction'>,
    camera: THREE.Camera,
    width: number,
    height: number,
    overlays = false
): Promise<HTMLCanvasElement> {
    const {renderer, scene} = shot;
    const frame = document.createElement('canvas');
    frame.width = width;
    frame.height = height;
    const frameContext = frame.getContext('2d', {willReadFrequently: true});
    if (!frameContext) throw Error(t('site.worksCaptureCanvas'));
    const target = shot.render ? null : new THREE.WebGLRenderTarget(width, height),
        pixels = new Uint8Array(width * height * 4),
        planes = renderer.clippingPlanes;
    if (target) {
        target.viewport.set(0, 0, width, height);
        target.scissor.set(0, 0, width, height);
        target.scissorTest = false;
        target.texture.colorSpace = renderer.outputColorSpace;
    }
    const helpers: THREE.Object3D[] = overlays ? [] : [...(shot.hide ?? [])];
    if (!overlays)
        scene.traverse(object => {
            if (object.userData.authoringOverlay) helpers.push(object);
        });
    const hidden = helpers.filter(object => object.visible);
    for (const object of hidden) object.visible = false;
    if (shot.clippingPlanes) renderer.clippingPlanes = shot.clippingPlanes;
    try {
        try {
            if (shot.render) {
                const previousTarget = renderer.getRenderTarget(),
                    cubeFace = renderer.getActiveCubeFace(),
                    mipmapLevel = renderer.getActiveMipmapLevel();
                try {
                    shot.render(camera, width, height, pixels);
                } finally {
                    renderer.setRenderTarget(previousTarget, cubeFace, mipmapLevel);
                }
            } else
                withWorkCaptureTarget(renderer, target!, () => {
                    renderer.clear(true, true, true);
                    renderer.render(scene, camera);
                });
        } finally {
            for (const object of hidden) object.visible = true;
            renderer.clippingPlanes = planes;
        }
        // The off-screen frame is complete; read it back without stalling the page on the GPU.
        if (target) await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, pixels);
    } finally {
        target?.dispose();
    }
    const image = frameContext.createImageData(width, height),
        stride = width * 4;
    for (let y = 0; y < height; y++) image.data.set(pixels.subarray((height - y - 1) * stride, (height - y) * stride), y * stride);
    frameContext.putImageData(image, 0, 0);
    return frame;
}

/** Crops the frame to what differs from its background (a box framing can leave a clipped room or a thin
 *  weapon small in the middle), keeps 4:3 and scales it to the card size. */
function encode(frame: HTMLCanvasElement, frameContext: CanvasRenderingContext2D): Promise<Blob> {
    const {width, height} = frame,
        pixels = frameContext.getImageData(0, 0, width, height).data,
        [red = 0, green = 0, blue = 0] = pixels;
    let left = width,
        top = height,
        right = 0,
        bottom = 0;
    for (let y = 0; y < height; y += 2)
        for (let x = 0; x < width; x += 2) {
            const index = (y * width + x) * 4;
            if (Math.abs((pixels[index] ?? 0) - red) + Math.abs((pixels[index + 1] ?? 0) - green) + Math.abs((pixels[index + 2] ?? 0) - blue) < 24) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    if (right <= left || bottom <= top) return Promise.reject(Error(t('site.worksCaptureBlank')));
    // Never narrower than the card itself: the frame is rendered at twice the card size, so this never upscales.
    const cropWidth = Math.max((right - left) * 1.12, ((bottom - top) * 1.12 * WORK_CAPTURE_WIDTH) / WORK_CAPTURE_HEIGHT, WORK_CAPTURE_WIDTH),
        cropHeight = (cropWidth * WORK_CAPTURE_HEIGHT) / WORK_CAPTURE_WIDTH;
    const output = document.createElement('canvas');
    output.width = WORK_CAPTURE_WIDTH;
    output.height = WORK_CAPTURE_HEIGHT;
    const context = output.getContext('2d');
    if (!context) return Promise.reject(Error(t('site.worksCaptureCanvas')));
    context.fillStyle = `rgb(${red},${green},${blue})`;
    context.fillRect(0, 0, WORK_CAPTURE_WIDTH, WORK_CAPTURE_HEIGHT);
    context.imageSmoothingQuality = 'high';
    context.drawImage(
        frame,
        (left + right - cropWidth) / 2,
        (top + bottom - cropHeight) / 2,
        cropWidth,
        cropHeight,
        0,
        0,
        WORK_CAPTURE_WIDTH,
        WORK_CAPTURE_HEIGHT
    );
    return new Promise((resolve, reject) => output.toBlob(blob => (blob ? resolve(blob) : reject(Error(t('site.worksCaptureEncode')))), 'image/webp', 0.82));
}
