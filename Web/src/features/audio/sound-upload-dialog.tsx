import {useRef, useState} from 'react';
import {Check, FileUp} from 'lucide-react';
import {DialogShellBody, openDialogShell, type DialogAction} from '../../shared/editor/dialog-shell.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {listAudioLibrary, saveToAudioLibrary} from '../../shared/storage/audio-library.ts';
import {CustomSoundError, createCustomSound, type CustomSound} from '../../forge/custom-sound.ts';
import {transcodeToOgg} from './audio-transcode.ts';
import {CustomSoundPlayer} from './custom-sound-player.tsx';

const text = (key: string, params?: Record<string, unknown>) => t('customAudio.' + key, params);
const refusalText = (failure: unknown) => text('error.' + (failure instanceof CustomSoundError ? failure.code : 'audio-data'));
const sizeText = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
const clipNameFromFile = (name: string) =>
    name
        .replace(/\.[^.]+$/, '')
        .trim()
        .slice(0, 80);

/** 上传一段声音到这台电脑：两步，先选音频文件（浏览器内转成 Ogg Vorbis）并试听，再起名字。来源只在公开到社区时说明。返回存下的那一段；取消时返回 null。 */
export function showSoundUploadDialog(signal: AbortSignal): Promise<CustomSound | null> {
    return openDialogShell<CustomSound>(signal, finish => <SoundUpload finish={finish} />, {size: 'md'});
}

const steps = ['stepFile', 'stepName'] as const;
/** 上传对话框的步骤条。 */
export function StepBar({step, labels, label}: {step: number; labels: readonly string[]; label: string}) {
    return (
        <ol aria-label={label} data-sound-upload-steps="" className="m-0 flex list-none items-center gap-2 p-0 text-ui-sm">
            {labels.map((title, index) => (
                <li
                    key={title}
                    aria-current={index === step ? 'step' : undefined}
                    data-sound-upload-step={index === step ? 'current' : index < step ? 'done' : 'todo'}
                    className={cn(
                        'flex min-w-0 flex-1 items-center gap-2 border-b-2 pb-1.5',
                        index === step ? 'border-accent text-fg-1' : index < step ? 'border-line-strong text-fg-2' : 'border-line text-fg-3'
                    )}
                >
                    <span
                        aria-hidden
                        className={cn(
                            'grid size-5 shrink-0 place-items-center rounded-full text-label',
                            index < step ? 'bg-accent text-accent-contrast' : index === step ? 'bg-accent-soft text-accent-soft-ink' : 'bg-raised'
                        )}
                    >
                        {index < step ? <Check className="size-3" /> : index + 1}
                    </span>
                    <span className="min-w-0 truncate">{title}</span>
                </li>
            ))}
        </ol>
    );
}

function SoundUpload({finish}: {finish: (custom: CustomSound | null) => void}) {
    useLanguage();
    const [step, setStep] = useState(0),
        [file, setFile] = useState<{fileName: string; bytes: Uint8Array<ArrayBuffer>; draft: CustomSound} | null>(null);
    const [reading, setReading] = useState(false),
        [saving, setSaving] = useState(false),
        [failure, setFailure] = useState<string | null>(null);
    const [name, setName] = useState('');
    const input = useRef<HTMLInputElement>(null);
    /** 选了文件后在浏览器内转成 Ogg Vorbis 并建出草稿：不是音频、解不开、超长都在第一步就拒绝。 */
    async function read(picked: {buffer: ArrayBuffer; fileName: string}) {
        setReading(true);
        setFailure(null);
        try {
            const bytes = await transcodeToOgg(picked.buffer);
            const draft = await createCustomSound({name: clipNameFromFile(picked.fileName) || text('defaultName'), bytes});
            setFile({fileName: picked.fileName, bytes: new Uint8Array(bytes), draft});
            setName(draft.name);
        } catch (error) {
            setFile(null);
            setFailure(refusalText(error));
        } finally {
            setReading(false);
        }
    }
    const trimmed = name.trim(),
        nameOk = trimmed.length >= 1 && trimmed.length <= 80;
    async function save() {
        if (!file || !nameOk || saving) return;
        setSaving(true);
        setFailure(null);
        try {
            const custom = await createCustomSound({name: trimmed, bytes: file.bytes});
            const existing = (await listAudioLibrary()).clips.find(row => row.data === custom.data);
            if (existing) {
                setFailure(text('alreadyInLibrary', {name: existing.name}));
                return;
            }
            await saveToAudioLibrary(custom);
            finish(custom);
        } catch (error) {
            setFailure(refusalText(error));
        } finally {
            setSaving(false);
        }
    }
    const primary: DialogAction =
        step === 1
            ? {
                  label: saving ? text('saving') : text('upload.finish'),
                  disabled: !nameOk || saving,
                  disabledReason: text('error.audio-name'),
                  onClick: () => void save(),
                  data: {'data-sound-upload-finish': ''}
              }
            : {
                  label: text('upload.next'),
                  disabled: !file || reading,
                  disabledReason: text('upload.fileFirst'),
                  onClick: () => {
                      setStep(1);
                      setFailure(null);
                  },
                  data: {'data-sound-upload-next': ''}
              };
    return (
        <DialogShellBody
            title={text('upload.title')}
            primary={primary}
            back={
                step > 0
                    ? () => {
                          setStep(step - 1);
                          setFailure(null);
                      }
                    : undefined
            }
            note={
                file && step > 0 ? (
                    <span className="truncate" data-sound-upload-file="">
                        {file.fileName}
                    </span>
                ) : undefined
            }
            bodyClassName="grid content-start gap-4"
        >
            <StepBar step={step} labels={steps.map(key => text('upload.' + key))} label={text('upload.stepsLabel')} />
            {step === 0 && (
                <div className="grid gap-3" data-sound-upload-panel="file">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button data-custom-audio-pick variant={file ? 'outline' : 'secondary'} disabled={reading} onClick={() => input.current?.click()}>
                            <FileUp />
                            {reading ? text('reading') : file ? text('upload.chooseAnother') : text('selectFile')}
                        </Button>
                    </div>
                    <input
                        ref={input}
                        type="file"
                        accept="audio/*,.ogg,.wav,.mp3,.flac,.m4a,.aac,.opus"
                        data-custom-audio-file
                        hidden
                        onChange={event => {
                            const picked = event.target.files?.[0];
                            event.target.value = '';
                            if (picked)
                                void picked
                                    .arrayBuffer()
                                    .then(buffer => read({buffer, fileName: picked.name}))
                                    .catch(error => setFailure(refusalText(error)));
                        }}
                    />
                    {file && (
                        <div data-sound-upload-preview="" className="grid gap-2 rounded-control border border-line bg-raised px-3 py-2">
                            <span className="grid min-w-0 gap-0.5">
                                <strong className="truncate text-ui-sm text-fg-1">{file.fileName}</strong>
                                <small className="text-ui-sm text-fg-3">
                                    {sizeText(file.draft.bytes)} · {text('duration', {seconds: file.draft.seconds.toFixed(1)})}
                                </small>
                            </span>
                            <CustomSoundPlayer sound={file.draft} />
                        </div>
                    )}
                </div>
            )}
            {step === 1 && (
                <div className="grid gap-2" data-sound-upload-panel="name">
                    <label className="grid gap-1 text-ui-sm text-fg-2">
                        {text('nameLabel')}
                        <Input
                            data-custom-audio-name-input
                            value={name}
                            maxLength={80}
                            autoFocus
                            onChange={event => setName(event.currentTarget.value)}
                            onKeyDown={event => {
                                if (event.nativeEvent.isComposing) return;
                                if (event.key === 'Enter' && nameOk) {
                                    event.preventDefault();
                                    void save();
                                }
                            }}
                        />
                    </label>
                </div>
            )}
            {failure && <InlineNotice tone="danger" title={text('failed')} description={failure} />}
        </DialogShellBody>
    );
}
