/** 地图对象（和整关、全体玩家）接上共用的两个弹窗（`glance/behavior-pickers.tsx`）：
 *  「从官方模板新建」与「挂上已有的行为」。弹窗只挑，写进本关行为库与挂载表走 store，一步撤销；
 *  能不能挂由同一条判定（`mountMisfit` → `behaviorHostMisfit`）说。 */
import {type GraphDocument} from '../../../forge/graph-document.ts';
import {levelObjectFor, type LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {mountDefinition, mountsOf} from '../../../forge/map/map-mounts.ts';
import {templateCopy, type ForgeTemplate} from '../../../forge/template-library.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {showBehaviorPicker} from '../../glance/behavior-pickers.tsx';
import {templateChoice, type BehaviorTarget} from '../../logic/behavior-fit.ts';
import {chooseForgeTemplate, showTemplatePicker} from '../../logic/template-picker.tsx';
import {forgeTemplates, pickableTemplates} from '../../logic/template-catalog.ts';
import {openDialogShell, DialogShellBody} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {Empty} from '../../../shared/ui/empty.tsx';
import {LayoutTemplate} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {mountHostName} from '../../../forge/map/map-mounts.ts';
import {behaviorTarget} from '../map-behavior-host.ts';
import type {MapState} from '../state/map-state.ts';
import {mapDeviceTriggerOptions, mapInspectorDeviceKind} from './map-device-triggers.ts';
import {sameEdition} from '../state/edition.ts';

export function openBehaviorPicker(store: MapState, spec: LevelObjectSpec): void {
    const project = store.doc.project,
        target = project && behaviorTarget(project, spec);
    if (!project || !target) return;
    const object = levelObjectFor(project, spec.category, spec.target),
        mountedHere = object ? mountsOf(project, object.id) : [];
    const mountedAnywhere = new Set((project.mounts ?? []).map(row => row.behavior));
    let snapshot = project;
    const active = () => !store.signal.aborted && sameEdition(store.doc.project, snapshot);
    void (async () => {
        const attached = new Set(mountedHere.flatMap(row => mountDefinition(project, row.behavior)?.document.id ?? []));
        // 每一行写出名字、从哪来（模板、社区）和已经挂在哪些对象上。
        const rows = (project.behaviors?.references ?? []).map(row => {
            const document = mountDefinition(project, row.id)?.document ?? null,
                name = document ? behaviorDisplayName(document) : row.id;
            const nameSource = document?.nameSource,
                template = nameSource?.kind === 'template' ? forgeTemplates().find(entry => entry.id === nameSource.id) : undefined;
            const origin = document?.origin
                ? t('mapInspector.pickerSource.community')
                : template
                  ? t('mapInspector.pickerSource.template', {name: templateCopy(template.label)})
                  : undefined;
            const hosts = (project.mounts ?? [])
                .filter(mount => mount.behavior === row.id)
                .flatMap(mount => {
                    const host = (project.levelObjects ?? []).find(object => object.id === mount.host);
                    return host ? [mountHostName(host)] : [];
                });
            const where = hosts.length
                ? t(hosts.length > 3 ? 'mapInspector.pickerSource.mountedOnMore' : 'mapInspector.pickerSource.mountedOn', {
                      hosts: hosts.slice(0, 3).join('、'),
                      count: hosts.length
                  })
                : undefined;
            return {id: row.id, name, document, unused: !mountedAnywhere.has(row.id), detail: [origin, where].filter(Boolean).join(' · ') || undefined};
        });
        const picked = await showBehaviorPicker({
            target,
            signal: store.signal,
            attached,
            project: {
                rows,
                remove: id => {
                    if (active() && store.removeLibraryBehavior(id)) snapshot = store.doc.project!;
                }
            }
        });
        if (!picked || !active()) return;
        if (picked.kind === 'project') {
            store.mountBehavior(spec, picked.id);
            return;
        }
        store.attachBehaviorTo(spec, picked.document);
    })().catch(store.report);
}

interface MapTemplateRow {
    template: ForgeTemplate;
    name: string;
    description: string;
}
function mapTemplateRows(target: BehaviorTarget, kind: Parameters<typeof mapDeviceTriggerOptions>[0]): MapTemplateRow[] {
    const allowed = new Set(mapDeviceTriggerOptions(kind).map(row => JSON.stringify([row.capabilityId, row.port])));
    return pickableTemplates().flatMap(template => {
        const choice = templateChoice(template, target);
        const host = choice.document?.layout.host,
            trigger = host?.trigger;
        const capability = trigger && choice.document?.graph.nodes.find(node => node.id === trigger)?.capabilityId;
        return !choice.problem && capability && allowed.has(JSON.stringify([capability, host?.port]))
            ? [{template, name: choice.name, description: choice.description}]
            : [];
    });
}
function MapTemplatePicker({target, rows, finish}: {target: BehaviorTarget; rows: MapTemplateRow[]; finish: (value: ForgeTemplate | null) => void}) {
    return (
        <DialogShellBody
            title={t('glance.behavior.templateTitle', {name: target.name})}
            help={t('glance.behavior.templateHelp', {name: target.name, count: rows.length})}
            footer
        >
            <div className="grid gap-1" data-map-template-picker="">
                {rows.length ? (
                    rows.map(row => (
                        <Button
                            key={row.template.id}
                            type="button"
                            variant="ghost"
                            className="h-auto min-w-0 justify-start whitespace-normal px-3 py-2 text-left"
                            data-map-template={row.template.id}
                            onClick={() => finish(row.template)}
                        >
                            <span className="grid min-w-0 gap-0.5">
                                <strong className="text-ui text-fg-1">{row.name}</strong>
                                <span className="text-ui-sm leading-relaxed text-fg-3">{row.description}</span>
                            </span>
                        </Button>
                    ))
                ) : (
                    <Empty variant="inline" icon={<LayoutTemplate />} title={t('mapInspector.objectTemplatesNone')} />
                )}
            </div>
        </DialogShellBody>
    );
}
async function showMapTemplatePicker(
    target: BehaviorTarget,
    kind: Parameters<typeof mapDeviceTriggerOptions>[0],
    project: NonNullable<MapState['doc']['project']>,
    signal: AbortSignal
): Promise<GraphDocument | null> {
    const rows = mapTemplateRows(target, kind);
    const picked = await openDialogShell<ForgeTemplate>(signal, finish => <MapTemplatePicker target={target} rows={rows} finish={finish} />, {
        size: rows.length ? 'lg' : 'md'
    });
    return picked ? chooseForgeTemplate(picked, {target, project, signal}) : null;
}

/** 「从别处出发」：直接用现成的传送模板（收到消息把全队传到所选落点），挂在整关上，不另起系统。 */
const levelTeleportTemplateId = 't-level-teleport';
export function openLevelTeleportTemplate(store: MapState): void {
    const project = store.doc.project,
        spec = store.levelSpec(),
        template = forgeTemplates().find(row => row.id === levelTeleportTemplateId);
    const target = project && spec && behaviorTarget(project, spec);
    if (!project || !spec || !target || !template) return;
    void chooseForgeTemplate(template, {target, project, signal: store.signal})
        .then(document => (document ? store.createFromTemplate(spec, document) : undefined))
        .catch(store.report);
}

export function openTemplatePicker(store: MapState, spec: LevelObjectSpec): void {
    const project = store.doc.project,
        target = project && behaviorTarget(project, spec);
    if (!project || !target) return;
    const selection = store.sel.selection,
        kind = selection && mapInspectorDeviceKind(project, selection, spec);
    const picker = kind ? showMapTemplatePicker(target, kind, project, store.signal) : showTemplatePicker({target, project, signal: store.signal});
    void picker.then(document => (document ? store.createFromTemplate(spec, document) : undefined)).catch(store.report);
}
