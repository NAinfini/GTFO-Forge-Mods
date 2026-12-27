import type {ReviewActionSource} from '../../forge/review-catalog.ts';

export interface InspectionAction {
    key: string;
    type: 'pose' | 'native' | 'clip';
    category: string;
    pose?: string;
    label?: string;
    name?: string;
    duration?: number;
    index?: number;
}
interface EmbeddedClip {
    name: string;
    duration: number;
}

// One list for sampled static poses, sampled actions and embedded clips.
export function inspectionActions({native = [], clips = []}: {native?: readonly ReviewActionSource[]; clips?: readonly EmbeddedClip[]}): InspectionAction[] {
    const rows: InspectionAction[] = [];
    for (const action of native) {
        const pose = action.category === 'pose';
        rows.push({
            key: (pose ? 'pose:' : 'native:') + action.name,
            type: pose ? 'pose' : 'native',
            category: action.category,
            ...(pose ? {pose: action.name} : {}),
            ...(action.label ? {label: action.label} : {}),
            name: action.name,
            duration: action.duration
        });
    }
    const nativeNames = new Set(native.map(action => action.name));
    clips.forEach((clip, index) => {
        if (!nativeNames.has(clip.name))
            rows.push({key: 'clip:' + clip.name, type: 'clip', category: 'animation', name: clip.name, duration: clip.duration, index});
    });
    return rows;
}
