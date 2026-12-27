/** Publication inputs and public addresses. These are names, never build-time data imports. */
const copies = (source: string, target: string, names: readonly string[]) =>
    names.map(name => ({source: source + name + '.json', path: target + name + '.json'}));
/** The release set's runtime manifest travels with the capability projection (core): the projection, every behavior document's
 *  registry and the export checks read both. */
export const runtimeManifestPath = 'data/authoring/runtime-manifest.json';
export const thumbnailAliasesPath = 'data/catalogs/thumbnail-aliases.json';
export const enemyRigsPath = 'data/catalogs/enemy-rigs.json';
export const dataResourceCopies = [
    ...copies('catalog/native/', 'data/native/', [
        'native-schema',
        'room-door-facts',
        'scan-facts',
        'dimension-root-prefabs',
        'plug-heights',
        'plug-vanilla-use',
        'portal-room-facts',
        'sign-font',
        'enemy-shader-properties',
        // Read by the server's geomorph package converter only.
        'marker-blocks',
        'vanilla-mesh-fingerprints'
    ]),
    ...copies('catalog/authoring/', 'data/authoring/', ['enemy-types', 'enemy-authoring-reference', 'zone-default-reference']),
    ...copies('catalog/level-guides/', 'data/level-guides/reference/', ['terminal-commands', 'zone-rules', 'combat-loadouts', 'guide-terms']),
    ...copies('Web/src/forge/enemy/', 'data/catalogs/', ['enemy-birth-reference', 'enemy-spawning-reference']),
    ...copies('Web/src/forge/map/', 'data/catalogs/', ['map-enemy-names', 'map-vanilla-world-object-data']),
    {source: 'Web/src/forge/enemy/enemy-fields.generated.json', path: 'data/catalogs/enemy-fields.json'},
    {source: 'Web/src/forge/equipment/weapon-fields.generated.json', path: 'data/catalogs/weapon-fields.json'},
    {source: 'Web/src/forge/map/map-fields.generated.json', path: 'data/catalogs/map-fields.json'},
    {source: 'catalog/forge-release/runtime-manifest.json', path: runtimeManifestPath},
    {source: 'Web/src/forge/thumbnail-content-aliases.generated.json', path: thumbnailAliasesPath},
    {source: 'Web/src/forge/enemy/enemy-rigs.json', path: enemyRigsPath},
    {source: 'Web/src/features/level-guide/guide-module-previews.generated.json', path: 'data/catalogs/guide-module-previews.json'},
    {source: 'Web/src/features/level-guide/guide-enemies.generated.json', path: 'data/level-guides/reference/enemies.json'},
    {source: 'Mods/ForgeEngine/Enemy/evidence/e2-spawn-space-20403457/spawn-space-evidence.json', path: 'data/evidence/spawn-space-evidence.json'},
    {source: 'Mods/ForgeEngine/Map/evidence/fog-repeller-range-20403457.json', path: 'data/evidence/fog-repeller-range-20403457.json'}
] as const;

export const coreDataResources = ['data/authoring/site-capabilities.json', runtimeManifestPath, 'data/catalogs/map-enemy-names.json'] as const;
export const logicHomeDataResources = [...coreDataResources, 'data/authoring/templates.json'] as const;
export const logicEditorDataResources = [...logicHomeDataResources, 'data/authoring/behavior-cards.json', 'data/catalogs/audio-stop-events.json'] as const;
export const enemyHomeDataResources = [
    ...coreDataResources,
    // Version names come from the official enemy name table, which reads the enemy roster (officialEnemyName).
    'data/authoring/enemy-types.json',
    'data/authoring/enemy-authoring-reference.json',
    'data/catalogs/enemy-fields.json',
    'data/catalogs/vanilla-values-native.json',
    'data/catalogs/enemy-spawning-reference.json'
] as const;
export const enemyEditorDataResources = [
    ...new Set([
        ...enemyHomeDataResources,
        ...logicEditorDataResources,
        'data/catalogs/enemy-birth-reference.json',
        'data/evidence/spawn-space-evidence.json',
        'data/native/enemy-shader-properties.json',
        enemyRigsPath
    ])
] as const;
export const workshopHomeDataResources = [...coreDataResources, 'data/catalogs/weapon-fields.json', 'data/catalogs/vanilla-values-native.json'] as const;
export const workshopEditorDataResources = [...new Set([...workshopHomeDataResources, ...logicEditorDataResources])] as const;
// The room list names each template through its door profile, so the home needs the door facts too.
export const roomHomeDataResources = [
    ...coreDataResources,
    'data/catalogs/map-fields.json',
    'data/native/room-door-facts.json',
    'data/catalogs/room-components.json'
] as const;
export const roomEditorDataResources = [...roomHomeDataResources, 'data/catalogs/plug-geometry-preview.json'] as const;
/** What opening a Rundown or a level reads before its first screen: the open-time checks of the stored work, the canvas, outline
 *  and status bar, and the panels the editor renders without a loading boundary. Published as one bundle (one request). */
export const mapEditorFirstScreenDataResources = [
    ...logicHomeDataResources,
    'data/catalogs/audio-stop-events.json',
    'data/authoring/mechanisms.json',
    'data/authoring/enemy-authoring-reference.json',
    'data/authoring/enemy-types.json',
    'data/catalogs/enemy-birth-reference.json',
    'data/catalogs/enemy-fields.json',
    'data/catalogs/enemy-spawning-reference.json',
    'data/catalogs/map-fields.json',
    'data/catalogs/map-vanilla-world-object-data.json',
    'data/catalogs/room-components-objectives.json',
    'data/catalogs/room-components.json',
    'data/catalogs/vanilla-values-native.json',
    'data/catalogs/weapon-fields.json',
    'data/maps/game/ComplexResourceSet.json',
    'data/native/plug-heights.json',
    'data/native/plug-vanilla-use.json',
    'data/native/native-schema.json',
    'data/native/room-door-facts.json',
    'data/native/scan-facts.json'
] as const;
/** Read only by the editor's own code (behavior editing, new zones, the room pickers); fetched together with that code
 *  (MapState.prepareEditor), so nothing on the first screen waits for them. */
export const mapEditorPanelDataResources = [
    'data/authoring/behavior-cards.json',
    'data/authoring/zone-default-reference.json',
    'data/native/dimension-root-prefabs.json'
] as const;
/** Every input of checking or exporting a Rundown (workers, analysis, exports); the spawn-space evidence is read only there. */
export const mapEditorDataResources = [
    ...mapEditorFirstScreenDataResources,
    ...mapEditorPanelDataResources,
    'data/evidence/spawn-space-evidence.json'
] as const;
// The sign font and the portal room facts load with the inspector panels that read them (loadSignFont, loadPortalRoomFacts).
// Offline tools and export workers still explicitly request their complete cross-editor input set.
export const editorDataResources = [
    ...dataResourceCopies
        .map(row => row.path)
        .filter(
            path =>
                !path.startsWith('data/level-guides/') &&
                path !== 'data/native/marker-blocks.json' &&
                path !== 'data/native/vanilla-mesh-fingerprints.json' &&
                path !== 'data/catalogs/guide-module-previews.json'
        ),
    'data/authoring/site-capabilities.json',
    'data/authoring/behavior-cards.json',
    'data/authoring/templates.json',
    'data/catalogs/vanilla-values-native.json',
    'data/catalogs/audio-stop-events.json',
    'data/catalogs/room-components.json',
    'data/catalogs/model-parts.json',
    'data/catalogs/plug-geometry-preview.json',
    'data/catalogs/room-components-objectives.json',
    'data/maps/game/ComplexResourceSet.json'
] as const;
/** A level's guide text and step views read only these two references; the guide map page reads the rest. */
const guideTextDataResources = ['data/level-guides/reference/terminal-commands.json', 'data/level-guides/reference/zone-rules.json'] as const;
export const guideDataResources = [
    ...coreDataResources,
    ...guideTextDataResources,
    'data/native/room-door-facts.json',
    'data/native/plug-heights.json',
    'data/native/plug-vanilla-use.json',
    'data/native/scan-facts.json',
    'data/authoring/enemy-types.json',
    'data/catalogs/enemy-birth-reference.json',
    'data/catalogs/map-vanilla-world-object-data.json',
    'data/level-guides/reference/guide-terms.json'
] as const;
/** Read only by the guide map's 3D view, which fetches them with its code (the connector geometry loads itself). */
export const guide3DDataResources = [
    'data/maps/game/ComplexResourceSet.json',
    'data/authoring/zone-default-reference.json',
    'data/catalogs/map-fields.json'
] as const;
/** A page's whole input list published as one file, so a first visit pays one request instead of one per member (and no
 *  collection index for members that live in one). The loader uses a bundle when a preload names every one of its members;
 *  a page that needs only some of them still reads those files one by one, so no page downloads data it does not use. */
export const dataResourceBundles: Readonly<Record<string, readonly string[]>> = {
    'data/bundles/guide.json': guideDataResources,
    'data/bundles/map.json': mapEditorFirstScreenDataResources
};
/** The game text table with only the interface languages' columns, which the editors read in place of data/maps/game/Text.json;
 *  exports still read the whole table (Tools/Forge/build-editor-catalogs.ts buildEditorGameText). */
export const editorGameTextPath = 'data/catalogs/game-text-editor.json';
/** Where an editor reads a vanilla table of data/maps/game/catalog.json. */
export const editorGameFilePath = (type: string, file: string) => (type === 'Text' ? editorGameTextPath : 'data/maps/game/' + file);
export const audioBrowseShardCount = 16;
const audioBrowseDataPaths = [
    'audio-list',
    'audio-search',
    ...Array.from({length: audioBrowseShardCount}, (_, index) => 'audio-details-' + String(index).padStart(2, '0'))
].map(name => 'data/audio/browse/' + name + '.json');
/** The installed-game reference projection weapon exports read for added native parts (Tools/Forge/build-original-resources.ts). */
export const originalResourcesPath = 'data/catalogs/original-resources.json';
export const publishedDataResources = [
    ...new Set([
        ...editorDataResources,
        ...guideDataResources,
        ...Object.keys(dataResourceBundles),
        ...dataResourceCopies.map(row => row.path),
        ...audioBrowseDataPaths,
        'data/catalogs/audio-field-index.json',
        editorGameTextPath,
        'data/catalogs/models.json',
        'data/catalogs/audio.json',
        'data/catalogs/enemy-visual-catalog.json',
        'data/catalogs/enemy-editor-profiles.json',
        'data/catalogs/native-bark-materials.json',
        'data/catalogs/native-mls-materials.json',
        'data/catalogs/low-models.json',
        'data/workshop/catalog.json',
        'data/workshop/export.json',
        'data/catalogs/resources.json',
        'data/maps/connection-assemblies.json',
        'data/maps/room-assets.json',
        'data/maps/rooms.json',
        'data/maps/room-facts.json',
        'data/maps/zone-terrain.json',
        originalResourcesPath,
        ...['enemies', 'weapons', 'items'].map(domain => 'data/catalogs/vanilla-values-' + domain + '.json')
    ])
].sort();

// Each collection has its own verified identity index, fetched only when one of its members is read, so a page
// pays only for the shard it uses: room layouts, plans, room details and pieces and level guides are separate shards.
// The core list pins everything else, including the few dozen native game tables, audio browser files and model
// catalog chunks, which pages read by name or through a core document, so no index round trip precedes them.
export const publishedDataCollections = [
    'data/catalogs/room-component-draws',
    'data/catalogs/room-component-pieces',
    'data/level-guides',
    'data/maps/layouts',
    'data/maps/plans',
    'data/maps/rooms'
] as const;
/** Published directories of loose files the core list pins one by one. */
export const publishedDataDirectories = ['data/maps/game'] as const;

/** A `/map` address that opens the editor rather than the work library. */
export const isMapEditorAddress = (search: string) => ['rundown', 'share', 'sourceExpedition'].some(key => new URLSearchParams(search).get(key));
/** Lists start with core only; their own loading boundaries prepare list-specific data. */
export function dataResourcesForPage(pathname: string, search = ''): readonly string[] {
    const params = new URLSearchParams(search);
    if (pathname === '/map') return isMapEditorAddress(search) ? mapEditorFirstScreenDataResources : coreDataResources;
    if (pathname === '/room-editor') return params.get('document') || params.get('share') ? roomEditorDataResources : roomHomeDataResources;
    if (pathname === '/enemy-editor') return params.get('project') || params.get('share') ? enemyEditorDataResources : coreDataResources;
    if (pathname === '/workshop') return params.get('project') || params.get('share') ? workshopEditorDataResources : coreDataResources;
    if (pathname === '/logic') return params.get('document') || params.get('share') ? logicEditorDataResources : logicHomeDataResources;
    if (['/community', '/docs', '/tools', '/settings'].includes(pathname)) return coreDataResources;
    // The guide home lists levels with their module pictures; the level data is read when a level opens.
    if (pathname === '/level-guides' && !['level', 'module', 'reference'].some(key => params.get(key)))
        return [...coreDataResources, 'data/catalogs/guide-module-previews.json'];
    if (pathname === '/level-guides') return [...coreDataResources, ...guideTextDataResources];
    if (pathname === '/level-guide-map') return guideDataResources;
    if (pathname === '/lounge') return [...coreDataResources, 'data/authoring/enemy-types.json'];
    return [];
}
