import type {GraphResourceKind} from '../../forge/generated/wire.ts';
import type {ReactNode} from 'react';
import type {DialogAction} from '../../shared/editor/dialog-shell.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {nodeCopy, nodeTerm} from '../../forge/logic-node-copy.ts';
import {logicPrimitiveVersion} from '../../forge/logic-primitives.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {WeaponPropertyProfileProject} from '../../forge/weapon/weapon-property-profiles.ts';
import {mapLocation, mapLocationUrl, type MapPanelId} from '../../forge/page-routes.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {ResourceCatalogKind} from './resource-data.ts';
import type {ResourceReference} from './resource-selection.ts';

/** The picker and its footer share this check: an unlisted level reference cannot be applied. */
export function resourcePickerPrimary(
    options: {kind: GraphResourceKind; project?: MapProject | null},
    chosen: ResourceReference | undefined,
    table: ResourceCatalogKind | null | undefined,
    finish: (value: ResourceReference | null) => void,
    authored = false
): DialogAction {
    const listedOnly = options.kind === 'zone' || options.kind === 'wave' || (options.kind === 'objective' && !!options.project) || authored;
    const disabled = !chosen || (listedOnly && !table?.entries.some(row => row.id === chosen.id && row.revision === chosen.revision));
    return {
        label: t('resourcePicker.apply'),
        data: {'data-resource-apply': ''},
        disabled,
        onClick: () => {
            if (!disabled && chosen) finish(chosen);
        }
    };
}
/** 波次在地图工坊「刷怪节奏 › 波次清单」里新建，传送区域在「整关触发 › 传送区域」里新建：在一关的编辑器里（地图覆盖层）
 *  就回到这一关并打开那一页，独立的行为编辑器不知道是哪一关，就去地图作品库挑一关。 */
function openLevelPanel(panel: MapPanelId) {
    const here = mapLocation(location.search);
    location.assign(
        location.pathname === '/map' && here.screen === 'editor' && here.documentId && here.expeditionId
            ? mapLocationUrl('editor', here.documentId, here.expeditionId) + '&panel=' + panel
            : mapLocationUrl('projects')
    );
}

/** 列表为空或读不出来时那一句话与它的按钮：作者建的资源说去哪里建，原版表说可以手填。 */
function emptyNotice(
    kind: GraphResourceKind,
    authored: 'area_field' | 'profile' | null,
    table: ResourceCatalogKind | null,
    failure: string,
    context: {project?: MapProject | null; weapon?: WeaponPropertyProfileProject | null}
): {text: string; action?: {label: string; onClick: () => void}} {
    if (authored === 'area_field') {
        if (table === null) return {text: failure || t('logic.authoredResource.areasLoadFailed')};
        if (!context.project) return {text: t('logic.authoredResource.areasNoLevel')};
        return {
            text: t('logic.authoredResource.areasEmpty'),
            action: {label: t('logic.authoredResource.openAreas'), onClick: () => openLevelPanel('triggers')}
        };
    }
    if (authored === 'profile') {
        if (table === null) return {text: failure || t('logic.authoredResource.profilesLoadFailed')};
        return {text: t(context.weapon ? 'logic.authoredResource.profilesEmpty' : 'logic.authoredResource.profilesNoWeapon')};
    }
    if (kind === 'zone')
        return {
            text: t('resourcePicker.zonesFromLevel', {
                zone: nodeCopy(logicPrimitiveVersion('forge.selector.target.zone')!).name,
                present: nodeCopy(logicPrimitiveVersion('forge.control.flow.present')!).name
            })
        };
    if (kind === 'objective' && context.project)
        return {text: table === null ? failure || t('logic.failure.unknown') : t('mapNativeChecks.thisObjectiveLayerHasNoEnabledObjective')};
    if (kind === 'area_field') return {text: t(table === null ? 'logic.wiring.rangeLoadFailed' : 'logic.wiring.rangeUnavailable')};
    if (kind === 'wave')
        return table === null
            ? {text: failure || t('resourcePicker.wavesUnavailable')}
            : {text: t('resourcePicker.wavesEmpty'), action: {label: t('logic.resourceWaveList'), onClick: () => openLevelPanel('enemies')}};
    return {text: t('resourcePicker.noEntries', {kind: nodeTerm('resourceKind', kind)})};
}

export const resourceScroll = 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3';
/** The actual empty/error view also keeps draft references unchanged; leaving the picker is a cancellation. */
export function ResourcePickerEmpty({
    kind,
    authored,
    table,
    failure,
    project,
    weapon,
    onRetry,
    manual,
    onManual,
    children
}: {
    kind: GraphResourceKind;
    authored: 'area_field' | 'profile' | null;
    table: ResourceCatalogKind | null;
    failure: string;
    project?: MapProject | null;
    weapon?: WeaponPropertyProfileProject | null;
    onRetry: () => void;
    manual: {id: string; revision: string};
    onManual?: (value: {id: string; revision: string}) => void;
    children?: ReactNode;
}) {
    const notice = emptyNotice(kind, authored, table, failure, {project, weapon});
    return (
        <div className={resourceScroll + ' grid content-start gap-1'} data-resource-picker-manual={kind} data-resource-picker-authored={authored ?? undefined}>
            <PanelWarning
                className={
                    kind === 'zone' || kind === 'area_field' || kind === 'wave' || authored
                        ? 'items-start [&>span]:whitespace-normal [&>svg]:mt-0.5'
                        : undefined
                }
                action={table === null ? {label: t('logic.resourceRetry'), onClick: onRetry} : notice.action}
            >
                {notice.text}
            </PanelWarning>
            {children}
            {kind !== 'zone' && kind !== 'wave' && kind !== 'area_field' && !(kind === 'objective' && project) && !authored && onManual && (
                <>
                    <PropertyRow label={t('resourcePicker.reference')}>
                        <Input inline data-resource-manual-id value={manual.id} onChange={event => onManual({...manual, id: event.target.value})} />
                    </PropertyRow>
                    <PropertyRow label={t('resourcePicker.revision')}>
                        <Input
                            inline
                            data-resource-manual-revision
                            value={manual.revision}
                            onChange={event => onManual({...manual, revision: event.target.value})}
                        />
                    </PropertyRow>
                </>
            )}
        </div>
    );
}
