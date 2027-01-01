// 档案里还留着的试装包：装进游戏之前问一次要不要先删，「下载安装包」一页里也能一键删。只在本地工坊；试装包由桌面端按自己的安装记录认。
import {t} from '../../../shared/i18n/i18n.ts';
import {commandSaving} from '../../../shared/lib/command-saves.ts';
import {desktopHost} from '../../../shared/desktop-host.ts';
import {noteExportFile} from '../../../shared/editor/export-receipt.ts';
import {confirm} from '../../../shared/ui/alert-dialog.tsx';
import {InlineNotice} from '../../../shared/ui/inline-notice.tsx';
import {removeTrials, TrialPackageList, useTrialPackages} from '../../../shared/editor/trial-packages.tsx';
import {chosenProfile, useWorkshopState} from '../../../shared/editor/workshop-state.tsx';
import {errorMessage} from '../../../forge/json.ts';
import type {StoredPackIdentity} from '../../../forge/content-identity.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {rundownPackageInfo, trialPackageOf} from '../../../forge/map/rundown-package.ts';
import {trialConflicts, type InstalledTrialPackage} from '../../../forge/map/trial-package.ts';

const rowText = (row: InstalledTrialPackage) => (row.title ? t('mapPackageUi.trialRow', {title: row.title, package: row.package}) : row.package);
const listText = (rows: readonly InstalledTrialPackage[]) => rows.map(rowText).join('\n');

function conflictsWith(installed: readonly InstalledTrialPackage[], rundown: MapRundown, packageId: string) {
    const {menuMode, menuSlot} = rundownPackageInfo(rundown);
    return trialConflicts(installed, {package: packageId, own: trialPackageOf(rundown), menuMode, menuSlot});
}

/** 装进档案之前：和这次要装的只能留一个的试装包先列出来，确认后删掉再装，不删就不装。页面命令不弹窗、也不替人删，只在回执里写明。 */
export async function confirmTrialReplaced(profile: string, rundown: MapRundown, identity: Pick<StoredPackIdentity, 'team' | 'name'>): Promise<void> {
    const rows = conflictsWith(await desktopHost()!.trialPackages(profile), rundown, identity.team + '-' + identity.name);
    if (!rows.length) return;
    if (commandSaving()) return noteExportFile(t('mapPackageUi.trialLeft', {packages: listText(rows)}));
    const accepted = await confirm({
        title: t('mapPackageUi.trialReplaceTitle'),
        message: t('mapPackageUi.trialReplace', {packages: listText(rows)}),
        confirmLabel: t('mapPackageUi.trialReplaceConfirm'),
        onConfirm: () => removeTrials(profile, rows)
    });
    if (!accepted) throw Error(t('mapPackageUi.trialReplaceCancelled'));
}

/** 「下载安装包」一页：选中的档案里还有会和正式包抢位置的试装包时提醒，并能当场删掉。 */
export function TrialPackageNotice({rundown}: {rundown: MapRundown}) {
    const {state} = useWorkshopState();
    const profile = (state && chosenProfile(state)?.path) ?? undefined;
    const {data, error} = useTrialPackages(profile);
    const {author, name} = rundownPackageInfo(rundown);
    if (error) return <InlineNotice tone="danger" title={errorMessage(error)} />;
    const rows = data ? conflictsWith(data, rundown, author + '-' + name) : [];
    if (!profile || !rows.length) return null;
    return <InlineNotice tone="info" title={t('mapPackageUi.trialInstalled')} description={<TrialPackageList profile={profile} rows={rows} />} />;
}
