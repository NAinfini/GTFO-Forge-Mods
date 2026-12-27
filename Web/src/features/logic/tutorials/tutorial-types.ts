import type {ForgeTemplate} from '../../../forge/template-library.ts';

import type {TutorialText} from './tutorial-texts.ts';
export type {TutorialText} from './tutorial-texts.ts';
type TutorialCategory = 'basic' | 'official' | 'mechanism';
export interface BehaviorTutorialStep {
    title: TutorialText;
    body: TutorialText;
    nodeIds?: readonly string[];
}
/** Teaching metadata points to an ordinary editable template. No tutorial execution or storage shape. */
export interface BehaviorTutorial {
    id: string;
    category: TutorialCategory;
    /** Source provenance for recipe coverage, never displayed as the lesson title. */
    sourceFamily?: string;
    title: TutorialText;
    summary: TutorialText;
    steps: readonly BehaviorTutorialStep[];
    example: ForgeTemplate;
    /** What the author needs to select or prepare before trying it in a level. */
    requirements?: TutorialText;
    /** A concrete way to check the result in game, without claiming it was game-validated. */
    gameCheck?: TutorialText;
}
