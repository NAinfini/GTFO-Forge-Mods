import type {ForgeGraphEdge, ForgeGraphNode, JsonValue} from '../../../forge/contracts.ts';
import {readForgeTemplate, type ForgeTemplate} from '../../../forge/template-library.ts';
import {basicTutorialExample} from './basic-tutorial-examples.ts';
import {templateDocumentLanguage} from '../../../forge/template-text.ts';
import {tutorialJoin, type TutorialText} from './tutorial-texts.ts';

/** Mechanisms are editable authoring documents, with the current release and ordinary inputs. */
export function mechanismTutorialExample(
    source: ForgeTemplate,
    id: string,
    title: TutorialText,
    summary: TutorialText,
    requirements: TutorialText
): ForgeTemplate {
    const notes = tutorialJoin(summary, requirements);
    const example = id === 'alarm-terminal' ? basicTutorialExample('remote-wave', title, summary, notes) : structuredClone(source);
    example.id = 't-tutorial-mechanism-' + id;
    example.document.id = example.id;
    example.label = title;
    example.description = summary;
    example.notes = notes;
    if (id === 'drain-stamina' || id === 'screen-liquid') {
        const nodes: ForgeGraphNode[] = [],
            edges: ForgeGraphEdge[] = [];
        const node = (id: string, capabilityId: string, parameters: Record<string, JsonValue> = {}, inputs: Record<string, JsonValue> = {}) => {
            nodes.push({id, capabilityId, capabilityVersion: '1.0.0', bindingId: '', parameters, ...(Object.keys(inputs).length ? {inputs} : {})});
        };
        const wire = (from: string, port: string, to: string, input: string) => edges.push({from: {node: from, port}, to: {node: to, port: input}});
        const branch = (id: string, from: string, port: string, condition: string) => {
            node(id, 'forge.control.flow.branch');
            wire(from, port, id, 'in');
            wire(condition, 'value', id, 'condition');
        };
        node('Hit', 'forge.trigger.combat.damage_applied');
        // The normal editor offers both enemy and player damage events for this canonical fact.
        nodes[0].bindingId = 'forge.module.gtfo.player.binding.trigger.combat.damage_applied';
        node('Source', 'forge.control.flow.present', {value_type: 'entity'});
        wire('Hit', 'next', 'Source', 'in');
        wire('Hit', 'source', 'Source', 'value');
        node('Enemies', 'forge.selector.target.enemies');
        node('IsEnemy', 'forge.condition.list.contains');
        wire('Enemies', 'targets', 'IsEnemy', 'items');
        wire('Source', 'value', 'IsEnemy', 'item');
        branch('EnemyGate', 'Source', 'present', 'IsEnemy');
        // damage_kind names the native melee receive body; the source check excludes player melee.
        node('Kind', 'forge.control.flow.present', {value_type: 'enum', enum_set: 'damage_kind'});
        wire('EnemyGate', 'then', 'Kind', 'in');
        wire('Hit', 'damage_kind', 'Kind', 'value');
        node('Melee', 'forge.condition.predicate.compare', {value_type: 'enum', enum_set: 'damage_kind'}, {operator: 'eq', right: 'melee'});
        wire('Kind', 'value', 'Melee', 'left');
        branch('MeleeGate', 'Kind', 'present', 'Melee');
        node('Positive', 'forge.condition.predicate.compare', {value_type: 'number'}, {operator: 'gt', right: 0});
        wire('Hit', 'amount', 'Positive', 'left');
        branch('DamageGate', 'MeleeGate', 'then', 'Positive');
        node('Players', 'forge.selector.target.players');
        node('IsPlayer', 'forge.condition.list.contains');
        wire('Players', 'targets', 'IsPlayer', 'items');
        wire('Hit', 'target', 'IsPlayer', 'item');
        branch('PlayerGate', 'DamageGate', 'then', 'IsPlayer');
        node('Target', 'forge.selector.target.filter', {relation: 'self', empty: 'emit-empty'});
        wire('Players', 'targets', 'Target', 'candidates');
        wire('Hit', 'target', 'Target', 'anchor');
        const action = structuredClone(source.document.graph.nodes.find(row => row.id === (id === 'drain-stamina' ? 'Drain' : 'Splash'))!);
        nodes.push(action);
        wire('PlayerGate', 'then', action.id, 'in');
        wire('Target', 'targets', action.id, id === 'drain-stamina' ? 'targets' : 'viewers');
        example.document.graph = {...example.document.graph, domain: 'map', nodes, edges, entrypoints: ['Hit']};
        // The rebuilt graph keeps only the melee path, so the source's attack-kind switches have no card left to fill.
        example.parameters = example.parameters
            .map(parameter => ({...parameter, targets: parameter.targets.filter(target => nodes.some(row => row.id === target.node))}))
            .filter(parameter => parameter.targets.length);
        example.document.layout = {notes: notes[templateDocumentLanguage], nodes: {}};
    }
    // The inputs are read back from the parameters' targets, so the copy goes back as a template file carries it: without them.
    const {name: _name, inputs: _inputs, layout, ...document} = example.document;
    const {notes: _notes, ...positions} = layout ?? {};
    return readForgeTemplate({...example, document: {...document, layout: positions}});
}
