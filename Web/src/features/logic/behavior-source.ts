import {CommandFailure} from '../../forge/lib/page-commands.ts';
import {readGraphDocument, type GraphDocument} from '../../forge/graph-document.ts';
import {workOriginOf} from '../../forge/published-project-identity.ts';
import {errorMessage} from '../../forge/json.ts';
import {behaviorTargetProblem, readBehaviorHostName, templateChoice, type BehaviorTarget} from './behavior-fit.ts';
import {hostedDocument} from './logic-host.ts';
import {forgeTemplates} from './template-catalog.ts';

export interface SavedRow {
    key: string;
    name: string;
    document: GraphDocument | null;
}
/** 行为库读出的文档已按行为文档校验过（`openGraphDocumentStore`），这里不再校验，也不强制重读（重读会丢掉没存完的草稿）。 */
export async function savedBehaviors(signal: AbortSignal): Promise<SavedRow[]> {
    const {openGraphDocumentStore} = await import('./logic-store.ts');
    const documents = await openGraphDocumentStore();
    try {
        const rows = await Promise.all(
            (await documents.list()).map(async (row): Promise<SavedRow | null> => {
                let document: GraphDocument | null = null;
                try {
                    document = await documents.get(row.key);
                    if (!document) return null;
                } catch {
                    /* 读不出的照样列出，标「读不出」 */
                }
                return {key: row.key, name: document?.name ?? row.name, document};
            })
        );
        signal.throwIfAborted();
        return rows.filter(row => row !== null);
    } finally {
        documents.close();
    }
}

/** Where a page command may take a behavior from, the same four the panel's add menu offers. */
export const behaviorSources = ['template', 'saved', 'community', 'blank'] as const;
export type BehaviorSource = (typeof behaviorSources)[number];

/** The behavior a page command puts on an open work, checked by the rule the panel's pickers use. `list` is the read tool that lists the ids. */
export async function behaviorForHost(
    target: BehaviorTarget,
    from: BehaviorSource,
    id: string | undefined,
    list: string,
    signal: AbortSignal
): Promise<GraphDocument> {
    if (from === 'blank') {
        if (!target.lock) throw new CommandFailure('INVALID', 'A blank behavior needs a host it can be locked to', 'from');
        return hostedDocument(target.lock, crypto.randomUUID());
    }
    if (!id) throw new CommandFailure('BAD_ARGS', 'from ' + from + ' needs id', 'id');
    if (from === 'template') {
        const template = forgeTemplates().find(row => row.id === id);
        if (!template) throw new CommandFailure('NOT_FOUND', 'No template ' + id + '; list them with ' + list, 'id');
        const choice = templateChoice(template, target);
        if (!choice.document || choice.problem) throw new CommandFailure('INVALID', choice.problem ?? id, 'id');
        return choice.document;
    }
    let document: GraphDocument;
    if (from === 'saved') {
        const saved = (await savedBehaviors(signal)).find(row => row.key === id)?.document;
        if (!saved) throw new CommandFailure('NOT_FOUND', 'No saved behavior ' + id + '; list them with ' + list, 'id');
        document = saved;
    } else {
        const {loadPublishedProject} = await import('../../shared/api/published-projects.ts');
        try {
            const {item, metadata} = await loadPublishedProject(id, 'behavior', signal);
            document = {...readGraphDocument(item.project), origin: workOriginOf(metadata)};
        } catch (error) {
            throw new CommandFailure(
                'NOT_FOUND',
                'The published behavior ' + id + ' could not be taken (' + errorMessage(error) + '); find one with site_community, workshop behavior',
                'id'
            );
        }
    }
    const problem = behaviorTargetProblem(document, target, document.layout.host ? await readBehaviorHostName(document.layout.host) : null);
    if (problem) throw new CommandFailure('INVALID', problem, 'id');
    return document;
}
