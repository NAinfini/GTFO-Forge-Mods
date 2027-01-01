import {z} from 'zod';
import type {AssistantReadTool} from './assistant-tools.ts';

/** The directions a picture can be taken from; `front` is the front of what is made (`AssistantView.front`), `corner` a raised three-quarter view. */
export const viewAngles = ['current', 'front', 'back', 'left', 'right', 'top', 'corner'] as const;
export type ViewAngle = (typeof viewAngles)[number];
const objects = z
    .array(z.string().describe('Id of an object of the open work, as its read tool returns it'))
    .describe('The objects to frame; the whole work when left out')
    .optional();
const side = (what: string) => z.number().int().min(128).max(2048).describe(what).optional();

/** The view of the open work: the same tools in every workshop. They change what is on screen, never the work. */
export const viewTools: readonly AssistantReadTool[] = [
    {
        name: 'view_read',
        description:
            'Read the view of the open work: whether it has a 3D view on screen, its camera (metres), and every view control (view_set) with its value now and the values it takes, such as the animation to play or the layers shown.',
        params: z.strictObject({})
    },
    {
        name: 'view_capture',
        description:
            'Take a picture of the open work in 3D and return it: image is {mimeType, data}, data being base64 (WebP). It is drawn off screen, so the camera the player uses does not move. With objects only those are framed; without objects and angle it is the view exactly as on screen. Waits until the view has loaded. Use it after an edit to see that things stand on the floor, fit and face the right way. When a wall stands before what you want to see, take it from another angle; top looks in from above, through the ceiling.',
        params: z.strictObject({
            objects,
            angle: z.enum(viewAngles).describe('Where to look from; default current, the direction on screen').optional(),
            width: side('Width of the picture in pixels; default 1024'),
            height: side('Height of the picture in pixels; default 768'),
            helpers: z.boolean().describe('Also draw the selection frame, names, grid and other editor helpers; default false').optional()
        })
    },
    {
        name: 'view_focus',
        description:
            'Select objects of the open work and bring them into view on screen, so the player sees what you mean; without objects the whole work is framed.',
        params: z.strictObject({objects})
    },
    {
        name: 'view_set',
        description:
            'Change one view control of the open work, the same as its button in the viewport (2D or 3D, layers, hidden objects, an animation to play and so on). view_read lists the controls and the values each takes. The work itself does not change.',
        params: z.strictObject({
            control: z.string().describe('Id of a control from view_read'),
            value: z.union([z.string(), z.number(), z.boolean()]).describe('One of the values view_read gives for it')
        })
    }
];
