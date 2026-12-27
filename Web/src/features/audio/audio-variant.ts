import {t} from '../../shared/i18n/i18n.ts';
import {variantPartKey} from './audio-variant-key.ts';

/** The text of one version's published label: pieces joined by " · ", runs of recordings joined by " + ". */
export function variantLabelText(parts: readonly string[]): string {
    const runs: string[][] = [[]];
    for (const part of parts) {
        if (part === 'join') {
            runs.push([]);
            continue;
        }
        const value = part.split(':')[1] ?? '';
        runs[runs.length - 1].push(t('audio.' + variantPartKey(part)!, {n: value, value}));
    }
    return runs.map(run => run.join(' · ')).join(' + ');
}
