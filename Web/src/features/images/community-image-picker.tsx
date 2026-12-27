import {useState} from 'react';
import {apiPath} from '../../forge/api-contract.ts';
import type {CustomImage} from '../../forge/custom-image.ts';
import {communityImageReference} from '../../shared/storage/community-image.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {Button} from '../../shared/ui/button.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {CommunityResourceList} from '../../shared/ui/community-resource-list.tsx';

/** 选中只写引用和快照；画面按 ID 在线显示。 */
export function CommunityImagePicker({onChoose}: {onChoose: (image: CustomImage) => void}) {
    useLanguage();
    const [search, setSearch] = useState('');
    return (
        <section className="grid gap-3" data-community-image-picker="" aria-label={t('customImage.communityTitle')}>
            <p className="m-0 text-ui-sm text-fg-2">{t('customImage.communityHelp')}</p>
            <SearchInput label={t('customImage.communitySearch')} clearLabel={t('community.uploadsClear')} value={search} onValueChange={setSearch} />
            <CommunityResourceList
                kind="image"
                search={search}
                label={t('customImage.communityTitle')}
                empty={t('customImage.communityEmpty')}
                detail={item => item.author + ' · ' + item.width + ' × ' + item.height}
                trailing={item => (
                    <Button size="sm" variant="outline" data-community-image-choice={item.id} onClick={() => onChoose(communityImageReference(item))}>
                        {t('customImage.choose')}
                    </Button>
                )}
                below={item => (
                    <img
                        src={apiPath('community/images/' + encodeURIComponent(item.id) + '/download')}
                        alt={item.name}
                        loading="lazy"
                        className="mx-3 mb-2 max-h-24 max-w-full object-contain"
                    />
                )}
            />
        </section>
    );
}
