import type {ProblemRemedy} from '../../shared/editor/assistant/assistant-workshop.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import {ABILITIES_ID} from '../../forge/enemy/enemy-authoring-fields.ts';
import type {EnemyEdit} from './enemy-editing.ts';

/** The enemy tools that settle a problem of the check list, with the ids it is about: `enemyProblems` and the model checks name them by id prefix. */
export function enemyRemedies(work: EnemyEdit, problem: EditorProblem): ProblemRemedy[] {
    const [kind, ...rest] = problem.id.split(':'),
        subject = rest.join(':'),
        field = problem.field?.field.startsWith('parameter:') ? problem.field.field.slice('parameter:'.length) : null;
    const fieldTools = (id: string): ProblemRemedy[] => [
        {tool: 'enemy_resetField', args: {field: id}},
        {tool: 'enemy_fields', args: {query: id}}
    ];
    switch (kind) {
        case 'issue':
            return field === ABILITIES_ID ? [{tool: 'enemy_attacks'}, ...fieldTools(field)] : field ? fieldTools(field) : [{tool: 'enemy_changes'}];
        case 'range':
            return fieldTools(subject);
        case 'max-damage':
            return [
                {tool: 'enemy_resetPartField', args: {part: subject, field: 'maxDamage'}},
                {tool: 'enemy_setPartValue', args: {part: subject, field: 'maxDamage'}}
            ];
        case 'gap':
            return [{tool: 'enemy_resetPart', args: {part: subject}}];
        case 'attack-reach':
            return [{tool: 'enemy_fillAttackReach', args: {index: Number(subject)}}];
        case 'birth-cap':
            return [{tool: 'enemy_attacks'}, {tool: 'enemy_setSpawnSource', args: {attack: Number(subject.split(':').at(-3))}}];
        case 'enemy-model': {
            const part = work.attachments().find(row => subject.startsWith(row.id))?.id;
            return [
                ...(part
                    ? [
                          {tool: 'enemy_replaceModelPart', args: {part}},
                          {tool: 'enemy_removeModelPart', args: {parts: [part]}}
                      ]
                    : []),
                {tool: 'enemy_attachments'}
            ];
        }
        case 'enemy-removed-host':
            return [
                {tool: 'enemy_moveModelPart', args: {part: subject}},
                {tool: 'enemy_removeModelPart', args: {parts: [subject]}}
            ];
        case 'enemy-host-placement':
            return [{tool: 'enemy_moveModelPart', args: {part: subject}}];
        case 'behavior':
            return [{tool: 'enemy_openBehavior', args: {mount: subject.replace(/:\d+$/, '')}}];
        default:
            return [];
    }
}
