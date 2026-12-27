import {Example} from './basic-tutorial-examples.ts';
import type {BehaviorTutorial} from './tutorial-types.ts';
import {tutorialCopy as text} from './tutorial-texts.ts';

export const singlePersonScanDoorTutorial = (): BehaviorTutorial => {
    const title = text('official.single-person-scan-door.title');
    const summary = text('official.single-person-scan-door.summary');
    const requirements = text('official.single-person-scan-door.requirements');
    const b = new Example();
    b.trigger('Started', 'forge.trigger.objective.scan_started');
    b.trigger('Completed', 'forge.trigger.objective.scan_completed');
    b.field('scan', 'Started', 'parameter', 'resource', 'example.scan-door.1', undefined, [{node: 'Completed', kind: 'parameter', name: 'resource'}]);
    b.players();
    b.message('First', 'example.scan-door.2');
    b.message('Second', 'example.scan-door.3');
    b.flow('Started', 'First');
    b.flow('Completed', 'Second');

    /** A normal behavior accompanies native door settings, just as the terminal-password lesson does. */
    return {
        id: 'official-single-person-scan-door',
        category: 'official',
        title,
        summary,
        requirements,
        example: b.build('single-person-scan-door', title, summary, requirements),
        steps: [
            {title: text('official.single-person-scan-door.step.1.title'), body: text('official.single-person-scan-door.step.1.body')},
            {title: text('official.single-person-scan-door.step.2.title'), body: text('official.single-person-scan-door.step.2.body')},
            {
                title: text('official.single-person-scan-door.step.3.title'),
                body: text('official.single-person-scan-door.step.3.body'),
                nodeIds: ['Started', 'Completed', 'Players', 'First', 'Second']
            },
            {title: text('official.single-person-scan-door.step.4.title'), body: text('official.single-person-scan-door.step.4.body')}
        ],
        gameCheck: text('official.single-person-scan-door.gameCheck')
    };
};
