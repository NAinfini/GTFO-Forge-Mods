import {useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {BookOpen, Box, Monitor, ScanLine, Shield, Swords, X} from 'lucide-react';
import {guideEnemyThumbnails} from '../../shared/level-guide/guide-enemy-table.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import {defaultLanguage} from '../../shared/i18n/languages.ts';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {Dialog, DialogContent, DialogHeader, DialogTitle} from '../../shared/ui/dialog.tsx';
import {IconButton} from '../../shared/ui/button.tsx';
import {termParts, type GuideTerm} from './guide-term-data.ts';
import type {MapStep} from './map-steps.ts';

const imagesQuery = {
    queryKey: ['level-guide', 'term-enemy-images'],
    staleTime: Infinity,
    queryFn: ({signal}: {signal: AbortSignal}) => guideEnemyThumbnails.load(signal)
};
const icons = {scan: ScanLine, device: Monitor, command: BookOpen, item: Box, tool: Shield, enemy: Swords};

function TermCard({term, step}: {term: GuideTerm; step: MapStep}) {
    const images = useQuery({...imagesQuery, enabled: !!term.enemy}),
        [imageFailed, setImageFailed] = useState(false);
    const image = term.enemy ? images.data?.get(term.enemy) : undefined;
    const aliases = term.aliases.flatMap(alias => [localText(alias), localText(alias, defaultLanguage)]);
    const copy = [
        step.text ? pick(step.text) : '',
        ...step.details.flatMap(detail => (detail.text ? [pick(detail.text)] : [])),
        ...step.checkpoints.map(checkpoint => pick(checkpoint.read)),
        ...step.commands.map(command => pick(command.purpose))
    ].join('\n');
    const line = copy.split(/\n|(?<=[。；])/).find(line => aliases.some(alias => line.toLowerCase().includes(alias.toLowerCase())));
    const command = term.category === 'command' ? step.commands[0] : undefined;
    const need = line?.trim() ?? (command ? pick(command.purpose) : step.text ? pick(step.text).split('\n')[0] : undefined);
    return (
        <div className="gm-term-copy" data-term-category={term.category}>
            {image && !imageFailed && <img src={image} alt={localText(term.name)} onError={() => setImageFailed(true)} />}
            <p>{localText(term.what)}</p>
            <p>{localText(term.operate)}</p>
            {need && (
                <div className="gm-term-need">
                    <strong>{t('levelGuide.guidePage.termThisStep')}</strong>
                    <p>{need}</p>
                </div>
            )}
        </div>
    );
}

function TermLink({term, label, step, mobile}: {term: GuideTerm; label: string; step: MapStep; mobile: boolean}) {
    const [open, setOpen] = useState(false),
        Glyph = icons[term.category];
    const trigger = (
        <button
            type="button"
            className="gm-term-link"
            data-term={term.id}
            data-category={term.category}
            aria-label={t('levelGuide.guidePage.termExplain', {term: label})}
        >
            {label}
        </button>
    );
    if (mobile)
        return (
            <>
                <button {...trigger.props} onClick={() => setOpen(true)} />
                <Dialog open={open} onOpenChange={setOpen}>
                    <DialogContent size="md" className="gm-term-sheet" closeLabel={t('levelGuide.levelGuideMap.close')}>
                        <DialogHeader>
                            <DialogTitle>
                                <Glyph aria-hidden="true" />
                                {localText(term.name)}
                            </DialogTitle>
                        </DialogHeader>
                        <div data-slot="dialog-body">
                            <TermCard term={term} step={step} />
                        </div>
                    </DialogContent>
                </Dialog>
            </>
        );
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={trigger} />
            <PopoverContent align="start" className="gm-term-popover">
                <div className="gm-term-heading">
                    <PopoverTitle>
                        <Glyph aria-hidden="true" />
                        {localText(term.name)}
                    </PopoverTitle>
                    <IconButton variant="ghost" size="icon-sm" label={t('levelGuide.levelGuideMap.close')} icon={<X />} onClick={() => setOpen(false)} />
                </div>
                <TermCard term={term} step={step} />
            </PopoverContent>
        </Popover>
    );
}

export function StepTermText({text, step, mobile, seen}: {text: string; step: MapStep; mobile: boolean; seen: Set<string>}) {
    const language = getLanguage();
    const parts = useMemo(() => termParts(text, language, seen), [text, language, seen]);
    return <>{parts.map((part, index) => (part.term ? <TermLink key={index} term={part.term} label={part.text} step={step} mobile={mobile} /> : part.text))}</>;
}
