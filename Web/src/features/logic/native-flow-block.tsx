import {Lock} from 'lucide-react';
import {nativeEquipmentFlowName, type nativeEquipmentFlows} from '../../forge/equipment/native-equipment-flow.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** The game's own flow of an equipment work: one block that cannot be taken apart. The trigger list and the
 *  behavior canvas both show it, from the same reference the work stores. */
export function NativeFlowBlock({flow, className = ''}: {flow: keyof typeof nativeEquipmentFlows; className?: string}) {
    return (
        <div
            className={
                'box-border flex w-full min-w-0 items-center gap-2 rounded-control border border-dashed border-line-strong bg-panel/60 px-2.5 py-2 text-ui-sm ' +
                className
            }
            data-native-flow={flow}
        >
            <Lock className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
            <span className="grid min-w-0">
                <strong className="truncate font-semibold text-fg-1">{nativeEquipmentFlowName(flow)}</strong>
                <span className="truncate text-fg-3">{t('equipmentAuthoring.flow.kept')}</span>
            </span>
        </div>
    );
}
