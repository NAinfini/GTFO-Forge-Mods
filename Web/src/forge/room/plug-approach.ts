import clear from './plug-clear.generated.json' with {type: 'json'};
/** Plugs whose passage in front of and behind the door is free of pillars, beams, half walls and props and that carry a gate, judged from
 *  the original plug geometry (`Tools/Forge/build-plug-clear.ts`). Static geometry only. Prefab keys are lower-case paths of `room-door-facts` assemblies. */
const clearSet = new Set<string>(clear.clear);
/** The plugs of `prefabs` that are clear; an unmeasured prefab is never clear. */
export const clearPlugs = (prefabs: readonly string[]): string[] => prefabs.filter(prefab => clearSet.has(prefab.trim().toLowerCase()));
