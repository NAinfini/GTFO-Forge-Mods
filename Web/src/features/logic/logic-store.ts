import {openDocumentStore} from '../../shared/storage/document-store.ts';
import {readGraphDocument, type GraphDocument} from '../../forge/graph-document.ts';
import type {BehaviorName} from '../../forge/behavior-name.ts';
import {workStorage} from '../../shared/host-ports.ts';

export async function openGraphDocumentStore() {
    const local = await workStorage().behaviors.open();
    try {
        return await openDocumentStore('behavior', local, readGraphDocument);
    } catch (error) {
        local.close?.();
        throw error;
    }
}

export type LogicWorkHead = BehaviorName &
    Partial<Pick<GraphDocument, 'graph' | 'layout'>> & {origin?: GraphDocument['origin']; key: string; source?: string; updatedAt: number; readError?: unknown};
/** A refused work stays in the library with its own reason; readable siblings are still available. */
export async function readLogicWorkHeads(
    store: Pick<import('../../shared/storage/document-store.ts').DocumentStore<GraphDocument>, 'list' | 'get'>
): Promise<LogicWorkHead[]> {
    return Promise.all(
        (await store.list()).map(async row => {
            try {
                const document = await store.get(row.key);
                return {
                    ...row,
                    ...(document
                        ? {name: document.name, nameSource: document.nameSource, origin: document.origin, graph: document.graph, layout: document.layout}
                        : {})
                };
            } catch (readError) {
                return {...row, readError};
            }
        })
    );
}
