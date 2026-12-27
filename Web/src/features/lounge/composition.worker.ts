import '../../forge/lib/zod-jitless.ts';
import type {SpriteRuntimeSet} from '../../forge/pixel/sprite-manifest.ts';
import {OutfitComposer, type CompositionReply, type CompositionRequest} from './composition-runtime.ts';

const composer = new OutfitComposer();
const scope = globalThis as unknown as {
    onmessage: (event: MessageEvent<{register: Record<string, SpriteRuntimeSet>} | CompositionRequest>) => void;
    postMessage: (reply: CompositionReply, transfer?: Transferable[]) => void;
};
scope.onmessage = event => {
    if ('register' in event.data) {
        composer.register(event.data.register);
        return;
    }
    const request = event.data;
    void composer.compose(request).then(
        bitmap => scope.postMessage({id: request.id, bitmap, sources: composer.stats()}, [bitmap]),
        error => scope.postMessage({id: request.id, error: String(error)})
    );
};
