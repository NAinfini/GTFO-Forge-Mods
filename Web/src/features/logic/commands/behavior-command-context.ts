import {failure, type CommandError, type CommandHost} from '../../../forge/lib/page-commands.ts';
import type {GraphDocument} from '../../../forge/graph-document.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';

/** The behavior workshop's page commands edit one behavior document. The draft is a box around it: every domain edit
 *  returns a new document, and the batch commits whatever the box holds when its last step is done. */
export interface BehaviorDraft {
    document: GraphDocument;
}

export interface BehaviorEnv {
    /** A fresh id for a card. */
    newId(): string;
    /** The error the last failed command met, as it was thrown. The registry flattens it to a message; the canvas words
     *  its own refusals for the author from the original (`logicErrorMessage`), so it reads it from here. */
    raised: unknown;
    /** The level the behavior is edited in, when it is opened from one (the map editor's overlay); null in the behavior workshop. */
    level?: () => MapProject | null;
    /** The behavior as this editor opened it: what a module body's changes are counted and taken back against. */
    baseline?: () => GraphDocument | null;
}
export const createBehaviorEnv = (extra: Pick<BehaviorEnv, 'level' | 'baseline'> = {}): BehaviorEnv => ({
    newId: () => 'Node_' + crypto.randomUUID().replaceAll('-', ''),
    raised: undefined,
    ...extra
});

/** Where a batch reads the document from and writes it to: the canvas passes its own change handler (with the merge key
 *  of the field being edited), the page commands passes the shell's grouped edit. A refused write fails the batch. */
export function behaviorHost(read: () => GraphDocument, write: (document: GraphDocument) => void, env: BehaviorEnv): CommandHost<BehaviorDraft, BehaviorEnv> {
    return {
        env: () => env,
        begin: () => ({draft: {document: read()}}),
        commit(draft): CommandError | null {
            try {
                write(draft.document);
                return null;
            } catch (error) {
                env.raised = error;
                return failure(error);
            }
        }
    };
}
