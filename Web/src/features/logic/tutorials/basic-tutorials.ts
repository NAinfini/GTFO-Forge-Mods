import {basicTutorialExample} from './basic-tutorial-examples.ts';
import type {BehaviorTutorial, BehaviorTutorialStep, TutorialText} from './tutorial-types.ts';
import {tutorialCopy as text, tutorialJoin} from './tutorial-texts.ts';

const step = (title: string, body: string): BehaviorTutorialStep => ({title: text(title), body: text(body)});
/** Each teaching step focuses the actual editable cards, never a separate simulated scene. */
const stepCards: Readonly<Record<string, readonly (readonly string[])[]>> = {
    'start-message': [['Message'], ['Start', 'Players', 'Message'], ['Start', 'Message']],
    'world-label': [['Target', 'Show'], ['Show'], ['Start', 'Show', 'Restore', 'RestoreShow']],
    'navigation-marker': [['Target', 'Show'], ['Show'], ['Start', 'Show', 'Restore', 'RestoreShow']],
    'terminal-password': [[], [], ['Terminal', 'TerminalMatch', 'TerminalGate', 'Reply'], ['Terminal', 'Reply']],
    'terminal-reply': [
        ['Terminal', 'TerminalObject', 'TerminalMatch'],
        ['Terminal', 'TerminalObject', 'TerminalObjectMatch', 'TerminalObjectGate', 'TerminalMatch', 'TerminalGate'],
        ['Reply']
    ],
    'terminal-door': [
        ['Terminal', 'TerminalMatch', 'Door'],
        ['TerminalGate', 'Door', 'Open'],
        ['DoorResultCount', 'DoorResultState', 'DoorResultCommitted', 'DoorResultSuccess']
    ],
    'delayed-message': [
        ['First', 'Second'],
        ['First', 'Wait', 'Second'],
        ['Start', 'First', 'Wait', 'Second']
    ],
    'repeat-message': [['Repeat'], ['Start', 'Repeat', 'Message'], ['Message']],
    'remote-wave': [
        ['StartTerminal', 'StartTerminalMatch', 'StopTerminal', 'StopTerminalMatch', 'StartWave'],
        ['Once', 'StartWave', 'Record', 'Store'],
        ['Read', 'Present', 'StopWave', 'StopResultState', 'StopResultSuccess'],
        ['Once', 'Missing', 'StopWave']
    ],
    'action-feedback': [
        ['Terminal', 'Door', 'Open'],
        ['DoorResultCount', 'DoorResultOne', 'DoorResultCountGate', 'DoorResultRow'],
        ['DoorResultState', 'DoorResultFailure'],
        ['DoorResultCommitted', 'DoorResultCommitGate', 'DoorResultSuccess'],
        ['Open', 'DoorResultSuccess', 'DoorResultFailure']
    ],
    'log-clue': [
        ['ReadLog', 'TerminalObject', 'Match'],
        ['ReadLog', 'TerminalObject', 'TerminalMatch', 'TerminalGate', 'Match', 'Gate'],
        ['ReadLog', 'Clue']
    ],
    'enter-once': [
        ['Enter', 'Zone'],
        ['MatchZone', 'ZoneGate', 'Players', 'IsPlayer', 'PlayerGate'],
        ['Once', 'Message']
    ],
    'terminal-lights': [
        ['OffTerminal', 'OnTerminal', 'Zone'],
        ['OffTerminalMatch', 'OffTerminalGate', 'Off', 'OnTerminalMatch', 'OnTerminalGate', 'On'],
        ['Zone', 'Off', 'On']
    ],
    'terminal-teleport': [
        ['Terminal', 'Teleport'],
        ['Terminal', 'Actor'],
        ['Actor', 'Teleport']
    ],
    'sound-instance': [
        ['Play', 'Wait'],
        ['Players', 'Play', 'Stop'],
        ['Play', 'Wait', 'Stop']
    ],
    'object-message': [
        ['Terminal', 'TerminalMatch', 'TerminalGate', 'Send'],
        ['Send', 'Receive'],
        ['Receive', 'Players', 'Message']
    ],
    'pickup-count': [
        ['Pickup', 'Item', 'ItemMatch', 'ItemGate', 'PickedUp'],
        ['Count', 'Sequence', 'Read', 'Add', 'Write'],
        ['Text', 'Message']
    ],
    'pause-interaction': [
        ['Terminal', 'Target', 'Wait'],
        ['Disable', 'DisableResultState', 'DisableResultSuccess', 'Wait'],
        ['Enable', 'EnableResultState', 'EnableResultSuccess']
    ]
};
function lesson(
    id: string,
    title: TutorialText,
    summary: TutorialText,
    requirements: TutorialText,
    steps: BehaviorTutorialStep[],
    gameCheck: TutorialText
): BehaviorTutorial {
    return {
        id: 'basic-' + id,
        category: 'basic',
        title,
        summary,
        requirements,
        steps: steps.map((item, index) => ({...item, ...(stepCards[id]?.[index]?.length ? {nodeIds: stepCards[id][index]} : {})})),
        gameCheck,
        example: basicTutorialExample(id, title, summary, tutorialJoin(summary, requirements))
    };
}

/** Each lesson supplies a normal editable example and names its real level prerequisites. */
export const basicTutorials = (): readonly BehaviorTutorial[] => [
    lesson(
        'start-message',
        text('basic.start-message.title'),
        text('basic.start-message.summary'),
        text('basic.start-message.requirements'),
        [
            step('basic.start-message.step.1.title', 'basic.start-message.step.1.body'),
            step('basic.start-message.step.2.title', 'basic.start-message.step.2.body'),
            step('basic.start-message.step.3.title', 'basic.start-message.step.3.body')
        ],
        text('basic.start-message.gameCheck')
    ),
    lesson(
        'world-label',
        text('basic.world-label.title'),
        text('basic.world-label.summary'),
        text('basic.world-label.requirements'),
        [
            step('basic.world-label.step.1.title', 'basic.world-label.step.1.body'),
            step('basic.world-label.step.2.title', 'basic.world-label.step.2.body'),
            step('basic.world-label.step.3.title', 'basic.world-label.step.3.body')
        ],
        text('basic.world-label.gameCheck')
    ),
    lesson(
        'navigation-marker',
        text('basic.navigation-marker.title'),
        text('basic.navigation-marker.summary'),
        text('basic.navigation-marker.requirements'),
        [
            step('basic.navigation-marker.step.1.title', 'basic.navigation-marker.step.1.body'),
            step('basic.navigation-marker.step.2.title', 'basic.navigation-marker.step.2.body'),
            step('basic.navigation-marker.step.3.title', 'basic.navigation-marker.step.3.body')
        ],
        text('basic.navigation-marker.gameCheck')
    ),
    lesson(
        'terminal-password',
        text('basic.terminal-password.title'),
        text('basic.terminal-password.summary'),
        text('basic.terminal-password.requirements'),
        [
            step('basic.terminal-password.step.1.title', 'basic.terminal-password.step.1.body'),
            step('basic.terminal-password.step.2.title', 'basic.terminal-password.step.2.body'),
            step('basic.terminal-password.step.3.title', 'basic.terminal-password.step.3.body'),
            step('basic.terminal-password.step.4.title', 'basic.terminal-password.step.4.body')
        ],
        text('basic.terminal-password.gameCheck')
    ),
    lesson(
        'terminal-reply',
        text('basic.terminal-reply.title'),
        text('basic.terminal-reply.summary'),
        text('basic.terminal-reply.requirements'),
        [
            step('basic.terminal-reply.step.1.title', 'basic.terminal-reply.step.1.body'),
            step('basic.terminal-reply.step.2.title', 'basic.terminal-reply.step.2.body'),
            step('basic.terminal-reply.step.3.title', 'basic.terminal-reply.step.3.body')
        ],
        text('basic.terminal-reply.gameCheck')
    ),
    lesson(
        'terminal-door',
        text('basic.terminal-door.title'),
        text('basic.terminal-door.summary'),
        text('basic.terminal-door.requirements'),
        [
            step('basic.terminal-door.step.1.title', 'basic.terminal-door.step.1.body'),
            step('basic.terminal-door.step.2.title', 'basic.terminal-door.step.2.body'),
            step('basic.terminal-door.step.3.title', 'basic.terminal-door.step.3.body')
        ],
        text('basic.terminal-door.gameCheck')
    ),
    lesson(
        'delayed-message',
        text('basic.delayed-message.title'),
        text('basic.delayed-message.summary'),
        text('basic.delayed-message.requirements'),
        [
            step('basic.delayed-message.step.1.title', 'basic.delayed-message.step.1.body'),
            step('basic.delayed-message.step.2.title', 'basic.delayed-message.step.2.body'),
            step('basic.delayed-message.step.3.title', 'basic.delayed-message.step.3.body')
        ],
        text('basic.delayed-message.gameCheck')
    ),
    lesson(
        'repeat-message',
        text('basic.repeat-message.title'),
        text('basic.repeat-message.summary'),
        text('basic.repeat-message.requirements'),
        [
            step('basic.repeat-message.step.1.title', 'basic.repeat-message.step.1.body'),
            step('basic.repeat-message.step.2.title', 'basic.repeat-message.step.2.body'),
            step('basic.repeat-message.step.3.title', 'basic.repeat-message.step.3.body')
        ],
        text('basic.repeat-message.gameCheck')
    ),
    lesson(
        'remote-wave',
        text('basic.remote-wave.title'),
        text('basic.remote-wave.summary'),
        text('basic.remote-wave.requirements'),
        [
            step('basic.remote-wave.step.1.title', 'basic.remote-wave.step.1.body'),
            step('basic.remote-wave.step.2.title', 'basic.remote-wave.step.2.body'),
            step('basic.remote-wave.step.3.title', 'basic.remote-wave.step.3.body'),
            step('basic.remote-wave.step.4.title', 'basic.remote-wave.step.4.body')
        ],
        text('basic.remote-wave.gameCheck')
    ),
    lesson(
        'action-feedback',
        text('basic.action-feedback.title'),
        text('basic.action-feedback.summary'),
        text('basic.action-feedback.requirements'),
        [
            step('basic.action-feedback.step.1.title', 'basic.action-feedback.step.1.body'),
            step('basic.action-feedback.step.2.title', 'basic.action-feedback.step.2.body'),
            step('basic.action-feedback.step.3.title', 'basic.action-feedback.step.3.body'),
            step('basic.action-feedback.step.4.title', 'basic.action-feedback.step.4.body'),
            step('basic.action-feedback.step.5.title', 'basic.action-feedback.step.5.body')
        ],
        text('basic.action-feedback.gameCheck')
    ),
    lesson(
        'log-clue',
        text('basic.log-clue.title'),
        text('basic.log-clue.summary'),
        text('basic.log-clue.requirements'),
        [
            step('basic.log-clue.step.1.title', 'basic.log-clue.step.1.body'),
            step('basic.log-clue.step.2.title', 'basic.log-clue.step.2.body'),
            step('basic.log-clue.step.3.title', 'basic.log-clue.step.3.body')
        ],
        text('basic.log-clue.gameCheck')
    ),
    lesson(
        'enter-once',
        text('basic.enter-once.title'),
        text('basic.enter-once.summary'),
        text('basic.enter-once.requirements'),
        [
            step('basic.enter-once.step.1.title', 'basic.enter-once.step.1.body'),
            step('basic.enter-once.step.2.title', 'basic.enter-once.step.2.body'),
            step('basic.enter-once.step.3.title', 'basic.enter-once.step.3.body')
        ],
        text('basic.enter-once.gameCheck')
    ),
    lesson(
        'terminal-lights',
        text('basic.terminal-lights.title'),
        text('basic.terminal-lights.summary'),
        text('basic.terminal-lights.requirements'),
        [
            step('basic.terminal-lights.step.1.title', 'basic.terminal-lights.step.1.body'),
            step('basic.terminal-lights.step.2.title', 'basic.terminal-lights.step.2.body'),
            step('basic.terminal-lights.step.3.title', 'basic.terminal-lights.step.3.body')
        ],
        text('basic.terminal-lights.gameCheck')
    ),
    lesson(
        'terminal-teleport',
        text('basic.terminal-teleport.title'),
        text('basic.terminal-teleport.summary'),
        text('basic.terminal-teleport.requirements'),
        [
            step('basic.terminal-teleport.step.1.title', 'basic.terminal-teleport.step.1.body'),
            step('basic.terminal-teleport.step.2.title', 'basic.terminal-teleport.step.2.body'),
            step('basic.terminal-teleport.step.3.title', 'basic.terminal-teleport.step.3.body')
        ],
        text('basic.terminal-teleport.gameCheck')
    ),
    lesson(
        'sound-instance',
        text('basic.sound-instance.title'),
        text('basic.sound-instance.summary'),
        text('basic.sound-instance.requirements'),
        [
            step('basic.sound-instance.step.1.title', 'basic.sound-instance.step.1.body'),
            step('basic.sound-instance.step.2.title', 'basic.sound-instance.step.2.body'),
            step('basic.sound-instance.step.3.title', 'basic.sound-instance.step.3.body')
        ],
        text('basic.sound-instance.gameCheck')
    ),
    lesson(
        'object-message',
        text('basic.object-message.title'),
        text('basic.object-message.summary'),
        text('basic.object-message.requirements'),
        [
            step('basic.object-message.step.1.title', 'basic.object-message.step.1.body'),
            step('basic.object-message.step.2.title', 'basic.object-message.step.2.body'),
            step('basic.object-message.step.3.title', 'basic.object-message.step.3.body')
        ],
        text('basic.object-message.gameCheck')
    ),
    lesson(
        'pickup-count',
        text('basic.pickup-count.title'),
        text('basic.pickup-count.summary'),
        text('basic.pickup-count.requirements'),
        [
            step('basic.pickup-count.step.1.title', 'basic.pickup-count.step.1.body'),
            step('basic.pickup-count.step.2.title', 'basic.pickup-count.step.2.body'),
            step('basic.pickup-count.step.3.title', 'basic.pickup-count.step.3.body')
        ],
        text('basic.pickup-count.gameCheck')
    ),
    lesson(
        'pause-interaction',
        text('basic.pause-interaction.title'),
        text('basic.pause-interaction.summary'),
        text('basic.pause-interaction.requirements'),
        [
            step('basic.pause-interaction.step.1.title', 'basic.pause-interaction.step.1.body'),
            step('basic.pause-interaction.step.2.title', 'basic.pause-interaction.step.2.body'),
            step('basic.pause-interaction.step.3.title', 'basic.pause-interaction.step.3.body')
        ],
        text('basic.pause-interaction.gameCheck')
    )
];
