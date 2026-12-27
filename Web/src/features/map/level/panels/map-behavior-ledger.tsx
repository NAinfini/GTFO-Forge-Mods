import {useEffect, useMemo, useState} from 'react';
import {Link2, Trash2, Workflow} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../../shared/i18n/use-language.ts';
import {Button} from '../../../../shared/ui/button.tsx';
import {SearchInput} from '../../../../shared/ui/search-input.tsx';
import {DialogShellBody, openDialogShell} from '../../../../shared/editor/dialog-shell.tsx';
import {mapMountHostAllowed} from '../../../../forge/map/map-mounts.ts';
import type {LevelObjectSpec} from '../../../../forge/map/map-level-objects.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import {useMapSpawnData} from '../../state/map-panel-data.ts';
import {outlineNodes, type OutlineNode} from '../../outline/map-outline-model.tsx';
import {behaviorLedger, type LedgerBehavior} from './map-behavior-ledger-model.ts';
import {PanelCard} from './map-panel-card.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.ledger.' + key, params as never);

interface HostChoice {
    key: string;
    label: string;
    spec: LevelObjectSpec;
}
/** 能挂行为的对象：整关、全体玩家，加上大纲里每个能挂的对象。 */
function hostChoices(store: MapState, nodes: readonly OutlineNode[]): HostChoice[] {
    const rows: HostChoice[] = [],
        seen = new Set<string>();
    const add = (spec: LevelObjectSpec | null, label: string) => {
        if (!spec || spec.category === 'zone' || !mapMountHostAllowed(spec.category)) return;
        const key = spec.category + ':' + spec.target;
        if (seen.has(key)) return;
        seen.add(key);
        rows.push({key, label, spec});
    };
    add(store.levelSpec(), ts('wholeLevel'));
    add(store.playerSpec(), t('map.behaviorHostPlayersName'));
    const visit = (list: readonly OutlineNode[]) => {
        for (const node of list) {
            if (node.selection && !node.navigate) add(store.selectionSpec(node.selection), node.label);
            if (node.children) visit(node.children);
        }
    };
    visit(nodes);
    return rows;
}
function HostDialog({store, finish}: {store: MapState; finish: (value: LevelObjectSpec | null) => void}) {
    const language = useLanguage(),
        spawn = useMapSpawnData(store),
        [query, setQuery] = useState('');
    const rows = useMemo(() => (store.doc.project ? hostChoices(store, outlineNodes(store, language, spawn.data)) : []), [store, language, spawn.data]);
    const needle = query.trim().toLocaleLowerCase(),
        shown = needle ? rows.filter(row => row.label.toLocaleLowerCase().includes(needle)) : rows;
    return (
        <DialogShellBody title={ts('pickHostTitle')} onCancel={() => finish(null)} footer>
            <div className="grid min-w-0 gap-2" data-ledger-host-dialog="">
                <SearchInput
                    value={query}
                    onValueChange={setQuery}
                    label={ts('pickHostSearch')}
                    clearLabel={ts('pickHostSearch')}
                    placeholder={ts('pickHostSearch')}
                />
                <div className="grid max-h-[50vh] gap-0.5 overflow-y-auto">
                    {shown.map(row => (
                        <Button
                            key={row.key}
                            type="button"
                            variant="ghost"
                            className="h-auto min-w-0 justify-start px-3 py-1.5 text-left"
                            data-ledger-host={row.key}
                            onClick={() => finish(row.spec)}
                        >
                            {row.label}
                        </Button>
                    ))}
                    {!shown.length ? (
                        <p role="status" className="m-0 px-3 py-4 text-center text-ui-sm text-fg-3">
                            {ts('pickHostEmpty')}
                        </p>
                    ) : null}
                </div>
            </div>
        </DialogShellBody>
    );
}

function BehaviorRow({store, row, focused, loose}: {store: MapState; row: LedgerBehavior; focused: boolean; loose: boolean}) {
    const mountOn = () =>
        void openDialogShell<LevelObjectSpec>(store.signal, finish => <HostDialog store={store} finish={finish} />, {size: 'md'})
            .then(spec => {
                if (spec) store.mountBehavior(spec, row.id);
            })
            .catch(store.report);
    return (
        <div
            data-ledger-behavior={row.id}
            data-focused={focused || undefined}
            className={'grid min-w-0 gap-1 rounded-control px-1 py-1 ' + (focused ? 'bg-hover outline-2 outline-solid outline-accent' : '')}
        >
            <div className="flex min-w-0 items-center gap-1">
                <button
                    type="button"
                    data-ledger-open={row.id}
                    onClick={() => store.openBehaviorOverlay(row.id)}
                    className="min-w-0 flex-1 cursor-pointer truncate rounded-control border-0 bg-transparent px-1 py-0.5 text-left text-ui font-medium text-fg-1 outline-none [font:inherit] hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                >
                    {row.name}
                </button>
                {loose ? (
                    <>
                        <Button type="button" size="xs" variant="secondary" data-ledger-mount={row.id} onClick={mountOn}>
                            <Link2 />
                            {ts('mount')}
                        </Button>
                        <Button
                            type="button"
                            size="xs"
                            variant="destructive-ghost"
                            data-ledger-delete={row.id}
                            onClick={() => store.removeLibraryBehavior(row.id)}
                        >
                            <Trash2 />
                            {ts('delete')}
                        </Button>
                    </>
                ) : null}
            </div>
            {row.timings.map(timing => (
                <div key={timing.label} className="grid min-w-0 gap-0.5 pl-3" data-ledger-timing={timing.label}>
                    <span className="truncate text-ui-sm text-fg-3">{timing.label}</span>
                    <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-0.5">
                        {timing.targets.map(target =>
                            target.selection ? (
                                <button
                                    key={target.mountId}
                                    type="button"
                                    data-ledger-target={target.mountId}
                                    onClick={() => void store.focusSelection(target.selection!)}
                                    className="max-w-full cursor-pointer truncate rounded-control border-0 bg-transparent px-1 text-ui-sm text-accent-ink outline-none [font:inherit] hover:underline focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                                >
                                    {target.name}
                                </button>
                            ) : (
                                <span key={target.mountId} data-ledger-target={target.mountId} className="max-w-full truncate px-1 text-ui-sm text-fg-1">
                                    {target.name}
                                </span>
                            )
                        )}
                    </div>
                </div>
            ))}
        </div>
    );
}

/** 本关用到的全部行为：挂上的按时机列出绑在哪些对象上，没挂上的单独一组，可以删或挂到对象上。 */
export function MapBehaviorLedger({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.view.ledgerFocus] as const);
    const focus = store.view.ledgerFocus,
        project = store.doc.project;
    const ledger = useMemo(() => (project ? behaviorLedger(project) : null), [project]);
    useEffect(() => {
        if (!focus) return;
        document.querySelector(`[data-ledger-behavior="${CSS.escape(focus.id)}"]`)?.scrollIntoView({block: 'center'});
    }, [focus?.token, ledger]);
    if (!ledger || (!ledger.mounted.length && !ledger.unmounted.length)) return null;
    const focusId = store.view.ledgerFocus?.id;
    return (
        <PanelCard
            icon={Workflow}
            tone="behavior"
            title={ts('title')}
            meta={String(ledger.mounted.length + ledger.unmounted.length)}
            data-behavior-ledger=""
            bodyClassName="gap-2"
        >
            {ledger.mounted.map(row => (
                <BehaviorRow key={row.id} store={store} row={row} focused={row.id === focusId} loose={false} />
            ))}
            {ledger.unmounted.length ? (
                <section className="grid min-w-0 gap-1 rounded-control border border-warn/50 p-1" data-ledger-unmounted="">
                    <h4 className="m-0 px-1 text-ui-sm font-semibold text-warn">{ts('unmounted')}</h4>
                    {ledger.unmounted.map(row => (
                        <BehaviorRow key={row.id} store={store} row={row} focused={row.id === focusId} loose />
                    ))}
                </section>
            ) : null}
        </PanelCard>
    );
}
