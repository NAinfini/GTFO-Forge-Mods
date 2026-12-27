// 敌人的声音表：每个原版事件一行，三种来源：游戏声音、我的、社区。选了我的或社区的，这个事件只放它，原版那段不再响。
import {useEffect, useState} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {draftValue} from '../../forge/enemy/enemy-editor-model.ts';
import {ENEMY_SOUND_SLOTS, enemyCustomSounds, enemySoundIsCustom, enemySoundParameter, type EnemySoundSlot} from '../../forge/enemy/enemy-sounds.ts';
import {showAudioPickerDialog} from '../audio/audio-picker-dialog.tsx';
import {loadAudioNames} from '../audio/audio-names.ts';
import type {EnemyEdit} from './enemy-editing.ts';

export const enemySoundSlotLabel = (slot: EnemySoundSlot) => t('enemy.sounds.slot.' + slot);

function SoundRow({work, slot, names}: {work: EnemyEdit; slot: EnemySoundSlot; names: ReadonlyMap<string, string>}) {
    const choice = work.draft.sounds?.[slot],
        custom = enemySoundIsCustom(choice) ? choice : undefined,
        label = enemySoundSlotLabel(slot);
    const parameterId = enemySoundParameter(slot),
        parameter = parameterId ? work.parameter(parameterId) : undefined;
    const original = parameter ? (work.draft.baseValues[parameter.id] ?? parameter.value) : undefined;
    const fieldValue = parameter ? draftValue(work.draft, parameter) : undefined;
    const gameEvent = choice && !custom && 'gameEvent' in choice ? choice.gameEvent : typeof fieldValue === 'number' ? fieldValue : undefined;
    const edited = !!choice || (!!parameter && Object.hasOwn(work.draft.values, parameter.id));
    const gameName = (id: unknown) => (typeof id === 'number' && id ? (names.get('event:' + id) ?? String(id)) : t('enemy.sounds.original'));
    const pick = async () => {
        const picked = await showAudioPickerDialog({
            signal: new AbortController().signal,
            purpose: 'sound',
            name: label,
            value: gameEvent || undefined,
            tabs: ['game', 'mine', 'community'],
            tab: custom ? 'mine' : 'game',
            carried: enemyCustomSounds(work.draft.sounds),
            ...(custom ? {chosen: custom.reference} : {})
        });
        if (picked?.kind === 'sound') await work.setSound(slot, picked.sound);
        else if (picked?.kind === 'game') await work.setGameSound(slot, picked.id);
    };
    return (
        <PropertyRow
            label={label}
            changed={edited}
            original={edited ? gameName(original) : undefined}
            restoreLabel={t('enemy.restoreField', {field: label})}
            onRestore={() => work.clearSound(slot)}
            {...editorField('sound.' + slot)}
        >
            <Button variant="outline" size="sm" className="min-w-0 truncate" data-enemy-sound={slot} onClick={() => void pick()}>
                {custom ? custom.name : gameName(gameEvent)}
            </Button>
        </PropertyRow>
    );
}

/** 大型飞虫的蓄力与开火声写在它的动画片段里，不读声音字段，所以飞行敌人多一条提示。 */
export function EnemySoundTable({work, flying}: {work: EnemyEdit; flying: boolean}) {
    const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
    useEffect(() => {
        let live = true;
        void loadAudioNames().then(
            next => {
                if (live) setNames(next);
            },
            () => {}
        );
        return () => {
            live = false;
        };
    }, []);
    return (
        <PanelSection title={t('enemy.section.replaceSound')} help={t('enemy.sounds.help')} data-enemy-section="replaceSound">
            {ENEMY_SOUND_SLOTS.map(slot => (
                <SoundRow key={slot} work={work} slot={slot} names={names} />
            ))}
            {flying && <PanelWarning>{t('enemy.sounds.flyerNote')}</PanelWarning>}
        </PanelSection>
    );
}
