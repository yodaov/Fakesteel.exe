# FakeSteel content format v1

Files are UTF-8 JSON with `.fsteel` or `.json` extension:

```json
{
  "format": "FakeSteel",
  "version": 1,
  "kind": "robot",
  "data": {}
}
```

`kind` is `robot`, `appearance`, or `attack`. The payload must match the corresponding structure below. Unknown versions and invalid values are rejected before changing the library. File size limit: 12 MB.

## Robot

```json
{
  "id": "unique-id",
  "name": "My robot",
  "stats": { "Defense": 34, "Speed": 33, "Power": 33 },
  "appearance": { "colors": {}, "textures": {}, "shapes": [] },
  "weapon": null,
  "attacks": []
}
```

Names: 1–80 characters. Stats: 0–100 each, total ≤100. Up to 40 attacks. HP is always 100 and is not part of saved stat allocation. Imported complete robots receive a fresh robot ID and fresh attack IDs.

## Body part IDs

`lowerTorso`, `upperTorso`, `neck`, `head`, `upperArmL`, `lowerArmL`, `handL`, `upperLegL`, `lowerLegL`, `footL`, and the corresponding six `R` parts. All robot files use the same immutable rig in `src/model.js`.

## Appearance

`colors` maps body part IDs to `#rrggbb`. `textures` optionally maps body part IDs to PNG data URLs. Each body part has a 256×256 texture with six separate face tiles, arranged 3 columns × 2 rows in Three.js BoxGeometry face order (+X, −X, +Y, −Y, +Z, −Z); UV row 0 is at the texture bottom. `shapes` holds up to 100 cosmetic primitives.

## Shape

```json
{
  "id": "unique-shape-id",
  "kind": "cube",
  "part": "handR",
  "position": [0, 0, 0.25],
  "rotation": [0, 0, 0],
  "scale": [0.15, 0.15, 0.3],
  "color": "#9ba3ad"
}
```

Kinds: `cube`, `sphere`, `cylinder`, `cone`, `capsule`, `wedge`, `chain`. Position is measured in metres relative to the part centre (each coordinate −3…3). Rotation is local XYZ Euler radians (−2π…2π). Scale is per-axis (0.02…2). Cube/sphere/cylinder/cone/wedge nominal bounds are 1 metre; capsule is 1 metre tall and 0.5 metre wide before scale. For weapons, put the shapes in `weapon: {"shapes": [...]}`. Up to 30 weapon shapes total across any number of attachment bodies. Fixed shapes stay attached to the body part in `part`, except for optional chain-end attachments described below. Cosmetic and weapon data use the same geometry schema but distinct physical behavior. Weapon mass is computed on load as volume × 330 × 0.25 kilograms; mass is not stored in the file. Existing weapon files automatically receive the lighter mass.

## Attack

```json
{
  "id": "attack-id",
  "name": "Straight",
  "class": "Light",
  "duration": 0.85,
  "distance": 1.05,
  "priority": 1,
  "animationWeight": 0.5,
  "knockback": true,
  "damaging": ["handR"],
  "keys": [
    {
      "t": 0,
      "pose": { "upperArmR": [-0.65, 0, 0], "lowerArmR": [-1.3, 0, 0] }
    },
    {
      "t": 0.28,
      "pose": { "upperArmR": [-1.48, 0, 0], "lowerArmR": [-0.12, 0, 0] }
    },
    { "t": 0.85, "pose": {} }
  ]
}
```

Classes: `Light`, `Medium`, `Heavy`, `Ultra Heavy`. Optional `animationWeight` is 0–2 (0–200% in the editor) and defaults to 0.5 for old files. Values 0–1 preserve the original controller; values above 1 add visual pose following with bounded physical motors and progressively remove ordinary stagger suppression. At 2, visible limbs follow the authored poses relative to the physical root; colliders and damage contacts stay physical and can differ from the displayed pose. Optional boolean `knockback` defaults to `true`; `false` disables added attack/final-blow impulses and strike-induced stagger/toppling, while retaining damage and normal physical collision forces. Duration 0.2–10 seconds; distance 0.2–4 metres; integer priority 1–999. Keyframes: 1–200, ordered with unique times within the duration. Pose entries are relative joint rotations in XYZ radians, each −π…π. Omitted parts have their rest target at that key. Elbows use X −2.55…0.08; knees use X −0.08…2.55; their Y/Z are locked during physics. The lower torso's rotation drives a finite physical root motor relative to the heading at attack start. Orientations use shortest-path quaternion interpolation; author full turns with intermediate keys less than 180 degrees apart. Hinge rotations interpolate along their constrained axis.

Damaging selections include any body part ID, plus `kneeL`, `kneeR`, `elbowL`, `elbowR`, and `weapon` (all equipped weapons), or `weapon:<bodyPartId>` for weapons on a specific attachment, for example `weapon:handR`. At least one is required. Priority controls selection before range checking. Cooldowns and damage come from the class and robot stats, not from arbitrary per-file damage values.

## Shape paint and side images

Shapes may include `texture`, a 256×256 PNG data URL, for brush painting. Cubes use the body's six-face atlas; wedges use tiles for their planar surfaces; cylinder/cone side surfaces and caps occupy separate regions (side: left two thirds; top/bottom: upper/lower right third); spheres, capsules and chain links use their geometry UVs. Chain paint is repeated on every link. Shapes may also include `decals: {"front": "data:image/png;base64,..."}`. Body images use `appearance.decals: {"head": {"front": "data:image/png;base64,..."}}`. Allowed sides are `front` (+Z), `back` (−Z), `left` (−X), `right` (+X), `top` (+Y), `bottom` (−Y), in the target's local coordinates. One image per side; projection follows the target's geometry and transforms. Each PNG data URL must be under 400,000 characters. The UI accepts PNG/JPEG/WebP and converts images to 256×256 PNG. Images and paint are embedded in exports, not linked to external files.

## Chain weapons

A chain uses the normal shape transform and color fields, with `kind: "chain"` and integer `links` from 1–32. Up to 96 physical links total per robot. Its first attachment is at `position`; links extend along local −Y with center spacing `0.72 × scale[1]`. Links are elongated torus meshes, alternating their local orientation by 90 degrees. Combat creates dynamic links connected by tension-only rope connections with small slack; editor preview remains static. Mass is elliptical-torus material volume × density × weapon mass scale, for all links. Collision uses one rounded convex envelope per link to prevent limbs from threading into the hole; visual geometry remains hollow. Cosmetic chain files create visuals only; the Chain button creates a weapon.

To attach a flail head, add a non-chain shape to the weapon array with `chainId: "the-chain-shape-id"`. It must reference a chain on the same body part. Its position/rotation are relative to the last link's rigid-body center, its scale is in metres, and its collider is rigidly attached there. The first chain link is tethered at its attachment point by a tension-only connection with small slack; the remaining chain and end shape can swing under physics. Deleting a chain through the UI reattaches its end shapes to the body part. File array ordering does not matter.

## Multi-attacks

Chain physics update: visual geometry and saved fields are unchanged. Combat now uses one rounded convex collision envelope per link; its hole is filled for collision so limbs cannot become threaded through it. Link mass still derives from elliptical-torus material volume, not the envelope's solid volume. Damping and contact settings are simulation balance values, not exported fields. This replaces the original hollow capsule-segment collision described above.

Optional `hitCount` is an integer from 1–10, defaulting to 1 for legacy attacks. Per-hit damage factor is `(1 + 0.1 × (hitCount − 1)) / hitCount`. Three hits therefore deal 0.4× normal damage each, up to 1.2× total. The damaging parts must physically disengage for at least 0.06 seconds before another hit; hits also have a minimum gap of `max(0.12, duration / hitCount × 0.35)` seconds to reject collision chatter. All contacts in one physics frame share one hit. Hit allowance resets for each new execution; the normal animation duration, global/movement cooldowns, vulnerabilities and class knockback remain in force. The engine never awards missed contacts.

All new fields are optional on existing version 1 shapes/attacks except `links` on a new chain object. Existing robots, textures and attack files continue to load without migration.

Combo knockback requires the configured final registered hit. The last impulse uses `1 + BALANCE.comboKnockbackPerHit * (hitCount - 1)` (initial per-hit bonus 0.06); preceding hits have no added impulse/stagger/toppling. Saved fields and reduced damage scaling are unchanged.
