import {useRef} from 'react';
import type {EnemyDraft} from '../../forge/enemy/enemy-editor-model.ts';
import {behaviorHostMisfit, behaviorHostMisfitParams, behaviorHostMisfitText, type GraphDocument} from '../../forge/graph-document.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {PanelBody, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {LibraryBehaviorPanel} from '../glance/library-behavior-panel.tsx';
import type {TriggerHost} from '../workshop/hosted-triggers.tsx';
import {EnemyAttackEffects} from './enemy-attack-effects.tsx';
import type {EnemyEdit} from './enemy-editing.ts';

/** 敌人的「触发」面板。社区里的行为经挑选弹窗复制进这只敌人，之后和原作无关。挂上、换下与取下都走敌人命令。 */
export function EnemyBehaviorMounts({work, host, signal}: {work: EnemyEdit; host: TriggerHost<EnemyDraft>; signal: AbortSignal}) {
    const context = work.context,
        latest = useRef(context);
    latest.current = context;
    const draft = context.document,
        lock = host.request(draft);
    const active = () => !signal.aborted && latest.current.document === draft;
    const attach = async (document: GraphDocument, id?: string) => {
        const referenceId = id ?? draft.behaviors?.references.find(row => row.behavior === document.id)?.id ?? crypto.randomUUID();
        const misfit = behaviorHostMisfit(document, {kind: 'enemy'});
        if (misfit && misfit.code !== 'no-action') throw Error(behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, draft.name)));
        if (active()) work.command('enemy.attachBehaviorDocument', {document, mount: referenceId});
        return referenceId;
    };
    const remove = (id: string) => {
        work.command('enemy.removeBehaviors', {mounts: [id]});
    };
    return (
        <PanelBody data-hosted-triggers="" {...editorField('behaviors')}>
            {lock ? (
                <>
                    <EnemyAttackEffects
                        library={draft.behaviors}
                        target={{host: {kind: 'enemy'}, name: draft.name, lock}}
                        disabled={false}
                        attach={attach}
                        remove={remove}
                        open={context.openBehavior}
                        replace={document => {
                            work.command('enemy.replaceBehaviorDocument', {document});
                        }}
                    />
                    <LibraryBehaviorPanel
                        host={{request: lock, mount: {kind: 'enemy'}, name: draft.name}}
                        library={draft.behaviors}
                        identity={draft}
                        signal={signal}
                        attach={attach}
                        remove={remove}
                        open={context.openBehavior}
                    />
                </>
            ) : (
                <PanelWarning>{host.missing}</PanelWarning>
            )}
        </PanelBody>
    );
}
