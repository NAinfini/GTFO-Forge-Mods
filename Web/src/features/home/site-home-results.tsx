import {useMemo} from 'react';
import {useQuery} from '@tanstack/react-query';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {contentLooks} from '../../shared/visual/kinds.ts';
import {audioBrowseCatalogQuery, loadAudioBrowseEntry, type AudioBrowseEntry} from '../audio/audio-browse-data.ts';
import {audioEntryName, audioSearchNames, entryVariants} from '../audio/audio-data.ts';
import {libraryCatalogQuery} from '../review/library-data.ts';
import {cardName} from '../review/library-look.tsx';
import {homeShowcase} from './home-showcase.ts';
import {homeColumn, homeColumns, LevelTile, ModelTile} from './site-home.tsx';
import {PlaceTitle, SoundRow} from './showcase-parts.tsx';

const shown = {models: 9, sounds: 6, levels: 14};
const normal = (text: string) => text.toLowerCase().replace(/[_-]+/g, ' ');

/** 一条搜到的声音：先读出它的录音，再画成能播放的一行。 */
function FoundSound({entry}: {entry: AudioBrowseEntry}) {
    const clip = useQuery({
        queryKey: ['home', 'sound', entry.key],
        staleTime: Infinity,
        queryFn: async () => entryVariants((await loadAudioBrowseEntry(entry)).entry)[0] ?? null
    }).data;
    return clip ? <SoundRow name={audioEntryName(entry)} clip={clip} /> : <li className="min-h-14 px-2 py-4 text-ui">{audioEntryName(entry)}</li>;
}

export function SiteHomeResults({query}: {query: string}) {
    const library = useQuery(libraryCatalogQuery),
        audio = useQuery(audioBrowseCatalogQuery);
    const needle = normal(query);
    const models = useMemo(
        () =>
            library.data?.families.filter(
                card => card.openId && card.thumbnail && (library.data.search.get(card.id)!.includes(needle) || normal(cardName(card)).includes(needle))
            ),
        [library.data, needle]
    );
    const sounds = useMemo(
        () =>
            audio.data?.entries.filter(
                entry => entry.kind !== 'recording' && entry.variantCount > 0 && audioSearchNames(entry).some(name => normal(name).includes(needle))
            ),
        [audio.data, needle]
    );
    const levels = homeShowcase.levels.filter(level => normal(level.code + ' ' + level.name).includes(needle));
    const count = (rows: readonly unknown[] | undefined) => rows && t('projects.siteHome.found', {count: rows.length});
    const none = <p className="m-0 mt-3 px-2 text-ui text-fg-3">{t('projects.siteHome.none')}</p>;
    const reading = <LoadingRows label={t('projects.siteHome.finding')} count={4} />;
    if (models?.length === 0 && sounds?.length === 0 && !levels.length)
        return (
            <p role="status" className="m-0 py-10 text-center text-ui text-fg-2">
                {t('projects.siteHome.none')}
            </p>
        );
    return (
        <div className={cn(homeColumns, 'items-start')} aria-live="polite">
            <section className={homeColumn}>
                <PlaceTitle look={contentLooks.model} title={t('site.library')} meta={count(models)} to="/models" />
                {!models ? (
                    reading
                ) : models.length ? (
                    <ul className="m-0 mt-3 grid list-none grid-cols-3 gap-2 p-0">
                        {models.slice(0, shown.models).map(card => {
                            const name = cardName(card);
                            return <ModelTile key={card.id} model={{id: card.openId!, image: '/' + card.thumbnail, zh: name, en: name}} />;
                        })}
                    </ul>
                ) : (
                    none
                )}
            </section>
            <section className={homeColumn}>
                <PlaceTitle look={contentLooks.audio} title={t('site.audio')} meta={count(sounds)} to="/audio" />
                {!sounds ? (
                    reading
                ) : sounds.length ? (
                    <ul className="m-0 mt-3 grid list-none gap-1 p-0">
                        {sounds.slice(0, shown.sounds).map(entry => (
                            <FoundSound key={entry.key} entry={entry} />
                        ))}
                    </ul>
                ) : (
                    none
                )}
            </section>
            <section className={homeColumn}>
                <PlaceTitle look={contentLooks.guide} title={t('site.level-guides')} meta={count(levels)} to="/level-guides" />
                {levels.length ? (
                    <ul className="m-0 mt-3 grid list-none grid-cols-2 gap-1 p-0">
                        {levels.slice(0, shown.levels).map(level => (
                            <LevelTile key={level.code} level={level} />
                        ))}
                    </ul>
                ) : (
                    none
                )}
            </section>
        </div>
    );
}
