import type {ForgeGraphEdge, ForgeGraphNode, JsonValue} from '../../../forge/contracts.ts';
import {readForgeTemplate, type ForgeTemplate} from '../../../forge/template-library.ts';
import {templateDocumentLanguage} from '../../../forge/template-text.ts';
import {playerTextField, websiteTextResource} from '../../../forge/text-resource.ts';
import {ticksFromSeconds} from '../../../forge/tick-time.ts';
import {languages} from '../../../shared/i18n/languages.ts';
import {tutorialCopy, tutorialFill, type TutorialText} from './tutorial-texts.ts';
import {formatVersion} from '../../../forge/forge-version.ts';

type Parameter = ForgeTemplate['parameters'][number];
/** A text the example writes into its document: a key of the tutorial texts, read in every language. */
interface TextRef {
    textKey: string;
}
export const textRef = (textKey: string): TextRef => ({textKey});
/** These are ordinary authoring documents. Unchosen level objects and resources stay unchosen:
 * the existing template value picker obtains them from the author's own level. */
export class Example {
    nodes: ForgeGraphNode[] = [];
    edges: ForgeGraphEdge[] = [];
    entries: string[] = [];
    parameters: Parameter[] = [];
    node(id: string, capabilityId: string, parameters: Record<string, JsonValue> = {}, inputs: Record<string, JsonValue> = {}) {
        this.nodes.push({id, capabilityId, capabilityVersion: '1.0.0', bindingId: '', parameters, ...(Object.keys(inputs).length ? {inputs} : {})});
        return id;
    }
    trigger(id: string, capability: string) {
        this.node(id, capability);
        this.entries.push(id);
        return id;
    }
    wire(from: string, port: string, to: string, input: string) {
        this.edges.push({from: {node: from, port}, to: {node: to, port: input}});
    }
    flow(from: string, to: string, port = 'next') {
        this.wire(from, port, to, 'in');
    }
    field(
        id: string,
        node: string,
        kind: 'parameter' | 'input',
        name: string,
        label: string | TutorialText,
        value?: JsonValue | TextRef,
        also: Parameter['targets'] = []
    ) {
        const target = {node, kind, name},
            row = this.nodes.find(row => row.id === node)!,
            playerText = kind === 'input' && playerTextField(row.capabilityId, name);
        let text: JsonValue | undefined, values: Record<string, JsonValue> | undefined;
        if (value !== null && typeof value === 'object' && !Array.isArray(value) && 'textKey' in value) {
            const copy = tutorialCopy((value as TextRef).textKey);
            if (playerText) text = websiteTextResource(copy, 'Chinese_Simplified') as unknown as JsonValue;
            else {
                text = copy[templateDocumentLanguage];
                values = copy;
            }
        } else if (playerText && typeof value === 'string')
            text = websiteTextResource(Object.fromEntries(languages.map(row => [row.code, value])), 'Chinese_Simplified') as unknown as JsonValue;
        else text = value as JsonValue | undefined;
        this.parameters.push({
            id,
            label: typeof label === 'string' ? tutorialCopy(label) : label,
            targets: [target, ...also],
            ...(text === undefined ? {} : {value: text}),
            ...(values ? {values} : {})
        });
        if (text !== undefined)
            for (const item of [target, ...also]) {
                const targetNode = this.nodes.find(row => row.id === item.node)!;
                if (item.kind === 'parameter') targetNode.parameters[item.name] = structuredClone(text);
                else (targetNode.inputs ??= {})[item.name] = structuredClone(text);
            }
    }
    players() {
        return this.node('Players', 'forge.selector.target.players');
    }
    message(id: string, key: string) {
        this.node(id, 'forge.action.presentation.hud_message');
        this.field(
            id.toLowerCase() + '_text',
            id,
            'input',
            'text',
            id === 'First' ? 'example.basic.1' : id === 'Second' ? 'example.basic.2' : 'example.basic.3',
            textRef(key)
        );
        this.wire('Players', 'targets', id, 'viewers');
        return id;
    }
    object(id: string, label: string, field = id.toLowerCase()) {
        this.node(id, 'forge.selector.target.map_object');
        this.field(field, id, 'parameter', 'address', label);
        return id;
    }
    terminal(id = 'Terminal', command = 'forge_help', exposeAddress = true) {
        this.trigger(id, 'forge.trigger.interaction.terminal_command');
        if (exposeAddress) {
            this.node(id + 'Object', 'forge.selector.target.map_object');
            // The first target keeps the trigger's category-filtered chooser. The same choice
            // also fills a reachable required selector, so omission still blocks compilation.
            this.field(id.toLowerCase(), id, 'parameter', 'address', 'example.basic.4', undefined, [{node: id + 'Object', kind: 'parameter', name: 'address'}]);
            this.node(id + 'ObjectMatch', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
            this.node(id + 'ObjectGate', 'forge.control.flow.branch');
            this.wire(id, 'terminal', id + 'ObjectMatch', 'left');
            this.wire(id + 'Object', 'target', id + 'ObjectMatch', 'right');
            this.wire(id + 'ObjectMatch', 'value', id + 'ObjectGate', 'condition');
            this.flow(id, id + 'ObjectGate');
        }
        this.node(id + 'Match', 'forge.condition.predicate.compare', {value_type: 'string'}, {operator: 'eq'});
        // Native AddCommand stores lowercase; TryGetCommandName publishes uppercase (the same
        // normalization used by map-wave-behavior). Keep the comparison in the emitted spelling.
        this.field(id.toLowerCase() + '_command', id + 'Match', 'input', 'right', 'example.basic.5', command.toLowerCase().toUpperCase());
        this.node(id + 'Gate', 'forge.control.flow.branch');
        this.wire(id, 'command', id + 'Match', 'left');
        this.wire(id + 'Match', 'value', id + 'Gate', 'condition');
        this.flow(exposeAddress ? id + 'ObjectGate' : id, id + 'Gate', exposeAddress ? 'then' : 'next');
        return id + 'Gate';
    }
    print(id: string, terminal: string, key: string) {
        this.node(id, 'forge.action.map.terminal_output', {severity: 'info'}, {lifetime: ticksFromSeconds(6)});
        this.field(id.toLowerCase() + '_text', id, 'input', 'text', 'example.basic.6', textRef(key));
        this.wire(terminal, 'terminal', id, 'terminals');
        return id;
    }
    /** A single-recipient action is successful only with one result, succeeded status and a
     * present true commit. The execution output alone never prints a success message. */
    feedback(action: string, terminal: string, prefix: string, key: string) {
        const count = this.node(prefix + 'Count', 'forge.query.result.read', {mode: 'count'});
        const one = this.node(prefix + 'One', 'forge.condition.predicate.compare', {value_type: 'integer'}, {operator: 'eq', right: 1});
        const gate = this.node(prefix + 'CountGate', 'forge.control.flow.branch');
        const row = this.node(prefix + 'Row', 'forge.query.result.read', {mode: 'row'}, {row_index: 0});
        const state = this.node(prefix + 'State', 'forge.control.flow.enum_switch', {enum_set: 'execution_outcome', case_count: 6});
        const present = this.node(prefix + 'Committed', 'forge.control.flow.present', {value_type: 'boolean'});
        const commit = this.node(prefix + 'CommitGate', 'forge.control.flow.branch');
        const ok = this.print(prefix + 'Success', terminal, key);
        const fail = this.print(prefix + 'Failure', terminal, 'example.basic.7');
        const name = tutorialCopy('example.basic.name.' + prefix);
        const success = this.parameters.find(row => row.targets[0].node === ok)!,
            failure = this.parameters.find(row => row.targets[0].node === fail)!;
        success.label = tutorialFill('example.basic.replySuccess', {name});
        failure.label = tutorialFill('example.basic.replyFailure', {name});
        this.wire(action, 'result', count, 'result');
        this.wire(count, 'count', one, 'left');
        this.wire(one, 'value', gate, 'condition');
        this.flow(action, gate);
        this.wire(action, 'result', row, 'result');
        this.wire(row, 'status', state, 'value');
        this.flow(gate, state, 'then');
        this.flow(gate, fail, 'otherwise');
        this.wire(row, 'committed', present, 'value');
        this.flow(state, present, 'case_1');
        for (const port of ['case_2', 'case_3', 'case_4', 'case_5', 'case_6', 'otherwise']) this.flow(state, fail, port);
        this.flow(present, commit, 'present');
        this.wire(present, 'value', commit, 'condition');
        this.flow(present, fail, 'missing');
        this.flow(commit, ok, 'then');
        this.flow(commit, fail, 'otherwise');
        return ok;
    }
    build(id: string, title: TutorialText, summary: TutorialText, notes: TutorialText): ForgeTemplate {
        return readForgeTemplate({
            format: 'gtfo-forge-template',
            schemaVersion: formatVersion,
            id: 't-tutorial-' + id,
            group: 'vanilla-play',
            label: title,
            description: summary,
            notes,
            parameters: this.parameters,
            document: {
                format: 'gtfo-forge-behavior',
                schemaVersion: formatVersion,
                id: 't-tutorial-' + id,
                graph: {schemaVersion: formatVersion, domain: 'map', authority: 'host', nodes: this.nodes, edges: this.edges, entrypoints: this.entries},
                manifest: null,
                limits: {maxEventsPerTick: 128, maxCommandsPerTick: 512, maxQueuedEvents: 1024, maxCausalDepth: 16},
                // No stored places: the example is arranged once, as it is created (withArrangedCards).
                layout: {nodes: {}}
            }
        });
    }
}

export function basicTutorialExample(id: string, title: TutorialText, summary: TutorialText, notes: TutorialText): ForgeTemplate {
    const b = new Example();
    if (id === 'start-message') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.players();
        b.message('Message', 'example.basic.8');
        b.flow('Start', 'Message');
    } else if (id === 'world-label' || id === 'navigation-marker') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.trigger('Restore', 'forge.trigger.session.checkpoint_restored');
        b.object('Target', 'example.basic.9');
        const world = id === 'world-label';
        if (world) b.players();
        for (const show of ['Show', 'RestoreShow']) {
            b.node(show, world ? 'forge.action.presentation.world_label' : 'forge.action.presentation.hud_marker', world ? {facing: 'camera'} : {}, {
                enabled: true,
                style: 'PlayerPingTerminal',
                offset: [0, 2, 0]
            });
            b.wire('Target', 'target', show, world ? 'target' : 'zone');
            // The world sign shows only on the viewers' own machines: the object carries the sign,
            // the Players node decides who sees it.
            if (world) b.wire('Players', 'targets', show, 'viewers');
        }
        b.field('label', 'Show', 'input', 'text', 'example.basic.10', textRef(world ? 'example.basic.11' : 'example.basic.12'));
        b.field('restored_label', 'RestoreShow', 'input', 'text', 'example.basic.13', textRef(world ? 'example.basic.14' : 'example.basic.15'));
        b.field('style', 'Show', 'input', 'style', 'example.basic.16', 'PlayerPingTerminal', [{node: 'RestoreShow', kind: 'input', name: 'style'}]);
        b.flow('Start', 'Show');
        b.flow('Restore', 'RestoreShow');
        if (world) {
            b.field('facing', 'Show', 'parameter', 'facing', 'example.basic.17', 'camera', [{node: 'RestoreShow', kind: 'parameter', name: 'facing'}]);
            b.field('offset', 'Show', 'input', 'offset', 'example.basic.18', [0, 2, 0], [{node: 'RestoreShow', kind: 'input', name: 'offset'}]);
        }
    } else if (id === 'terminal-password' || id === 'terminal-reply') {
        const gate = b.terminal();
        b.print('Reply', 'Terminal', 'example.basic.19');
        b.flow(gate, 'Reply', 'then');
    } else if (id === 'terminal-door' || id === 'action-feedback') {
        const gate = b.terminal('Terminal', 'forge_open');
        b.object('Door', 'example.basic.20');
        b.node('Open', 'forge.action.map.door_open', {operation: 'open', bypass_policy: 'respect'});
        b.flow(gate, 'Open', 'then');
        b.wire('Door', 'target', 'Open', 'doors');
        b.feedback('Open', 'Terminal', 'DoorResult', 'example.basic.21');
    } else if (id === 'delayed-message') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.players();
        b.message('First', 'example.basic.22');
        b.node('Wait', 'forge.control.flow.delay');
        b.field('wait', 'Wait', 'input', 'duration', 'example.basic.23', ticksFromSeconds(3));
        b.message('Second', 'example.basic.24');
        b.flow('Start', 'First');
        b.flow('First', 'Wait');
        b.flow('Wait', 'Second');
    } else if (id === 'repeat-message') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.players();
        b.node('Repeat', 'forge.control.flow.repeat', {first_pulse: 'after_interval'});
        b.field('interval', 'Repeat', 'input', 'interval', 'example.basic.25', ticksFromSeconds(5));
        b.field('count', 'Repeat', 'input', 'count', 'example.basic.26', 3);
        b.message('Message', 'example.basic.27');
        b.flow('Start', 'Repeat');
        b.flow('Repeat', 'Message', 'body');
    } else if (id === 'remote-wave') {
        const start = b.terminal('StartTerminal', 'forge_alarm_start'),
            stop = b.terminal('StopTerminal', 'forge_alarm_stop');
        for (const [field, key] of [
            ['startterminal', 'example.basic.label.startterminal'],
            ['stopterminal', 'example.basic.label.stopterminal'],
            ['startterminal_command', 'example.basic.label.startterminal_command'],
            ['stopterminal_command', 'example.basic.label.stopterminal_command']
        ]) {
            const parameter = b.parameters.find(row => row.id === field)!;
            parameter.label = tutorialCopy(key);
        }
        b.node('Once', 'forge.control.flow.once');
        b.flow(start, 'Once', 'then');
        b.node('StartWave', 'forge.action.map.wave_start');
        b.field('wave', 'StartWave', 'input', 'wave', 'example.basic.28');
        b.flow('Once', 'StartWave', 'first');
        b.node('Record', 'forge.variable.store.declare', {value_type: 'handle:effect', scope: 'level'});
        b.field('record', 'Record', 'parameter', 'name', 'example.basic.29', 'tutorial.alarm');
        b.node('Store', 'forge.variable.store.write', {value_type: 'handle:effect'});
        b.flow('StartWave', 'Store');
        b.wire('Record', 'variable', 'Store', 'variable');
        b.wire('StartWave', 'wave_handle', 'Store', 'value');
        b.node('Read', 'forge.variable.store.read', {value_type: 'handle:effect'});
        b.flow(stop, 'Read', 'then');
        b.wire('Record', 'variable', 'Read', 'variable');
        b.node('Present', 'forge.control.flow.present', {value_type: 'handle:effect'});
        b.flow('Read', 'Present');
        b.wire('Read', 'value', 'Present', 'value');
        b.node('StopWave', 'forge.action.map.wave_stop', {pending_spawns_policy: 'cancel'});
        b.flow('Present', 'StopWave', 'present');
        b.wire('Present', 'value', 'StopWave', 'waves');
        b.print('Missing', 'StopTerminal', 'example.basic.30');
        b.flow('Present', 'Missing', 'missing');
        b.feedback('StopWave', 'StopTerminal', 'StopResult', 'example.basic.31');
    } else if (id === 'log-clue') {
        b.trigger('ReadLog', 'forge.trigger.interaction.terminal_log_read');
        b.node('TerminalObject', 'forge.selector.target.map_object');
        b.field('terminal', 'ReadLog', 'parameter', 'address', 'example.basic.32', undefined, [{node: 'TerminalObject', kind: 'parameter', name: 'address'}]);
        b.node('TerminalMatch', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
        b.node('TerminalGate', 'forge.control.flow.branch');
        b.wire('ReadLog', 'terminal', 'TerminalMatch', 'left');
        b.wire('TerminalObject', 'target', 'TerminalMatch', 'right');
        b.wire('TerminalMatch', 'value', 'TerminalGate', 'condition');
        b.flow('ReadLog', 'TerminalGate');
        b.node('Match', 'forge.condition.predicate.compare', {value_type: 'string'}, {operator: 'eq'});
        b.field('file', 'Match', 'input', 'right', 'example.basic.33', 'FORGE_HINT.LOG');
        b.node('Gate', 'forge.control.flow.branch');
        b.flow('TerminalGate', 'Gate', 'then');
        b.wire('ReadLog', 'file', 'Match', 'left');
        b.wire('Match', 'value', 'Gate', 'condition');
        b.node('Clue', 'forge.action.presentation.hud_message');
        b.field('clue', 'Clue', 'input', 'text', 'example.basic.34', textRef('example.basic.35'));
        b.flow('Gate', 'Clue', 'then');
        b.wire('ReadLog', 'actor', 'Clue', 'viewers');
    } else if (id === 'enter-once') {
        b.trigger('Enter', 'forge.trigger.spatial.entered');
        b.object('Zone', 'example.basic.36');
        b.node('MatchZone', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
        b.wire('Enter', 'zone', 'MatchZone', 'left');
        b.wire('Zone', 'target', 'MatchZone', 'right');
        b.node('ZoneGate', 'forge.control.flow.branch');
        b.flow('Enter', 'ZoneGate');
        b.wire('MatchZone', 'value', 'ZoneGate', 'condition');
        b.players();
        b.node('IsPlayer', 'forge.condition.list.contains');
        b.wire('Players', 'targets', 'IsPlayer', 'items');
        b.wire('Enter', 'target', 'IsPlayer', 'item');
        b.node('PlayerGate', 'forge.control.flow.branch');
        b.flow('ZoneGate', 'PlayerGate', 'then');
        b.wire('IsPlayer', 'value', 'PlayerGate', 'condition');
        b.node('Once', 'forge.control.flow.once');
        b.flow('PlayerGate', 'Once', 'then');
        b.message('Message', 'example.basic.37');
        b.flow('Once', 'Message', 'first');
    } else if (id === 'terminal-lights') {
        const off = b.terminal('OffTerminal', 'forge_lights_off'),
            on = b.terminal('OnTerminal', 'forge_lights_on');
        // One exposed terminal selection fills both commands, so the example cannot silently listen elsewhere.
        const onTerminal = b.parameters.find(row => row.id === 'onterminal')!;
        b.parameters = b.parameters.filter(row => row !== onTerminal);
        b.parameters.find(row => row.id === 'offterminal')!.targets.push(...onTerminal.targets);
        for (const [field, key] of [
            ['offterminal', 'example.basic.label.offterminal'],
            ['offterminal_command', 'example.basic.label.offterminal_command'],
            ['onterminal_command', 'example.basic.label.onterminal_command']
        ]) {
            const parameter = b.parameters.find(row => row.id === field)!;
            parameter.label = tutorialCopy(key);
        }
        b.object('Zone', 'example.basic.38');
        b.node('Off', 'forge.action.presentation.lighting', {scope: 'zones', mode: 'off'});
        b.node('On', 'forge.action.presentation.lighting', {scope: 'zones', mode: 'on'});
        b.flow(off, 'Off', 'then');
        b.flow(on, 'On', 'then');
        b.wire('Zone', 'target', 'Off', 'zones');
        b.wire('Zone', 'target', 'On', 'zones');
    } else if (id === 'terminal-teleport') {
        const gate = b.terminal('Terminal', 'forge_teleport');
        b.node('Actor', 'forge.control.flow.present', {value_type: 'entity'});
        b.flow(gate, 'Actor', 'then');
        b.wire('Terminal', 'actor', 'Actor', 'value');
        b.node('Teleport', 'forge.action.player.teleport', {});
        b.flow('Actor', 'Teleport', 'present');
        b.wire('Actor', 'value', 'Teleport', 'players');
        b.field('area', 'Teleport', 'input', 'area', 'example.basic.39');
        b.field('destination', 'Teleport', 'input', 'destination', 'example.basic.40', [0, 0, 0]);
        b.field('rotation', 'Teleport', 'input', 'rotation', 'example.basic.41', [0, 0, 0]);
    } else if (id === 'sound-instance') {
        b.trigger('Start', 'forge.trigger.session.expedition_started');
        b.players();
        b.node('Play', 'forge.action.presentation.audio_play');
        // Existing native explosion sound; the ordinary sound picker lets the author replace it.
        b.field('sound', 'Play', 'input', 'sound', 'example.basic.42', 704948356);
        b.wire('Players', 'targets', 'Play', 'viewers');
        b.flow('Start', 'Play');
        b.node('Wait', 'forge.control.flow.delay');
        b.field('wait', 'Wait', 'input', 'duration', 'example.basic.43', ticksFromSeconds(0.2));
        b.flow('Play', 'Wait');
        b.node('Stop', 'forge.action.presentation.audio_stop');
        b.flow('Wait', 'Stop');
        b.wire('Players', 'targets', 'Stop', 'viewers');
        b.wire('Play', 'sound', 'Stop', 'instance');
    } else if (id === 'object-message') {
        const gate = b.terminal('Terminal', 'forge_signal');
        b.node('Send', 'forge.control.message.emit');
        b.trigger('Receive', 'forge.trigger.status.event_received');
        b.field('message', 'Send', 'parameter', 'message', 'example.basic.44', 'tutorial.signal');
        b.field('received_message', 'Receive', 'parameter', 'message', 'example.basic.45', 'tutorial.signal');
        b.flow(gate, 'Send', 'then');
        b.players();
        b.message('Message', 'example.basic.46');
        b.flow('Receive', 'Message');
    } else if (id === 'pickup-count') {
        b.trigger('Pickup', 'forge.trigger.map.item_pickup');
        b.node('Item', 'forge.selector.target.map_object');
        b.field('item', 'Pickup', 'parameter', 'address', 'example.basic.47', undefined, [{node: 'Item', kind: 'parameter', name: 'address'}]);
        b.node('ItemMatch', 'forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
        b.node('ItemGate', 'forge.control.flow.branch');
        b.wire('Pickup', 'item', 'ItemMatch', 'left');
        b.wire('Item', 'target', 'ItemMatch', 'right');
        b.wire('ItemMatch', 'value', 'ItemGate', 'condition');
        b.flow('Pickup', 'ItemGate');
        b.node('PickedUp', 'forge.control.flow.branch');
        b.flow('ItemGate', 'PickedUp', 'then');
        b.wire('Pickup', 'picked_up', 'PickedUp', 'condition');
        b.node('Sequence', 'forge.control.flow.sequence', {step_count: 3});
        b.flow('PickedUp', 'Sequence', 'then');
        b.node('Count', 'forge.variable.store.declare', {value_type: 'number', scope: 'level'}, {initial: 0});
        b.field('counter', 'Count', 'parameter', 'name', 'example.basic.48', 'tutorial.pickups');
        b.node('Read', 'forge.variable.store.read', {value_type: 'number'});
        b.node('Add', 'forge.modifier.value.add', {}, {b: 1});
        b.node('Write', 'forge.variable.store.write', {value_type: 'number'});
        b.wire('Count', 'variable', 'Read', 'variable');
        b.wire('Read', 'value', 'Add', 'a');
        b.wire('Count', 'variable', 'Write', 'variable');
        b.wire('Add', 'value', 'Write', 'value');
        b.flow('Sequence', 'Read', 'step_1');
        b.flow('Sequence', 'Write', 'step_2');
        b.node('Text', 'forge.modifier.value.text');
        b.field('text', 'Text', 'input', 'template', 'example.basic.49', textRef('example.basic.50'));
        b.wire('Add', 'value', 'Text', 'value_1');
        b.players();
        b.node('Message', 'forge.action.presentation.hud_message');
        b.wire('Players', 'targets', 'Message', 'viewers');
        b.wire('Text', 'value', 'Message', 'text');
        b.flow('Sequence', 'Message', 'step_3');
    } else if (id === 'pause-interaction') {
        const gate = b.terminal('Terminal', 'forge_pause');
        b.object('Target', 'example.basic.51');
        b.node('Disable', 'forge.action.map.interaction_state', {operation: 'disable', interaction: 'all'});
        b.flow(gate, 'Disable', 'then');
        b.wire('Target', 'target', 'Disable', 'targets');
        const confirmed = b.feedback('Disable', 'Terminal', 'DisableResult', 'example.basic.52');
        b.node('Wait', 'forge.control.flow.delay');
        b.field('wait', 'Wait', 'input', 'duration', 'example.basic.53', ticksFromSeconds(3));
        b.flow(confirmed, 'Wait');
        b.node('Enable', 'forge.action.map.interaction_state', {operation: 'enable', interaction: 'all'});
        b.flow('Wait', 'Enable');
        b.wire('Target', 'target', 'Enable', 'targets');
        b.feedback('Enable', 'Terminal', 'EnableResult', 'example.basic.54');
    } else throw Error('Unknown basic tutorial example: ' + id);
    return b.build(id, title, summary, notes);
}
