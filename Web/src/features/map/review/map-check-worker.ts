import '../../../forge/lib/zod-jitless.ts';
import {preloadDataResources} from '../../../forge/lib/data-resource.ts';
import {mapEditorDataResources} from '../../../forge/lib/data-resource-paths.ts';
import {isRecord, errorMessage} from '../../../forge/json.ts';
import type {MapAnalysisResponse} from './map-analysis-task.ts';
import {SharedReceiver} from './map-check-shared.ts';

const post = (message: MapAnalysisResponse) => self.postMessage(message);
const shared = new SharedReceiver();
// Load the computation only after this realm has verified resources needed by its imports.
// This is the sole worker entry; the task module does not install worker handlers.
void preloadDataResources(mapEditorDataResources)
    .then(async () => {
        const {analyzeMapRequest} = await import('./map-analysis-task.ts');
        self.onmessage = async ({data}: MessageEvent<unknown>) => {
            if (!isRecord(data) || !Number.isSafeInteger(data.id) || (data.id as number) <= 0 || typeof data.kind !== 'string') {
                post({id: 0, kind: 'protocol-error', error: 'Invalid map analysis request'});
                return;
            }
            const id = data.id as number,
                kind = data.kind as MapAnalysisResponse['kind'],
                revision = typeof data.revision === 'number' ? data.revision : undefined;
            try {
                // Branches the page shared earlier arrive as numbers: restore them in arrival order, before anything awaits.
                shared.release(data.release);
                if (isRecord(data.input) && 'rundown' in data.input) {
                    const input = data.input;
                    input.rundown = shared.unpack(input.rundown);
                    for (const key of ['enemyLibrary', 'sentryTools']) if (isRecord(input[key])) input[key].library = shared.unpack(input[key].library);
                    if (isRecord(input.equipment)) {
                        input.equipment.catalog = shared.unpack(input.equipment.catalog);
                        input.equipment.items = shared.unpack(input.equipment.items);
                    }
                }
                for (const key of ['rundown', 'project', 'library']) if (key in data) data[key] = shared.unpack(data[key]);
                const result = await analyzeMapRequest(data);
                if (kind !== 'abort-authoring-check') post({id, kind, result, revision});
            } catch (error) {
                post({id, kind, error: errorMessage(error), revision});
            }
        };
        post({id: 0, kind: 'ready'});
    })
    .catch(error => post({id: 0, kind: 'startup-error', error: errorMessage(error)}));
