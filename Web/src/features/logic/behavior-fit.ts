/** 行为能不能挂到一个对象上，给行为面板和模板弹窗用；工程校验与导出使用同一条宿主判定。 */
import {
    behaviorHostMisfit,
    behaviorHostMisfitParams,
    behaviorHostMisfitText,
    type BehaviorHostMisfit,
    type BehaviorMountHost,
    type GraphDocument,
    type GraphHost
} from '../../forge/graph-document.ts';
import {createContext, useContext, useEffect, useState} from 'react';
import {isRecord} from '../../forge/json.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import {onWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import {instantiateForgeTemplate, templateCopy, type ForgeTemplate} from '../../forge/template-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {sameHost} from './logic-host.ts';
import {lockToHost, type LogicHostRequest} from '../../forge/graph-host-lock.ts';
import {workStorage} from '../../shared/host-ports.ts';

/** 挂载的对象：判定用的宿主、给作者看的名字，以及它的宿主锁（整关没有锁）。 */
export interface BehaviorTarget {
    host: BehaviorMountHost;
    name: string;
    lock: LogicHostRequest | null;
}

/** 挂不上的原因：一整句（详情里看）和几个字的短语（列表里一眼扫过去，例如「地图用」）。 */
interface BehaviorMisfitReason {
    text: string;
    short: string;
}

type NamedHost = Pick<GraphHost, 'kind' | 'ref' | 'back'>;
/** The open library record supplies its current name; a different lock must still resolve its own work. */
export const BehaviorHostNameContext = createContext<{host: NamedHost; name: string} | null>(null);
export const behaviorHostNameKey = (host: NamedHost) => JSON.stringify([host.kind, host.ref, host.back ?? '']);
export function behaviorHostRecordMatches(host: NamedHost, record: unknown): boolean {
    if (!isRecord(record)) return false;
    return host.kind === 'enemy' ? record.id === host.ref : host.kind === 'map' || host.kind === 'player' ? true : String(record.blockId) === host.ref;
}
/** Names are read from the owner's library, never from layout.host.name. Storage keys and enemy ids are distinct. */
export async function readBehaviorHostName(host: NamedHost): Promise<string | null> {
    if (host.kind === 'enemy') {
        const library = await workStorage().enemies.open();
        try {
            for (const row of await library.list()) {
                const record = await library.get(row.id);
                if (behaviorHostRecordMatches(host, record) && isRecord(record) && typeof record.name === 'string') return record.name;
            }
            return null;
        } finally {
            library.close?.();
        }
    }
    if (host.kind === 'map' || host.kind === 'player') return null; // These names belong to the open level's mount table.
    const library = await workStorage().records('weapon');
    try {
        const project = host.back ? new URL(host.back, 'http://127.0.0.1').searchParams.get('project') : null;
        const record = project ? (await library.get(documentKeyId(project)))?.data : null;
        return behaviorHostRecordMatches(host, record) && isRecord(record) && typeof record.name === 'string' ? record.name : null;
    } finally {
        library.close();
    }
}
export function useBehaviorHostNames(hosts: readonly NamedHost[]): ReadonlyMap<string, string | null> {
    const live = useContext(BehaviorHostNameContext),
        key = JSON.stringify(hosts.map(host => [host.kind, host.ref, host.back ?? '']));
    const [loaded, setLoaded] = useState<{key: string; names: ReadonlyMap<string, string | null>} | null>(null);
    const liveKey = live && behaviorHostNameKey(live.host);
    useEffect(() => {
        let active = true,
            request = 0;
        const selected = new Map(hosts.map(host => [behaviorHostNameKey(host), host]));
        if (!selected.size || [...selected.keys()].every(id => id === liveKey)) return;
        const refresh = async () => {
            const revision = ++request;
            setLoaded(null);
            const names = await Promise.all(
                [...selected]
                    .filter(([id]) => id !== liveKey)
                    .map(async ([id, host]) => {
                        try {
                            return [id, await readBehaviorHostName(host)] as const;
                        } catch (error) {
                            console.error('Cannot read behavior host name', error);
                            return [id, null] as const;
                        }
                    })
            );
            if (active && revision === request) setLoaded({key, names: new Map(names)});
        };
        void refresh();
        const stop = onWorkshopSaved(() => void refresh());
        return () => {
            active = false;
            stop();
        };
    }, [key, liveKey]);
    const names = new Map(loaded?.key === key ? loaded.names : []);
    if (live && liveKey) names.set(liveKey, live.name);
    return names;
}
export function useBehaviorHostName(host: NamedHost | undefined): string {
    const names = useBehaviorHostNames(host ? [host] : []);
    if (!host) return '';
    const key = behaviorHostNameKey(host);
    return names.get(key) ?? t(names.has(key) ? 'glance.behavior.lockedHostUnavailable' : 'glance.behavior.lockedHostLoading');
}

const misfitShort = (misfit: BehaviorHostMisfit) =>
    misfit.code === 'domain'
        ? t('glance.behavior.misfitShort.domain', {domain: t('logic.domain.' + misfit.domain)})
        : t('glance.behavior.misfitShort.' + misfit.code);

/** 锁在别的对象上的行为只挂在那里；模板先锁到这个对象上再判。 */
export function behaviorTargetMisfit(document: GraphDocument, target: BehaviorTarget, lockedName?: string | null): BehaviorMisfitReason | null {
    const locked = document.layout.host;
    if (locked && locked.kind !== 'player' && !(target.lock && sameHost(locked, target.lock)))
        return {
            text: lockedName ? t('glance.behavior.lockedElsewhere', {name: lockedName}) : t('glance.behavior.lockedElsewhereUnknown'),
            short: t('glance.behavior.misfitShort.locked')
        };
    const misfit = behaviorHostMisfit(document, target.host);
    return misfit ? {text: behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, target.name)), short: misfitShort(misfit)} : null;
}
export function behaviorTargetProblem(document: GraphDocument, target: BehaviorTarget, lockedName?: string | null): string | null {
    return behaviorTargetMisfit(document, target, lockedName)?.text ?? null;
}

export interface TemplateChoice {
    template: ForgeTemplate;
    name: string;
    description: string;
    document: GraphDocument | null;
    problem: string | null;
    /** `problem` 的几个字版本，列表行上用。 */
    short: string | null;
}
/** 一份模板在这个对象上的样子：锁好的新文档，或挂不上的原因。 */
export function templateChoice(template: ForgeTemplate, target: BehaviorTarget, id: string = crypto.randomUUID()): TemplateChoice {
    const name = templateCopy(template.label),
        description = templateCopy(template.description);
    const instance = instantiateForgeTemplate(template, id);
    let document = instance;
    if (target.lock) {
        try {
            document = lockToHost(target.lock, instance);
        } catch {
            const misfit = behaviorHostMisfit(instance, target.host);
            return misfit && misfit.code !== 'player-host'
                ? {
                      template,
                      name,
                      description,
                      document: null,
                      problem: behaviorHostMisfitText(behaviorHostMisfitParams(misfit, instance, target.name)),
                      short: misfitShort(misfit)
                  }
                : {
                      template,
                      name,
                      description,
                      document: null,
                      problem: t('glance.behavior.noHostTrigger', {behavior: name, host: target.name}),
                      short: t('glance.behavior.misfitShort.trigger')
                  };
        }
    }
    const misfit = behaviorTargetMisfit(document, target);
    return {template, name, description, document, problem: misfit?.text ?? null, short: misfit?.short ?? null};
}
