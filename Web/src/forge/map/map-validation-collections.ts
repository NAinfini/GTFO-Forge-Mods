import type {MapRoom, MapProject, MapWaveSpawn} from './map-types.ts';
import {waveRosterCountValid, waveRowSettingsValid, waveStartValid} from './map-wave-data.ts';
import {validNamedWaveSpawn} from './map-wave-spawn.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {scanMovementTypes, scanRadiusValid, scanTeamSpeedsValid} from './map-scan-coverage.ts';
import {scanAppearanceProblems} from './map-scan-appearance.ts';
import {finiteSingle} from './map-room-point.ts';
import {enemyRuleMaximumCount} from './map-spawn-rules.ts';
import {FIXED_SACK_LIMIT, DIMENSION_LANDING_SLOTS, ID} from './map-project-base.ts';
import {type MapIssue, issue} from './map-issues.ts';
import {fields, validText, vector, array, uniqueIds} from './map-validation-fields.ts';
import {isRecord} from '../json.ts';
import {isTextResource} from '../text-resource.ts';

export function globallyUniqueIds(project: MapProject, errors: MapIssue[]): void {
    const values = [
        ...(['zones', 'rooms', 'doors', 'pickups'] as const).flatMap(field => project[field].map((value, index) => ({value, path: `${field}[${index}].id`}))),
        ...project.rooms.flatMap((room, roomIndex) =>
            isRecord(room) && Array.isArray(room.items)
                ? room.items.map((value, itemIndex) => ({value, path: `rooms[${roomIndex}].items[${itemIndex}].id`}))
                : []
        ),
        ...project.zones.flatMap((zone, zoneIndex) =>
            isRecord(zone) && Array.isArray(zone.enemies)
                ? zone.enemies.map((value, enemyIndex) => ({value, path: `zones[${zoneIndex}].enemies[${enemyIndex}].id`}))
                : []
        ),
        ...project.rooms.flatMap((room, roomIndex) =>
            isRecord(room) && Array.isArray(room.enemySpawns)
                ? room.enemySpawns.map((value, enemyIndex) => ({value, path: `rooms[${roomIndex}].enemySpawns[${enemyIndex}].id`}))
                : []
        ),
        ...project.rooms.flatMap((room, roomIndex) =>
            isRecord(room) && Array.isArray(room.fixedItems)
                ? room.fixedItems.map((value, itemIndex) => ({value, path: `rooms[${roomIndex}].fixedItems[${itemIndex}].id`}))
                : []
        ),
        ...project.rooms.flatMap((room, roomIndex) =>
            isRecord(room) && Array.isArray(room.respawnSacks)
                ? room.respawnSacks.map((value, sackIndex) => ({value, path: `rooms[${roomIndex}].respawnSacks[${sackIndex}].id`}))
                : []
        ),
        ...project.rooms.flatMap((room, roomIndex) =>
            isRecord(room) && Array.isArray(room.dimensionLandings)
                ? room.dimensionLandings.map((value, landingIndex) => ({value, path: `rooms[${roomIndex}].dimensionLandings[${landingIndex}].id`}))
                : []
        ),
        ...(Array.isArray(project.waves) ? project.waves.map((value, index) => ({value, path: `waves[${index}].id`})) : [])
    ];
    const seen = new Map();
    for (const {value, path} of values) {
        if (!isRecord(value) || typeof value.id !== 'string' || !ID.test(value.id)) continue;
        if (seen.has(value.id)) errors.push(issue('duplicate_id', path, {field: 'project', id: value.id}, [value.id]));
        else seen.set(value.id, path);
    }
}

/** 波次库的结构不变式（合同 §4.2.10）：非空且唯一的 settings 与名单作者块 id、随机与精确名单的字段互斥、
 *  各种出怪点的字段互斥、Zone / 房间引用、出怪点与定点物品同一房间发布帧。`settings` 块在编译出的
 *  原生文档里是否真的存在，由 `map-waves.ts` 的 `waveLibraryIssues` 在带原生数据的边界上核对
 *  （`validateProject` 拿不到原生数据，不猜）。 */
export function validateWaves(project: MapProject, errors: MapIssue[], zoneIds: Set<string>, roomIds: Set<string>): void {
    if (project.waves === undefined) return;
    if (!array(project.waves, 'waves', 'waves', errors)) return;
    const settings = new Map<string, string>();
    for (const [index, wave] of project.waves.entries()) {
        const path = `waves[${index}]`;
        if (!fields(wave, ['id', 'name', 'mode', 'settings', 'population', 'roster', 'members', 'spawn'], path, errors)) continue;
        if (!validText(wave.id, 'wave id', `${path}.id`, errors, {id: true, max: 80}) || !wave.id.startsWith('wave:'))
            errors.push(issue('wave_id', `${path}.id`, {id: String(wave.id)}, [String(wave.id)]));
        validText(wave.name, 'wave name', `${path}.name`, errors);
        if (wave.mode !== 'exact' && wave.mode !== 'random') errors.push(issue('wave_mode', `${path}.mode`, {mode: String(wave.mode)}));
        // `settings` 与精确名单的 `members` 都是作者块 id：非空字符串，且在库里唯一。
        const owners = [wave.settings, ...(wave.mode === 'exact' && Array.isArray(wave.members) ? wave.members : [])];
        for (const [at, owner] of owners.entries()) {
            const ownerPath = at === 0 ? `${path}.settings` : `${path}.members[${at - 1}]`;
            if (typeof owner !== 'string' || !owner.trim()) {
                errors.push(issue('wave_settings', ownerPath, {settings: String(owner)}));
                continue;
            }
            const other = settings.get(owner);
            if (other !== undefined) errors.push(issue('wave_settings_shared', ownerPath, {settings: owner, wave: wave.id, other}));
            else settings.set(owner, wave.id);
        }
        if (wave.mode === 'random') {
            if (!Number.isSafeInteger(wave.population) || (wave.population ?? 0) <= 0 || (wave.population ?? 0) > 0xffffffff)
                errors.push(issue('wave_population_missing', `${path}.population`, {}));
            if (wave.roster !== undefined || wave.members !== undefined) errors.push(issue('wave_mode', path, {mode: wave.mode}));
        } else if (wave.mode === 'exact') {
            if (wave.population !== undefined) errors.push(issue('wave_mode', path, {mode: wave.mode}));
            if (!Array.isArray(wave.roster) || !wave.roster.length) errors.push(issue('wave_roster', `${path}.roster`));
            else {
                for (const [rowIndex, row] of wave.roster.entries()) {
                    const rowPath = `${path}.roster[${rowIndex}]`;
                    if (!fields(row, ['enemy', 'count', 'endless', 'settings'], rowPath, errors)) continue;
                    if (
                        !Number.isSafeInteger(row.enemy) ||
                        row.enemy < 1 ||
                        row.enemy > 0xffffffff ||
                        !waveRosterCountValid(row.count) ||
                        (row.endless !== undefined && row.endless !== true) ||
                        (row.settings !== undefined && !waveRowSettingsValid(row.settings))
                    )
                        errors.push(issue('wave_roster_row', rowPath));
                }
                const enemies = wave.roster.filter(row => row && typeof row === 'object').map(row => row.enemy);
                if (new Set(enemies).size !== enemies.length) errors.push(issue('wave_roster_duplicate', `${path}.roster`));
                if (!Array.isArray(wave.members) || wave.members.length !== wave.roster.length) errors.push(issue('wave_members', `${path}.members`));
            }
        }
        validateWaveSpawn(wave.spawn, path, errors, zoneIds, roomIds);
    }
    if (project.waveStarts === undefined) return;
    if (!array(project.waveStarts, 'waveStarts', 'waveStarts', errors)) return;
    for (const [index, row] of project.waveStarts.entries()) {
        const path = `waveStarts[${index}]`;
        if (!fields(row, ['host', 'starts'], path, errors)) continue;
        if (
            !row.host ||
            typeof row.host !== 'object' ||
            typeof row.host.owner !== 'string' ||
            !Array.isArray(row.starts) ||
            !row.starts.length ||
            row.starts[0]?.kind !== 'together' ||
            !row.starts.every(waveStartValid)
        )
            errors.push(issue('wave_start', path, {}));
    }
}

/** 四级触手波次覆盖校验：单只固定触手、所在区域、敌种映射所指波次 ID 必须存在于 `project.waves` 中。 */
export function validateScoutWaves(project: MapProject, errors: MapIssue[]): void {
    const waveIds = new Set((Array.isArray(project.waves) ? project.waves : []).map(w => w?.id).filter((id): id is string => typeof id === 'string'));
    const checkWaveRef = (value: unknown, path: string, objectIds: string[] = []): void => {
        if (value === undefined) return;
        if (typeof value !== 'string' || !value || !waveIds.has(value)) errors.push(issue('wave_missing', path, {}, objectIds));
    };
    if (project.scoutTypeWaves !== undefined) {
        if (!isRecord(project.scoutTypeWaves)) errors.push(issue('game_document', 'scoutTypeWaves', {detail: 'scoutTypeWaves must be an object'}));
        else
            for (const [key, waveId] of Object.entries(project.scoutTypeWaves)) {
                if (!key.trim()) errors.push(issue('game_document', 'scoutTypeWaves', {detail: 'Empty enemy type key in scoutTypeWaves'}));
                else checkWaveRef(waveId, `scoutTypeWaves.${key}`);
            }
    }
    for (const [index, zone] of project.zones.entries()) {
        if (isRecord(zone) && zone.scoutWave !== undefined) checkWaveRef(zone.scoutWave, `zones[${index}].scoutWave`, [String(zone.id ?? '')]);
    }
    for (const [roomIndex, room] of project.rooms.entries()) {
        if (!isRecord(room) || !Array.isArray(room.enemySpawns)) continue;
        for (const [enemyIndex, enemy] of room.enemySpawns.entries()) {
            if (isRecord(enemy) && enemy.scoutWave !== undefined)
                checkWaveRef(enemy.scoutWave, `rooms[${roomIndex}].enemySpawns[${enemyIndex}].scoutWave`, [String(enemy.id ?? ''), String(room.id ?? '')]);
        }
    }
}

function validateWaveSpawn(spawn: MapWaveSpawn, path: string, errors: MapIssue[], zoneIds: Set<string>, roomIds: Set<string>): void {
    if (spawn.kind === 'named') {
        if (!validNamedWaveSpawn(spawn)) errors.push(issue('wave_spawn', `${path}.spawn`, {}));
        return;
    }
    if (!fields(spawn, ['kind', 'zoneId', 'roomId', 'areaId', 'position'], `${path}.spawn`, errors)) return;
    const row = spawn as unknown as Record<string, unknown>,
        kind = row.kind,
        has = (key: string): boolean => row[key] !== undefined;
    const bad = (): void => {
        errors.push(issue('wave_spawn', `${path}.spawn`, {}));
    };
    if (kind === 'default') {
        if (has('zoneId') || has('areaId') || has('roomId') || has('position')) bad();
        return;
    }
    if (kind === 'zone') {
        if (has('roomId') || has('areaId') || has('position')) {
            bad();
            return;
        }
        if (!validText(row.zoneId, 'zoneId', `${path}.spawn.zoneId`, errors, {id: true}) || !zoneIds.has(row.zoneId))
            errors.push(issue('reference', `${path}.spawn.zoneId`, {field: 'zoneId', id: String(row.zoneId)}));
        return;
    }
    if (kind === 'point' || kind === 'area') {
        if (has('zoneId') || (kind === 'point' ? has('areaId') : has('position'))) {
            bad();
            return;
        }
        if (!validText(row.roomId, 'roomId', `${path}.spawn.roomId`, errors, {id: true}) || !roomIds.has(row.roomId))
            errors.push(issue('reference', `${path}.spawn.roomId`, {field: 'roomId', id: String(row.roomId)}));
        if (kind === 'area') validText(row.areaId, 'areaId', `${path}.spawn.areaId`, errors, {max: 2048});
        // 与 `MapRoom.fixedItems` 同一房间发布帧：三个有限数值。
        else vector(row.position, 'wave position', `${path}.spawn.position`, errors);
        return;
    }
    bad();
}

/** 随机规则的件数设置：规则编号到 0..enemyRuleMaximumCount 的整数（极端敌人数量明确拒绝，不静默收敛）；规则是否还在由 mapEnemyRules 解析时判断。 */
export function validateRuleCounts(project: MapProject, errors: MapIssue[]): void {
    for (const field of ['randomRuleAttached', 'randomRuleCount'] as const) {
        const table = project[field];
        if (table === undefined) continue;
        if (!fields(table, Object.keys(table), field, errors)) continue;
        for (const [id, value] of Object.entries(table))
            if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > enemyRuleMaximumCount)
                errors.push(issue('finite_number', `${field}.${id}`, {field}));
    }
}

/** 限时旅程倒计时文字：旅程 id 到一份文字资源。旅程还在不在由 `map-dimension-countdown.ts` 在删旅程时维护。 */
export function validateJourneyCountdownLabels(project: MapProject, errors: MapIssue[]): void {
    const table = project.journeyCountdownLabels;
    if (table === undefined) return;
    if (!isRecord(table)) {
        errors.push(issue('object', 'journeyCountdownLabels'));
        return;
    }
    for (const [id, value] of Object.entries(table))
        if (!/^[0-9a-f-]{36}$/.test(id) || !isTextResource(value)) errors.push(issue('text', `journeyCountdownLabels.${id}`));
}

/** 扫描覆盖的结构不变式（合同 §4.2.9）：一行一个作者 ChainedPuzzle 块，`puzzle` 是作者块 id、工程里唯一；
 *  `rows` 的结构与路线点形状。组件序号 / 半径 / 移动型预设要与块自己的原生组件对得上，那需要编译出的
 *  原生数据，由 `map-scan-coverage.ts` 的 `scanCoverageProblems` 在带原生数据的边界上核对。 */
export function validateScanCoverage(project: MapProject, errors: MapIssue[], warnings: MapIssue[]): void {
    if (project.scanCoverage === undefined) return;
    if (!array(project.scanCoverage, 'scanCoverage', 'scanCoverage', errors)) return;
    const puzzles = new Set<string>();
    for (const [index, entry] of project.scanCoverage.entries()) {
        const path = `scanCoverage[${index}]`;
        if (!fields(entry, ['puzzle', 'rows'], path, errors)) continue;
        if (validText(entry.puzzle, 'puzzle', `${path}.puzzle`, errors, {id: true})) {
            if (puzzles.has(entry.puzzle)) errors.push(issue('scan_coverage_shared', `${path}.puzzle`, {block: entry.puzzle}));
            else puzzles.add(entry.puzzle);
        }
        if (!array(entry.rows, 'rows', `${path}.rows`, errors)) continue;
        for (const [rowIndex, row] of entry.rows.entries()) {
            const rowPath = `${path}.rows[${rowIndex}]`;
            if (
                !fields(
                    row,
                    [
                        'component',
                        'coverage',
                        'radius',
                        'route',
                        'teamSpeeds',
                        'movement',
                        'players',
                        'colors',
                        'shape',
                        'position',
                        'points',
                        'requiredItems',
                        'reduceSpeed',
                        'text'
                    ],
                    rowPath,
                    errors
                )
            )
                continue;
            for (const part of scanAppearanceProblems(row))
                errors.push(issue('scan_coverage_appearance', rowPath, {n: row.component + 1, part: t('mapInspector.scanAppearance.' + part)}));
            if (row.teamSpeeds !== undefined && !scanTeamSpeedsValid(row.teamSpeeds))
                errors.push(issue('scan_coverage_team_speeds', `${rowPath}.teamSpeeds`, {path: rowPath}));
            if (row.movement !== undefined && !scanMovementTypes.includes(row.movement))
                errors.push(issue('scan_coverage_movement', `${rowPath}.movement`, {path: rowPath}));
            if (!Number.isInteger(row.component) || row.component < 0)
                errors.push(issue('scan_coverage_component', `${rowPath}.component`, {path: rowPath, component: String(row.component)}));
            if (!['radius', 'room', 'zone', 'preset'].includes(row.coverage))
                errors.push(issue('scan_coverage_kind', `${rowPath}.coverage`, {coverage: String(row.coverage)}));
            if (row.radius !== undefined && !scanRadiusValid(row.radius)) errors.push(issue('scan_coverage_radius', `${rowPath}.radius`, {path: rowPath}));
            // 游戏只认本关定点摆的可拿起物品（ScanCoverageSession.TryRequiredItems → FixedPlacementSession.WardenItem），柜子、终端之类的定点物和删掉的 id 都会被拒。
            // 引用悬空不是结构损坏：文档照常读入和保存，问题面板指到用这个扫描的门（找不到就指到扫描所在房间），导出拒绝（mapExportBlockingWarningCodes）。
            if (Array.isArray(row.requiredItems))
                for (const id of row.requiredItems)
                    if (!project.rooms.some(room => (room.fixedItems ?? []).some(item => item.id === id && item.kind === 'item'))) {
                        const zone = project.zones.find(row => {
                            const enter = row.nativeFields.ChainedPuzzleToEnter as {id?: unknown} | null | undefined;
                            return typeof enter === 'object' && enter?.id === entry.puzzle;
                        });
                        warnings.push(
                            issue(
                                'scan_coverage_required_item',
                                `${rowPath}.requiredItems`,
                                {n: row.component + 1, item: String(id)},
                                zone ? [zone.id] : [],
                                row.position?.roomId ? [row.position.roomId] : []
                            )
                        );
                    }
            if (row.route === undefined) continue;
            if (!fields(row.route, ['points', 'speed'], `${rowPath}.route`, errors)) continue;
            if (!finiteSingle(row.route.speed)) errors.push(issue('scan_coverage_route_speed', `${rowPath}.route.speed`, {path: rowPath}));
            if (!array(row.route.points, 'points', `${rowPath}.route.points`, errors)) continue;
            for (const [pointIndex, point] of row.route.points.entries()) {
                const pointPath = `${rowPath}.route.points[${pointIndex}]`;
                if (!fields(point, ['roomId', 'position'], pointPath, errors)) continue;
                validText(point.roomId, 'roomId', `${pointPath}.roomId`, errors, {id: true});
                if (!Array.isArray(point.position) || point.position.length !== 3 || !point.position.every(finiteSingle))
                    errors.push(issue('scan_coverage_route_point', `${pointPath}.position`, {block: entry.puzzle}));
            }
        }
    }
}

/** 定点卵荚（合同 §4.2.10）：每房间 ≤64，位姿与定点物品同一房间发布帧，缩放为正数、变体二选一。
 *  「Zone 没开重生却摆了卵荚」是导出告警而不是工程错误（卵荚只是外观），由 `map-fixed-export.ts` 报出。 */
export function validateRespawnSacks(room: MapRoom, path: string, errors: MapIssue[]): void {
    if (room.respawnSacks === undefined) return;
    if (!array(room.respawnSacks, 'respawnSacks', `${path}.respawnSacks`, errors)) return;
    if (room.respawnSacks.length > FIXED_SACK_LIMIT) errors.push(issue('fixed_sack_limit', `${path}.respawnSacks`, {limit: FIXED_SACK_LIMIT}, [room.id]));
    uniqueIds(room.respawnSacks, `${path}.respawnSacks`, errors);
    for (const [index, sack] of room.respawnSacks.entries()) {
        const sackPath = `${path}.respawnSacks[${index}]`;
        if (!fields(sack, ['id', 'position', 'yaw', 'scale', 'variant'], sackPath, errors)) continue;
        validText(sack.id, 'sack id', `${sackPath}.id`, errors, {id: true});
        vector(sack.position, 'sack position', `${sackPath}.position`, errors);
        if (typeof sack.yaw !== 'number' || !Number.isFinite(sack.yaw)) errors.push(issue('finite_number', `${sackPath}.yaw`, {field: 'sack yaw'}, [room.id]));
        if (!finiteSingle(sack.scale) || sack.scale <= 0) errors.push(issue('fixed_sack_scale', `${sackPath}.scale`, {}, [room.id]));
        if (sack.variant !== 'large' && sack.variant !== 'small')
            errors.push(issue('fixed_sack_variant', `${sackPath}.variant`, {variant: String(sack.variant)}, [room.id]));
    }
}

/** 维度落点（合同 §4.2.10）：位姿与定点物品同一房间发布帧，`slot` 是玩家序号 0–3。落点属于房间所在的
 *  维度（主维度里的是开局每人落点），同一维度里一个序号只能有一个落点、合计不超过 4 个。维度落点的序号
 *  是否从 0 起连续是导出条件（`map-fixed-export.ts`），草稿可以先摆 1 号再摆 0 号。 */
export function validateDimensionLandings(project: MapProject, errors: MapIssue[]): void {
    const slots = new Map<string, Map<number, string>>();
    for (const [roomIndex, room] of project.rooms.entries()) {
        if (!isRecord(room) || room.dimensionLandings === undefined) continue;
        const path = `rooms[${roomIndex}].dimensionLandings`;
        if (!array(room.dimensionLandings, 'dimensionLandings', path, errors)) continue;
        uniqueIds(room.dimensionLandings, path, errors);
        const zone = project.zones.find(row => isRecord(row) && row.id === room.zoneId);
        const dimensionId = zone ? (project.native?.layouts.find(layout => layout.id === zone.layoutId)?.dimensionId ?? '') : null;
        for (const [index, landing] of room.dimensionLandings.entries()) {
            const landingPath = `${path}[${index}]`;
            if (!fields(landing, ['id', 'name', 'slot', 'position', 'yaw'], landingPath, errors)) continue;
            validText(landing.id, 'landing id', `${landingPath}.id`, errors, {id: true});
            if (landing.name !== undefined) validText(landing.name, 'landing name', `${landingPath}.name`, errors);
            vector(landing.position, 'landing position', `${landingPath}.position`, errors);
            if (typeof landing.yaw !== 'number' || !Number.isFinite(landing.yaw))
                errors.push(issue('finite_number', `${landingPath}.yaw`, {field: 'landing yaw'}, [room.id]));
            const slot = landing.slot;
            if (!Number.isInteger(slot) || slot < 0 || slot >= DIMENSION_LANDING_SLOTS) {
                errors.push(issue('dimension_landing_slot', `${landingPath}.slot`, {max: DIMENSION_LANDING_SLOTS}, [room.id, String(landing.id)], [room.id]));
                continue;
            }
            // 序号在 0–3 且一个维度里不重复，就是「每个维度最多 4 个」：第 5 个必然撞上已有的序号。
            if (dimensionId === null) continue;
            const taken = slots.get(dimensionId) ?? new Map<number, string>();
            slots.set(dimensionId, taken);
            const owner = taken.get(slot);
            if (owner !== undefined)
                errors.push(issue('dimension_landing_slot_taken', `${landingPath}.slot`, {player: slot + 1}, [owner, String(landing.id)], [room.id]));
            else taken.set(slot, String(landing.id));
        }
    }
}
