import {Box, Monitor} from 'lucide-react';
import {getLanguage, languages, setLanguage, t} from '../../shared/i18n/i18n.ts';
import type {Preferences} from '../../shared/lib/preferences.ts';
import {Switch} from '../../shared/ui/switch.tsx';
import {Choice, Group, Row, Speed, update} from './settings-parts.tsx';
import {ThemePicker} from './theme-picker.tsx';

// 界面和三维预览两段：网站和地图工坊的设置页是同一份。

const tr = (key: string) => t('settings.' + key);

export function Interface({preferences}: {preferences: Preferences}) {
    return (
        <Group id="settings-interface" icon={Monitor} title={tr('interface')}>
            <Row id="setting-language" label={tr('language')}>
                <Choice
                    id="setting-language"
                    value={getLanguage()}
                    items={languages.map(({code, label}) => ({value: code, label}))}
                    onChange={value => void setLanguage(value)}
                />
            </Row>
            <div className="grid gap-3 py-4">
                <span id="setting-theme" className="text-ui text-fg-1">
                    {tr('theme')}
                </span>
                <ThemePicker labelledBy="setting-theme" />
            </div>
            <Row id="setting-text-size" label={tr('textSize')}>
                <Choice
                    id="setting-text-size"
                    value={preferences.textScale}
                    items={[
                        {value: 1, label: tr('normal')},
                        {value: 1.125, label: tr('large')},
                        {value: 1.25, label: tr('largest')}
                    ]}
                    onChange={value => update('textScale', value)}
                />
            </Row>
            <Row id="setting-density" label={tr('density')} help={tr('densityHelp')}>
                <Switch
                    id="setting-density"
                    checked={preferences.density === 'comfortable'}
                    onCheckedChange={value => update('density', value ? 'comfortable' : 'compact')}
                />
            </Row>
            <Row id="setting-reducedMotion" label={tr('motion')} help={tr('motionHelp')}>
                <Switch id="setting-reducedMotion" checked={preferences.reducedMotion} onCheckedChange={value => update('reducedMotion', value)} />
            </Row>
        </Group>
    );
}

const gestures = ['Rotate', 'Pan', 'Zoom', 'Focus'] as const;
export function Preview({preferences}: {preferences: Preferences}) {
    return (
        <Group id="settings-preview" icon={Box} title={tr('preview')}>
            <Row id="setting-autoplay" label={tr('autoplay')}>
                <Switch id="setting-autoplay" checked={preferences.autoplay} onCheckedChange={value => update('autoplay', value)} />
            </Row>
            <Row id="setting-fps" label={tr('fps')} help={preferences.lowPower ? tr('fpsLocked') : undefined}>
                <Choice
                    id="setting-fps"
                    value={preferences.lowPower ? 30 : preferences.fps}
                    disabled={preferences.lowPower}
                    items={[
                        {value: 30, label: '30'},
                        {value: 60, label: '60'}
                    ]}
                    onChange={value => update('fps', value)}
                />
            </Row>
            <Row id="setting-lowPower" label={tr('power')} help={tr('powerHelp')}>
                <Switch id="setting-lowPower" checked={preferences.lowPower} onCheckedChange={value => update('lowPower', value)} />
            </Row>
            <Speed id="setting-rotateSpeed" label={tr('rotate')} value={preferences.rotateSpeed} onChange={value => update('rotateSpeed', value)} />
            <Speed id="setting-zoomSpeed" label={tr('zoom')} value={preferences.zoomSpeed} onChange={value => update('zoomSpeed', value)} />
            <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-1.5 py-4 text-ui-sm max-[420px]:grid-cols-1">
                {gestures.map(id => (
                    <div key={id} className="flex min-w-0 justify-between gap-3">
                        <dt className="text-fg-3">{tr('gesture' + id)}</dt>
                        <dd className="m-0 text-fg-2">{tr('gesture' + id + 'How')}</dd>
                    </div>
                ))}
            </dl>
        </Group>
    );
}
