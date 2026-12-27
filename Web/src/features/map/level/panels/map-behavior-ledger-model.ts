import {behaviorDisplayName} from '../../../../forge/behavior-name.ts';
import {documentTriggerNames} from '../../../../forge/behavior-summary.ts';
import {graphDocumentRegistry, type GraphDocument} from '../../../../forge/graph-document.ts';
import {nodeCopy} from '../../../../forge/logic-node-copy.ts';
import {mountDefinition, unmountedBehaviors} from '../../../../forge/map/map-mounts.ts';
import type {MapProject} from '../../../../forge/map/map-types.ts';
import {t} from '../../../../shared/i18n/i18n.ts';
import {mountHostName} from '../../../../forge/map/map-mounts.ts';
import {playerHostEventLabel} from '../../map-behavior-host.ts';
import {behaviorHostSelection} from '../../review/map-export-issues.ts';
import type {MapSelection} from '../../state/map-selection.ts';

/** 本关行为清单：只读 `project.behaviors` 与 `project.mounts`，不另存数据。 */
export interface LedgerTarget {
    mountId: string;
    name: string;
    selection: MapSelection | null;
}
export interface LedgerTiming {
    label: string;
    targets: LedgerTarget[];
}
export interface LedgerBehavior {
    id: string;
    name: string;
    timings: LedgerTiming[];
}

/** 这份行为在宿主上什么时候响：终端指令、全体玩家的事件、宿主登记的触发卡；都没有时读图里的发生时卡（模板建的行为不登记宿主触发）。 */
function timingLabel(document: GraphDocument | null): string {
    if (!document) return t('mapShell.ledger.timingNone');
    const host = document.layout.host;
    if (host?.command) return t('mapInspector.behaviorHostCommand', {command: host.command});
    const player = host && playerHostEventLabel(document);
    if (player) return player;
    const node = host?.trigger ? document.graph.nodes.find(row => row.id === host.trigger) : undefined,
        capability = node && graphDocumentRegistry(document).getCapability(node.capabilityId);
    if (capability) return nodeCopy(capability).name;
    const triggers = documentTriggerNames(document);
    return triggers.length ? triggers.join(t('glance.listSeparator')) : t('mapShell.ledger.timingNone');
}

export function behaviorLedger(project: MapProject): {mounted: LedgerBehavior[]; unmounted: LedgerBehavior[]} {
    const loose = new Set(unmountedBehaviors(project)),
        mounted: LedgerBehavior[] = [],
        unmounted: LedgerBehavior[] = [];
    for (const reference of project.behaviors?.references ?? []) {
        const document = mountDefinition(project, reference.id)?.document ?? null;
        const name = document ? behaviorDisplayName(document) : reference.id;
        const timings = new Map<string, LedgerTiming>();
        for (const mount of (project.mounts ?? []).filter(row => row.behavior === reference.id)) {
            const host = (project.levelObjects ?? []).find(row => row.id === mount.host);
            const label = timingLabel(document),
                group = timings.get(label) ?? {label, targets: []};
            timings.set(label, group);
            group.targets.push({
                mountId: mount.id,
                name: host?.category === 'level' ? t('mapShell.ledger.wholeLevel') : host ? mountHostName(host) : mount.host,
                selection: host ? behaviorHostSelection(project, host) : null
            });
        }
        (loose.has(reference.id) ? unmounted : mounted).push({id: reference.id, name, timings: [...timings.values()]});
    }
    return {mounted, unmounted};
}
