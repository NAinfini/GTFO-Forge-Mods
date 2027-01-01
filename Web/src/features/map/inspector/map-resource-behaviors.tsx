import {useEffect, useState} from 'react';
import type {MapState} from '../state/map-state.ts';
import {loadAuthoredWaveResources, loadScanResourceCatalog} from '../../logic/resource-data.ts';
import {mapResourceTriggerOptions, resourceTriggeredDocument, type MapTriggerResourceKind} from '../map-resource-triggers.ts';
import {Plus} from 'lucide-react';
import {mountedBehaviors, type MountedBehavior} from '../map-behavior-host.ts';
import {MapBehaviorTriggerRows} from './map-behavior-mounts.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {PanelSection} from '../../../shared/ui/panel-section.tsx';
import {getLanguage, t, localized} from '../../../shared/i18n/i18n.ts';
import {errorMessage} from '../../../forge/json.ts';
import {sameEdition} from '../state/edition.ts';

/** Resource facts keep their existing identity and filter. The current object's entry only prepares
 * that filter; persistence, undo, editing and compilation use the common level mount. */
export function MapResourceBehaviors({
    store,
    kind,
    id,
    name,
    unavailable
}: {
    store: MapState;
    kind: MapTriggerResourceKind;
    id: string;
    name: string;
    unavailable?: string;
}) {
    const project = store.doc.project!,
        selection = JSON.stringify(store.sel.selection);
    const [read, setRead] = useState<{
        project: typeof project;
        id: string;
        entries: readonly {id: string; name: string; nameZh?: string}[];
        error?: string;
    } | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        setRead(null);
        if (unavailable) return () => controller.abort();
        const promise =
            kind === 'wave'
                ? loadAuthoredWaveResources(project, id, controller.signal)
                : kind === 'chained-puzzle'
                  ? loadScanResourceCatalog(project, controller.signal).then(table => table.entries.filter(row => row.id === id))
                  : Promise.resolve([{id, name}]);
        void promise
            .then(entries => {
                if (!controller.signal.aborted) setRead({project, id, entries});
            })
            .catch(error => {
                if (!controller.signal.aborted) setRead({project, id, entries: [], error: errorMessage(error)});
            });
        return () => controller.abort();
    }, [project, kind, id, name, unavailable]);
    const entries = read?.project === project && read.id === id ? read.entries : [],
        options = mapResourceTriggerOptions(kind);
    const spec = {category: 'level' as const, target: 'level', name: project.name};
    const listens = (row: MountedBehavior, resource: string, event: string) =>
        !!row.document?.graph.nodes.some(node => node.capabilityId === event && node.parameters?.resource === resource);
    const mounted = mountedBehaviors(project, spec).filter(row => options.some(option => entries.some(entry => listens(row, entry.id, option.id))));
    const mountedIds = new Set(mounted.map(row => row.mount.id));
    /** 这个事件在这条资源上已经挂过就打开已有的，没有才新建（关掉画布时一张卡都没加就撤掉，不留空挂载）。 */
    const open = (resource: string, event: (typeof options)[number]) => {
        if (!sameEdition(store.doc.project, project) || JSON.stringify(store.sel.selection) !== selection) return;
        const existing = mountedBehaviors(project, spec).find(row => listens(row, resource, event.id));
        void store.openObjectBehavior(
            spec,
            existing?.document
                ? {documentId: existing.document.id}
                : {template: resourceTriggeredDocument(kind, resource, event.id, name + ' · ' + event.label), blank: true}
        );
    };
    return (
        <PanelSection title={t('mapInspector.resourceBehaviorTitle')} data-resource-behaviors={kind}>
            {unavailable ? <p className="map-help">{unavailable}</p> : null}
            {unavailable ? null : read?.error ? (
                <p role="alert" className="map-help">
                    {t('mapInspector.resourceBehaviorReadFailed')}
                </p>
            ) : !read ? (
                <LoadingCard label={t('mapInspector.resourceBehaviorLoading')} className="min-h-0 py-2" />
            ) : !entries.length || !options.length ? (
                <p role="status" className="map-help">
                    {t('mapInspector.resourceBehaviorNone')}
                </p>
            ) : (
                entries.map(entry => (
                    <div key={entry.id} className="grid gap-1" data-resource-behavior-address={entry.id}>
                        {entries.length > 1 ? <p className="map-help">{localized({zh: entry.nameZh ?? entry.name, en: entry.name})}</p> : null}
                        <div className="flex flex-wrap gap-1">
                            {options
                                .filter(event => !mounted.some(row => listens(row, entry.id, event.id)))
                                .map(event => (
                                    <Button key={event.id} size="sm" variant="secondary" data-resource-trigger={event.id} onClick={() => open(entry.id, event)}>
                                        <Plus />
                                        {event.label}
                                    </Button>
                                ))}
                        </div>
                    </div>
                ))
            )}
            <MapBehaviorTriggerRows store={store} spec={spec} filter={row => mountedIds.has(row.mount.id)} />
        </PanelSection>
    );
}
