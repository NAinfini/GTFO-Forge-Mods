import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Globe} from 'lucide-react';
import type {CommunityModelResource} from '../../forge/api-contract.ts';
import {importedPartModel, type ComposedModel} from '../../forge/composed-model.ts';
import {communityResourceSnapshot} from '../../forge/resource-snapshot.ts';
import {t} from '../i18n/i18n.ts';
import {buildImportedScene} from '../render/imported-model-build.ts';
import {communityModelPackage, ResourceFetchError} from '../storage/resource-bytes.ts';
import {Button} from '../ui/button.tsx';
import type {PickerCategory} from '../ui/add-picker.tsx';
import {notify} from '../ui/toast.tsx';
import {CommunityResourceList} from '../ui/community-resource-list.tsx';
import {objectThumbnail} from '../render/room-component-thumbnail.ts';
import {formatBytes} from '../i18n/format.ts';
import {errorMessage} from '../../forge/json.ts';

/** 一件社区模型作为只有一个零件的模型：引用加快照，字节留在社区，用到时按 ID 取。 */
const communityComposedModel = (row: CommunityModelResource) =>
    importedPartModel({id: row.id, revision: row.revision}, row.name, communityResourceSnapshot(row));

/** 在线取这一件画一张图；没登录不算错，写明要登录。 */
function CommunityModelShot({row}: {row: CommunityModelResource}) {
    const shot = useQuery({
        queryKey: ['community-model-shot', row.id, row.revision],
        staleTime: Infinity,
        retry: false,
        queryFn: async ({signal}) => {
            try {
                const model = await communityModelPackage({id: row.id, revision: row.revision}, signal);
                return {image: model && objectThumbnail(await buildImportedScene(model))};
            } catch (error) {
                if (error instanceof ResourceFetchError && error.reason === 'login') return {image: null, login: true};
                throw error;
            }
        }
    });
    const line = shot.isPending
        ? t('community.loading')
        : shot.error
          ? shot.error.message
          : shot.data.login
            ? t('sharedUi.resource.loginToPreview')
            : !shot.data.image
              ? t('sharedUi.resource.modelRemoved', {name: row.name})
              : null;
    return (
        <div className="grid place-items-center gap-1 bg-raised p-2" data-community-model-shot={row.id}>
            {shot.data?.image && <img src={shot.data.image} alt={row.name} width={320} height={320} className="size-48 rounded-control object-cover" />}
            {line && (
                <p className="m-0 text-ui-sm text-fg-2" data-community-model-shot-note="">
                    {line}
                </p>
            )}
        </div>
    );
}

function CommunityModelPanel({search, refusal, onPick}: {search: string; refusal?: string; onPick: (model: ComposedModel) => void}) {
    const [previewing, setPreviewing] = useState<string | null>(null);
    const pick = (row: CommunityModelResource) => {
        void communityComposedModel(row).then(onPick, error => notify(errorMessage(error), {id: 'community-model-pick'}));
    };
    return (
        <div className="flex h-full min-h-0 flex-col pt-2" data-community-model-panel="">
            <CommunityResourceList
                kind="model"
                search={search}
                label={t('sharedUi.resource.community')}
                empty={t('sharedUi.resource.communityEmpty')}
                detail={row => [row.author, formatBytes(row.bytes), row.size.map(side => side.toFixed(2)).join(' × ') + ' m'].filter(Boolean).join(' · ')}
                trailing={row => (
                    <>
                        <Button
                            size="xs"
                            variant="outline"
                            data-community-model-preview={row.id}
                            onClick={() => setPreviewing(current => (current === row.id ? null : row.id))}
                        >
                            {t('sharedUi.resource.preview')}
                        </Button>
                        <Button size="xs" data-community-model-pick={row.id} disabled={!!refusal} title={refusal} onClick={() => pick(row)}>
                            {t('sharedUi.resource.use')}
                        </Button>
                    </>
                )}
                below={row => (previewing === row.id ? <CommunityModelShot row={row} /> : null)}
            />
            {refusal && <p className="m-0 p-2 text-ui-sm text-fg-3">{refusal}</p>}
        </div>
    );
}

/** 模型选择器的「社区」页。四个工坊和「添加零件」都用它。 */
export function communityModelPage(onPick: (model: ComposedModel) => void, refusal?: string): PickerCategory {
    return {
        id: 'community',
        label: t('sharedUi.resource.community'),
        icon: Globe,
        tone: 'community',
        panel: query => <CommunityModelPanel search={query} refusal={refusal} onPick={onPick} />
    };
}
