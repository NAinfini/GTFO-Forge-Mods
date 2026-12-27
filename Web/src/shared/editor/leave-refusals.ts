import {createListeners} from '../../forge/lib/listeners.ts';

/** Fired when a leave guard keeps the author on the page. The router leaves a refused navigation's promise pending, so a caller that
 *  navigates for a script (the site assistant) listens here to learn the move was refused. */
export const leaveRefusals = createListeners();
