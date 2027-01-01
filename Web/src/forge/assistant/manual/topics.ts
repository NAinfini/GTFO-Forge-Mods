import type {ManualTopic} from './manual-types.ts';
import {combatTopics} from './manual-combat.ts';
import {behaviorsTopic, eventsTopic} from './manual-logic.ts';
import {objectiveTopics} from './manual-objectives.ts';
import {layoutTopic, spaceTopics} from './manual-space.ts';

export {loadManualFacts} from './manual-data.ts';

/** The mechanics manual, in the order a level is made: rooms, goal, fights, then what happens when. Await `loadManualFacts` once before `text`. */
export const manualTopics: readonly ManualTopic[] = [layoutTopic, ...objectiveTopics, ...combatTopics, ...spaceTopics, eventsTopic, behaviorsTopic];
