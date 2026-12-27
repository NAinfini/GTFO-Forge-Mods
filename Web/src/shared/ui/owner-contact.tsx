import {DiscordMark} from './brand-marks.tsx';
import {t} from '../i18n/i18n.ts';

/** The owner's Discord: where access, deletion and takedown requests go (the privacy and help pages). */
export function OwnerContact({className}: {className?: string}) {
    return (
        <span className={className}>
            <DiscordMark aria-hidden="true" className="inline size-3.5 align-text-bottom" /> {t('site.ownerContact')}{' '}
            <strong className="font-semibold text-fg-1">nainfini</strong>
        </span>
    );
}
