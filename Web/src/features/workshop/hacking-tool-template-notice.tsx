import type {hackingToolBase} from '../../forge/equipment/consumable-data.ts';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {equipmentText} from './equipment-copy.ts';

export function HackingToolTemplateNotice({base}: {base: ReturnType<typeof hackingToolBase>}) {
    return base ? null : <InlineNotice tone="warn" title={equipmentText('hackingTemplateMissing')} />;
}
