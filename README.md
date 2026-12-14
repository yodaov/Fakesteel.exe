# FakeSteel.exe

A local 3D robot combat game: build robots, paint their textures, attach cosmetic geometry or physical weapons, author attack poses, and watch autonomous active ragdolls fight.

## Play

On Windows, double-click **Launch FakeSteel.cmd**. It starts the game independently of Codex and opens your default browser. You can close Codex and the launcher window. Node.js 20 or newer is required; no npm install is needed for the included build. The game works offline, using a small background server on your own computer at `http://127.0.0.1:5173/`. Double-click **Stop FakeSteel.cmd** when finished to stop that background server. Launching again reopens the game without creating duplicate servers.

Extract the entire ZIP before launching. Keep `launch.ps1`, `start-server.vbs`, `serve.mjs`, and `dist` beside the CMD files. Existing creations remain in the same browser at the same address; export/import if moving between browsers.

This distribution is a browser game with a Windows launcher, not a native Windows executable. “FakeSteel.exe” is the game title.

## Controls

- **Arena:** choose two robots, then FIGHT. **End fight** stops combat immediately without declaring a winner. At knockout or after ending a fight, RESET clears the arena and selections. Drag to orbit; scroll to zoom. Robot names appear in menus and the result screen, never as floating fighter labels.
- **Preferences:** open Preferences in the header. Choose shadows, Low/Medium/High/Ultra graphics, and a physics rate from 60–120 Hz, then Save. Settings persist in this browser and apply immediately to both views and an active match. Rendering remains capped at 60 FPS. Shadows off removes shadow passes and releases their GPU targets. Quality renders at 60% / 80% / 100% / 120% of the original per-axis resolution and uses 512 / 1024 / 2048 / 4096 shadow maps when shadows are enabled. Lower physics rates reduce simulation work but can change collision and balance precision.
- **Workshop:** choose a robot from the bottom bar or press +. Edits save to this browser's local storage. Export backups to keep your creations independently of the browser.
- **Paint:** select a body part or a shape branch, choose a color, then Fill part, Brush, or Line. Brush and Line paint the selected body or shape texture; Line is a straight drag in the current camera view. Click the active tool again to return to orbit controls. **Ctrl+Z** undoes paint; **Ctrl+Y** or **Ctrl+Shift+Z** redoes it. Undo/redo buttons are also available. History stores the last 40 strokes/fills per robot for this session. Text fields retain native text undo.
- **Geometry:** choose Cosmetic or Weapon, then a primitive. Drag the move, rotate, or scale handles. Click empty space to deselect, then click the geometry to select it again while its body part is selected. Escape deselects. Optional XYZ fields allow precise edits. Weapon shapes can be attached to multiple body parts, so a sword and shield can be equipped together. Shapes appear as selectable branches beneath their body part. **Duplicate selected shape** copies its geometry, color, paint and images with a new ID. **Shape color** fills the selected shape; Brush, Line and paint undo/redo work on shapes too. Fixed weapon shapes stay attached to the chosen body part, or to a chain's last link when selected in **Attach to**.
- **Chains:** set **Chain links** (1–32), then press Chain. It creates a weapon with elongated torus links. Select the chain to edit its count, move/rotate/scale it, duplicate it or paint its links. The editor shows its static initial pose; only combat creates free physical links with collision, mass and tension-only rope connections. To make a flail, add a weapon sphere or another shape on the same body part and choose the chain end in **Attach to**. A robot supports up to 96 physical links total.
- **Surface images:** select a body part or shape, choose Front/Back/Left/Right/Top/Bottom, then **Add image…**. PNG, JPG and WebP are resized to 256×256 with aspect ratio preserved and projected onto that local side. **Remove image** removes the chosen side's image. Images follow their surface without changing physics. Each side holds one image; a chain repeats its surface image on its links.
- **Attacks:** choose Attack animation, select a body part on the model or in the list, and **drag its colored rotation rings**. The pivot is the physical joint; elbows and knees use their hinge axis. Scrub to a time and click + Keyframe. Clicking a marker selects its time; drag a diamond horizontally to retime that key (neighboring keys remain ordered). Click empty viewport space well away from the robot to deselect the animated body part; adding a key at that time replaces it. Set duration, class, priority, range, damaging parts and **Multi-attack hits** (1–10). Single-hit attacks retain their previous behavior. A combo must physically separate between strikes: resting contact never consumes repeated hits. Each hit deals `(1 + 0.1 × (hits − 1)) / hits` of ordinary damage: three hits deal 40% each, or 120% total if all land. A missed hit is not awarded automatically. Cooldowns still apply once per full animation, and knockback remains attack-class based. Select a particular attachment weapon (such as R hand weapon) or All weapons. Preview shows the intended pose animation; the actual fight uses joint motors and physics.
- **Files:** Export writes a `.fsteel` JSON file. Choose Complete robot, Appearance, or Current attack. Import validates its format and limits. A robot import adds a robot; an appearance replaces the current robot's appearance; an attack is added to its movement library. Appearance files do not include weapons.

## Development

Chain collision uses one rounded convex envelope per link, rather than separate colliders around its hole. The visible torus remains hollow, but the collision hole is filled so robot limbs cannot thread through and become trapped. Links retain their material mass, dynamic rigid bodies and tension-only rope connections with small slack. Low-friction, non-bouncing contacts, increased damping, predictive collision handling and additional solver iterations reduce snagging and explosive contact corrections. Normal attack damage and class knockback are unchanged. This collision approximation replaces the original hollow capsule-segment collision described in earlier release notes.

Preferences also includes base global and Light/Medium/Heavy/Ultra Heavy cooldowns, in seconds (0–300). Defaults remain 1.9 / 3.2 / 5.2 / 13 / 28 seconds. Press Save to persist and apply them to future cooldowns, including in an active fight. Timers already counting down retain their delay. Speed still reduces both cooldown types by up to 65%. Delays begin after the animation finishes; changing cooldowns does not change its duration. Above 100% animation priority, visual pose following does not change animation duration or cooldown.

```
npm install
npm run dev
npm test
npm run build
npm start
```

Source modules:

- `src/model.js`: standardized rig, balance values, damage formulas, attack sampling, and versioned file validation.
- `src/physics.js`: Rapier bodies, joints, compound weapon colliders, footstep planning, balance/recovery, AI, contact damage, knockout.
- `src/visuals.js`: Three.js arena, UV-textured bodies, visual-only attachments, viewport and transform controls.
- `src/attachments.js`: shared chain dimensions, link limits and multi-hit contact rules.
- `src/surfaces.js`: surface textures, local-side image projection and image import.
- `src/painting.js`: real texture strokes, straight-line preview, and paint undo/redo.
- `src/main.js`: editor, timeline, local persistence, import/export, match lifecycle.

## Physics and initial balance

All 16 body segments are dynamic rigid bodies. Elbows and knees are limited revolute joints; other articulations are spherical joints with force-based motors. Keyframes set relative joint rotation targets; they never write the physical body's transforms. Combat defaults to 120 fixed steps per simulated second; Preferences can set it to any whole-number rate from 60–120 Hz. Rendering and interface updates are capped at 60 FPS, independently of the monitor refresh rate.

The locomotion controller plans alternating foot placements and solves leg joint targets. A finite virtual balance torque and contact-gated horizontal traction supplement the joint motors. There are **no kinematic fighters, positional anchors, vertical support forces, or per-frame velocity overrides**. The balance actuator can be overwhelmed by impulses, and losing contact removes its standing support. Get-up poses run through the same motors. This is a game-oriented active-ragdoll controller, not a biomechanics simulator.

Body mass uses primitive volume × effective material density (330 kg/m³); the base body is about 60.2 kg. Weapon mass uses that formula multiplied by `BALANCE.weaponMassScale = 0.25`, making every weapon 75% lighter than before. Existing creations automatically use the new mass. Cosmetic shapes create no colliders or rigid-body mass. Fixed weapons are compound colliders on the attachment body; chain links are additional free dynamic bodies with smooth rounded convex collision, and flail heads are compound colliders on the last link, so their offset mass changes its centre of mass and inertia. Curved weapon primitives use convex hull approximations.

Every robot has 100 HP. The initial damage formula is:

```
classBase × (1 + Power × 0.009) / (1 + Defense × 0.014)
  × hitLocationMultiplier × fallenMultiplier
```

Light/Medium/Heavy/Ultra Heavy base damage is 4 / 6 / 9.5 / 15. Their individual cooldowns before Speed scaling are 3.2 / 5.2 / 13 / 28 seconds, and impact impulses are 7 / 12 / 38 / 65. Finishing blows multiply the impulse by 4.2. Head / temple / chin / joints multiply damage by 1.45 / 1.95 / 1.8 / 1.35. Fallen or getting-up robots take ×1.4 damage. Speed reduces global and individual cooldowns by up to 65%; it never changes locomotion targets. Forward/sideways movement targets 0.65 m/s, backward 0.325 m/s; physical obstruction can reduce actual speed.

Attacks register only on physical contact by their selected damaging parts, once for single-hit executions or up to the configured multi-hit limit with separated contacts. Additional hits use reduced damage; ordinary physical collision forces are unchanged. Non-damaging contacts still exert physical forces. Floor damage uses pre-impact contact-point velocity (including rotation), excludes legs/feet, and deals damage only once across all eligible parts during each fall, rearming after stable recovery. Knockout disables the loser's motors, ends further attacks/damage, multiplies the final impulse, and briefly slows simulation time.

An attack's **Animation priority** defaults to 50%. Values 0–100% retain the original controller. Above 100%, the visible joint poses progressively follow the authored animation while physical motor stiffness remains capped at the 100% level. At 200%, limb visuals follow the authored poses relative to the physical root; collisions, falls, whole-body displacement and damage still use dynamic rigid bodies. Visible limbs and fixed weapons can differ from their physical colliders or overlap obstacles: this is an explicit visual-priority tradeoff, not visual-contact damage. Blocked joints yield, and weapon support gain and animation velocity feedforward are bounded above 100%. Ordinary stagger no longer makes the animation drive limp at maximum priority. Lower-torso spins still use a finite physical root motor.

Each attack also has an **Attack knockback** checkbox, enabled by default. Turning it off removes added strike impulses, strike-induced stagger/toppling, and finishing-blow impulses for that attack. Damage, normal physical collision forces, knockout, slow motion and qualifying head detachment remain active. Even with knockback off, contact can physically move or topple a robot.

Keyframe orientations interpolate along the shortest quaternion path (hinges follow their permitted axis). To create a full turn, add intermediate keys less than 180 degrees apart; identical start/end orientations alone cannot express a spin. The range slider defines pose influence, not invulnerability.

Low leg impacts and heavy head impacts temporarily weaken balance, allowing contact forces and hit location to cause trips. Ultra Heavy supplies a finite toppling torque and suppresses balance until an upright victim physically falls; recovery then resumes. A lethal Heavy or Ultra Heavy head hit removes the head-to-neck joint immediately. Floor and lighter-class knockouts leave it attached.

Weapon geometry increases joint motor strength through its attachment's support chain using the original nominal mass. Reducing physical weapon mass therefore does not weaken the wielding motors. Weapons retain collision and their reduced mass still contributes to centre of mass and inertia. Attack knockback remains determined by class, not weapon mass; ordinary collisions remain physical.

## Validation and limits

The test suite covers serialization, invalid imports/stat budgets, priority/cooldowns, interpolation, standing and walking, cosmetic/weapon mass separation, once-per-attack contact damage, idle contacts, physical interruption, knockdown/recovery, and a complete match with a passive loser. Direct browser checks also cover rotation handles, geometry deselection/reselection, straight painting and keyboard undo/redo.

The bundled straight-punch matchup has completed near the 2–3 minute target in automated simulation. This is initial balancing, not a guarantee for every custom build: extreme weapons, unreachable attack ranges, or physically impractical poses may produce misses, unstable robots, or very long fights. The controller and damage constants are exposed in `src/model.js` for further tuning. The game does not award a scripted winner or impose a hidden match timeout.

The library is stored under `fakesteel.library.v1` for the current browser origin. Export files before clearing browser data or switching browsers. Undo history is session-only; exported texture edits are persistent.

See `FORMAT.md` for creating compatible files externally.

Chain matches use internal collision substeps at least 120 Hz even when the controller preference is lower, because very small links need shorter integration steps. Small links receive a rotational inertia floor without increased mass. This costs extra physics work only in chain matches. The automatic physics safety stop and frame rollback have been removed; chains can compress and recover during contact without ending the match.

Combo knockback is applied only when the configured final hit lands. Earlier hits still deal their reduced damage, but add no attack impulse, stagger or forced toppling. The final impulse gains 6% for each extra configured hit (three hits: +12%; ten hits: +54%). The knockback checkbox disables this bonus and the final impulse as well. Ordinary collision forces are unchanged; an incomplete combo receives no automatic final impulse.
