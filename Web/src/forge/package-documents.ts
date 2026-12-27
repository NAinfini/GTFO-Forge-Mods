import {getLanguage, t as translate} from '../shared/i18n/i18n.ts';

/** Installation facts come from the successful producer, never the destination button or ZIP name. */
export interface ExportPackageInstallation {
    kind: 'manual-deployment' | 'manager-package';
    document: 'README.md';
    /** The final generated document's installation section, captured in its export language. */
    instructions: string | null;
}
export interface PackageDocumentContext {
    /** 'map' ships levels and a Rundown slot; 'weapon' ships equipment only and says so. The default
     *  is the level-carrying package the site has always generated. */
    profile?: 'map' | 'weapon' | 'mtfo';
    packageName: string;
    /** The level set's displayed name; absent for a package that ships no level. */
    rundownName?: string;
    levels: number;
    weapons: {name: string; type: string; id: number}[];
    dependencies: string[];
    basePackages: string[];
    /** Names of the imported models the package ships; the README credits them. */
    importedModels?: string[];
    installationKind?: ExportPackageInstallation['kind'];
    language?: string;
}
// 随包的 README.md（作品介绍在前、安装说明在后）由 site/locales 的文案生成，导出语言决定正文。步骤是普通玩家能照做的：
// 独立配置、安装缺少的依赖、按实际包型复制目录或导入 ZIP、启动并找到作品、
// 失败时在哪里查；不出现内部术语或仓库路径。生成逻辑独立成纯函数，测试可以直接核对两种语言的成稿。
export function buildPackageDocuments({
    profile = 'map',
    packageName,
    rundownName = '',
    levels,
    weapons,
    dependencies,
    basePackages,
    importedModels = [],
    installationKind = 'manager-package',
    language = 'zh'
}: PackageDocumentContext): {readme: string; install: string} {
    const t = (key: string, params: Record<string, unknown> = {}) => translate(key, params, language);
    // 一个包里没有关卡时（纯装备包）就没有 Rundown 槽位、终端清单和进度键可写：只换这几句，
    // 依赖清单、基础包与故障排查两种包逐字相同。
    const weaponPackage = profile === 'weapon';
    const managerPackage = installationKind === 'manager-package';
    const title = weaponPackage ? weapons.map(row => row.name).join(t('editorShell.install.separator')) : rundownName;
    const dependencyLine = (dependency: string) =>
        t('mapPackageUi.packageDependencyLine', {
            dependency,
            url: 'https://thunderstore.io/c/gtfo/p/' + dependency.replace(/-\d+\.\d+\.\d+$/, '').replace('-', '/') + '/'
        });
    const dependencyLines = dependencies.map(dependencyLine).join('\n') || t('editorShell.install.dependenciesNone');
    if (profile === 'mtfo')
        return {
            readme: '# ' + title + '\n\n' + t('mapPackageUi.packageReadmeProjectBackup') + '\n',
            install:
                [
                    '## ' + t('mapPackageUi.installStepsHeading'),
                    t('mapExport.mtfoInstall', {name: title}),
                    '## ' + t('mapPackageUi.installDependenciesHeading'),
                    dependencyLines
                ].join('\n\n') + '\n'
        };
    const equipmentLines = ['main', 'special', 'tool', 'melee', 'consumable']
        .flatMap(type => {
            const rows = weapons.filter(weapon => weapon.type === type);
            return rows.length
                ? [
                      `### ${t(type === 'consumable' ? 'equipmentAuthoring.consumable' : 'workshop.equipment.' + type)} (${rows.length})`,
                      ...rows.map(weapon => t('mapPackageUi.packageReadmeWeaponLine', {name: weapon.name}))
                  ]
                : [];
        })
        .join('\n');
    const readme =
        [
            `# ${title}`,
            weaponPackage
                ? t('mapPackageUi.packageReadmeSummaryWeapon', {weapons: weapons.length})
                : t('mapPackageUi.packageReadmeSummary', {levels, weapons: weapons.length}),
            ...(weaponPackage ? [] : [t('mapPackageUi.packageReadmeProgression', {name: packageName})]),
            t('mapPackageUi.packageReadmeEquipmentHeading'),
            equipmentLines,
            weaponPackage ? t('mapPackageUi.packageReadmeFilesWeapon') : t('mapPackageUi.packageReadmeFiles'),
            weaponPackage ? t('mapPackageUi.packageReadmeProjectBackupWeapon') : t('mapPackageUi.packageReadmeProjectBackup'),
            ...(importedModels.length
                ? [
                      t('mapPackageUi.packageReadmeModelsHeading'),
                      t('mapPackageUi.packageReadmeModelsNote'),
                      importedModels.map(name => t('mapPackageUi.packageReadmeModelLine', {name})).join('\n')
                  ]
                : [])
        ].join('\n\n') + '\n';
    // 安装说明是 README.md 的后半部分（包根只放 Thunderstore 认的文件），所以标题从二级开始。
    const install = [
        `## ${t('mapPackageUi.installTitle')}`,
        t(managerPackage ? 'mapPackageUi.installIntro' : 'mapPackageUi.installIntroManual'),
        `## ${t('mapPackageUi.installStepsHeading')}`,
        t(
            managerPackage
                ? weaponPackage
                    ? 'mapPackageUi.installStepsWeapon'
                    : 'mapPackageUi.installSteps'
                : weaponPackage
                  ? 'mapPackageUi.installStepsWeaponManual'
                  : 'mapPackageUi.installStepsManual',
            {name: packageName}
        ),
        `## ${t('mapPackageUi.installDependenciesHeading')}`,
        dependencyLines,
        t('mapPackageUi.installDependenciesLinkNote')
    ];
    if (basePackages.length)
        install.push(`## ${t('mapPackageUi.installBasePackagesHeading')}`, t('mapPackageUi.installBasePackagesNote', {packages: basePackages.join(', ')}));
    install.push(
        `## ${t('mapPackageUi.installLocalPackagesHeading')}`,
        t('mapPackageUi.installLocalPackagesNote'),
        t('mapPackageUi.installLocalPackagesSteps'),
        `## ${t('mapPackageUi.installTroubleshootingHeading')}`,
        weaponPackage ? t('mapPackageUi.installTroubleshootingWeapon') : t('mapPackageUi.installTroubleshooting', {name: packageName})
    );
    return {readme, install: install.join('\n\n') + '\n'};
}
