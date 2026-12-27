import type {LocalText} from '../../shared/i18n/local-text.ts';
import type {Act} from './map-journey.ts';
import type {Glyph} from './map-anim.ts';

// 攻略动画的基础动作库：关卡路线的每段动画都由这些基础动作拼成，不为某一关单独写动画。
// 每个基础动作有固定的参数、图标、配色与节奏；推演（map-journey）产出的每个动作都归到这里的一项，
// 时间表（map-anim）按这里的节奏排时间、按动作种类出关键帧。新机制先在这里加一项，再由数据引用。

type PrimitiveFamily = 'move' | 'combat' | 'alarm' | 'door' | 'scan' | 'terminal' | 'item' | 'power' | 'objective' | 'defense' | 'enemy' | 'world' | 'extract';
export type PrimitiveId =
    | 'move.walk'
    | 'move.sneak'
    | 'move.run'
    | 'move.warp'
    | 'move.wait'
    | 'move.gap'
    | 'move.elevator'
    | 'combat.stealth-kill'
    | 'combat.fight'
    | 'combat.boss'
    | 'combat.shoot'
    | 'alarm.normal'
    | 'alarm.infinite'
    | 'alarm.error'
    | 'wave.spawn'
    | 'wave.stop'
    | 'wave.hold'
    | 'door.open'
    | 'door.locked'
    | 'door.security-scan'
    | 'door.bulkhead'
    | 'door.blood'
    | 'scan.bio'
    | 'scan.team'
    | 'scan.moving'
    | 'scan.cluster'
    | 'scan.sustained'
    | 'terminal.command'
    | 'terminal.log'
    | 'terminal.password'
    | 'terminal.alarm-off'
    | 'item.search'
    | 'item.pick-up'
    | 'item.carry'
    | 'item.insert'
    | 'item.set-down'
    | 'item.resources'
    | 'item.supply'
    | 'power.generator'
    | 'power.cell'
    | 'reactor.startup'
    | 'reactor.shutdown'
    | 'reactor.code'
    | 'reactor.verify'
    | 'uplink.connect'
    | 'uplink.verify'
    | 'hsu.sample'
    | 'datacube.retrieve'
    | 'objective.gather'
    | 'objective.terminal'
    | 'objective.activate'
    | 'defense.cfoam'
    | 'defense.sentry'
    | 'defense.mine'
    | 'enemy.sleeping'
    | 'enemy.waking'
    | 'enemy.scout'
    | 'enemy.spawn-point'
    | 'world.fog'
    | 'world.lights'
    | 'world.checkpoint'
    | 'extract';
type Text = LocalText;
/** 节奏：distance 按路长匀速（速度为画布单位 / 秒），最短、最长秒数封顶；action 是站定做事的秒数范围；instant 不占时间。 */
type Pacing = {kind: 'distance'; rate: number; min: number; max: number} | {kind: 'action'; min: number; max: number} | {kind: 'instant'};
/** 参数是这个基础动作需要的数据：位置（point）、区域（zone）、门（door）、物品（item）、接收设备（receiver）、来怪方向（spawns）、时长（seconds）等。 */
type PrimitiveParam =
    | 'players'
    | 'zone'
    | 'door'
    | 'point'
    | 'path'
    | 'item'
    | 'receiver'
    | 'spawns'
    | 'scan'
    | 'round'
    | 'command'
    | 'seconds'
    | 'enemies'
    | 'target';
export type GuidePrimitive = {
    id: PrimitiveId;
    family: PrimitiveFamily;
    glyph: Glyph;
    tone: 'accent' | 'info' | 'ok' | 'warn' | 'danger' | 'sleep' | 'muted';
    label: Text;
    covers: Text;
    params: readonly PrimitiveParam[];
    pacing: Pacing;
};

/** 走路的匀速（画布单位 / 秒，1×）：原生跑步速度 6 米 / 秒（PlayerDataBlock runMoveSpeed），实机地形每米 8 个单位。 */
export const WALK_SPEED = 6 * 8;
/** 一段走路最短、最长几秒：近处不一闪而过；很远的一段（超过约 50 米）封顶 8 秒、按比例走快，不让一步拖成几十秒。
 *  很短的一段（不到半秒的路）按 60 单位 / 秒走完，不为凑最短时长慢下来。 */
const LEG_SECONDS = {min: 0.5, max: 8};
/** 双手搬大件时的速率：搬运物品不能跑（原生 ItemDataBlock.canMoveQuick=false），按步行速度走（PlayerDataBlock walkMoveSpeed 3.5 ÷ runMoveSpeed 6）。 */
export const CARRY_RATE = 3.5 / 6;
const walk: Pacing = {kind: 'distance', rate: 1, min: LEG_SECONDS.min, max: LEG_SECONDS.max};
const action = (min: number, max: number): Pacing => ({kind: 'action', min, max});
const instant: Pacing = {kind: 'instant'};
const p = (
    id: PrimitiveId,
    family: PrimitiveFamily,
    glyph: Glyph,
    tone: GuidePrimitive['tone'],
    label: Text,
    covers: Text,
    params: readonly PrimitiveParam[],
    pacing: Pacing
): GuidePrimitive => ({id, family, glyph, tone, label, covers, params, pacing});

const GUIDE_PRIMITIVES: readonly GuidePrimitive[] = [
    p('move.walk', 'move', 'search', 'muted', 'guidePrimitives.walk', 'guidePrimitives.walk_along_the_real_floor_and', ['players', 'zone', 'door'], walk),
    p(
        'move.sneak',
        'move',
        'sleep',
        'sleep',
        'guidePrimitives.sneak',
        'guidePrimitives.walk_past_sleeping_enemies_at_walking',
        ['players', 'zone', 'enemies'],
        {kind: 'distance', rate: 3.5 / 6, min: 1, max: 10}
    ),
    p(
        'move.run',
        'move',
        'threat',
        'danger',
        'guidePrimitives.run_and_gun',
        'guidePrimitives.keep_moving_and_shooting_while_an',
        ['players', 'zone', 'spawns'],
        {kind: 'distance', rate: 0.7, min: 1, max: 8}
    ),
    p(
        'move.warp',
        'move',
        'warp',
        'accent',
        'guidePrimitives.warp',
        'guidePrimitives.a_native_event_warps_the_team',
        ['players', 'point', 'zone'],
        action(0.7, 0.7)
    ),
    p('move.wait', 'move', 'warp', 'accent', 'guidePrimitives.wait', 'guidePrimitives.wait_out_a_native_timer_such', ['players', 'seconds'], action(0.3, 2.5)),
    p(
        'move.gap',
        'move',
        'warp',
        'muted',
        'guidePrimitives.unrouted_door',
        'guidePrimitives.the_door_has_no_exported_floor',
        ['players', 'door'],
        action(0.7, 0.7)
    ),
    p(
        'move.elevator',
        'move',
        'elevator',
        'accent',
        'guidePrimitives.elevator_drop',
        'guidePrimitives.the_team_lands_from_the_elevator',
        ['players', 'zone', 'spawns'],
        action(0.8, 2.4)
    ),
    p(
        'combat.stealth-kill',
        'combat',
        'sleep',
        'sleep',
        'guidePrimitives.stealth_kill',
        'guidePrimitives.quietly_melee_the_named_sleeping_enemies',
        ['players', 'zone', 'enemies'],
        action(1, 6)
    ),
    p(
        'combat.fight',
        'combat',
        'threat',
        'danger',
        'guidePrimitives.clear_room',
        'guidePrimitives.melee_small_enemies_solo_and_big',
        ['players', 'zone', 'enemies'],
        action(1, 6)
    ),
    p(
        'combat.boss',
        'combat',
        'threat',
        'danger',
        'guidePrimitives.kill_a_boss',
        'guidePrimitives.the_team_shoots_the_boss_until',
        ['players', 'zone', 'enemies'],
        action(1.8, 8)
    ),
    p(
        'combat.shoot',
        'combat',
        'threat',
        'warn',
        'guidePrimitives.shoot',
        'guidePrimitives.players_turn_and_fire_tracers',
        ['players', 'target', 'spawns'],
        action(0.5, 1.5)
    ),
    p(
        'alarm.normal',
        'alarm',
        'threat',
        'danger',
        'guidePrimitives.alarm_scan',
        'guidePrimitives.waves_spawn_during_the_scan_and',
        ['players', 'door', 'scan', 'spawns'],
        action(1.5, 4)
    ),
    p(
        'alarm.error',
        'alarm',
        'threat',
        'danger',
        'guidePrimitives.endless_alarm',
        'guidePrimitives.keeps_spawning_after_the_scan_until',
        ['players', 'door', 'scan', 'spawns'],
        action(1.5, 4)
    ),
    p(
        'alarm.infinite',
        'alarm',
        'threat',
        'danger',
        'guidePrimitives.persistent_waves',
        'guidePrimitives.a_native_event_starts_persistent_waves',
        ['players', 'zone', 'spawns'],
        action(1.5, 4)
    ),
    p(
        'wave.spawn',
        'alarm',
        'threat',
        'danger',
        'guidePrimitives.wave_spawns',
        'guidePrimitives.a_native_event_spawns_a_wave',
        ['spawns', 'enemies'],
        action(0, 1.5)
    ),
    p('wave.stop', 'alarm', 'threat', 'ok', 'guidePrimitives.waves_stop', 'guidePrimitives.a_native_stop_event_or_alarm', ['zone'], instant),
    p(
        'wave.hold',
        'alarm',
        'threat',
        'warn',
        'guidePrimitives.hold_position',
        'guidePrimitives.the_team_holds_one_spot_against',
        ['players', 'zone', 'spawns'],
        action(0.8, 6)
    ),
    p('door.open', 'door', 'search', 'ok', 'guidePrimitives.open_door', 'guidePrimitives.the_door_opens_and_the_zone', ['door'], instant),
    p('door.locked', 'door', 'keycard', 'warn', 'guidePrimitives.locked_door', 'guidePrimitives.the_door_needs_a_key_card', ['door'], instant),
    p(
        'door.security-scan',
        'door',
        'search',
        'info',
        'guidePrimitives.security_door_scan',
        'guidePrimitives.complete_the_scan_at_the_door',
        ['players', 'door', 'scan'],
        action(0.8, 4)
    ),
    p(
        'door.bulkhead',
        'door',
        'bulkhead-key',
        'info',
        'guidePrimitives.bulkhead_door',
        'guidePrimitives.insert_a_bulkhead_key_or_use',
        ['players', 'door', 'item', 'receiver'],
        action(0.5, 0.5)
    ),
    p(
        'door.blood',
        'door',
        'blood',
        'danger',
        'guidePrimitives.blood_door',
        'guidePrimitives.opening_it_releases_the_enemies_behind',
        ['players', 'door', 'spawns'],
        action(1.2, 2)
    ),
    p(
        'scan.bio',
        'scan',
        'search',
        'info',
        'guidePrimitives.bioscan',
        'guidePrimitives.stand_in_the_circle_until_it',
        ['players', 'point', 'scan'],
        action(0.8, 4)
    ),
    p(
        'scan.team',
        'scan',
        'search',
        'info',
        'guidePrimitives.team_scan',
        'guidePrimitives.all_four_stand_in_the_big',
        ['players', 'point', 'scan'],
        action(0.8, 4)
    ),
    p(
        'scan.moving',
        'scan',
        'search',
        'info',
        'guidePrimitives.moving_scan',
        'guidePrimitives.the_circle_follows_the_supplied_path',
        ['players', 'point', 'path', 'scan'],
        action(0.8, 4)
    ),
    p(
        'scan.cluster',
        'scan',
        'search',
        'info',
        'guidePrimitives.cluster_scan',
        'guidePrimitives.a_set_of_small_circles_one',
        ['players', 'point', 'scan'],
        action(0.8, 4)
    ),
    p(
        'scan.sustained',
        'scan',
        'search',
        'info',
        'guidePrimitives.sustained_scan',
        'guidePrimitives.hold_position_in_the_circle_for',
        ['players', 'point', 'scan'],
        action(0.8, 4)
    ),
    p(
        'terminal.command',
        'terminal',
        'terminal',
        'accent',
        'guidePrimitives.terminal_command',
        'guidePrimitives.one_player_types_a_command_while',
        ['players', 'point', 'command'],
        action(0.7, 1.2)
    ),
    p(
        'terminal.log',
        'terminal',
        'log',
        'accent',
        'guidePrimitives.read_a_log',
        'guidePrimitives.use_logs_then_read_the_file',
        ['players', 'point', 'command'],
        action(0.7, 1.2)
    ),
    p(
        'terminal.password',
        'terminal',
        'code',
        'accent',
        'guidePrimitives.terminal_password',
        'guidePrimitives.enter_a_password_found_elsewhere',
        ['players', 'point', 'command'],
        action(0.7, 1.2)
    ),
    p(
        'terminal.alarm-off',
        'terminal',
        'terminal',
        'ok',
        'guidePrimitives.turn_off_alarm',
        'guidePrimitives.type_the_alarm_shutdown_command_at',
        ['players', 'point', 'command'],
        action(1.2, 1.2)
    ),
    p(
        'item.search',
        'item',
        'search',
        'info',
        'guidePrimitives.search',
        'guidePrimitives.split_up_to_search_the_finder',
        ['players', 'zone', 'item'],
        action(1.2, 2.4)
    ),
    p(
        'item.pick-up',
        'item',
        'objective-item',
        'ok',
        'guidePrimitives.pick_up',
        'guidePrimitives.walk_to_the_item_and_pick',
        ['players', 'item'],
        action(1, 2)
    ),
    p('item.carry', 'item', 'objective-item', 'ok', 'guidePrimitives.carry', 'guidePrimitives.the_item_stays_on_its_carrier', ['players', 'item'], instant),
    p(
        'item.insert',
        'item',
        'objective-item',
        'ok',
        'guidePrimitives.insert_or_deliver',
        'guidePrimitives.insert_the_item_into_a_device',
        ['players', 'item', 'receiver'],
        action(0.5, 0.5)
    ),
    p(
        'item.set-down',
        'item',
        'objective-item',
        'ok',
        'guidePrimitives.set_down',
        'guidePrimitives.put_the_item_down_at_the',
        ['players', 'item', 'point'],
        action(0.5, 0.5)
    ),
    p(
        'item.resources',
        'item',
        'ammo',
        'ok',
        'guidePrimitives.collect_resources',
        'guidePrimitives.after_clearing_split_up_to_collect',
        ['players', 'zone'],
        action(1, 2)
    ),
    p('item.supply', 'item', 'ammo', 'muted', 'guidePrimitives.resources_on_the_way', 'guidePrimitives.only_shows_what_is_here_while', ['zone'], instant),
    p(
        'power.generator',
        'power',
        'power-cell',
        'info',
        'guidePrimitives.generator',
        'guidePrimitives.a_cell_goes_into_the_generator',
        ['players', 'receiver'],
        action(0.5, 0.5)
    ),
    p(
        'power.cell',
        'power',
        'power-cell',
        'info',
        'guidePrimitives.carry_a_power_cell',
        'guidePrimitives.cells_are_heavy_items_one_per',
        ['players', 'item', 'receiver'],
        action(0.5, 0.5)
    ),
    p(
        'reactor.startup',
        'objective',
        'reactor',
        'info',
        'guidePrimitives.reactor_startup',
        'guidePrimitives.start_it_then_warm_up_defend',
        ['players', 'point', 'round'],
        action(1, 2.5)
    ),
    p(
        'reactor.shutdown',
        'objective',
        'reactor',
        'info',
        'guidePrimitives.reactor_shutdown',
        'guidePrimitives.type_the_shutdown_command_then_defend',
        ['players', 'point', 'round'],
        action(1, 2.5)
    ),
    p(
        'reactor.code',
        'objective',
        'code',
        'info',
        'guidePrimitives.read_the_code',
        'guidePrimitives.read_this_round_s_code_at',
        ['players', 'point', 'round'],
        action(0.7, 1.5)
    ),
    p(
        'reactor.verify',
        'objective',
        'code',
        'info',
        'guidePrimitives.submit_the_code',
        'guidePrimitives.enter_the_code_at_the_reactor',
        ['players', 'point', 'round'],
        action(1, 2.5)
    ),
    p(
        'uplink.connect',
        'objective',
        'uplink',
        'accent',
        'guidePrimitives.connect_uplink',
        'guidePrimitives.start_the_uplink_at_the_terminal',
        ['players', 'point', 'command'],
        action(1, 2)
    ),
    p(
        'uplink.verify',
        'objective',
        'uplink',
        'accent',
        'guidePrimitives.verify_uplink',
        'guidePrimitives.enter_the_verification_code_round_by',
        ['players', 'point', 'round'],
        action(1, 2.5)
    ),
    p(
        'hsu.sample',
        'objective',
        'flask',
        'ok',
        'guidePrimitives.hsu_sample',
        'guidePrimitives.find_the_hsu_and_take_the',
        ['players', 'point', 'scan'],
        action(1, 2.5)
    ),
    p(
        'datacube.retrieve',
        'objective',
        'objective-item',
        'ok',
        'guidePrimitives.retrieve_an_item',
        'guidePrimitives.find_the_objective_item_and_bring',
        ['players', 'item', 'receiver'],
        action(1, 2)
    ),
    p(
        'objective.gather',
        'objective',
        'objective-item',
        'ok',
        'guidePrimitives.gather_items',
        'guidePrimitives.split_up_to_gather_pocket_items',
        ['players', 'zone'],
        action(1.2, 2.4)
    ),
    p(
        'objective.terminal',
        'objective',
        'terminal',
        'accent',
        'guidePrimitives.objective_terminal',
        'guidePrimitives.type_the_objective_command_or_download',
        ['players', 'point', 'command'],
        action(1, 2.5)
    ),
    p(
        'objective.activate',
        'objective',
        'objective-item',
        'ok',
        'guidePrimitives.activate_a_device',
        'guidePrimitives.activate_the_objective_device_may_start',
        ['players', 'point'],
        action(1, 2.5)
    ),
    p(
        'defense.cfoam',
        'defense',
        'foam',
        'warn',
        'guidePrimitives.c_foam_the_door',
        'guidePrimitives.foam_the_door_enemies_will_come',
        ['players', 'door'],
        instant
    ),
    p(
        'defense.sentry',
        'defense',
        'sentry',
        'warn',
        'guidePrimitives.place_a_sentry',
        'guidePrimitives.set_a_sentry_beside_the_hold',
        ['players', 'point'],
        instant
    ),
    p('defense.mine', 'defense', 'mine', 'warn', 'guidePrimitives.place_mines', 'guidePrimitives.lay_mines_on_the_enemies_path', ['players', 'point'], instant),
    p(
        'enemy.sleeping',
        'enemy',
        'sleep',
        'sleep',
        'guidePrimitives.sleeping_enemies',
        'guidePrimitives.asleep_in_place_do_not_wake',
        ['zone', 'enemies'],
        instant
    ),
    p('enemy.waking', 'enemy', 'threat', 'danger', 'guidePrimitives.wake_up', 'guidePrimitives.sleeping_enemies_wake_and_charge', ['zone', 'enemies'], instant),
    p('enemy.scout', 'enemy', 'threat', 'warn', 'guidePrimitives.scout', 'guidePrimitives.walks_the_zone_and_puts_out', ['zone', 'enemies'], instant),
    p(
        'enemy.spawn-point',
        'enemy',
        'threat',
        'danger',
        'guidePrimitives.spawn_direction',
        'guidePrimitives.waves_enter_through_open_doors',
        ['spawns'],
        instant
    ),
    p('world.fog', 'world', 'fog', 'muted', 'guidePrimitives.fog_change', 'guidePrimitives.a_native_event_changes_fog_height', ['zone', 'seconds'], instant),
    p(
        'world.lights',
        'world',
        'lights',
        'muted',
        'guidePrimitives.lights_change',
        'guidePrimitives.a_native_event_switches_zone_lights',
        ['zone', 'seconds'],
        instant
    ),
    p('world.checkpoint', 'world', 'checkpoint', 'muted', 'guidePrimitives.checkpoint', 'guidePrimitives.after_passing_a_checkpoint_door_a', ['door'], instant),
    p(
        'extract',
        'extract',
        'extract',
        'ok',
        'guidePrimitives.extract',
        'guidePrimitives.the_team_reaches_the_exit_and',
        ['players', 'point', 'scan', 'spawns'],
        action(1.3, 3.5)
    )
];
const byId = new Map(GUIDE_PRIMITIVES.map(entry => [entry.id, entry]));
export const guidePrimitive = (id: PrimitiveId) => {
    const entry = byId.get(id);
    if (!entry) throw new Error('Unknown guide animation block: ' + id);
    return entry;
};

/** 积木引用直接选择现有关键帧配方；教程和关卡没有各自的动画实现。 */
export const primitiveRecipes = {
    'move.walk': 'stay',
    'move.sneak': 'sneak',
    'move.run': 'alarm',
    'move.warp': 'warp',
    'move.wait': 'stay',
    'move.gap': 'gap',
    'move.elevator': 'entry',
    'combat.stealth-kill': 'clear',
    'combat.fight': 'clear',
    'combat.boss': 'clear',
    'combat.shoot': 'shoot',
    'alarm.normal': 'scan',
    'alarm.infinite': 'scan',
    'alarm.error': 'scan',
    'wave.spawn': 'ambush',
    'wave.stop': 'effect',
    'wave.hold': 'hold',
    'door.open': 'effect',
    'door.locked': 'effect',
    'door.security-scan': 'scan',
    'door.bulkhead': 'stay',
    'door.blood': 'blood',
    'scan.bio': 'scan',
    'scan.team': 'scan',
    'scan.moving': 'scan',
    'scan.cluster': 'scan',
    'scan.sustained': 'scan',
    'terminal.command': 'terminal',
    'terminal.log': 'terminal',
    'terminal.password': 'terminal',
    'terminal.alarm-off': 'terminal',
    'item.search': 'search',
    'item.pick-up': 'pick-up',
    'item.carry': 'stay',
    'item.insert': 'stay',
    'item.set-down': 'stay',
    'item.resources': 'collect',
    'item.supply': 'supply',
    'power.generator': 'stay',
    'power.cell': 'stay',
    'reactor.startup': 'objective',
    'reactor.shutdown': 'objective',
    'reactor.code': 'terminal',
    'reactor.verify': 'objective',
    'uplink.connect': 'terminal',
    'uplink.verify': 'terminal',
    'hsu.sample': 'objective',
    'datacube.retrieve': 'pick-up',
    'objective.gather': 'search',
    'objective.terminal': 'terminal',
    'objective.activate': 'objective',
    'defense.cfoam': 'effect',
    'defense.sentry': 'effect',
    'defense.mine': 'effect',
    'enemy.sleeping': 'effect',
    'enemy.waking': 'effect',
    'enemy.scout': 'effect',
    'enemy.spawn-point': 'threat',
    'world.fog': 'effect',
    'world.lights': 'effect',
    'world.checkpoint': 'effect',
    extract: 'extract'
} as const satisfies Record<PrimitiveId, string>;

/** 积木选择现有动作实现；关卡与教程共用这一映射。 */
function guideBlockKind(id: PrimitiveId, round?: Act['nativeRound']): Act['kind'] {
    guidePrimitive(id);
    if (round && (id === 'reactor.startup' || id === 'reactor.shutdown' || id === 'reactor.verify')) return 'terminal';
    if (id === 'move.walk') return 'walk';
    if (id === 'move.wait') return 'warp-wait';
    if (id === 'item.carry' || id === 'power.cell') return 'carry';
    if (id === 'item.insert' || id === 'power.generator' || id === 'door.bulkhead') return 'insert';
    if (id === 'item.set-down') return 'set-down';
    if (id === 'combat.shoot') return 'hold';
    const recipe = primitiveRecipes[id];
    return recipe === 'effect' ? 'stay' : recipe;
}

/** 动作里除位置、时间与参与者之外字段的空默认值；推演（map-journey）与成品动作（guideAction）共用。 */
export const emptyActFields = () => ({
    found: [],
    foundAt: {},
    loot: [],
    scan: null,
    spawns: [],
    burst: null,
    mines: false,
    objective: null,
    verify: false,
    terminal: null,
    to: null,
    commands: false,
    unending: false,
    alarmOff: false,
    enemies: [],
    sleepers: [],
    sleeping: [],
    victims: [],
    chased: [],
    bosses: [],
    waves: [],
    round: null,
    gathered: [],
    opens: null,
    quiet: false
});

/** 只有这一处创建动作默认值。机制参数覆盖默认值，位置与参与者始终由输入提供。 */
export function guideAction(kind: Act['kind'], input: Pick<Act, 'zone' | 'center' | 'area' | 'players' | 'at'> & Partial<Act>): Act {
    const act: Act = {
        jump: 0,
        seconds: 0,
        ...emptyActFields(),
        ...input,
        kind
    };
    act.primitive = primitivesOf(act)[0];
    act.seconds = actionSeconds(act, input.seconds);
    return act;
}

type GuideBlock = {id: PrimitiveId; params: Pick<Act, 'zone' | 'center' | 'area' | 'players' | 'at'> & Partial<Act>};
/** 参数化积木编入同一 Act；没有另一份关键帧或播放器。 */
export function instantiateGuideBlock({id, params}: GuideBlock): Act {
    guidePrimitive(id);
    const kind = guideBlockKind(id, params.nativeRound);
    const shapes: Partial<Record<PrimitiveId, NonNullable<Act['scan']>['shapes'][number]>> = {
        'scan.bio': 'big',
        'scan.team': 'team',
        'scan.moving': 'moving',
        'scan.cluster': 'cluster',
        'scan.sustained': 'sustained',
        'alarm.normal': 'team',
        'alarm.error': 'team',
        'alarm.infinite': 'team',
        'door.security-scan': 'team'
    };
    const objectives: Partial<Record<PrimitiveId, string>> = {
        'reactor.startup': 'Reactor_Startup',
        'reactor.shutdown': 'Reactor_Shutdown',
        'reactor.code': 'Reactor_Startup',
        'reactor.verify': 'Reactor_Startup',
        'uplink.connect': 'TerminalUplink',
        'uplink.verify': 'TerminalUplink',
        'hsu.sample': 'HSU_FindSample',
        'datacube.retrieve': 'RetrieveBigItems',
        'objective.gather': 'GatherSmallItems',
        'objective.terminal': 'TerminalCommand'
    };
    const shape = shapes[id];
    return guideAction(kind, {
        destination: kind === 'stay' ? params.zone : undefined,
        scan: shape ? {shapes: [shape], alarm: id.startsWith('alarm.')} : null,
        objective: objectives[id] ?? null,
        quiet: id === 'combat.stealth-kill',
        verify: id === 'reactor.verify' || id === 'uplink.verify',
        alarmOff: id === 'terminal.alarm-off' || id === 'wave.stop',
        unending: id === 'alarm.error' || id === 'alarm.infinite',
        commands: id.startsWith('terminal.') || id === 'uplink.connect' || id === 'uplink.verify' || id === 'reactor.code' || id === 'objective.terminal',
        inserted: id === 'power.generator' ? 'power-cell' : id === 'door.bulkhead' ? 'bulkhead-key' : undefined,
        mines: id === 'defense.mine',
        world: id === 'world.fog' ? ['fog'] : id === 'world.lights' ? ['lights'] : undefined,
        burst: id === 'door.blood' ? params.center : null,
        ...(id === 'enemy.sleeping' ? {sleepers: [params.center], sleeping: params.enemies ?? []} : {}),
        ...(id === 'enemy.waking' || id === 'enemy.scout' ? {victims: [params.center]} : {}),
        ...params,
        block: id
    });
}

/** 一个动作归到哪些基础动作：第一项是主要的（决定时长与图例），其余是同时发生的（扫描里的警报、开门、开火……）。 */
type PrimitiveInput = Pick<
    Act,
    | 'kind'
    | 'scan'
    | 'objective'
    | 'verify'
    | 'commands'
    | 'alarmOff'
    | 'unending'
    | 'burst'
    | 'spawns'
    | 'bosses'
    | 'victims'
    | 'quiet'
    | 'found'
    | 'loot'
    | 'mines'
    | 'door'
    | 'command'
    | 'nativeRound'
    | 'chased'
    | 'sleepers'
    | 'download'
    | 'uplink'
    | 'inserted'
    | 'world'
    | 'defense'
    | 'opens'
> & {carried?: readonly string[]; block?: PrimitiveId};
export function primitivesOf(act: PrimitiveInput): PrimitiveId[] {
    const ids = derivedPrimitives(act);
    return [...new Set(act.block ? [act.block, ...ids.slice(1)] : ids)];
}
function derivedPrimitives(act: PrimitiveInput): PrimitiveId[] {
    const shapes = act.scan?.shapes ?? [],
        extra: PrimitiveId[] = [];
    if (act.spawns.length || act.chased.length) extra.push('enemy.spawn-point', 'combat.shoot');
    if (act.sleepers.length) extra.push('enemy.sleeping');
    if (act.mines) extra.push('defense.mine');
    if (act.defense?.some(entry => entry.kind === 'foam')) extra.push('defense.cfoam');
    if (act.defense?.some(entry => entry.kind === 'sentry')) extra.push('defense.sentry');
    if (act.world?.includes('fog')) extra.push('world.fog');
    if (act.world?.includes('lights')) extra.push('world.lights');
    const scanShape = (): PrimitiveId =>
        shapes.includes('team')
            ? 'scan.team'
            : shapes.includes('moving')
              ? 'scan.moving'
              : shapes.includes('cluster')
                ? 'scan.cluster'
                : shapes.includes('sustained')
                  ? 'scan.sustained'
                  : 'scan.bio';
    const objectiveMain = (): PrimitiveId => {
        const type = act.objective ?? '',
            phase = act.nativeRound?.phase;
        return /^Reactor_Shutdown/.test(type)
            ? phase === 'code'
                ? 'reactor.code'
                : act.verify
                  ? 'reactor.verify'
                  : 'reactor.shutdown'
            : /^Reactor/.test(type)
              ? phase === 'code'
                  ? 'reactor.code'
                  : act.verify || phase === 'verify'
                    ? 'reactor.verify'
                    : 'reactor.startup'
              : /Uplink/.test(type)
                ? act.nativeRound
                    ? phase === 'start' && act.nativeRound.round === 1
                        ? 'uplink.connect'
                        : 'uplink.verify'
                    : act.verify
                      ? 'uplink.verify'
                      : 'uplink.connect'
                : /HSU/.test(type)
                  ? 'hsu.sample'
                  : /RetrieveBigItems/.test(type)
                    ? 'datacube.retrieve'
                    : /GatherSmallItems/.test(type)
                      ? 'objective.gather'
                      : /Terminal/.test(type)
                        ? 'objective.terminal'
                        : 'objective.activate';
    };
    switch (act.kind) {
        case 'walk':
        case 'arrive':
        case 'stay':
            return ['move.walk'];
        case 'carry':
            return ['item.carry'];
        case 'sneak':
            return ['move.sneak', 'enemy.sleeping'];
        case 'alarm':
            return ['move.run', 'alarm.error', 'enemy.spawn-point', 'combat.shoot'];
        case 'warp':
            return ['move.warp'];
        case 'warp-wait':
            return ['move.wait'];
        case 'gap':
            return ['move.gap'];
        case 'entry':
            return ['move.elevator', ...extra];
        case 'search':
            return ['item.search', ...extra];
        case 'pick-up':
            return ['item.pick-up', ...extra];
        case 'collect':
            return ['item.resources', ...(act.loot.includes('log') ? ['terminal.log' as const] : []), ...extra];
        case 'supply':
            return ['item.supply'];
        case 'insert':
            return act.door || act.inserted === 'bulkhead-key'
                ? ['door.bulkhead']
                : act.inserted === 'power-cell'
                  ? ['power.generator', 'power.cell']
                  : ['item.insert'];
        case 'set-down':
            return ['item.set-down'];
        case 'scan': {
            const base: PrimitiveId[] = act.scan?.alarm ? [act.unending && !act.burst ? 'alarm.error' : 'alarm.normal', scanShape()] : [scanShape()];
            return [
                ...base,
                ...(act.door || act.opens !== null ? ['door.security-scan' as const, 'door.open' as const] : []),
                ...(act.burst ? ['door.blood' as const] : []),
                ...extra
            ];
        }
        case 'blood':
            return ['door.blood', 'door.open', ...extra];
        // 反应堆、上行的读码与验证轮是在终端上做的：归到这一轮的基础动作，不算普通终端指令。
        case 'terminal':
            if (act.nativeRound && act.objective) return [objectiveMain(), ...extra];
            return [
                act.alarmOff
                    ? 'terminal.alarm-off'
                    : /^READ\b/i.test(act.command ?? '')
                      ? 'terminal.log'
                      : /PASSWORD|UNLOCK/i.test(act.command ?? '')
                        ? 'terminal.password'
                        : 'terminal.command',
                ...(act.alarmOff ? ['wave.stop' as const] : []),
                ...extra
            ];
        case 'objective':
            return [objectiveMain(), ...(act.scan ? [scanShape()] : []), ...(act.unending ? ['alarm.infinite' as const] : []), ...extra];
        case 'hold':
            return ['wave.hold', ...extra];
        case 'ambush':
            return ['wave.spawn', ...extra];
        case 'clear':
            return [
                act.quiet ? 'combat.stealth-kill' : act.bosses.length ? 'combat.boss' : 'combat.fight',
                ...(act.bosses.some(boss => boss.asleep) || act.victims.length ? ['enemy.waking' as const] : []),
                'combat.shoot',
                ...extra
            ];
        case 'extract':
            return ['extract', ...(act.scan ? [act.scan.alarm ? ('alarm.normal' as const) : scanShape()] : []), ...extra];
        case 'threat':
            return ['enemy.spawn-point'];
    }
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
/** 一段走路几秒（1×）：WALK_SPEED × rate 匀速，按 LEG_SECONDS 封顶（慢速时上限按同样比例放宽，远路上也看得出慢）；短于半秒的路不凑时长。 */
export function legSeconds(length: number, rate = 1) {
    if (length <= 1e-6) return 0;
    const pace = WALK_SPEED * rate,
        raw = length / pace;
    return clamp(raw, Math.min(LEG_SECONDS.min, length / 60), LEG_SECONDS.max / rate);
}
/** 沿路走的动作（潜行、边打边走）按路长与这个基础动作的速率、上下限算时长。 */
export function spanSeconds(kind: 'sneak' | 'alarm', length: number) {
    const pacing = guidePrimitive(kind === 'sneak' ? 'move.sneak' : 'move.run').pacing as Extract<Pacing, {kind: 'distance'}>;
    return length <= 1e-6 ? 0 : clamp(length / (WALK_SPEED * pacing.rate), pacing.min, pacing.max);
}
/** 原生计时的等待（例如闪回现实前的秒数）在动画里压缩到「原地等待」的范围；真实秒数写在文字里。 */
export function waitSeconds(native: number) {
    const pacing = guidePrimitive('move.wait').pacing as Extract<Pacing, {kind: 'action'}>;
    return native <= 1e-6 ? 0 : clamp(native, pacing.min, pacing.max);
}

/** 外部秒数与站位所需秒数也受同一积木上限约束；等待保存原生秒数，展示压缩。 */
export function actionSeconds(act: Act, requested = act.seconds): number {
    if (act.kind === 'sneak' || act.kind === 'alarm') return spanSeconds(act.kind, act.jump);
    if (act.kind === 'warp-wait') return act.waitForTeam ? requested : waitSeconds(act.wait ?? requested);
    const pacing = guidePrimitive(primitivesOf(act)[0]!).pacing;
    if (pacing.kind !== 'action') return 0;
    return clamp(requested > 0 ? requested : primitiveSeconds(act), pacing.min, pacing.max);
}

/** 站定做事的时长（1×，秒）：按动作内容取一个值，再按主要基础动作的上下限封顶。走路与潜行、边打边走在时间表里按路长算。 */
export function primitiveSeconds(act: Parameters<typeof primitivesOf>[0]): number {
    const main = guidePrimitive(primitivesOf(act)[0]!),
        pacing = main.pacing;
    if (pacing.kind !== 'action') return 0;
    const shapes = act.scan?.shapes ?? [];
    let value: number;
    switch (act.kind) {
        case 'entry':
            value = act.spawns.length ? 1.8 : 0.8;
            break;
        case 'pick-up':
            value = 1.4;
            break;
        case 'search':
            value = 1.6;
            break;
        case 'collect':
            value = 1.2 + 0.1 * Math.min(6, act.loot.length);
            break;
        case 'insert':
        case 'set-down':
            value = 0.5;
            break;
        case 'scan':
            value = 0.7 + 0.4 * Math.max(0, shapes.length - 1) + (shapes.includes('sustained') ? 0.3 : 0) + (act.scan?.alarm ? 1.2 : 0) + (act.burst ? 1 : 0);
            break;
        case 'blood':
            value = 1.6;
            break;
        case 'terminal':
            value = act.alarmOff ? 1.2 : act.commands ? 1 : 0.7;
            break;
        case 'clear':
            value = 0.5 + act.bosses.reduce((sum, boss) => sum + 1.8 + (boss.brood ? 0.8 : 0), 0) + (act.victims.length || !act.bosses.length ? 1.2 : 0);
            break;
        case 'objective':
            value = /^Reactor/.test(act.objective ?? '') ? (act.verify ? 2.3 : 1.9) : act.spawns.length ? 1.8 : 1.2;
            break;
        case 'hold':
            value = act.spawns.length ? 1.5 : 0.8;
            break;
        case 'ambush':
            value = act.spawns.length ? 1.5 : 0;
            break;
        case 'warp':
        case 'gap':
            value = 0.7;
            break;
        case 'extract':
            value = 1.3 + (act.scan ? 1.2 : act.spawns.length ? 0.8 : 0);
            break;
        default:
            value = 0;
    }
    return value <= 0 ? 0 : clamp(value, pacing.min, pacing.max);
}
