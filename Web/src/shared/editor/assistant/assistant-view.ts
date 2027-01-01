import type {Box3, Camera, Vector3} from 'three';
import type {WorkShot} from '../../render/work-capture.ts';
import {errorMessage} from '../../../forge/json.ts';
import {viewTools, type ViewAngle} from '../../../forge/assistant/view-assistant-tools.ts';
import {t} from '../../i18n/i18n.ts';
import {textOf, toolArgsRefused, toolDone, toolRefused, type AssistantToolResult} from './assistant-workshop.ts';

export type ViewValue = string | number | boolean;
/** One thing the author can switch in a viewport, through the function its button calls. */
export interface AssistantViewControl {
    /** What it does, in English, for `view_read`. */
    summary: string;
    /** Every value it takes, or the range of a number. */
    values: readonly ViewValue[] | {min: number; max: number; unit?: string};
    get(): ViewValue | null;
    set(value: ViewValue): void | Promise<void>;
}
/** What an editor with a viewport offers the view tools, through the functions its own buttons call. */
export interface AssistantView {
    /** What a picture is drawn from, the same scene the work's card picture uses (`captureWorkShot`); null while no 3D view is up. */
    stage?(): Omit<WorkShot, 'subject' | 'direction'> | null;
    /** World bounds of these objects as drawn, of the whole work for null; null when one of them is not drawn. */
    bounds?(objects: readonly string[] | null): Box3 | null;
    /** The horizontal direction one looks along to see the front of the work; default -Z. */
    front?: readonly [number, number];
    /** Puts the 3D view up when it is not, and resolves once what it shows is loaded; rejects with why it cannot be. */
    ready?(signal: AbortSignal): Promise<void>;
    /** Selects and frames the objects on screen (the whole work for null); false when one of them is not there. */
    focus(objects: readonly string[] | null): boolean | Promise<boolean>;
    controls?(): Readonly<Record<string, AssistantViewControl>>;
}

const readyWait = 60000;
const round = (value: number) => Math.round(value * 1000) / 1000;
const pose = (camera: Camera) => {
    camera.updateMatrixWorld();
    const at = camera.matrixWorld.elements;
    return {position: [at[12]!, at[13]!, at[14]!].map(round), looksAlong: [-at[8]!, -at[9]!, -at[10]!].map(round)};
};
/** The way the camera looks for each named angle, turned from the front of the work. */
function towards(angle: Exclude<ViewAngle, 'current'>, [x, z]: readonly [number, number]): [number, number, number] {
    switch (angle) {
        case 'front':
            return [x, 0, z];
        case 'back':
            return [-x, 0, -z];
        case 'left':
            return [-z, 0, x];
        case 'right':
            return [z, 0, -x];
        case 'top':
            return [0, -1, 0];
        case 'corner':
            return [x + z, -0.9, z - x];
    }
}
async function dataOf(canvas: HTMLCanvasElement) {
    const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(value => (value ? resolve(value) : reject(Error(t('site.worksCaptureEncode')))), 'image/webp', 0.9)
    );
    const {bytesToBase64} = await import('../../../forge/base64.ts');
    return {mimeType: blob.type, data: bytesToBase64(new Uint8Array(await blob.arrayBuffer()))};
}

async function capture(view: AssistantView, input: Record<string, unknown>, objects: readonly string[] | null, line: string) {
    const none = () => toolRefused('INVALID', 'This work has no 3D view to take a picture of', line);
    if (!view.stage || !view.bounds) return none();
    await view.ready?.(AbortSignal.timeout(readyWait));
    const stage = view.stage();
    if (!stage) return none();
    const [three, {framingCamera, renderShot}] = await Promise.all([import('three'), import('../../render/work-capture.ts')]);
    const width = (input.width as number | undefined) ?? 1024,
        height = (input.height as number | undefined) ?? 768,
        angle = (input.angle as ViewAngle | undefined) ?? 'current';
    let camera: Camera;
    if (angle === 'current' && !objects) {
        camera = stage.camera.clone();
        if (camera instanceof three.PerspectiveCamera) {
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        }
    } else {
        const subject = view.bounds(objects);
        if (!subject || subject.isEmpty())
            return toolRefused('NOT_FOUND', objects ? 'Not all of these objects are drawn: ' + objects.join(', ') : 'The work has nothing to draw yet', line);
        const direction: Vector3 =
            angle === 'current' ? stage.camera.getWorldDirection(new three.Vector3()) : new three.Vector3(...towards(angle, view.front ?? [0, -1])).normalize();
        camera = framingCamera(stage.camera, subject, direction, width / height);
    }
    const image = await dataOf(await renderShot(stage, camera, width, height, input.helpers === true));
    return toolDone({width, height, camera: pose(camera), image}, line);
}

/** Runs one view tool on the view of the open work. Never throws. */
export async function runViewTool(name: string, input: Record<string, unknown>, view: AssistantView | undefined): Promise<AssistantToolResult> {
    const line = t('assistant.site.action'),
        tool = viewTools.find(row => row.name === name);
    if (!tool) return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
    const refused = toolArgsRefused(tool, input, line);
    if (refused) return refused;
    if (!view)
        return toolRefused(
            'NO_DOCUMENT',
            'Nothing with a 3D view is open here; open a work, or a model of the library with site_go {page:"library", item:<id>}',
            line
        );
    const objects = Array.isArray(input.objects) && input.objects.length ? input.objects.map(textOf) : null;
    try {
        if (name === 'view_capture') return await capture(view, input, objects, line);
        if (name === 'view_focus')
            return (await view.focus(objects))
                ? toolDone({focused: objects ?? 'all'}, line)
                : toolRefused(
                      'NOT_FOUND',
                      objects ? 'Not all of these objects are in the open work: ' + objects.join(', ') : 'There is nothing to show yet',
                      line
                  );
        const controls = view.controls?.() ?? {};
        if (name === 'view_set') {
            const id = textOf(input.control),
                control = Object.hasOwn(controls, id) ? controls[id]! : null;
            if (!control) return toolRefused('NOT_FOUND', 'No such control; this view has ' + (Object.keys(controls).join(', ') || 'none'), line);
            const value = input.value as ViewValue,
                {values} = control;
            const fits = 'min' in values ? typeof value === 'number' && value >= values.min && value <= values.max : values.includes(value);
            if (!fits)
                return toolRefused('BAD_ARGS', 'value must be ' + ('min' in values ? values.min + ' to ' + values.max : 'one of ' + values.join(', ')), line);
            await control.set(value);
            return toolDone({control: id, value}, line);
        }
        const stage = view.stage?.();
        return toolDone(
            {
                view3d: !!stage,
                ...(stage ? {camera: pose(stage.camera)} : {}),
                controls: Object.entries(controls).map(([id, control]) => ({id, summary: control.summary, value: control.get(), values: control.values}))
            },
            line
        );
    } catch (error) {
        const why =
            error instanceof DOMException && error.name === 'TimeoutError'
                ? 'The view did not finish loading within a minute; try again, or call forge.check() for what is missing'
                : errorMessage(error);
        return toolRefused('FAILED', why, line, why);
    }
}
