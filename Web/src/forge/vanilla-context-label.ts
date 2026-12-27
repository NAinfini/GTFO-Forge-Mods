import {hasMessage, t} from '../shared/i18n/i18n.ts';

type VanillaContext = {entry?: unknown; callingState?: unknown; state?: unknown};

/** What a row of vanilla readings is split by: the moment the game sets the value, a state, a body part, or a mix. */
export type VanillaReadingAxis = 'moment' | 'state' | 'part' | 'situation';

function contextKey(context: VanillaContext): string | undefined {
    const candidates = [
        typeof context.entry === 'string' ? 'common.vanilla.entry.' + context.entry : '',
        typeof context.callingState === 'string' ? 'common.vanilla.phase.' + context.callingState : '',
        typeof context.state === 'string' ? 'common.vanilla.state.' + context.state : '',
        typeof context.state === 'string' ? 'common.vanilla.state.' + context.state.split('/')[0] : ''
    ];
    return candidates.find(candidate => candidate && hasMessage(candidate));
}

/** Capture rows are contexts, not numeric game-state enums. Their position never names a state. */
export function vanillaContextLabel(context: VanillaContext): string {
    const key = contextKey(context);
    return key ? t(key) : t('common.vanilla.stateUnknown');
}

/** Which axis `vanillaContextLabel` named this context by. */
export function vanillaContextAxis(context: VanillaContext): VanillaReadingAxis {
    const key = contextKey(context);
    return !key ? 'situation' : key.startsWith('common.vanilla.entry.') ? 'moment' : 'state';
}
