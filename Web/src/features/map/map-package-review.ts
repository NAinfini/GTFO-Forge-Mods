import {asFileReader, type PackageFileReader} from '../../forge/lib/zip-codec.ts';
import {formatVersion} from '../../forge/forge-version.ts';
import {textLanguageOf} from '../../forge/text-resource.ts';
import {expeditionSlot, readStoredRundown, rundownLevelSlots} from '../../forge/map/map-rundown.ts';
import {nativeDependencies, nativeMissingReferenceText} from '../../forge/map/map-native-references.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString, objectiveNames} from '../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeGameData} from '../../forge/map/map-native-types.ts';
import {materializeRundownPackForReview} from '../../forge/rundown-pack.ts';
import {mtfoSetupPath} from '../../forge/mtfo.ts';
import {validateNativeDataFile, readMtfoRow} from '../../forge/map/map-native-document.ts';
import {nativeRoomCenters} from '../../forge/map/map-room-locators.ts';
import {nativeBalanceEnemy} from './review/map-balance-combat.ts';
import {levelsEnemyTotal} from './review/map-balance.ts';
import {equipmentType, effectiveStats, equipmentProjectSchema, type WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import {itemProjectBase, consumableAmount} from '../../forge/equipment/consumable-data.ts';
import {calculateWeapon} from '../workshop/weapon-calculator.ts';
import {weaponCalculationContext} from '../workshop/weapon-context.ts';
import {t as translate} from '../../shared/i18n/i18n.ts';
import {assertForgeJson, isRecord} from '../../forge/json.ts';
import {assertForgeEngineJson} from '../../forge/runtime-schema.ts';
import type {MapProject, NativeRoomTemplate} from '../../forge/map/map-types.ts';
import {extractionSummary} from '../../forge/map/map-extraction.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {contentPackNamePattern} from '../../forge/content-identity.ts';
import {nativeTextResource} from '../../forge/map/map-native-text.ts';

interface RundownLevelTotal {
    id: string;
    name: string;
    slot: string;
    rooms: number;
    zones: number;
    /** 区域平衡账本的只数（与地图区卡片同一来源）；原版数据还没读到或账本读不出来时为 null。 */
    enemies: {min: number; max: number} | null;
    terminals: number;
    items: number;
    doors: number;
}
export interface RundownTotals {
    levels: RundownLevelTotal[];
    total: Omit<RundownLevelTotal, 'id' | 'name' | 'slot'>;
}
/** Only expeditions included by the export scope contribute; enemy counts come from the zone balance ledger, the zone cards' source. */
export function rundownTotals(rundown: MapRundown, data: NativeGameData | null, expeditionId?: string): RundownTotals {
    const included = rundown.expeditions.filter(entry => (expeditionId ? entry.id === expeditionId : entry.exportEnabled !== false));
    const levels = included.map(entry => {
        const project = entry.project;
        return {
            id: entry.id,
            name: project.name,
            slot: expeditionSlot(rundown, entry.id),
            rooms: project.rooms.length,
            zones: project.zones.length,
            enemies: levelsEnemyTotal([project], data),
            terminals: project.zones.reduce((sum, zone) => sum + nativeObjects(zone.nativeFields.TerminalPlacements).length, 0),
            items: project.rooms.reduce((sum, room) => sum + (room.fixedItems?.length ?? 0), 0),
            doors: project.doors.length
        };
    });
    const sum = (key: 'rooms' | 'zones' | 'terminals' | 'items' | 'doors') => levels.reduce((total, level) => total + level[key], 0);
    return {
        levels,
        total: {
            rooms: sum('rooms'),
            zones: sum('zones'),
            enemies: levelsEnemyTotal(
                included.map(entry => entry.project),
                data
            ),
            terminals: sum('terminals'),
            items: sum('items'),
            doors: sum('doors')
        }
    };
}

interface ReviewFact {
    label: string;
    value: string | null;
}
export interface PackageReview {
    name: string;
    version: string;
    levels: {id: string; name: string; tier: string; project: MapProject; facts: ReviewFact[]; enemies: string[]}[];
    /** Native room centers used to place room previews inside generated zone slots. */
    roomCenters?: Map<string, import('../../forge/map/room-pose.ts').RoomPoseVector>;
    weapons: {id: number; name: string; stats: ReviewFact[]}[];
    enemies: {id: number; name: string; stats: ReviewFact[]; levels: string[]; details: ReviewFact[]}[];
    mods: {id: string; name: string; version: string}[];
    plans: {id: string; domain: string; resource: {id: string; revision: string}}[];
    warnings: string[];
    blockers?: {id: string; messages: string[]}[];
}

type PackageFiles = PackageFileReader | Readonly<Record<string, string | Uint8Array>>;
interface ReviewManifest {
    name: string;
    version: string;
    dependencies: string[];
}
interface ReviewReport {
    targetRundownId: number;
    levels: {id: string; name: string}[];
    weapons: {id: number}[];
    placementWarnings: string[];
}

const scalar = (value: unknown): string | null =>
    typeof value === 'number'
        ? Number.isFinite(value)
            ? String(Math.round(value * 1000) / 1000)
            : null
        : typeof value === 'boolean'
          ? String(value)
          : typeof value === 'string'
            ? value
            : null;

function textFile(files: PackageFiles, path: string): string {
    const reader = asFileReader(files);
    if (!reader.has(path)) throw Error('Prepared package text file is missing: ' + path);
    return reader.text(path);
}

function readMtfoTables(files: PackageFiles, folder: string) {
    const blocks: Record<string, NativeDataBlock[]> = {};
    let rundownId: number | undefined;
    for (const path of asFileReader(files).paths()) {
        if (!path.startsWith(folder + '/')) continue;
        const entry = 'GameData' + path.slice(folder.length);
        const value: unknown = JSON.parse(textFile(files, path));
        if (entry === mtfoSetupPath) {
            validateNativeDataFile(value, path);
            const ids = value.Blocks[0]?.RundownIdsToLoad;
            if (!Array.isArray(ids) || ids.length !== 1 || typeof ids[0] !== 'number') throw Error('Invalid GameSetup');
            rundownId = ids[0];
        } else {
            const {type, row} = readMtfoRow(entry, value);
            (blocks[type] ??= []).push(row);
        }
    }
    return {rundownId, blocks};
}

function parseManifest(text: string): ReviewManifest {
    const value: unknown = JSON.parse(text);
    assertForgeJson(value, 'package manifest');
    if (
        !isRecord(value) ||
        typeof value.name !== 'string' ||
        contentPackNamePattern.exec(value.name)?.[0] !== value.name ||
        typeof value.version_number !== 'string' ||
        !Array.isArray(value.dependencies) ||
        !value.dependencies.every(dependency => typeof dependency === 'string')
    ) {
        throw Error('Prepared package manifest is invalid');
    }
    return {name: value.name, version: value.version_number, dependencies: value.dependencies};
}

function parseReviewReport(value: unknown): ReviewReport {
    if (
        !isRecord(value) ||
        typeof value.targetRundownId !== 'number' ||
        !Number.isInteger(value.targetRundownId) ||
        !Array.isArray(value.levels) ||
        !value.levels.every(level => isRecord(level) && typeof level.id === 'string' && typeof level.name === 'string')
    ) {
        throw Error('Prepared native export report is invalid');
    }
    const weapons = value.weapons ?? [];
    if (!Array.isArray(weapons) || !weapons.every(row => isRecord(row) && typeof row.id === 'number' && Number.isInteger(row.id))) {
        throw Error('Prepared weapon report is invalid');
    }
    const placementWarnings = value.placementWarnings ?? [];
    if (!Array.isArray(placementWarnings) || !placementWarnings.every(row => typeof row === 'string')) throw Error('Prepared placement warnings are invalid');
    return {
        targetRundownId: value.targetRundownId,
        levels: value.levels.map(level => ({id: String(level.id), name: String(level.name)})),
        weapons: weapons.map(row => ({id: Number(row.id)})),
        placementWarnings: placementWarnings.map(String)
    };
}

function parsePlan(text: string, path: string): PackageReview['plans'][number] {
    const value: unknown = JSON.parse(text);
    assertForgeEngineJson(value, path);
    if (
        !isRecord(value) ||
        typeof value.planId !== 'string' ||
        typeof value.domain !== 'string' ||
        !isRecord(value.resource) ||
        typeof value.resource.id !== 'string' ||
        typeof value.resource.revision !== 'string'
    ) {
        throw Error('Prepared runtime plan is invalid: ' + path);
    }
    return {id: value.planId, domain: value.domain, resource: {id: value.resource.id, revision: value.resource.revision}};
}

export function buildPackageReview(
    files: PackageFiles,
    rawReport: unknown,
    /** The equipment works the writer shipped, by final package number; the package carries no copy of them. */
    equipment: readonly {id: number; state: unknown}[],
    /** The stored Rundown the package was written from; the player package carries no project copy. */
    persisted: unknown,
    data: NativeGameData,
    catalog: WorkshopCatalog,
    /** The rundown this package was written from. The package stores rooms as references without their
     *  parts, so region previews read the same expedition from here, where the parts are already resolved. */
    authored: MapRundown,
    language = 'en',
    templates: readonly NativeRoomTemplate[] = []
): PackageReview {
    const t = (key: string) => translate(key, {}, language);
    const manifest = parseManifest(textFile(files, 'manifest.json'));
    const nativeOnly = authored.packageSettings?.menuMode === 'mtfo';
    const prefix = nativeOnly ? 'BepInEx/GameData/' : 'BepInEx/plugins/';
    const suffix = nativeOnly ? mtfoSetupPath.slice('GameData'.length) : '/forge/rundown.forge';
    const folders = asFileReader(files)
        .paths()
        .filter(path => path.startsWith(prefix) && path.endsWith('-' + manifest.name + suffix));
    if (folders.length !== 1) throw Error('Prepared package has no single Rundown folder');
    const packFolder = folders[0].slice(0, -suffix.length);
    // 审查只读 Rundown 本身，不读它带的房间档案；按存档写法读一遍，与玩家包里的那份同形。
    const {roomLibrary: _rooms, ...stored} = JSON.parse(JSON.stringify(persisted)) as Record<string, unknown>;
    const rundown = readStoredRundown(stored);
    const report = parseReviewReport(rawReport);
    const declared = nativeOnly ? readMtfoTables(files, packFolder) : materializeRundownPackForReview(textFile(files, packFolder + suffix), files);
    if (declared.rundownId !== report.targetRundownId) throw Error('Prepared Rundown identity differs from export report');
    const blocks = declared.blocks;
    const block = (type: string, id: number | undefined): NativeDataBlock | undefined =>
        id === undefined
            ? undefined
            : (blocks[type]?.find(candidate => candidate.persistentID === id) ?? data[type]?.Blocks.find(candidate => candidate.persistentID === id));
    const shipped = blocks.Rundown?.find(candidate => candidate.persistentID === report.targetRundownId);
    if (!shipped) throw Error('Prepared rundown is missing');
    const result: PackageReview = {
        name: manifest.name,
        version: manifest.version,
        levels: [],
        weapons: [],
        enemies: [],
        mods: [],
        plans: [],
        warnings: [...report.placementWarnings],
        ...(templates.length ? {roomCenters: nativeRoomCenters([...templates])} : {})
    };
    const enemyIndex = new Map<number, PackageReview['enemies'][number]>();
    const slots = rundownLevelSlots(rundown);
    const fact = (label: string, value: unknown): ReviewFact => ({label, value: scalar(value)});
    const objectiveLabels = objectiveNames(language);
    const nativeText = (value: unknown): string | null => {
        const text = nativeTextResource({blocks}, data, value);
        const raw = text?.texts[textLanguageOf(language)] ?? (text ? text.texts[text.primaryLanguage] : undefined);
        return typeof raw === 'string' ? raw.replace(/<[^>]*>/g, '') : null;
    };

    for (const entry of report.levels) {
        const slot = slots.get(entry.id);
        if (!slot) throw Error('Prepared expedition has no Rundown slot');
        const level = nativeObjects(shipped['Tier' + slot.tier])[slot.index];
        if (!level) throw Error('Prepared expedition is missing');
        const project = authored.expeditions.find(candidate => candidate.id === entry.id)?.project;
        if (!project || !rundown.expeditions.some(candidate => candidate.id === entry.id)) throw Error('Prepared author project is missing');
        const dependencies = nativeDependencies({version: formatVersion, presetId: 'package-review', tier: slot.tier, level, blocks}, data);
        result.warnings.push(...dependencies.missing.map(row => nativeMissingReferenceText(row)));
        const layouts = dependencies.blocks.filter(dependency => dependency.type === 'LevelLayout').map(dependency => dependency.block);
        const enemies = dependencies.blocks.filter(dependency => dependency.type === 'Enemy');
        const resources = dependencies.blocks.filter(dependency => dependency.type === 'ComplexResourceSet').map(dependency => dependency.block);
        const fogs = dependencies.blocks.filter(dependency => dependency.type === 'FogSettings').map(dependency => dependency.block);
        const expedition = nativeObject(level.Expedition);
        const initialFog = block('FogSettings', nativeNumber(expedition?.FogSettings));
        const objectives: ReviewFact[] = [];
        const objectiveLayers = [
            {label: t('mapPackageReview.mainObjective'), enabled: true, data: nativeObject(level.MainLayerData)},
            {label: t('mapPackageReview.secondaryObjective'), enabled: level.SecondaryLayerEnabled === true, data: nativeObject(level.SecondaryLayerData)},
            {label: t('mapPackageReview.overloadObjective'), enabled: level.ThirdLayerEnabled === true, data: nativeObject(level.ThirdLayerData)}
        ];
        for (const layer of objectiveLayers) {
            if (!layer.enabled) {
                objectives.push(fact(layer.label, t('mapPackageReview.disabled')));
                continue;
            }
            const primary = nativeNumber(nativeObject(layer.data?.ObjectiveData)?.DataBlockId);
            const chained = nativeObjects(layer.data?.ChainedObjectiveData).flatMap(objective => {
                const id = nativeNumber(objective.DataBlockId);
                return id === undefined ? [] : [id];
            });
            const ids = primary === undefined ? chained : [primary, ...chained];
            for (const id of ids) {
                const objective = block('WardenObjective', id);
                const type = nativeNumber(objective?.Type);
                const kind = type === undefined ? undefined : objectiveLabels[type];
                const description = nativeText(objective?.MainObjective);
                objectives.push(
                    fact(
                        layer.label,
                        objective
                            ? [kind ?? objective.name, description].filter((part): part is string => typeof part === 'string' && !!part).join(' · ')
                            : null
                    )
                );
            }
        }

        for (const enemy of enemies) {
            let item = enemyIndex.get(enemy.id);
            if (!item) {
                const original = data.Enemy?.Blocks.find(candidate => candidate.persistentID === enemy.id);
                const balancingDataId = nativeNumber(enemy.block.BalancingDataId);
                const authored = JSON.stringify(original) !== JSON.stringify(enemy.block);
                const preset =
                    balancingDataId === undefined || authored
                        ? null
                        : nativeBalanceEnemy({persistentID: enemy.block.persistentID, BalancingDataId: balancingDataId});
                const abilities = nativeObjects(enemy.block.AI_Abilities).filter(ability => ability.Enabled === true);
                item = {
                    id: enemy.id,
                    name: enemy.block.name ?? String(enemy.id),
                    levels: [],
                    stats: [
                        fact(t('mapPackageReview.health'), preset?.hp),
                        fact(t('mapPackageReview.backDamageMultiplier'), preset?.backDamageMultiplier),
                        fact(t('mapPackageReview.enabledAbilities'), abilities.length)
                    ],
                    details: []
                };
                for (const part of preset?.parts ?? []) {
                    item.details.push(
                        fact(part.name, t('mapPackageReview.damageMultiplier') + part.multiplier + (part.hp !== undefined ? ' · HP ' + part.hp : ''))
                    );
                }
                for (const ability of abilities) {
                    const prefab = nativeString(ability.AbilityPrefab);
                    const name = prefab?.split('/').at(-1)?.replace('.prefab', '') ?? scalar(ability.AbilityType) ?? '—';
                    item.details.push(fact(name, t('mapPackageReview.cooldownS') + (scalar(ability.Cooldown) ?? '—')));
                }
                if (!preset) item.details.push(fact(t('mapPackageReview.statSource'), t('mapPackageReview.verifiedHealthAndBodyPartMappingIsUnavailableFor')));
                enemyIndex.set(enemy.id, item);
            }
            item.levels.push(entry.name);
        }

        const entryRoom = project.rooms.find(room => room.id === project.entryRoomId);
        const descriptive = nativeObject(level.Descriptive);
        const seeds = nativeObject(level.Seeds);
        result.levels.push({
            id: entry.id,
            name: entry.name,
            tier: slot.tier + String(slot.index + 1),
            project: structuredClone(project),
            enemies: enemies.map(enemy => enemy.block.name ?? String(enemy.id)),
            facts: [
                fact(t('mapPackageReview.spawnLanding'), entryRoom ? entryRoom.name : t('mapPackageReview.nativeEntranceExactLandingIsGeneratedAtRuntime')),
                fact(t('mapPackageReview.extraction'), extractionSummary(project, language) ?? t('mapPackageReview.nativeObjectiveExitRules')),
                ...objectives,
                fact('Tileset', resources.map(resource => resource.name ?? String(resource.persistentID)).join(' · ') || null),
                fact(
                    t('mapPackageReview.zones'),
                    layouts.reduce((sum, layout) => sum + nativeObjects(layout.Zones).length, 0)
                ),
                fact(
                    t('mapPackageReview.initialFog'),
                    initialFog
                        ? t(initialFog.Enabled === false ? 'mapPackageReview.fogDisabled' : 'mapPackageReview.fogEnabled')
                        : nativeNumber(expedition?.FogSettings) === 0
                          ? t('mapPackageReview.notConfigured')
                          : null
                ),
                fact(
                    t('mapPackageReview.fogSettingsAndTransitions'),
                    fogs.length
                        ? fogs
                              .map(
                                  fog =>
                                      `${fog.name ?? fog.persistentID} · ${t('mapPackageReview.height')} ${scalar(fog.DensityHeightAltitude) ?? '—'} · ${t('mapPackageReview.infection')} ${scalar(fog.Infection) ?? '—'}`
                              )
                              .join(' / ')
                        : t('mapPackageReview.noFogSettingsReferenced')
                ),
                fact(t('mapPackageReview.buildSeed'), seeds?.BuildSeed),
                fact(t('mapPackageReview.depth'), descriptive?.ExpeditionDepth)
            ]
        });
    }

    result.enemies = [...enemyIndex.values()];
    for (const row of report.weapons) {
        const works = equipment.filter(work => work.id === row.id);
        const parsed = equipmentProjectSchema.safeParse(works.length === 1 ? works[0]!.state : undefined);
        if (!parsed.success) throw Error('Prepared weapon project is invalid: ' + row.id);
        const state = parsed.data;
        if ('item' in state) {
            const base = itemProjectBase(catalog, state.item);
            if (!base) throw Error('Prepared consumable source is missing');
            const amount = consumableAmount(base, state);
            result.weapons.push({
                id: row.id,
                name: state.name,
                stats: [
                    fact(t('mapPackageReview.type'), t('mapPackageReview.' + (state.equipmentType === 'consumable' ? 'consumable' : 'tool'))),
                    fact(t('mapPackageReview.pickupMin'), amount.min),
                    fact(t('mapPackageReview.pickupMax'), amount.max)
                ]
            });
            continue;
        }
        const template = catalog.templates.find(candidate => candidate.id === state.templateId);
        if (!template) throw Error('Prepared weapon template is missing');
        const stats = effectiveStats(template, state.stats);
        const calculation = calculateWeapon(
            stats,
            undefined,
            {mode: 'body', partId: 'body', distance: 0, accuracy: 100},
            template.kind,
            weaponCalculationContext(catalog, state, template)
        );
        result.weapons.push({
            id: row.id,
            name: state.name,
            stats: [
                fact(t('mapPackageReview.type'), equipmentType(state).key),
                fact(t('mapPackageReview.damagePerProjectile'), stats.Damage),
                fact(t('mapPackageReview.effectiveMagazine'), calculation.effectiveClipSize),
                fact(t('mapPackageReview.reloadS'), calculation.reloadTime),
                fact('DPS', calculation.theoreticalDps),
                fact(t('mapPackageReview.sustainedDps'), calculation.sustainedDps),
                fact(t('mapPackageReview.reserveAmmo'), calculation.reserveAmmo),
                fact(t('mapPackageReview.fullDamageRangeM'), stats['DamageFalloff.x']),
                fact(t('mapPackageReview.falloffEndM'), stats['DamageFalloff.y'])
            ]
        });
        if (calculation.error) result.warnings.push(state.name + ': ' + calculation.error);
    }

    result.mods = manifest.dependencies.map(id => {
        const split = id.match(/^(.*)-(\d+\.\d+\.\d+)$/);
        return {id, name: split?.[1] ?? id, version: split?.[2] ?? '—'};
    });
    const reader = asFileReader(files);
    for (const path of reader.paths()) {
        if (!path.startsWith(packFolder + '/forge/plans/') || !path.endsWith('.plan.forge')) continue;
        result.plans.push(parsePlan(reader.text(path), path));
    }
    result.plans.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
    result.warnings.push(t('mapPackageReview.enemiesIncludePopulationAndAlarmCandidatesRefere'));
    result.warnings.push(t('mapPackageReview.weaponsListsTheSelectedWorkshopEquipmentNativeBa'));
    result.warnings = [...new Set(result.warnings)];
    return result;
}
