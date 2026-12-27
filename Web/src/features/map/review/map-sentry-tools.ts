import {useEffect} from 'react';
import {useQuery} from '@tanstack/react-query';
import {equipmentReferenceKey, type WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import {sentryToolLockValid} from '../../../forge/map/map-sentry-equipment.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {loadRundownEquipment, loadRundownEquipmentCatalog} from '../../../shared/storage/rundown-equipment.ts';
import {onWorkshopSaved} from '../../../shared/lib/workshop-change.ts';

export interface MapSentryToolLibrary {
    catalog: WorkshopCatalog;
    items: WorkshopEquipmentItem[];
}
export interface MapSentryToolLibraryState {
    library?: MapSentryToolLibrary;
    loading: boolean;
    error?: unknown;
}
export async function readMapSentryToolLibrary(rundown: MapRundown, signal?: AbortSignal): Promise<MapSentryToolLibrary> {
    const references = new Map(
        rundown.expeditions.flatMap(entry =>
            (entry.project.systemObjects ?? []).flatMap(object =>
                object.tool && sentryToolLockValid(object.tool) ? [[equipmentReferenceKey(object.tool.reference), object.tool.reference] as const] : []
            )
        )
    );
    const catalog = await loadRundownEquipmentCatalog(signal),
        items = await loadRundownEquipment(catalog, {weapons: [...references.values()]}, signal);
    return {catalog, items};
}
/** 顶栏、检查与导出共用当前作品库；跨页签保存后重新读取。 */
export function useMapSentryToolLibrary(rundown: MapRundown | null): MapSentryToolLibraryState {
    const references = [
        ...new Set(
            (rundown?.expeditions ?? []).flatMap(entry =>
                (entry.project.systemObjects ?? []).flatMap(object => (object.tool ? [JSON.stringify(object.tool.reference)] : []))
            )
        )
    ].sort();
    const queryKey = ['map-sentry-tools', references] as const;
    const queryFn = ({signal}: {signal: AbortSignal}) => readMapSentryToolLibrary(rundown!, signal);
    const query = useQuery({
        queryKey,
        queryFn,
        enabled: references.length > 0,
        staleTime: 0,
        refetchOnMount: 'always',
        refetchOnWindowFocus: 'always',
        retry: false
    });
    useEffect(
        () =>
            onWorkshopSaved(() => {
                if (references.length) void query.refetch();
            }),
        [query.refetch, references.join('\0')]
    );
    return {library: query.data, loading: references.length > 0 && query.isFetching, error: query.error ?? undefined};
}
