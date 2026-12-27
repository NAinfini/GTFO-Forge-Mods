import type {EditorContext} from '../../../shared/editor/definition.ts';
import type {GraphDocument} from '../../../forge/graph-document.ts';
import type {LevelVariableChoice} from '../../../forge/map/map-variables.ts';
import type {BehaviorOverlaySource} from '../behavior-overlay-editor.tsx';

/** The behavior overlay's one write: a host's copy of a behavior replaced by the edited one, through the host's own pure replace
 *  (`replaceBehaviorDocument`). It is the same change as the host's direct commands: enemy.replaceBehaviorDocument,
 *  equipment.replaceBehaviorDocument and the map's behavior.replace. */
export function writeOverlayBehavior<D>(
    context: EditorContext<D>,
    source: BehaviorOverlaySource<D>,
    target: string,
    next: GraphDocument,
    merge?: string
): void {
    context.edit(document => source.write(document, target, next), merge ? {merge: 'behavior:' + target + ':' + merge} : undefined);
}

/** The overlay's other write: a variable declaration card registered to the host's level variables, one undoable step. */
export function bindOverlayVariable<D>(
    context: EditorContext<D>,
    source: BehaviorOverlaySource<D>,
    target: string,
    node: string,
    choice: LevelVariableChoice
): void {
    if (source.bindVariable) context.edit(document => source.bindVariable!(document, target, node, choice));
}
