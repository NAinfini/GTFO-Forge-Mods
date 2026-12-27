import type {ForgeTemplate} from '../../../forge/template-library.ts';
import {mechanismTutorialExample} from './mechanism-tutorial-examples.ts';
import {familyTutorialExample, mechanismFamilies} from './family-tutorial-examples.ts';
import {tutorialCopy as copy, tutorialJoin} from './tutorial-texts.ts';
import type {BehaviorTutorial} from './tutorial-types.ts';

// These references select existing ordinary examples, not new capabilities or a runtime catalog.
const examples = {
    'damage-over-time': 't-weapon-dot',
    accelerate: 't-weapon-accelerate',
    'auto-refill': 't-weapon-auto-refill',
    'enemy-regeneration': 't-enemy-regeneration',
    'enemy-emp': 't-emp-enemy',
    'level-timer': 't-level-timer',
    teleport: 't-level-teleport',
    'clear-zone': 't-clear-zone',
    counter: 't-counter-tally',
    'alarm-terminal': 't-alarm-term',
    'scout-mark': 't-scout',
    'drain-stamina': 't-enemy-drain-stamina',
    'screen-liquid': 't-enemy-hit-screen-liquid',
    'multi-item-mechanism': 't-two-button-logic',
    'global-timing': 't-countdown',
    'chain-mechanisms': 't-laser-room'
} as const;
/** Reading steps a lesson adds between preparing the objects and inspecting the example (`<id>.<step>.title` / `.body`). */
const lessonSteps: Partial<Record<string, readonly string[]>> = {
    'chain-mechanisms': ['send', 'receive', 'between', 'variables', 'inside']
};
/** The cards the inspect step points at when the example is larger than the lesson. */
const wiringCards: Partial<Record<string, readonly string[]>> = {
    'chain-mechanisms': ['TurnOn', 'StateOn', 'MoveOn', 'TurnOff', 'StateOff', 'MoveOff']
};

export function mechanismTutorials(templates: readonly ForgeTemplate[]): BehaviorTutorial[] {
    return [...Object.keys(examples), ...mechanismFamilies].map(id => {
        const title = copy(`${id}.title`),
            summary = copy(`${id}.summary`),
            requirements = copy(`${id}.requirements`);
        const templateId = examples[id as keyof typeof examples];
        const source = templateId ? templates.find(row => row.id === templateId) : undefined;
        if (templateId && !source) throw Error('Mechanism tutorial needs its ordinary template: ' + templateId);
        const example = source
            ? mechanismTutorialExample(source, id, title, summary, requirements)
            : familyTutorialExample(id, title, summary, tutorialJoin(summary, requirements));
        const nodes = example.document.graph.nodes;
        const sourceFamily = source
            ? ['damage-over-time', 'accelerate', 'auto-refill'].includes(id)
                ? 'ewc'
                : ['enemy-regeneration', 'enemy-emp', 'drain-stamina', 'screen-liquid'].includes(id)
                  ? 'eec'
                  : ['level-timer', 'teleport', 'clear-zone', 'counter'].includes(id)
                    ? 'awo'
                    : ['multi-item-mechanism', 'global-timing', 'chain-mechanisms'].includes(id)
                      ? 'forge'
                      : 'eos'
            : id;
        return {
            id: 'mechanism-' + id,
            category: 'mechanism',
            sourceFamily,
            title,
            summary,
            requirements,
            gameCheck: copy(`${id}.gameCheck`),
            example,
            steps: [
                {
                    title: copy('open.title'),
                    body: copy(`${id}.setup`),
                    nodeIds: [...new Set(example.parameters.flatMap(row => row.targets.map(target => target.node)))]
                },
                ...(lessonSteps[id] ?? []).map(step => ({title: copy(`${id}.${step}.title`), body: copy(`${id}.${step}.body`)})),
                {title: copy('inspect.title'), body: copy(`${id}.wiring`), nodeIds: wiringCards[id] ?? nodes.map(row => row.id)},
                {title: copy('save.title'), body: copy('save.body')}
            ]
        };
    });
}
