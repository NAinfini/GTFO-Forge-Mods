const environmentLabels: Record<string, string> = {
    lab: 'envLab',
    gardens: 'envGardens',
    'dig-site': 'envDigSite',
    refinery: 'envRefinery',
    storage: 'envStorage',
    'data-center': 'envDataCenter',
    floodways: 'envFloodways',
    maintenance: 'envMaintenance',
    reactor: 'envReactor',
    portal: 'envPortal',
    mining: 'envMining',
    service: 'envService',
    tech: 'envTech',
    dimensions: 'envDimensions'
};
/** 原版 environment 标签已有 mapNativeLibrary 文案；未知标签返回 null，由调用方按真实值原样显示。 */
export function roomEnvironmentKey(environment: string): string | null {
    // 原版的大区（Complex）写成首字母大写的 Mining / Tech / Service，和环境标签同名：同一份文案。
    const name = environmentLabels[environment] ?? environmentLabels[environment.toLowerCase()];
    return name ? 'mapNativeLibrary.' + name : null;
}
