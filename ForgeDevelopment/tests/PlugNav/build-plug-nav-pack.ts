/** Builds the start-exit enemy navigation test Rundown through the website's own room builder and exporter:
 *
 *    pnpm ts Mods/ForgeDevelopment/tests/PlugNav/build-plug-nav-pack.ts [-o <dir>]
 *
 * Three levels, each a start room whose exit stays inside its zone, then a weak door, all plain corridors:
 *   A1  original elevator shaft -no door- E1 -weak- E2   (the shaft's built-in doorway)
 *   A2  room-workshop start room -no door, Automatic- S1 -weak- S2
 *   A3  room-workshop start room -no door, another complex's connector pinned- T1 -weak- T2
 * Each package is admitted offline by the code the game runs; points.json gives a floor point (world) per room for scripts/start-exit-nav.test.
 * Output goes to artifacts (default artifacts/work/plug-nav), never to Git. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {preloadAuthoringData} from '../../../../Tools/Forge/build-v1.ts';

await preloadAuthoringData();
await import('../../../../Tools/builtin-content-ids.ts');
const {prepareV1Context} = await import('../../../../Tools/Forge/v1-context.ts');
const {v1ExportResources} = await import('../../../../Tools/Forge/v1-imported-model.ts');
const {v1BlankRoom} = await import('../../../../Tools/Forge/v1-room-works.ts');
const {buildA3RoomWorks} = await import('../../../../Tools/Forge/v1-levels/A3-room-works.ts');
const {admit, describeRejections} = await import('../../../../Tools/Forge/package-admission.ts');
const {createRundown, toPersistedRundown, validateRundown} = await import('../../../../Web/src/forge/map/map-rundown.ts');
const {applyExpeditionImport} = await import('../../../../Web/src/forge/map/map-expedition-import.ts');
const {resolveMapRoomDefinitions} = await import('../../../../Web/src/forge/map/map-room-library.ts');
const {decodeRoomArchive, writeRoomArchiveValue} = await import('../../../../Web/src/forge/room/room-library-model.ts');
const {exportMapPackage} = await import('../../../../Web/src/features/map/map-package.ts');
const {connectionStyles} = await import('../../../../Web/src/forge/map/map-connection-style.ts');
const {setConnectionKind} = await import('../../../../Web/src/forge/map/map-door-kind.ts');
const {defaultGroundPoint} = await import('../../../../Web/src/forge/map/map-placement-ground.ts');
const {roomRoot, turnPoint} = await import('../../../../Web/src/forge/map/map-room-layout.ts');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const outFlag = process.argv.indexOf('-o');
const output = path.resolve(outFlag < 0 ? path.join(root, 'artifacts/work/plug-nav') : process.argv[outFlag + 1]!);
const {context, sources, data, workshop, nativeCatalog, templates} = await prepareV1Context();
const profileOf = context.builder.profiles;
type Project = Awaited<ReturnType<typeof context.builder.build>>;
const roomNamed = (project: Project, name: string) => project.rooms.find(row => row.name === name)!;

const start = buildA3RoomWorks().start;
const corridor = v1BlankRoom({height: 6, segments: [{width: 16, length: 32, side: 'south'}], exits: ['north']});

// A1: the V1 builder gives an elevator its own zone; the map workshop's door-kind change then makes its exit door-less (the zone merges back).
const a1 = await context.builder.build('A1', [
    {name: 'E1', recipe: corridor, kind: 'security'},
    {name: 'E2', recipe: corridor, kind: 'weak'}
]);
setConnectionKind(a1, roomNamed(a1, 'E1').id, 'none', profileOf, {defaults: data});
delete roomNamed(a1, 'E1').connection!.plugPrefab;
const a2 = await context.builder.build('A2', [
    {name: 'Start', recipe: start, start: true},
    {name: 'S1', recipe: corridor, parent: 0, kind: 'none'},
    {name: 'S2', recipe: corridor, parent: 1, kind: 'weak'}
]);
delete roomNamed(a2, 'S1').connection!.plugPrefab;
const a3 = await context.builder.build('A3', [
    {name: 'Start', recipe: start, start: true},
    {name: 'T1', recipe: corridor, parent: 0, kind: 'none'},
    {name: 'T2', recipe: corridor, parent: 1, kind: 'weak'}
]);
const t1 = roomNamed(a3, 'T1'),
    foreign = connectionStyles(a3 as never, t1.id, profileOf as never)!
        .groups.flatMap(group => group.options)
        .find(row => !row.blocked && !row.native && row.complex !== 'mining' && !row.hints.length);
if (!foreign) throw Error('A3: no other-complex connector for the start exit');
t1.connection!.plugPrefab = foreign.prefab;

const levels = {A1: a1, A2: a2, A3: a3};
const points = Object.fromEntries(
    Object.entries(levels).map(([key, project]) => [
        key,
        Object.fromEntries(
            project.rooms.map(room => {
                const [rx, ry, rz] = roomRoot(room.tile!),
                    [x, y, z] = turnPoint(defaultGroundPoint(room as never), room.tile!.rotation);
                return [room.name, [rx + x, ry + y, rz + z].map(value => Number(value.toFixed(2)))];
            })
        )
    ])
);
for (const [key, project] of Object.entries(levels))
    console.log(
        key,
        project.rooms
            .map(room => room.name + ':' + (room.connection ? room.connection.kind + ' ' + (room.connection.plugPrefab ?? 'auto') : 'start'))
            .join(' | ')
    );
console.log('points ' + JSON.stringify(points));

const whole = createRundown();
for (const [position, project] of Object.values(levels).entries()) {
    project.name = 'PlugNav ' + Object.keys(levels)[position];
    const single = createRundown(project),
        id = 'expedition:plugnav' + (position + 1);
    single.expeditions[0]!.id = id;
    applyExpeditionImport(single, whole, {expeditionId: id, tier: 'A', position: position + 1});
}
const archive = decodeRoomArchive(writeRoomArchiveValue(whole.roomLibrary!), true);
const rundown = (await resolveMapRoomDefinitions(validateRundown(JSON.parse(JSON.stringify(toPersistedRundown(whole)))), sources, {archive})).value;
rundown.name = 'PlugNav Rundown';
const identity = {
    team: 'PlugNav',
    name: 'Rundown',
    entry: 'rundown',
    version: '1.0.0',
    displayName: 'PlugNav',
    description: 'Start exit enemy navigation test'
};
rundown.packageSettings = {menuSlot: 8, identity};
const icon = fs.readFileSync(path.join(root, 'Mods/ForgeEngine/icon.png'));
const result = await exportMapPackage(rundown, data, workshop, {
    ...identity,
    icon,
    templates,
    nativeCatalog,
    language: 'zh',
    resources: await v1ExportResources()
} as never);
fs.rmSync(output, {recursive: true, force: true});
fs.mkdirSync(output, {recursive: true});
const target = path.join(output, 'PlugNav-Rundown-1.0.0.zip');
fs.writeFileSync(target, result.archive as Uint8Array);
fs.writeFileSync(path.join(output, 'points.json'), JSON.stringify(points, null, 2));
const row = admit(target);
console.log((row.accepted ? 'admitted ' : 'REFUSED  ') + target + (row.accepted ? '' : '\n' + describeRejections(row)));
if (!row.accepted) process.exit(1);
