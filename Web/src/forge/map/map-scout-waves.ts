import {formatVersion} from '../forge-version.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {MapProject} from './map-types.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {decimalEnemyId, enemyTypeIsScout, officialEnemyType, officialEnemyTypes} from './map-enemy-mounts.ts';
import {officialEnemyName} from './map-enemy-candidates.ts';
import {libraryWaveLocator, waveResourceAddress} from './map-wave-data.ts';

export const mapScoutWaveDocumentPath = mapPluginFolder + '/forge/scout-waves.forge';

export interface ScoutFixedWaveEntry {
    level: string;
    fixedEnemyId: string;
    wave: string;
}
export interface ScoutZoneWaveEntry {
    level: string;
    dimension: number;
    layer: number;
    localIndex: number;
    wave: string;
}
export interface ScoutEnemyTypeWaveEntry {
    level: string;
    enemyTypeId: number;
    wave: string;
}
export interface ScoutWaveDocument {
    schemaVersion: string;
    fixed: ScoutFixedWaveEntry[];
    zones: ScoutZoneWaveEntry[];
    enemyTypes: ScoutEnemyTypeWaveEntry[];
}

/** 收集一关内 1–3 级触手波次覆盖所引用的全部波次资源地址（供波次与敌人导出闭包一并纳入）。 */
export function scoutWaveAddresses(project: Pick<MapProject, 'zones' | 'rooms' | 'scoutTypeWaves'>, levelId: string): string[] {
    const waveIds = new Set<string>();
    for (const zone of project.zones) if (zone.scoutWave) waveIds.add(zone.scoutWave);
    for (const room of project.rooms) for (const enemy of room.enemySpawns) if (enemy.scoutWave) waveIds.add(enemy.scoutWave);
    for (const waveId of Object.values(project.scoutTypeWaves ?? {})) if (waveId) waveIds.add(waveId);
    return [...waveIds].map(id => waveResourceAddress(levelId, libraryWaveLocator(id), 0));
}

export const hasScoutWaveOverrides = (doc: Pick<ScoutWaveDocument, 'fixed' | 'zones' | 'enemyTypes'>): boolean =>
    doc.fixed.length > 0 || doc.zones.length > 0 || doc.enemyTypes.length > 0;

/** 为整份 Rundown 生成未改号前的触手独立波次文档。 */
export function buildScoutWaveDocument(
    levels: readonly {id: string; reference: string; project: MapProject; bindings: NativeBindings; exportedIds?: ReadonlyMap<string, number>}[]
): ScoutWaveDocument {
    const fixed: ScoutFixedWaveEntry[] = [];
    const zones: ScoutZoneWaveEntry[] = [];
    const enemyTypes: ScoutEnemyTypeWaveEntry[] = [];
    const waveAddr = (levelId: string, waveId: string) => waveResourceAddress(levelId, libraryWaveLocator(waveId), 0);

    for (const level of levels) {
        for (const room of level.project.rooms) {
            for (const enemy of room.enemySpawns) {
                if (!enemy.scoutWave) continue;
                fixed.push({level: level.reference, fixedEnemyId: enemy.id, wave: waveAddr(level.id, enemy.scoutWave)});
            }
        }
        for (const zone of level.project.zones) {
            if (!zone.scoutWave) continue;
            const binding = level.bindings.zones[zone.id];
            const layout = binding ? level.bindings.layouts[binding.layoutId] : undefined;
            if (!binding || !layout) continue;
            zones.push({
                level: level.reference,
                dimension: layout.dimension,
                layer: layout.layer,
                localIndex: binding.index,
                wave: waveAddr(level.id, zone.scoutWave)
            });
        }
        for (const [key, waveId] of Object.entries(level.project.scoutTypeWaves ?? {})) {
            if (!waveId) continue;
            let enemyTypeId: number | undefined;
            if (decimalEnemyId.test(key)) {
                enemyTypeId = Number(key);
            } else {
                const block = level.bindings.blocks[key];
                const compiledId = block?.type === 'Enemy' ? block.id : undefined;
                if (compiledId !== undefined) enemyTypeId = level.exportedIds?.get('Enemy:' + compiledId) ?? compiledId;
            }
            if (enemyTypeId !== undefined && Number.isInteger(enemyTypeId) && enemyTypeId > 0)
                enemyTypes.push({level: level.reference, enemyTypeId, wave: waveAddr(level.id, waveId)});
        }
    }
    return {schemaVersion: formatVersion, fixed, zones, enemyTypes};
}

export interface ScoutEnemyTypeChoice {
    key: string;
    name: {zh: string; en: string};
    custom: boolean;
}

/** 列出当前关可用的触手敌种（原版触手类型 + 作者复制触手块）。 */
export function scoutEnemyTypeCatalog(project: Pick<MapProject, 'native'>): ScoutEnemyTypeChoice[] {
    const rows: ScoutEnemyTypeChoice[] = [];
    for (const type of officialEnemyTypes()) {
        if (!enemyTypeIsScout(type)) continue;
        const label = officialEnemyName(type.enemyId);
        rows.push({
            key: type.enemyId,
            name: label ? {zh: label.zh, en: label.en} : {zh: type.name, en: type.name},
            custom: false
        });
    }
    for (const block of project.native?.blocks ?? []) {
        if (block.type !== 'Enemy') continue;
        if (!enemyTypeIsScout(officialEnemyType(String(block.sourceId ?? '')))) continue;
        const name = typeof block.fields?.name === 'string' && block.fields.name.trim() ? block.fields.name : block.id;
        rows.push({key: block.id, name: {zh: name, en: name}, custom: true});
    }
    return rows;
}

/** 用包写入器分配的最终编号重写关卡前缀与敌种 ID。 */
export function remapScoutWaveDocument(document: ScoutWaveDocument, numberFor: (type: string, id: number) => number): ScoutWaveDocument {
    const nativeLevel = (reference: string) => reference.replace(/^[0-9]+:/, value => numberFor('Rundown', Number(value.slice(0, -1))) + ':');
    return {
        schemaVersion: document.schemaVersion,
        fixed: document.fixed.map(row => ({...row, level: nativeLevel(row.level)})),
        zones: document.zones.map(row => ({...row, level: nativeLevel(row.level)})),
        enemyTypes: document.enemyTypes.map(row => ({
            ...row,
            level: nativeLevel(row.level),
            enemyTypeId: numberFor('Enemy', row.enemyTypeId)
        }))
    };
}
