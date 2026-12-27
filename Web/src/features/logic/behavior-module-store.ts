import type {DocumentStore} from '../../shared/storage/document-store.ts';
import {flushAndAssertDocumentSaved} from '../../shared/storage/document-store.ts';
import {openGraphDocumentStore} from './logic-store.ts';
import {readGraphDocument, type GraphDocument} from '../../forge/graph-document.ts';
import {isBehaviorModule, readBehaviorModule, type BehaviorModuleDefinition} from '../../forge/behavior-module.ts';
import {canonicalProjectionJson} from '../../forge/json.ts';

/** “我的模块”就是行为文档存储（本地优先）里那些带边界节点的文档，这里不做第二种存储。
 *  模块用到行为里时内容已经复制进行为文件自己，所以展开、发布、导出都不读这里。 */

async function open(): Promise<DocumentStore<GraphDocument>> {
    return openGraphDocumentStore();
}
/** 本机读得出来的每一份行为文档。读不出来的一份（旧格式、损坏）不可能是模块，跳过它，不拖垮整个列表：
 *  作品库里它带着原因单独标出来，可以删除，也随设置里的「备份全部」原样带走。 */
async function documents(store: DocumentStore<GraphDocument>, signal?: AbortSignal): Promise<{key: string; document: GraphDocument}[]> {
    const values: {key: string; document: GraphDocument}[] = [];
    for (const row of await store.list()) {
        signal?.throwIfAborted();
        try {
            const value = await store.get(row.key);
            if (value) values.push({key: row.key, document: readGraphDocument(value)});
        } catch {
            /* 这一份读不出来：见上 */
        }
    }
    return values;
}
export async function saveBehaviorModule(document: GraphDocument, signal?: AbortSignal): Promise<string> {
    const store = await open();
    try {
        const key = await store.create(document);
        signal?.throwIfAborted();
        await flushAndAssertDocumentSaved(store, key);
        return key;
    } finally {
        store.close();
    }
}
export async function loadBehaviorModules(signal?: AbortSignal): Promise<BehaviorModuleDefinition[]> {
    const store = await open();
    try {
        return (await documents(store, signal))
            .map(row => row.document)
            .filter(isBehaviorModule)
            .map(readBehaviorModule);
    } finally {
        store.close();
    }
}
/** 打开一份模块：本机已有内容相同的就开那一份；没有就存一份副本（同 id 已是别的内容时副本换新 id），改它不影响用着它的行为。 */
export async function editableBehaviorModuleKey(module: BehaviorModuleDefinition, signal?: AbortSignal): Promise<string> {
    const store = await open(),
        wanted = canonicalProjectionJson(module.document);
    let taken = false;
    try {
        for (const {key, document} of await documents(store, signal)) {
            if (document.id !== module.id) continue;
            if (canonicalProjectionJson(document) === wanted) return key;
            taken = true;
        }
    } finally {
        store.close();
    }
    return saveBehaviorModule(taken ? readGraphDocument({...module.document, id: 'module.' + crypto.randomUUID()}) : module.document, signal);
}
