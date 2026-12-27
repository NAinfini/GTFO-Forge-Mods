import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {MapProject, MapScanCoverage} from '../map-types.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {nativeNumber} from '../map-native-values.ts';
import {resolveObjectiveContext} from '../map-native-objective-context.ts';
import {applyScanMode, clearDoorScan, editDoorAlarm, doorEntrance, setDoorScanSource} from '../map-native-door.ts';
import {chooseScanSource, clearScanSource, type ScanSourceChoice} from '../map-scan-source.ts';
import {editSceneScan, setSceneScanSource} from '../map-native-scene-scan.ts';
import {ownScan, scanViewId, setScanCoverage, type ObjectiveScanField, type ScanCoverageHost} from '../map-scan-coverage.ts';
import {assignScanWaves} from '../map-wave-picker.ts';
import {doorZone} from './map-object-commands.ts';
import {focusObjective, gameData, levelOf, levelParam, nativeEdit, type MapCommand, type MapCommandDraft} from './map-command-context.ts';
import {sceneScanSelection} from '../map-selection.ts';

/** 扫描的三种宿主（门、场景扫描点、目标扫描）共用的来源、每个扫描的覆盖、波次：门的属性页、场景扫描面板和目标扫描面板调的同一组函数
 *  （`map-native-door.ts`、`map-native-scene-scan.ts`、`map-scan-source.ts`、`map-scan-coverage.ts`、`map-wave-picker.ts`）。 */

const objectiveScanFields = ['ChainedPuzzleToActive', 'ChainedPuzzleMidObjective', 'ChainedPuzzleAtExit'] as const satisfies readonly ObjectiveScanField[];
const hostParam = z
    .union([
        z.strictObject({door: z.string().describe('Door id (a zone door or bulkhead:<zone id>)')}),
        z.strictObject({scene: z.string().describe('Scene scan id (scan.add returns it; read scans)')}),
        z.strictObject({
            layer: z.number().int().min(0).max(2).describe('Objective layer: 0 main, 1 secondary, 2 overload'),
            chain: z.string().describe('Chained objective entry id; omitted = the layer objective').optional(),
            field: z.enum(objectiveScanFields).describe('Which objective scan: to activate, mid objective, or at the exit')
        })
    ])
    .describe('Whose scan: {door}, {scene} or {layer, chain?, field}');
type HostArg = z.infer<typeof hostParam>;

function focusScan(draft: MapCommandDraft, {level, host}: {level?: string; host: HostArg}) {
    if ('door' in host) draft.focus?.(level, {type: 'door', id: host.door});
    else if ('scene' in host) draft.focus?.(level, project => sceneScanSelection(project, host.scene));
    else focusObjective(draft, level, host.layer as 0 | 1 | 2, host.chain);
}

function scanHost(project: MapProject, game: NativeEditingDocument, data: NativeGameData, host: HostArg): ScanCoverageHost {
    if ('door' in host) {
        const {layoutId, zoneIndex} = doorEntrance(game, doorZone(project, host.door).id);
        return {kind: 'door', layoutId, zoneIndex};
    }
    if ('scene' in host) return {kind: 'scene', placementId: host.scene};
    const objectiveId = nativeNumber(resolveObjectiveContext(game, data, {layer: host.layer as 0 | 1 | 2, chainId: host.chain}).reference?.DataBlockId);
    if (objectiveId === undefined) throw new CommandFailure('NOT_FOUND', 'That layer has no objective', 'host');
    return {kind: 'objective', objectiveId, field: host.field};
}

const scanSetSource: MapCommand = {
    id: 'scan.setSource',
    workshop: 'map',
    summary:
        'Choose the scan of a door, a scene scan or an objective, as their scan pickers do: source vanilla takes a vanilla scan preset (catalog/scans), custom starts a blank scan of this host only (add its steps with native_listAdd on ChainedPuzzle.ChainedPuzzle), none removes the scan (doors and objectives; a scene scan is deleted with scan_remove). mode then makes the scan a plain scan, an alarm (enemies stop when it is done) or an error alarm (enemies keep coming until a terminal turns it off).',
    params: z.strictObject({
        level: levelParam,
        host: hostParam,
        source: z.enum(['vanilla', 'custom', 'none']).optional(),
        preset: z.number().int().min(1).describe('Vanilla ChainedPuzzle id, with source vanilla').optional(),
        mode: z.enum(['scan', 'alarm', 'error']).optional()
    }),
    example: {host: {door: '<door id>'}, source: 'vanilla', preset: 4},
    prepare: gameData,
    run: (
        draft,
        args: {level?: string; host: HostArg; source?: 'vanilla' | 'custom' | 'none'; preset?: number; mode?: 'scan' | 'alarm' | 'error'},
        _env,
        data
    ) => {
        const project = levelOf(draft, args.level),
            native = data as NativeGameData;
        if (args.source === undefined && args.mode === undefined) throw new CommandFailure('BAD_ARGS', 'Give source, mode or both', 'source');
        if ((args.source === 'vanilla') !== (args.preset !== undefined))
            throw new CommandFailure('BAD_ARGS', 'preset goes with source vanilla, and source vanilla needs it', 'preset');
        if (args.source === 'none' && 'scene' in args.host)
            throw new CommandFailure('BAD_ARGS', 'A scene scan always has a scan; delete it with scan_remove', 'source');
        const choice: ScanSourceChoice | undefined =
            args.source === 'vanilla' ? {mode: 'vanilla', preset: args.preset!} : args.source === 'custom' ? {mode: 'custom'} : undefined;
        focusScan(draft, args);
        return nativeEdit(project, native, 'source', game => {
            const host = scanHost(project, game, native, args.host);
            if (host.kind === 'door') {
                if (args.source === 'none') clearDoorScan(game, native, host.layoutId, host.zoneIndex, project);
                else if (choice) setDoorScanSource(game, native, host.layoutId, host.zoneIndex, project, choice);
                if (args.mode) editDoorAlarm(game, native, host.layoutId, host.zoneIndex, 'scan', row => applyScanMode(row, native, args.mode!));
            } else if (host.kind === 'scene') {
                if (choice) setSceneScanSource(project, game, native, host.placementId, choice);
                if (args.mode) editSceneScan(game, native, host.placementId, row => applyScanMode(row, native, args.mode!));
            } else {
                const {objectiveId, field} = host;
                if (args.source)
                    editNativeBlock(game, native, 'WardenObjective', objectiveId, row => {
                        const assign = (id: number) => {
                            row[field] = id;
                        };
                        if (choice) chooseScanSource(project, game, native, nativeNumber(row[field]), choice, assign, 'Custom objective scan');
                        else clearScanSource(project, game, native, nativeNumber(row[field]), assign);
                    });
                if (args.mode) {
                    const puzzle = ownScan(project, game, native, host);
                    editNativeBlock(game, native, 'ChainedPuzzle', scanViewId(game, puzzle)!, row => applyScanMode(row, native, args.mode!));
                }
            }
            return {host: args.host};
        });
    }
};

const point = z.strictObject({roomId: z.string().describe('Room id'), position: z.array(z.number()).length(3).describe('[x,y,z] in the room, metres')});
const coverageRow = z.strictObject({
    component: z.number().int().min(0).describe('Which scan of the chain, counting each point of a group'),
    coverage: z.enum(['radius', 'room', 'zone', 'preset']).describe('What the scan circle covers'),
    radius: z.number().describe('Circle radius in metres, with coverage radius').optional(),
    route: z
        .strictObject({points: z.array(point), speed: z.number()})
        .describe('A moving scan: its route and speed')
        .optional(),
    teamSpeeds: z.array(z.number()).length(4).describe('Scan speed with 1, 2, 3 and 4 players inside').optional(),
    movement: z.enum(['None', 'Directional', 'Circular']).optional(),
    players: z
        .union([
            z.strictObject({rule: z.enum(['any', 'team'])}),
            z.strictObject({rule: z.literal('range'), min: z.number().int().min(1).max(4), max: z.number().int().min(1).max(4)})
        ])
        .describe('Who must stand inside')
        .optional(),
    colors: z.array(z.strictObject({mode: z.number().int(), color: z.array(z.number()).length(4)})).optional(),
    shape: z
        .strictObject({
            kind: z.enum(['circle', 'hexagon', 'square', 'rectangle', 'ellipse', 'heart']),
            width: z.number(),
            depth: z.number(),
            yaw: z.number().describe('Radians')
        })
        .optional(),
    position: point.describe('Where the scan stands').optional(),
    points: z.number().int().min(1).describe('On the first scan of a group: how many points the group has').optional(),
    requiredItems: z.array(z.string().describe('Fixed big-pickup id')).describe('Big pickups that must be inside the circle').optional(),
    reduceSpeed: z.number().describe('Share lost per second while nobody scans (0 off)').optional(),
    text: z.string().describe('Text on the scan circle').optional()
});
const scanSetCoverage: MapCommand = {
    id: 'scan.setCoverage',
    workshop: 'map',
    summary:
        "Set what each scan of a door, scene scan or objective covers, as the per-scan fields do: the rows replace all rows of that scan (an empty list clears them). The scan is first copied into this level's own scan if it was a shared preset. Read the rows back at level/scanCoverage.",
    params: z.strictObject({level: levelParam, host: hostParam, rows: z.array(coverageRow).describe('One row per changed scan')}),
    example: {host: {door: '<door id>'}, rows: [{component: 0, coverage: 'room'}]},
    prepare: gameData,
    run: (draft, args: {level?: string; host: HostArg; rows: MapScanCoverage[]}, _env, data) => {
        const project = levelOf(draft, args.level),
            native = data as NativeGameData;
        focusScan(draft, args);
        return nativeEdit(project, native, 'rows', game => {
            const puzzle = ownScan(project, game, native, scanHost(project, game, native, args.host));
            setScanCoverage(project, game, native, puzzle, args.rows);
            return {puzzle};
        });
    }
};

const scanSetWaves: MapCommand = {
    id: 'scan.setWaves',
    workshop: 'map',
    summary:
        "Choose the waves of a door, scene scan or objective scan, as the scan wave lists do: scan null sets the waves of the whole scan, a number those of that one scan of the chain. Wave ids come from level/waves (wave_add makes new ones); an empty list removes them. The scan is first copied into this level's own scan if it was a shared preset.",
    params: z.strictObject({
        level: levelParam,
        host: hostParam,
        scan: z.number().int().min(0).nullable().describe('Index of one scan of the chain, or null for the whole scan'),
        waves: z.array(z.string().describe('Wave id')).describe('The waves, in order')
    }),
    example: {host: {door: '<door id>'}, scan: null, waves: ['<wave id>']},
    prepare: gameData,
    run: (draft, args: {level?: string; host: HostArg; scan: number | null; waves: string[]}, _env, data) => {
        const project = levelOf(draft, args.level),
            native = data as NativeGameData;
        focusScan(draft, args);
        return nativeEdit(project, native, 'waves', game => {
            assignScanWaves(project, game, native, scanHost(project, game, native, args.host), args.scan, args.waves);
            return {host: args.host};
        });
    }
};

export const scanCommands: readonly MapCommand[] = [scanSetSource, scanSetCoverage, scanSetWaves];
