import {useEffect, useRef, useState} from 'react';
import {DoorOpen, Lightbulb, MessageSquare, Siren, Workflow, Zap} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import type {GraphDocument} from '../../../forge/graph-document.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import type {MapTriggerZone} from '../../../forge/map/map-trigger-zone.ts';
import {hostRequest, objectAddress} from '../../../forge/map/map-object-host.ts';
import {loadAuthoredWaveResources} from '../../logic/resource-data.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import type {MapState} from '../state/map-state.ts';
import {doorOpenCapability, vanillaTriggerWave, withTriggerWave} from '../map-behavior-host.ts';
import {pickMechanismObject} from '../mechanism/mechanism-pick.tsx';
import {MapPanelSection} from '../map-info.tsx';
import {ChoiceField} from './map-fields.tsx';
import {MapObjectBehaviors} from './map-behavior-mounts.tsx';
import {mapDeviceTriggerOptions} from './map-device-triggers.ts';
import {withObjectQuickEffect} from './map-object-triggers.tsx';
import {sameEdition} from '../state/edition.ts';

/** 触发区基本页顶部的快捷效果面板：用 1 步按钮拼装标准行为图并挂到「玩家进圈时」。 */
export function TriggerZoneQuickActions({store, zone}: {store: MapState; zone: MapTriggerZone}) {
    const project = store.doc.project!;
    const {data} = useMapSpawnData(store);
    const waves = project.waves ?? [];
    const [waveId, setWaveId] = useState(() => waves[0]?.id ?? '');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const active = useRef(true);
    useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
        };
    }, []);
    useEffect(() => {
        if (waves.length && !waves.some(row => row.id === waveId)) setWaveId(waves[0].id);
    }, [waves, waveId]);

    const spec: LevelObjectSpec = {category: 'trigger_zone', target: zone.id, name: zone.name || t('mapInspector.triggerZoneQuickDefault')};
    const located = objectAddress(project, spec);
    const address = 'address' in located ? located.address : null;
    const room = project.rooms.find(row => row.id === zone.roomId);
    const hostZoneId = room?.zoneId;

    const attach = async (name: string, build: (base: GraphDocument) => Promise<GraphDocument> | GraphDocument) => {
        if (!address || busy) return;
        setBusy(true);
        try {
            const options = mapDeviceTriggerOptions('trigger_zone');
            const event = options.find(row => row.capabilityId === 'forge.trigger.spatial.entered') ?? options[0];
            if (!event) throw Error(t('mapInspector.objectTriggersUnavailable'));
            const {hostedDocument} = await import('../../logic/logic-host.ts');
            const base = hostedDocument({...hostRequest(spec, address), event}, crypto.randomUUID(), name);
            const built = await build(base);
            if (!active.current || !sameEdition(store.doc.project, project)) return;
            store.attachBehaviorTo(spec, built, 'join');
        } catch (error) {
            if (active.current) store.report(error);
        } finally {
            if (active.current) setBusy(false);
        }
    };

    const spawnWave = () =>
        void attach(t('mapInspector.triggerZoneQuickWave'), async base => {
            if (waveId) {
                const entries = await loadAuthoredWaveResources(project, waveId, store.signal);
                if (entries.length) return withTriggerWave(base, {id: entries[0].id, revision: entries[0].revision});
            }
            if (!data) throw Error(t('mapInspector.quickTriggerWaveMissing'));
            return withTriggerWave(base, await vanillaTriggerWave(data));
        });

    const pickAndOpenDoor = async () => {
        if (!address || busy) return;
        const picked = await pickMechanismObject(store, t('mapInspector.triggerZoneQuickPickDoor'), ['door']);
        if (!picked || !active.current || !sameEdition(store.doc.project, project)) return;
        const target = objectAddress(project, picked);
        if (!('address' in target)) {
            store.report(Error(target.reason));
            return;
        }
        await attach(`${zone.name || spec.name} → ${picked.name}`, base => withObjectQuickEffect(base, {kind: 'door', address: target.address}));
    };

    const toggleZoneLight = () => {
        if (!hostZoneId) return;
        const zoneSpec: LevelObjectSpec = {category: 'zone', target: hostZoneId, name: zoneTitle(project, hostZoneId)};
        const target = objectAddress(project, zoneSpec);
        if (!('address' in target)) {
            store.report(Error(target.reason));
            return;
        }
        void attach(`${zone.name || spec.name} → ${zoneSpec.name}`, base => withObjectQuickEffect(base, {kind: 'lighting', address: target.address}));
    };

    const showPrompt = () => {
        const text = message.trim();
        if (!text) return;
        void attach(`${zone.name || spec.name} → ${text}`, base => withObjectQuickEffect(base, {kind: 'message', text})).then(() => {
            if (active.current) setMessage('');
        });
    };

    return (
        <MapPanelSection title={t('mapInspector.triggerZoneQuickTitle')} icon={<Zap />} data-trigger-zone-quick="">
            <div className="grid gap-2">
                {waves.length ? (
                    <div className="grid gap-1.5">
                        <ChoiceField
                            label={t('mapInspector.triggerZoneQuickWaveSelect')}
                            value={waveId}
                            choices={waves.map(row => ({value: row.id, label: row.name}))}
                            onCommit={setWaveId}
                        />
                        <Button size="sm" variant="secondary" disabled={!address || busy} onClick={spawnWave} data-tz-quick="wave">
                            <Siren />
                            {t('mapInspector.triggerZoneQuickWave')}
                        </Button>
                    </div>
                ) : (
                    <Button size="sm" variant="secondary" disabled={!address || busy || !data} onClick={spawnWave} data-tz-quick="wave">
                        <Siren />
                        {t('mapInspector.triggerZoneQuickWave')}
                    </Button>
                )}
                <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" disabled={!address || busy} onClick={() => void pickAndOpenDoor()} data-tz-quick="door">
                        <DoorOpen />
                        {t('mapInspector.triggerZoneQuickDoor')}
                    </Button>
                    <Button size="sm" variant="secondary" disabled={!address || !hostZoneId || busy} onClick={toggleZoneLight} data-tz-quick="lighting">
                        <Lightbulb />
                        {t('mapInspector.triggerZoneQuickLighting')}
                    </Button>
                </div>
                <div className="flex items-center gap-1.5">
                    <Input
                        value={message}
                        placeholder={t('mapInspector.triggerZoneQuickMessagePlaceholder')}
                        aria-label={t('mapInspector.triggerZoneQuickMessagePlaceholder')}
                        onChange={event => setMessage(event.target.value)}
                    />
                    <Button size="sm" variant="secondary" disabled={!address || !message.trim() || busy} onClick={showPrompt} data-tz-quick="message">
                        <MessageSquare />
                        {t('mapInspector.triggerZoneQuickMessage')}
                    </Button>
                </div>
                <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => store.openInspectorTab('when')} data-tz-quick="advanced">
                    <Workflow />
                    {t('mapInspector.triggerZoneQuickAdvanced')}
                </Button>
            </div>
            <MapObjectBehaviors store={store} spec={spec} />
        </MapPanelSection>
    );
}
