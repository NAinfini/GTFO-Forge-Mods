import * as THREE from 'three';
import {generationSpecification, generationPreviewChoice, type GenerationPreview} from '../../forge/map/map-generation-display.ts';
import type {MapProject, MapRoom, NativeRoomTemplate} from '../../forge/map/map-types.ts';
/** Room-space summaries are intentionally short; the viewport details panel owns full readable copy. */
export function attachGenerationSpecification(
    root: THREE.Group,
    room: MapRoom,
    project: Pick<MapProject, 'rooms'> & Partial<MapProject>,
    bundle?: GenerationPreview,
    templates: readonly NativeRoomTemplate[] = []
): {dispose(): void; group?: THREE.Group} {
    const spec = generationSpecification(project, room, undefined, bundle, templates);
    if (!spec.lines.length) return {dispose() {}};
    const group = new THREE.Group();
    group.name = 'Generation summary';
    // Shown only for the selected or hovered room (the viewer decides): every room's position and turn text at once buries the room being worked on.
    group.visible = false;
    group.userData.overlayRoom = room.id;
    group.userData.generationSpecification = {roomId: room.id, ...spec};
    root.add(group);
    const height = Math.max(1, room.size[1] ?? 1) + 1,
        arrows = spec.turns.map(turn => {
            const local = ((turn - (room.tile?.rotation ?? 0)) * Math.PI) / 180,
                arrow = new THREE.ArrowHelper(new THREE.Vector3(-Math.sin(local), 0, Math.cos(local)), new THREE.Vector3(0, height, 0), 6, 0xf2a93b, 1.5, 0.8);
            group.add(arrow);
            return arrow;
        });
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = spec.summary.length * 32 + 16;
    const context = canvas.getContext('2d');
    let texture: THREE.CanvasTexture | undefined, material: THREE.SpriteMaterial | undefined;
    if (context) {
        context.fillStyle = '#171e22';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#eaf0f2';
        context.font = '24px Segoe UI, Microsoft YaHei, sans-serif';
        context.textAlign = 'center';
        spec.summary.forEach((line, index) => context.fillText(line, 256, 29 + index * 32, 490));
        texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        material = new THREE.SpriteMaterial({map: texture, depthTest: false, transparent: true});
        const sprite = new THREE.Sprite(material);
        sprite.name = 'Generation summary';
        sprite.userData.overlayRoom = room.id;
        sprite.position.set(0, height + 3 + canvas.height / 64, 0);
        sprite.scale.set(20, canvas.height / 25.6, 1);
        sprite.renderOrder = 99;
        group.add(sprite);
    }
    return {
        group,
        dispose() {
            for (const arrow of arrows) arrow.dispose();
            texture?.dispose();
            material?.dispose();
            root.remove(group);
        }
    };
}

/** Expansion ports remain geometric markers; zone and dimension text belongs in the shared details panel. */
export function attachGenerationScopeSpecifications(
    roots: ReadonlyMap<string, THREE.Group>,
    _project: Pick<MapProject, 'rooms'> & Partial<MapProject>,
    connectors: ReadonlyMap<string, readonly {id: string; position: number[]}[]> = new Map(),
    bundle?: GenerationPreview,
    _templates: readonly NativeRoomTemplate[] = []
): {dispose(): void} {
    const origins: {root: THREE.Group; marker: THREE.Mesh}[] = [];
    let geometry: THREE.SphereGeometry | undefined, material: THREE.MeshBasicMaterial | undefined;
    for (const zone of bundle?.plan.zones ?? []) {
        const zoneId = zone.id,
            address = zone.source;
        if (!address || !bundle) continue;
        const room = bundle.plan.rooms[address.room],
            choice = generationPreviewChoice(bundle.plan, room);
        if (!choice || choice.exit(address.exit) < 0 || choice.area(address.area) < 0) continue;
        const exit = choice.resource.descriptor.exits[choice.exit(address.exit)];
        const source = {roomId: room.id, exitId: bundle.plan.resources[room.resource].descriptor.exits[address.exit].id},
            root = roots.get(source.roomId),
            connector = connectors.get(source.roomId)?.find(row => row.id === source.exitId);
        if (!root || !connector) continue;
        const marker = new THREE.Mesh(
            (geometry ??= new THREE.SphereGeometry(0.8, 10, 6)),
            (material ??= new THREE.MeshBasicMaterial({color: 0xf2a93b, depthTest: false}))
        );
        marker.position.fromArray(connector.position);
        marker.position.y += 0.8;
        marker.renderOrder = 100;
        marker.userData.generationOrigin = {zoneId, ...source, selectedExitId: exit.id, areaId: choice.resource.descriptor.areas[choice.area(address.area)].id};
        root.add(marker);
        origins.push({root, marker});
    }
    return {
        dispose() {
            for (const {root, marker} of origins) root.remove(marker);
            geometry?.dispose();
            material?.dispose();
        }
    };
}
