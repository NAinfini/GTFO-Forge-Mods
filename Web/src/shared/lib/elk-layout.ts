/** The one elkjs entry: the browser runs it in a worker (elk-layout.worker.ts); a Node tool installs an in-process engine first (useElkEngine). */
import ElkConstructor, {type ELK, type ElkNode} from 'elkjs/lib/elk-api.js';

let engine: ELK | null = null;
export const useElkEngine = (next: ELK) => {
    engine = next;
};

export const elkLayout = async (graph: ElkNode): Promise<ElkNode> =>
    (engine ??= new ElkConstructor({
        workerFactory: () => new Worker(new URL('./elk-layout.worker.ts', import.meta.url), {type: 'module', name: 'forge-elk-layout'})
    })).layout(graph);
