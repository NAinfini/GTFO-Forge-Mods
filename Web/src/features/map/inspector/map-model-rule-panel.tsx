import {Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {PanelBody, PanelSection, PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {
    placedModelRuleMaximumCount,
    removePlacedModelRule,
    setPlacedModelRuleCount,
    setPlacedModelRuleInteraction,
    type MapPlacedModelRule
} from '../../../forge/map/map-placed-model-rules.ts';
import {ModelLookFields} from '../../../shared/editor/model-appearance-fields.tsx';
import {modelRuleSlotCount} from '../../../forge/map/map-room-slots.ts';
import {useNativeRoomSlots} from '../map-slot-loader.ts';
import {defaultInteractionPrompt} from '../../../forge/map/map-authoring-language.ts';
import type {MapState} from '../state/map-state.ts';
import {CheckField, MapField, NumberInput} from './map-fields.tsx';

/** 随机模型规则的属性：名字、放几个、交互键与外观；行为在「触发」页，宿主是这条规则放下的每一个模型。 */
export function ModelRuleInspector({store}: {store: MapState}) {
    const project = store.doc.project!,
        rule = (project.placedModelRules ?? []).find(row => row.id === store.sel.selection?.id);
    useNativeRoomSlots(project, store.doc.nativeTemplates);
    if (!rule) return <PanelWarning>{t('mapInspector.noModelRule')}</PanelWarning>;
    const ruleId = rule.id,
        slots = modelRuleSlotCount(project, rule);
    const edit = (write: (value: MapPlacedModelRule) => void) =>
        store.change(next => {
            const value = next.placedModelRules?.find(row => row.id === ruleId);
            if (value) write(value);
        });
    return (
        <PanelBody>
            <PanelSection
                title={rule.name}
                actions={
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={t('map.delete') + ' ' + rule.name}
                        icon={<Trash2 />}
                        onClick={() =>
                            void store.change(next => removePlacedModelRule(next, ruleId), {
                                select: rule.zoneIds[0] ? {type: 'zone', id: rule.zoneIds[0]} : undefined
                            })
                        }
                    />
                }
            >
                <MapField
                    control="map-inspector.name"
                    value={rule.name}
                    onCommit={name =>
                        edit(value => {
                            value.name = name;
                        })
                    }
                />
                <NumberInput
                    label={t('mapAdd.modelCount')}
                    help={t('mapAdd.modelCountHelp')}
                    value={rule.count}
                    min={1}
                    max={placedModelRuleMaximumCount}
                    integer
                    unit={slots === null ? undefined : t('mapInspector.slotAvailable', {count: slots})}
                    onCommit={count => store.change(next => setPlacedModelRuleCount(next, ruleId, count))}
                />
                <CheckField
                    label={t('mapInspector.placedModel.interactionKey')}
                    help={t('mapInspector.modelRuleInteractionHelp')}
                    checked={!!rule.interaction}
                    onCommit={enabled => store.change(next => setPlacedModelRuleInteraction(next, ruleId, enabled ? defaultInteractionPrompt() : null))}
                />
            </PanelSection>
            <PanelSection title={t('modelWorkshop.look')}>
                <ModelLookFields
                    look={rule.appearance}
                    onChange={appearance =>
                        edit(value => {
                            if (appearance) value.appearance = appearance;
                            else delete value.appearance;
                        })
                    }
                    restoreLabel={field => t('modelWorkshop.restoreLook', {field})}
                />
            </PanelSection>
        </PanelBody>
    );
}
