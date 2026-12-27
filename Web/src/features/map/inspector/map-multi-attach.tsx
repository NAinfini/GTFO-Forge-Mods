/** 多选同类对象时一次挂同一个行为：一份行为、每个对象一条挂载。
 *
 *  这份行为不锁到任何一个对象（锁定只认一个地址），时机由它的入口触发卡说出，挂在哪些对象上由挂载表说出——和从行为工坊
 *  挂来的行为同一种形状，所以每个对象的触发页都把它归到对应时机那一行。来源两种：按时机筛出的模板（缺的必填空在这里填一次），
 *  和本关库里已有、同样不锁定的行为。 */
import {Suspense, useMemo, useState} from 'react';
import {readGraphDocument, type GraphDocument} from '../../../forge/graph-document.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {levelObjectMountHost, mountMisfit} from '../../../forge/map/map-mounts.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {templateChoice, type TemplateChoice} from '../../logic/behavior-fit.ts';
import {pickableTemplates} from '../../logic/template-catalog.ts';
import {withArrangedCards} from '../../logic/logic-arrange.ts';
import {mountedBehaviors} from '../map-behavior-host.ts';
import {MapPanelSection} from '../map-info.tsx';
import type {MapState} from '../state/map-state.ts';
import {mapDeviceTriggerOptions, mountedTimingIn, type MapDeviceTriggerKind} from './map-device-triggers.ts';
import {TemplateInputs, missingInputs} from './map-object-triggers.tsx';
import {Link2} from 'lucide-react';

export function MapMultiAttach({store, specs, kind}: {store: MapState; specs: readonly LevelObjectSpec[]; kind: MapDeviceTriggerKind}) {
    const project = store.doc.project!,
        options = mapDeviceTriggerOptions(kind),
        category = specs[0]!.category;
    const host = levelObjectMountHost(category);
    // 某个时机下能一起挂的：按时机筛出的模板，和本关库里同样不锁定、还没挂满这几个对象的行为。
    const choicesAt = (at: string) => {
        const timings = new Set([at]);
        const templates = host
            ? pickableTemplates().flatMap(template => {
                  const choice = templateChoice(template, {host, name: t('mapInspector.multi.hosts', {count: specs.length}), lock: null});
                  return !choice.problem && choice.document && mountedTimingIn(choice.document, timings) === at ? [choice] : [];
              })
            : [];
        const existing = (project.behaviors?.references ?? []).flatMap(reference => {
            const document = reference.behavior ? project.behaviors!.definitions.find(row => row.document.id === reference.behavior)?.document : undefined;
            if (!document || document.layout.host || mountedTimingIn(document, timings) !== at || mountMisfit(category, document)) return [];
            const on = specs.filter(spec => mountedBehaviors(project, spec).some(row => row.mount.behavior === reference.id)).length;
            return on === specs.length ? [] : [{id: reference.id, name: behaviorDisplayName(document)}];
        });
        return {templates, existing};
    };
    // 默认停在第一个有东西可挂的时机，不让人先面对一个空行。
    const [timing, setTiming] = useState(
        () =>
            options.find(row => {
                const at = choicesAt(row.capabilityId);
                return at.templates.length || at.existing.length;
            })?.capabilityId ??
            options[0]?.capabilityId ??
            ''
    );
    const [draft, setDraft] = useState<{choice: TemplateChoice; document: GraphDocument; missing: string[]} | null>(null);
    const {templates, existing} = useMemo(() => choicesAt(timing), [timing, category, specs, project]);
    const done = (ok: boolean) => {
        if (ok) {
            setDraft(null);
            notify(t('mapInspector.multi.attached', {count: specs.length}), {type: 'success', id: 'map-multi-attach'});
        }
    };
    const attachNew = (document: GraphDocument) => {
        try {
            done(!!store.attachBehaviors(specs.map(spec => ({spec, document, variables: 'join' as const}))));
        } catch (error) {
            store.report(error);
        }
    };
    const pick = async (choice: TemplateChoice) => {
        const document = structuredClone(choice.document!),
            missing = missingInputs(choice.template, document);
        if (missing.length) setDraft({choice, document, missing});
        else attachNew(await withArrangedCards(readGraphDocument(document)));
    };
    if (!options.length || !host) return null;
    return (
        <MapPanelSection title={t('mapInspector.multi.attachTitle')} icon={<Link2 />} data-multi-attach={category}>
            <div className="grid min-w-0 gap-2">
                <SelectField
                    label={t('mapInspector.multi.timing')}
                    value={timing}
                    items={options.map(row => ({value: row.capabilityId, label: row.label}))}
                    onValueChange={next => {
                        setTiming(next);
                        setDraft(null);
                    }}
                />
                <div className="flex min-w-0 flex-wrap items-center gap-1" data-multi-attach-templates="">
                    {templates.map(choice => (
                        <span key={choice.template.id} className="inline-flex items-center">
                            <Button
                                type="button"
                                size="sm"
                                variant={draft?.choice.template.id === choice.template.id ? 'secondary' : 'ghost'}
                                data-multi-attach-template={choice.template.id}
                                onClick={() => pick(choice)}
                            >
                                {choice.name}
                            </Button>
                            <FieldHelp text={choice.description} />
                        </span>
                    ))}
                    {existing.map(row => (
                        <Button
                            key={row.id}
                            type="button"
                            size="sm"
                            variant="ghost"
                            data-multi-attach-existing={row.id}
                            onClick={() => {
                                try {
                                    done(store.mountBehaviorOn(specs, row.id));
                                } catch (error) {
                                    store.report(error);
                                }
                            }}
                        >
                            {row.name}
                        </Button>
                    ))}
                    {!templates.length && !existing.length ? <span className="text-ui-sm text-fg-3">{t('mapInspector.triggerPage.templatesNone')}</span> : null}
                </div>
                {draft ? (
                    <div className="grid min-w-0 gap-2" data-multi-attach-form={draft.choice.template.id}>
                        <Suspense fallback={null}>
                            <TemplateInputs store={store} document={draft.document} ids={draft.missing} onChange={document => setDraft({...draft, document})} />
                        </Suspense>
                        <Button
                            type="button"
                            size="sm"
                            className="justify-self-start"
                            disabled={missingInputs(draft.choice.template, draft.document).length > 0}
                            data-multi-attach-apply=""
                            onClick={async () => attachNew(await withArrangedCards(readGraphDocument(draft.document)))}
                        >
                            {t('mapInspector.multi.attachAll', {count: specs.length})}
                        </Button>
                    </div>
                ) : null}
            </div>
        </MapPanelSection>
    );
}
