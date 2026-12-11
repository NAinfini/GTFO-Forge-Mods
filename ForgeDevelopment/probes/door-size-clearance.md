# Door Clearance Measurement Procedure (`commands/door-size-clearance.forge`)

Reference procedure for measuring effective runtime collision clearance and AI/player passage across vanilla `4x4`, `8x4`, and `8x8` doors using `ForgeDevelopment`.

## Measurement Rules

- **Strict asset provenance**: Match door frame, door leaf, and active non-trigger colliders by tracing the exact prefab hierarchy inside the geomorph instance rather than relying on object names or AABBs.
- **Measured phases**: Record closed, open, re-closed (where supported), and weak-door-broken states separately. Do not overwrite missing samples (such as absent `8x8` doors in a seed) with scaled approximations.
- **Actual cross-section**: Measure constrained clear width and height directly against non-trigger colliders in the door's local coordinate frame (`BoxCollider`, `CapsuleCollider`, `SphereCollider`, `MeshCollider`), accounting for rotations and remaining frame/debris geometry.
- **Live traversal checks**:
  1. Walk standing and crouched through each tested doorway in both directions (`A->B` and `B->A`).
  2. Test natural pursuit pathing with named `EnemyDataID` types rather than assuming bounding-box fits imply traversability.
- **Multiplayer**: Capture host and client separately for identical seeds and compare door states across late joins and checkpoint reloads.
