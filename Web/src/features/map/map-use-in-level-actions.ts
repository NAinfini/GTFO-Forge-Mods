import type {JsonValue} from '../../forge/contracts.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import type {CustomSound} from '../../forge/custom-sound.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {LevelObjectSpec} from '../../forge/map/map-level-objects.ts';
import {ensureLevelObject} from '../../forge/map/map-level-objects.ts';
import {addMount, dropUnmountedBehaviors, mountDefinition, mountedDocument, setMountInput} from '../../forge/map/map-mounts.ts';
import {attachBehavior} from '../../forge/behavior-library.ts';
import {libraryWith} from '../../forge/map/map-object-host.ts';
import {selectLogicCustomSound} from '../logic/logic-sound-source.ts';
import {t} from '../../shared/i18n/i18n.ts';

export function useLevelBehavior(project: MapProject, spec: LevelObjectSpec, document: GraphDocument, inputs: Record<string, JsonValue>): string {
    const {library, behaviorId} = libraryWith(project, document);
    project.behaviors = library;
    const mount = addMount(project, behaviorId, ensureLevelObject(project, spec).id);
    for (const [id, value] of Object.entries(inputs)) setMountInput(project, mount.id, id, value);
    return mount.id;
}
/** Changing one sound field creates a local variant for that mount; other hosts retain their document. */
export function useLevelSound(project: MapProject, mountId: string, nodeId: string, sound: CustomSound): void {
    const mount = project.mounts.find(row => row.id === mountId),
        document = mount && mountDefinition(project, mount.behavior)?.document;
    if (!mount || !document || !project.behaviors) throw Error(t('useInLevel.missing'));
    const selected = selectLogicCustomSound(mountedDocument(document, mount), nodeId, sound, 'mine');
    selected.id = crypto.randomUUID();
    const behaviorId = 'behavior:' + crypto.randomUUID();
    project.behaviors = attachBehavior(project.behaviors, selected, 'map', behaviorId);
    const replaced = mount.behavior;
    mount.behavior = behaviorId;
    delete mount.inputs;
    // 被换下的那份如果只有这一处在用，不留在库里变成没人挂的孤儿。
    dropUnmountedBehaviors(project, [replaced]);
}
