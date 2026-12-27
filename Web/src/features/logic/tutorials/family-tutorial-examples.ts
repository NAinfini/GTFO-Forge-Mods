import type {ResourceDomain} from '../../../forge/generated/wire.ts';
import {Example, textRef} from './basic-tutorial-examples.ts';
import {tutorialFill, type TutorialText} from './tutorial-texts.ts';
import type {ForgeTemplate} from '../../../forge/template-library.ts';
import {ticksFromSeconds} from '../../../forge/tick-time.ts';
import {singleTextResource} from '../../../forge/text-resource.ts';

// Provenance for coverage only; all examples are ordinary editable behavior documents.
export const mechanismFamilies = [
    'bossbar',
    'dex-tweaker',
    'double-sided-doors',
    'envtemp',
    'eosext-dimension-warp',
    'eosext-emp',
    'eosext-sec-door',
    'excellent-os',
    'extra-enemy-abilities',
    'extra-survival-wave',
    'extradoor',
    'gtfxp',
    'recoildata',
    'sec-door-terminal-interface',
    'spawnapart',
    'syringe',
    'termgames',
    'termquery',
    'eosext-security-sensor',
    'eosext-sec-door-terminal',
    'shuttleboxes',
    'gshootintheair'
] as const;

export function familyTutorialExample(id: string, title: TutorialText, summary: TutorialText, notes: TutorialText): ForgeTemplate {
    const b = new Example();
    let domain: ResourceDomain = 'map';
    const branch = (id: string, from: string, condition: string, port = 'next') => {
        b.node(id, 'forge.control.flow.branch');
        b.flow(from, id, port);
        b.wire(condition, 'value', id, 'condition');
        return id;
    };
    const compare = (id: string, type: string, operator: string, right: import('../../../forge/contracts.ts').JsonValue, from: string, port: string) => {
        b.node(id, 'forge.condition.predicate.compare', {value_type: type}, {operator, right});
        b.wire(from, port, id, 'left');
        return id;
    };
    const variable = (name: string, type = 'number', scope = 'level', initial = 0) =>
        b.node(name, 'forge.variable.store.declare', {name: 'tutorial.' + id + '.' + name, value_type: type, scope}, {initial});
    const access = (node: string, name: string, write = false, type = 'number') => {
        b.node(node, write ? 'forge.variable.store.write' : 'forge.variable.store.read', {value_type: type});
        b.wire(name, 'variable', node, 'variable');
        return node;
    };
    const increment = (from: string, name: string, prefix: string, port = 'next') => {
        access(prefix + 'Read', name);
        b.flow(from, prefix + 'Read', port);
        b.node(prefix + 'Add', 'forge.modifier.value.add', {operation: 'add', input_count: 2}, {b: 1});
        b.wire(prefix + 'Read', 'value', prefix + 'Add', 'a');
        access(prefix + 'Write', name, true);
        b.flow(prefix + 'Read', prefix + 'Write');
        b.wire(prefix + 'Add', 'value', prefix + 'Write', 'value');
        return prefix + 'Write';
    };
    const event = () => {
        b.trigger('Event', 'forge.trigger.status.event_received');
        b.field('event_name', 'Event', 'parameter', 'message', 'example.family.1', 'tutorial.' + id.replaceAll('-', '.'));
        return 'Event';
    };
    const register = (name: string, command: string) => {
        b.node(
            name,
            'forge.action.map.terminal_content',
            {kind: 'command', operation: 'add', name: command, rule: 'normal', slot: name === 'RegisterWrong' ? 39 : 38},
            {text: singleTextResource(command)}
        );
        b.field(name.toLowerCase() + '_slot', name, 'parameter', 'slot', 'example.family.2', name === 'RegisterWrong' ? 39 : 38);
        b.wire('TerminalObject', 'target', name, 'terminals');
        return name;
    };
    const chooseZone = (trigger: string, other?: string) => {
        b.node('ZoneObject', 'forge.selector.target.map_object');
        b.field('zone', 'ZoneObject', 'parameter', 'address', 'example.family.3');
        b.node(trigger + 'ZoneMatch', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
        b.wire(trigger, 'zone', trigger + 'ZoneMatch', 'left');
        b.wire('ZoneObject', 'target', trigger + 'ZoneMatch', 'right');
        const gate = branch(trigger + 'ZoneGate', trigger, trigger + 'ZoneMatch');
        if (other) {
            b.node(other + 'ZoneMatch', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
            b.wire(other, 'zone', other + 'ZoneMatch', 'left');
            b.wire('ZoneObject', 'target', other + 'ZoneMatch', 'right');
            branch(other + 'ZoneGate', other, other + 'ZoneMatch');
        }
        return gate;
    };
    const self = (node: string, from: string, port: string) => {
        if (!b.nodes.some(row => row.id === 'Players')) b.players();
        b.node(node, 'forge.selector.target.filter', {relation: 'self', empty: 'emit-empty'});
        b.wire('Players', 'targets', node, 'candidates');
        b.wire(from, port, node, 'anchor');
        return node;
    };
    const doorEvent = (trigger: string, object: string, field: string) => {
        b.trigger(trigger, 'forge.trigger.interaction.door_state');
        b.node(object, 'forge.selector.target.map_object');
        b.field(field, trigger, 'parameter', 'address', field === 'door' ? 'example.family.4' : 'example.family.5', undefined, [
            {node: object, kind: 'parameter', name: 'address'}
        ]);
        b.node(trigger + 'ObjectMatch', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
        b.wire(trigger, 'door', trigger + 'ObjectMatch', 'left');
        b.wire(object, 'target', trigger + 'ObjectMatch', 'right');
        const selected = branch(trigger + 'ObjectGate', trigger, trigger + 'ObjectMatch');
        compare(trigger + 'Open', 'string', 'eq', 'open', trigger, 'state');
        return branch(trigger + 'Gate', selected, trigger + 'Open', 'then');
    };
    if (id === 'bossbar') {
        domain = 'enemy';
        b.trigger('Spawn', 'forge.trigger.enemy.spawned');
        b.players();
        b.node('Pulse', 'forge.control.flow.repeat', {first_pulse: 'immediate'}, {interval: ticksFromSeconds(0.2)});
        b.flow('Spawn', 'Pulse');
        b.field('interval', 'Pulse', 'input', 'interval', 'example.family.6', ticksFromSeconds(0.2));
        b.node('Health', 'forge.query.entity.health');
        b.wire('Spawn', 'enemy', 'Health', 'entity');
        b.node('Ratio', 'forge.modifier.value.add', {operation: 'divide', input_count: 2, zero_policy: 'reject'});
        b.wire('Health', 'value', 'Ratio', 'a');
        b.wire('Health', 'maximum', 'Ratio', 'b');
        b.node('Show', 'forge.action.presentation.hud_value', {placement: 'status_bar', form: 'percent', audience: 'team'}, {visible: true, maximum: 1});
        b.wire('Players', 'targets', 'Show', 'viewers');
        b.wire('Ratio', 'value', 'Show', 'value');
        b.flow('Pulse', 'Show', 'body');
        b.trigger('Death', 'forge.trigger.enemy.death_started');
        b.node(
            'Hide',
            'forge.action.presentation.hud_value',
            {placement: 'status_bar', form: 'percent', audience: 'team'},
            {visible: false, value: 0, maximum: 1}
        );
        b.wire('Players', 'targets', 'Hide', 'viewers');
        b.flow('Death', 'Hide');
        b.field('label', 'Show', 'input', 'label', 'example.family.7', textRef('example.family.8'));
    } else if (id === 'dex-tweaker') {
        b.trigger('Objective', 'forge.trigger.objective.state_changed');
        b.field('objective', 'Objective', 'parameter', 'resource', 'example.family.9');
        compare('Reached', 'integer', 'gte', 1, 'Objective', 'count');
        b.field('threshold', 'Reached', 'input', 'right', 'example.family.10', 1);
        branch('Gate', 'Objective', 'Reached');
        b.node('Once', 'forge.control.flow.once');
        b.flow('Gate', 'Once', 'then');
        b.players();
        b.node('Each', 'forge.control.flow.for_each');
        b.flow('Once', 'Each', 'first');
        b.wire('Players', 'targets', 'Each', 'candidates');
        b.node('Damage', 'forge.action.combat.damage', {mitigation_policy: 'receiver_rules'}, {amount: 5, damage_kind: 'dot'});
        b.flow('Each', 'Damage', 'body');
        b.wire('Each', 'item', 'Damage', 'targets');
        b.field('damage', 'Damage', 'input', 'amount', 'example.family.11', 5);
        b.node('Infect', 'forge.action.player.infection_change', {operation: 'add'}, {amount: 0.05, cap: 1});
        b.flow('Damage', 'Infect');
        b.wire('Each', 'item', 'Infect', 'targets');
        b.field('infection', 'Infect', 'input', 'amount', 'example.family.12', 0.05);
    } else if (id === 'double-sided-doors' || id === 'extradoor') {
        const first = doorEvent('DoorEvent', 'Door', 'door');
        if (id === 'extradoor') {
            b.node('Once', 'forge.control.flow.once');
            b.flow(first, 'Once', 'then');
            b.node('Wave', 'forge.action.map.wave_start');
            b.field('wave', 'Wave', 'input', 'wave', 'example.family.13');
            b.flow('Once', 'Wave', 'first');
        } else {
            const second = doorEvent('OtherEvent', 'OtherDoor', 'otherdoor');
            for (const [gate, target, node] of [
                [first, 'OtherDoor', 'OpenOther'],
                [second, 'Door', 'OpenFirst']
            ]) {
                b.node(node, 'forge.action.map.door_open', {operation: 'open', bypass_policy: 'respect'});
                b.flow(gate, node, 'then');
                b.wire(target, 'target', node, 'doors');
            }
        }
    } else if (id === 'envtemp') {
        variable('Temperature', 'number', 'player', 20);
        b.trigger('Enter', 'forge.trigger.spatial.entered');
        b.trigger('Exit', 'forge.trigger.spatial.exited');
        const gate = chooseZone('Enter', 'Exit');
        for (const [trigger, from, value] of [
            ['Enter', gate, 40],
            ['Exit', 'ExitZoneGate', 20]
        ] as const) {
            access(trigger + 'Write', 'Temperature', true, 'number');
            b.flow(from, trigger + 'Write', 'then');
            b.wire(trigger, 'target', trigger + 'Write', 'subject');
            b.field(
                trigger.toLowerCase() + '_temperature',
                trigger + 'Write',
                'input',
                'value',
                trigger === 'Enter' ? 'example.family.14' : 'example.family.15',
                value
            );
        }
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.node('Pulse', 'forge.control.flow.repeat', {first_pulse: 'after_interval'}, {interval: ticksFromSeconds(1)});
        b.flow('Start', 'Pulse');
        b.players();
        b.node('Each', 'forge.control.flow.for_each');
        b.flow('Pulse', 'Each', 'body');
        b.wire('Players', 'targets', 'Each', 'candidates');
        access('Read', 'Temperature', false, 'number');
        b.flow('Each', 'Read', 'body');
        b.wire('Each', 'item', 'Read', 'subject');
        compare('Hot', 'number', 'gte', 35, 'Read', 'value');
        b.field('threshold', 'Hot', 'input', 'right', 'example.family.16', 35);
        branch('Gate', 'Read', 'Hot');
        b.node('Damage', 'forge.action.combat.damage', {mitigation_policy: 'receiver_rules'}, {amount: 1, damage_kind: 'dot'});
        b.flow('Gate', 'Damage', 'then');
        b.wire('Each', 'item', 'Damage', 'targets');
        b.field('damage', 'Damage', 'input', 'amount', 'example.family.17', 1);
    } else if (id === 'eosext-dimension-warp') {
        b.trigger('Enter', 'forge.trigger.spatial.entered');
        const gate = chooseZone('Enter');
        self('EnteringPlayer', 'Enter', 'target');
        b.node('Warp', 'forge.action.player.teleport', {}, {dimension: 1});
        b.flow(gate, 'Warp', 'then');
        b.wire('EnteringPlayer', 'targets', 'Warp', 'players');
        b.field('dimension', 'Warp', 'input', 'dimension', 'example.family.18', 1);
    } else if (id === 'eosext-emp' || id === 'extra-enemy-abilities') {
        b.players();
        let entry: string;
        if (id === 'eosext-emp') entry = event();
        else {
            domain = 'enemy';
            b.trigger('Acquire', 'forge.trigger.enemy.target_acquired');
            entry = 'Acquire';
            b.node('Position', 'forge.query.entity.position');
            b.wire('Acquire', 'enemy', 'Position', 'entity');
            b.node(
                'Area',
                'forge.selector.target.shape_overlap',
                {shape: 'sphere', empty: 'emit-empty'},
                {radius: 8, angle: 360, height: 0, extents: [0, 0, 0]}
            );
            b.wire('Players', 'targets', 'Area', 'candidates');
            b.wire('Position', 'position', 'Area', 'center');
            b.field('radius', 'Area', 'input', 'radius', 'example.family.19', 8);
        }
        b.node('Disable', 'forge.action.map.device_disable', {operation: 'disable'}, {duration: ticksFromSeconds(5), device_filter: ['flashlight']});
        b.flow(entry, 'Disable');
        b.wire(id === 'eosext-emp' ? 'Players' : 'Area', 'targets', 'Disable', 'targets');
        b.field('duration', 'Disable', 'input', 'duration', 'example.family.20', ticksFromSeconds(5));
        b.field('devices', 'Disable', 'input', 'device_filter', 'example.family.21', ['flashlight']);
    } else if (id === 'eosext-sec-door') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.object('Door', 'example.family.22', 'door');
        b.node('Text', 'forge.action.presentation.interaction_text', {mode: 'replace'});
        b.flow('Start', 'Text');
        b.wire('Door', 'target', 'Text', 'targets');
        b.field('text', 'Text', 'input', 'text', 'example.family.23', textRef('example.family.24'));
        b.field('mode', 'Text', 'parameter', 'mode', 'example.family.25', 'replace');
    } else if (id === 'excellent-os') {
        b.trigger('Log', 'forge.trigger.interaction.terminal_log_read');
        b.node('TerminalObject', 'forge.selector.target.map_object');
        b.field('terminal', 'Log', 'parameter', 'address', 'example.family.26', undefined, [{node: 'TerminalObject', kind: 'parameter', name: 'address'}]);
        b.node('ObjectMatch', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
        b.wire('Log', 'terminal', 'ObjectMatch', 'left');
        b.wire('TerminalObject', 'target', 'ObjectMatch', 'right');
        branch('ObjectGate', 'Log', 'ObjectMatch');
        compare('FileMatch', 'string', 'eq', 'briefing.txt', 'Log', 'file');
        b.field('file', 'FileMatch', 'input', 'right', 'example.family.27', 'briefing.txt');
        branch('Gate', 'ObjectGate', 'FileMatch', 'then');
        b.players();
        b.message('Message', 'example.family.28');
        b.flow('Gate', 'Message', 'then');
    } else if (id === 'extra-survival-wave') {
        const entry = event();
        b.node('Wave', 'forge.action.map.wave_start');
        b.flow(entry, 'Wave');
        b.field('wave', 'Wave', 'input', 'wave', 'example.family.29');
    } else if (id === 'gtfxp') {
        b.trigger('Death', 'forge.trigger.enemy.death_started');
        variable('Experience');
        const write = increment('Death', 'Experience', 'XP');
        compare('Threshold', 'number', 'gte', 3, 'XPAdd', 'value');
        b.field('threshold', 'Threshold', 'input', 'right', 'example.family.30', 3);
        branch('Gate', write, 'Threshold');
        b.node('Once', 'forge.control.flow.once');
        b.flow('Gate', 'Once', 'then');
        b.players();
        b.node('Each', 'forge.control.flow.for_each');
        b.flow('Once', 'Each', 'first');
        b.wire('Players', 'targets', 'Each', 'candidates');
        b.node('Reward', 'forge.action.combat.attribute_apply', {operation: 'add'}, {attribute_1: 'melee-damage', amount_1: 0.1});
        b.flow('Each', 'Reward', 'body');
        b.wire('Each', 'item', 'Reward', 'targets');
        b.wire('Each', 'item', 'Reward', 'source');
        b.field('reward', 'Reward', 'input', 'amount_1', 'example.family.31', 0.1);
    } else if (id === 'gshootintheair') {
        domain = 'weapon';
        b.trigger('Aim', 'forge.trigger.combat.aim_state');
        b.node('AimGate', 'forge.control.flow.enum_switch', {enum_set: 'aim_phase', case_count: 2});
        b.flow('Aim', 'AimGate');
        b.wire('Aim', 'phase', 'AimGate', 'value');
        b.node('Movement', 'forge.query.player.movement_state');
        b.wire('Aim', 'actor', 'Movement', 'player');
        for (const [node, state] of [
            ['Jump', 'jump'],
            ['Fall', 'fall']
        ]) {
            b.node(node, 'forge.condition.predicate.compare', {value_type: 'enum', enum_set: 'player_movement_state'}, {operator: 'eq', right: state});
            b.wire('Movement', 'state', node, 'left');
        }
        branch('JumpGate', 'AimGate', 'Jump', 'case_1');
        branch('FallGate', 'JumpGate', 'Fall', 'otherwise');
        b.node('Fire', 'forge.action.weapon.auto_fire', {required_state: 'aiming'});
        b.flow('JumpGate', 'Fire', 'then');
        b.flow('FallGate', 'Fire', 'then');
        b.wire('Aim', 'equipment', 'Fire', 'equipment');
        b.wire('Aim', 'actor', 'Fire', 'holder');
    } else if (id === 'recoildata') {
        domain = 'weapon';
        b.trigger('Shot', 'forge.trigger.combat.shot_committed');
        b.node('Profile', 'forge.query.weapon.profile');
        b.wire('Shot', 'equipment', 'Profile', 'equipment');
        b.node('Recoil', 'forge.action.weapon.recoil');
        b.flow('Shot', 'Recoil');
        b.wire('Shot', 'equipment', 'Recoil', 'equipment');
        for (const [axis, port] of [
            ['Horizontal', 'horizontal'],
            ['Vertical', 'vertical']
        ]) {
            b.node(axis, 'forge.modifier.value.add', {operation: 'multiply', input_count: 2}, {b: 1});
            b.wire('Profile', 'recoil_' + port, axis, 'a');
            b.wire(axis, 'value', 'Recoil', port);
        }
        b.field('scale', 'Horizontal', 'input', 'b', 'example.family.32', 1, [{node: 'Vertical', kind: 'input', name: 'b'}]);
        b.wire('Profile', 'recoil_recovery', 'Recoil', 'recovery');
        b.wire('Profile', 'recoil_camera_kick', 'Recoil', 'camera_kick');
    } else if (id === 'eosext-security-sensor') {
        b.node('Group', 'forge.selector.target.object_group');
        b.field('group', 'Group', 'parameter', 'group', 'example.family.33', 'tutorial.sensors');
        b.trigger('Enter', 'forge.trigger.spatial.entered');
        b.node('InGroup', 'forge.condition.list.contains');
        b.wire('Group', 'targets', 'InGroup', 'items');
        b.wire('Enter', 'zone', 'InGroup', 'item');
        const gate = branch('SensorGate', 'Enter', 'InGroup');
        b.players();
        b.message('Warning', 'example.family.34');
        b.flow(gate, 'Warning', 'then');
        for (const [trigger, action, detect, message] of [
            ['DisableEvent', 'Disable', 'off', 'tutorial.sensors.off'],
            ['EnableEvent', 'Enable', 'on', 'tutorial.sensors.on']
        ]) {
            b.trigger(trigger, 'forge.trigger.status.event_received');
            b.field(trigger.toLowerCase() + '_message', trigger, 'parameter', 'message', detect === 'off' ? 'example.family.35' : 'example.family.36', message);
            b.node(action, 'forge.action.map.trigger_zone_state', {detect, show: 'unchanged'});
            b.flow(trigger, action);
            b.wire('Group', 'targets', action, 'zones');
        }
    } else if (id === 'sec-door-terminal-interface' || id === 'eosext-sec-door-terminal') {
        // Reuse the same ordinary terminal, door and result-feedback composition.
        const override = id === 'eosext-sec-door-terminal';
        const command = override ? 'access_override' : 'forge_open';
        const gate = b.terminal('Terminal', command);
        b.object('Door', 'example.family.37');
        b.node('Open', 'forge.action.map.door_open', {operation: 'open', bypass_policy: override ? 'force' : 'respect'});
        b.flow(gate, 'Open', 'then');
        b.wire('Door', 'target', 'Open', 'doors');
        b.feedback('Open', 'Terminal', 'DoorResult', 'example.family.38');
        register('Register', command);
        b.flow(override ? event() : b.trigger('Start', 'forge.trigger.session.expedition_started'), 'Register');
    } else if (id === 'spawnapart') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.players();
        b.node('Each', 'forge.control.flow.for_each');
        b.flow('Start', 'Each');
        b.wire('Players', 'targets', 'Each', 'candidates');
        for (let i = 0; i < 4; i++) {
            compare('Index' + i, 'integer', 'eq', i, 'Each', 'index');
            branch('Gate' + i, i === 0 ? 'Each' : 'Gate' + (i - 1), 'Index' + i, i === 0 ? 'body' : 'otherwise');
            b.node('Teleport' + i, 'forge.action.player.teleport', {}, {rotation: [0, 0, 0]});
            b.flow('Gate' + i, 'Teleport' + i, 'then');
            b.wire('Each', 'item', 'Teleport' + i, 'players');
            b.field('destination' + i, 'Teleport' + i, 'input', 'destination', tutorialFill('example.family.destination', {number: String(i + 1)}), [0, 0, 0]);
        }
        const others = [1, 2, 3].map(i => ({node: 'Teleport' + i, kind: 'input' as const, name: 'area'}));
        b.field('area', 'Teleport0', 'input', 'area', 'example.family.39', undefined, others);
        b.field(
            'rotation',
            'Teleport0',
            'input',
            'rotation',
            'example.family.40',
            [0, 0, 0],
            [1, 2, 3].map(i => ({node: 'Teleport' + i, kind: 'input' as const, name: 'rotation'}))
        );
    } else if (id === 'syringe') {
        domain = 'consumable';
        b.trigger('Use', 'forge.trigger.equipment.use_started');
        self('User', 'Use', 'actor');
        b.node('Heal', 'forge.action.combat.heal', {overheal_policy: 'clamp'}, {amount: 20});
        b.flow('Use', 'Heal');
        b.wire('User', 'targets', 'Heal', 'targets');
        b.wire('Use', 'equipment', 'Heal', 'source');
        b.field('amount', 'Heal', 'input', 'amount', 'example.family.41', 20);
    } else if (id === 'shuttleboxes') {
        b.trigger('Insert', 'forge.trigger.interaction.item_placed');
        b.node('Give', 'forge.action.inventory.give', {}, {quantity: 1});
        b.flow('Insert', 'Give');
        b.wire('Insert', 'actor', 'Give', 'inventories');
        b.field('reward', 'Give', 'input', 'item', 'example.family.42');
        b.field('quantity', 'Give', 'input', 'quantity', 'example.family.43', 1);
    } else if (id === 'termquery' || id === 'termgames') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        variable('Count');
        const gate = b.terminal('Terminal', id === 'termquery' ? 'forge_count' : 'guess_7');
        if (id === 'termquery') {
            b.trigger('Death', 'forge.trigger.enemy.death_started');
            increment('Death', 'Count', 'Kill');
            access('Read', 'Count');
            b.flow(gate, 'Read', 'then');
            b.node('Format', 'forge.modifier.value.text');
            b.field('format', 'Format', 'input', 'template', 'example.family.44', textRef('example.family.45'));
            b.wire('Read', 'value', 'Format', 'value_1');
            b.node('Reply', 'forge.action.map.terminal_output', {severity: 'info'}, {lifetime: ticksFromSeconds(6)});
            b.flow('Read', 'Reply');
            b.wire('Terminal', 'terminal', 'Reply', 'terminals');
            b.wire('Format', 'value', 'Reply', 'text');
            register('Register', 'forge_count');
            b.flow('Start', 'Register');
        } else {
            compare('WrongMatch', 'string', 'eq', 'GUESS_2', 'Terminal', 'command');
            const wrong = branch('WrongGate', gate, 'WrongMatch', 'otherwise');
            const write = increment(gate, 'Count', 'Guess', 'then');
            b.flow(wrong, 'GuessRead', 'then');
            branch('Answer', write, 'TerminalMatch');
            for (const [node, port, key] of [
                ['Correct', 'then', 'example.family.correct'],
                ['Wrong', 'otherwise', 'example.family.wrong']
            ]) {
                b.node(node + 'Format', 'forge.modifier.value.text');
                b.field(node.toLowerCase() + '_format', node + 'Format', 'input', 'template', 'example.family.46', textRef(key));
                b.wire('GuessAdd', 'value', node + 'Format', 'value_1');
                b.node(node, 'forge.action.map.terminal_output', {severity: 'info'}, {lifetime: ticksFromSeconds(6)});
                b.flow('Answer', node, port);
                b.wire('Terminal', 'terminal', node, 'terminals');
                b.wire(node + 'Format', 'value', node, 'text');
            }
            register('Register', 'guess_7');
            register('RegisterWrong', 'guess_2');
            b.flow('Start', 'Register');
            b.flow('Register', 'RegisterWrong');
        }
    } else throw Error('Unknown mechanism family: ' + id);
    for (const node of b.nodes) {
        if (node.capabilityId === 'forge.control.flow.for_each') node.inputs = {...node.inputs, budget: 512};
    }
    const example = b.build('mechanism-' + id, title, summary, notes);
    example.document.graph.domain = domain;
    return example;
}
