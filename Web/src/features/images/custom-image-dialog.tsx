import {useRef, useState} from 'react';
import {FileUp} from 'lucide-react';
import {DialogShellBody, openDialogShell} from '../../shared/editor/dialog-shell.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {CustomImageError, createCustomImage, customImageLimits, type CustomImage} from '../../forge/custom-image.ts';
import {Tabs, TabsList, TabsTrigger, TabsContent} from '../../shared/ui/tabs.tsx';
import {CommunityImagePicker} from './community-image-picker.tsx';
import {VanillaPreviewPicker, WorkPreviewPicker} from './preview-image-picker.tsx';
import type {BoardPicture} from '../../forge/map/map-board-picture.ts';

const text = (key: string, params?: Record<string, unknown>) => t('customImage.' + key, params);
const imageNameFromFile = (name: string) =>
    name
        .replace(/\.[^.]+$/, '')
        .trim()
        .slice(0, customImageLimits.maxNameLength);

/** An uploaded picture comes back as a complete snapshot that the caller saves with its work; a preview comes back
 *  as a reference to a site-made picture. */
export function showCustomImageDialog({signal}: {signal: AbortSignal}): Promise<BoardPicture | null> {
    return openDialogShell<BoardPicture>(
        signal,
        (finish, dialogSignal) => (
            <DialogShellBody
                title={text('title')}
                description={text('pickerBody')}
                bodyClassName="min-h-0 overflow-y-auto"
                children={<BoardPicturePicker signal={dialogSignal} onChoose={finish} />}
            />
        ),
        {size: 'lg', className: 'h-[min(54rem,calc(100dvh-2rem))] sm:max-w-[820px]'}
    );
}

/** Embedded by board creation so source and dimensions stay in one dialog; rights are stated only when the picture is shared. */
export function BoardPicturePicker({signal, onChoose}: {signal: AbortSignal; onChoose: (picture: BoardPicture) => void}) {
    const upload = (image: CustomImage) => onChoose({kind: 'upload', image});
    return (
        <Tabs defaultValue="file" data-custom-image-picker="">
            <TabsList aria-label={text('title')}>
                <TabsTrigger value="file">{text('localFile')}</TabsTrigger>
                <TabsTrigger value="community">{text('communityTitle')}</TabsTrigger>
                <TabsTrigger value="vanilla" data-board-picture-tab="vanilla">
                    {text('preview.vanillaTab')}
                </TabsTrigger>
                <TabsTrigger value="work" data-board-picture-tab="work">
                    {text('preview.workTab')}
                </TabsTrigger>
            </TabsList>
            <TabsContent value="file">
                <LocalImageFile signal={signal} onChoose={upload} />
            </TabsContent>
            <TabsContent value="community">
                <CommunityImagePicker onChoose={upload} />
            </TabsContent>
            <TabsContent value="vanilla">
                <VanillaPreviewPicker signal={signal} onChoose={onChoose} />
            </TabsContent>
            <TabsContent value="work">
                <WorkPreviewPicker onChoose={onChoose} />
            </TabsContent>
        </Tabs>
    );
}

function LocalImageFile({signal, onChoose}: {signal: AbortSignal; onChoose: (image: CustomImage) => void}) {
    useLanguage();
    const [failure, setFailure] = useState<string | null>(null),
        [busy, setBusy] = useState(false);
    const file = useRef<HTMLInputElement>(null);
    async function chooseFile(uploaded: File) {
        if (busy) return;
        setBusy(true);
        setFailure(null);
        try {
            const bytes = new Uint8Array(await uploaded.arrayBuffer());
            signal.throwIfAborted();
            const image = await createCustomImage({name: imageNameFromFile(uploaded.name) || text('defaultName'), bytes});
            if (!signal.aborted) onChoose(image);
        } catch (error) {
            if (!signal.aborted) setFailure(text('error.' + (error instanceof CustomImageError ? error.code : 'image-data')));
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }
    return (
        <section className="grid gap-2" data-custom-image-upload="">
            <h2 className="m-0 text-heading font-semibold text-fg-1">{text('uploadHeading')}</h2>
            <p className="m-0 text-ui-sm text-fg-3">
                {text('uploadHint', {maxSize: customImageLimits.maxTextureSize, maxMb: customImageLimits.maxBytes / (1024 * 1024)})}
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <Button data-custom-image-pick variant="secondary" size="sm" disabled={busy} onClick={() => file.current?.click()}>
                    <FileUp />
                    {busy ? text('reading') : text('selectFile')}
                </Button>
            </div>
            <input
                ref={file}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                data-custom-image-file
                hidden
                onChange={event => {
                    const uploaded = event.target.files?.[0];
                    event.target.value = '';
                    if (uploaded) void chooseFile(uploaded);
                }}
            />
            {failure ? <InlineNotice tone="danger" title={text('failed')} description={failure} /> : null}
        </section>
    );
}
