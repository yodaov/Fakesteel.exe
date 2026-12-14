# Validation — 25 September 2026

Tension-only chains and combo finishers — 8 October 2026:

- 65 automated tests pass and the production build completed. Removed the automatic physics stop, rollback snapshots, speed/gap thresholds and safety overlay. Previous safety-stop notes below are historical.
- Chains use tension-only rope connections with small configurable slack instead of bilateral spherical constraints. These preserve free rotation and pulling, allow compressed links to yield, and avoid injecting separation forces into trapped weapon contacts. Mass, collision envelopes, inertia stabilization and internal collision substeps are retained. A multibody solver experiment was rejected because it was too costly.
- Maximum-priority triple-kick/flail-versus-sword tests ran for a full minute at 60 and 120 Hz, with 753 / 1800 opposing weapon contacts and no high torso launches. Very thin elongated links with a heavy head remained active through 15-second contact tests; body joint gaps stayed below 3 mm and peak body speed below 2.4 m/s.
- Knockback applies only to the final registered hit of a combo, with 6% extra impulse per additional configured hit. Tests cover one, three and ten hits, damage on preceding hits without impulse/stagger/toppling, and the disabled-knockback option on the final hit. Existing contact separation and single-hit behavior remain covered.
- These tests use representative generated files, not the user's exact exported creations. Direct browser visual verification remains unavailable.


Blocked animations and moving chain/weapon contacts — 8 October 2026:

- 60 automated tests pass; production build completed. High priority now assists visual limb poses while bounding physical stiffness, load gain and feedforward, and yielding on blocked contacts. Existing 0–100% behavior and cooldowns remain unchanged.
- Visual testing confirms authored joint rotations at 200% without changing physical body transforms, and ordinary physical rendering resumes after the attack. Physical damage contacts remain authoritative.
- A tiny 24-link chain with a heavy flail head, repeated maximum-priority kicks and an intersecting sword ran for 60 seconds at 60 and 120 Hz. It registered repeated chain-versus-weapon contact pairs without a safety stop; peak root height stayed below 1.07 m. This moving contact case replaces the earlier idle-only evidence.
- Tiny-link rotational inertia regularization and minimum 120 Hz internal chain solver integration were necessary; a compliant-spring experiment was rejected and free spherical joints are retained. Mass and weapon attachment rules remain unchanged.
- Catastrophic numerical failure is rolled back to the previous frame and ends the match with an explicit safety message. A regression confirms simulation stops advancing instead of repeating explosions. This is emergency numerical handling, not ordinary combat control.
- Browser visual verification is unavailable. These generated test attacks are representative cases, not the user's exact exported robot files. Earlier 12-times motor-strength and tracking measurements below describe the superseded controller.


Chain contact stability — 8 October 2026:

- 56 automated tests pass; production build completed. Chain links retain their physical mass, independent dynamic bodies, free joints, visible transforms and rigid last-link flail attachment.
- A 24-link chain initially crossing another robot was simulated for five seconds at both 60 and 120 Hz. It registered 728 / 1382 opposing contact pairs; peak head/torso speed stayed below 1.23 m/s and peak head height below 1.79 m. Neither idle chain caused HP damage or launched its opponent.
- The collision hole is intentionally filled with a rounded convex envelope to prevent threading/snags. Each link now has one collider instead of twelve. Damping, low-friction/non-bouncing contacts, predictive collision and solver settings are exposed in BALANCE. Attack knockback and damage are unchanged.
- These representative stress cases do not establish stability for every extreme chain scale, length, flail-head mass or custom attack. Browser visual verification remains unavailable in this session.

Configurable cooldown preferences — 8 October 2026:

- 54 automated tests pass. Added tests cover safe defaults for legacy preferences, persistent custom cooldown values, invalid-value fallback/bounds, actual scheduling for every attack class at Speed 0 and 100, and changes during an existing simulation without altering already-running timers.
- Production build passed. Global/class defaults and animation duration are unchanged; saved preferences override base cooldowns for future attacks. The dialog supports scrolling on smaller displays.
- Direct browser verification remains unavailable because this session's browser automation runtime cannot initialize; the built page and standalone server are checked separately.

Animation priority and optional knockback — 8 October 2026:

- **52/52 automated tests passed** and the production build completed.
- Every original priority level from 0–100%, in one-percent increments, retains its previous pose influence, standing correction and stagger scaling. Legacy attacks default to 50% priority and enabled knockback. Extended settings round-trip through robot and attack exports; malformed settings are rejected.
- A repeated-strike animation measured after a heavy-head stagger reduced average shoulder tracking error from 0.5173 radians at 100% to 0.0617 radians at 200% (about 29.6° to 3.5°). This representative comparison isolates post-hit motor weakening; it does not establish perfect tracking for every pose or weapon.
- At maximum priority, all body segments remain dynamic. An external torso impulse still displaces the robot without cancelling its attack. Pose tracking uses finite joint/root motors, not transform or velocity overrides.
- Knockback disabled was checked for all four classes: HP damage remains, without added linear/angular strike impulses or scripted stagger/toppling. A lethal Ultra Heavy head strike still knocks out and detaches the head without a finishing impulse.
- The default matchup remains unchanged at 145.33 simulated seconds and 57 damage events.
- New controls were checked in source and the production build. Direct browser validation could not run because the browser automation runtime failed to initialize in this session. Earlier browser checks below concern previous updates.

- **36/36 automated tests passed** with `npm test`.
- Production build completed with Vite 6.4.3. The bundled WebAssembly physics engine makes the main JavaScript asset about 2.8 MB uncompressed; Vite reports a bundle-size advisory.
- The standalone server serves the built game successfully at `http://127.0.0.1:5173/`.
- The default straight-punch matchup ended in a knockout at **145.33 simulated seconds**, with 57 damage events. The loser collapsed after its motors were disabled; the winner remained alive, upright, and stopped attacking.
- An isolated 12-second approach test covered actual forward progress without falling or losing HP. This regression specifically addresses the previous forward/backward pendulum failure.
- A strong external torso impulse still causes a fall, followed by recovery. Another test confirms physical displacement does not cancel an active attack.
- Cosmetic geometry adds neither mass nor colliders. Weapon geometry adds both using volume × body density × the 0.25 weapon mass scale.
- Persistent multi-part contact produces only one attack-damage event per execution. Idle body/weapon contact produces no attack HP damage. Ground damage excludes legs/feet and occurs once total during one uninterrupted fall.
- File round trips, invalid data/stat budgets, cooldown/priority selection, pose interpolation, and body density and reduced weapon mass rules passed.

Direct browser checks:

- The FIGHT control is disabled before selecting two contenders and disappears when combat starts.
- The workshop renders the standardized rig and the user's existing saved textures.
- Dragging the shoulder rotation ring changes the arm's pose; numeric angle entry is optional.
- Clicking empty space deselects a newly added cube; clicking that cube selects it again while its attachment part is selected. The temporary test cube was removed afterward.
- Dragging with Line paints a straight texture stroke. Ctrl+Z removes it, Ctrl+Y restores it, and another Ctrl+Z restores the original texture. The paint test was left undone.
- The final packaged build loads in the browser; the local game is left open.

These checks validate the implemented paths and a representative matchup. They do not establish universal stability or 2–3 minute duration for every possible custom animation and weapon configuration.

Update acceptance checks:

- A lower-torso quarter-turn tracks physically at maximum animation influence (forward direction x = 0.998 after one second). An external impulse still displaces that active attack.
- A successful Ultra Heavy torso strike physically topples a standing robot; it subsequently recovers.
- Lethal Heavy/Ultra Heavy head damage detaches the head. Nonlethal, Light, and floor damage do not.
- The representative hammer now weighs 2.2275 kg (previously 8.91 kg), and is lifted above waist height (hand y = 1.330 m).
- Angle-wrap interpolation takes the short path, and old attack files work without the new optional slider property.
- Manual End fight clears attacks, preserves active standing, and declares no winner.
- Browser: End fight displays No winner declared and RESET; reset returns to selection. Ultra Heavy and the animation fixer can be changed. Dragging the second keyframe from 0.28 to 0.38 seconds moves its marker and time; dragging it back restores it. Empty-space deselection disables angle controls and removes the rotation handle. Test settings were restored.

Physical tests use representative poses and weapon dimensions, not an exhaustive search of every custom creation.

- Focused heavy head and low-leg impacts physically topple a standing opponent without detaching the head on nonlethal damage.

Independent Windows launcher — 26 September 2026:

- The launcher starts the server through the Windows Explorer shell broker and Windows Script Host, independently of the Codex tool process. The server continues serving after the launcher exits.
- Startup health reports standalone mode; the built game responds with HTTP 200.
- Repeated launches reuse the same process instead of starting duplicates.
- Stop FakeSteel sends an authenticated local shutdown request. The server stops listening, and a subsequent launch starts it again.
- Existing browser origin and library storage key are unchanged. The Node.js runtime must be installed; no Codex or npm install is needed to play the packaged build.

Lighter weapon update:

- Weapon physical mass is reduced by 75%; geometry-based wielding motor strength is retained. The workshop mass readout uses the same mass function as physics.
- A comparison of the same hammer and animation at the original and new masses reduced average shoulder/elbow orientation error from 0.1616 to 0.0602 radians (about 63%). This is a representative animation check, not a promise that all user poses can be followed exactly.
- Attack-class damage and knockback values are unchanged. Existing weapon files need no conversion.

60 FPS cap: synthetic callback streams at 60, 120, 144, and 240 Hz process at most 60 frames per second. Skipped callbacks preserve elapsed time for the unchanged 120 Hz fixed-step physics. Production build passed.

Preferences and multiple weapons — 27 September 2026:

- All 36 automated tests passed. Defaults preserve the previous high-quality shadows and 120 Hz physics settings.
- Standing and walking remain physical at 60, 90, and 120 Hz. Changing the rate updates both the simulation time step and controller integration; time and cooldown units remain seconds.
- Shadow-off lifecycle testing confirms both shadow GPU targets are disposed, the light stops casting shadows, and renderer shadow passes/updates are disabled. Re-enabling restores the shadow settings.
- Browser saves survived reload. All four presets changed the actual arena drawing-buffer width on the test display: Low 308, Medium 411, High 514, Ultra 616 pixels. Presets scale both axes and change shadow-map resolution when shadows are enabled.
- The physics rate was changed and saved during a live browser fight without resetting the match.
- Browser weapon editing added physical shapes to both hands. The attack editor exposes All weapons, L hand weapon, and R hand weapon. The temporary test robot was removed; original preferences were restored.
- Multi-attachment robot files round-trip; each weapon collider attaches to its own body part. An active attack selecting the right-hand weapon damages once through that weapon, while selecting an absent left-hand weapon does not activate the right-hand weapon.
- Physics precision can differ at lower rates; these checks cover representative standing/walking and weapon cases, not every custom pose at every slider value.

Shape surfaces, physical chains and multi-attacks — 2 October 2026:

- **43/43 automated tests passed** and the production build completed.

- Automated checks cover backward-compatible robot/appearance/attack round trips with painted shape textures, body/shape side images, chain links/end attachments and optional multi-hit counts. Invalid chain references/counts, image sides and hit counts are rejected.
- Chains create independent dynamic rigid bodies, with hollow capsule-segment colliders and unmotorized spherical joints. The representative six-link flail swings under gravity, retains its rigid last-link head, adds exactly its configured material mass and leaves the standardized body intact and standing.
- A nonuniformly scaled chain preview matches the initial physics positions. During combat, link positions and rotations match their independent rigid bodies without inheriting parent scale/shear.
- Three separated physical impacts in one execution produce three damage events; a fourth cannot. A new execution can hit again. Continuous contact and multiple contacting parts in one physics step cannot exhaust the combo allowance. Three-hit damage is 40% per hit / 120% total.
- Cube/wedge faces and cylinder/cone caps have separated UV regions; all primitive kinds expose valid texture coordinates.
- Browser: cosmetic and weapon shapes appear as branches under their body part; duplicating a painted cube preserves its stroke with a separate ID. A duplicated chain can be removed independently. Changing chain length updates the static preview and mass readout; a sphere can attach to its last link.
- Browser: a brush stroke directly paints an added cube texture; Ctrl+Z removes it and Ctrl+Y restores it. A body PNG image and a curved weapon-shape PNG image render on their selected sides. Images and the new geometry survived reload. Multi-attack controls display 3 hits / 40% per hit / 120% total.
- Live browser chain combat was started and stopped, with reset and no console errors. Temporary test robots were removed afterward; existing robots and preferences were preserved.
- These checks cover representative chains/poses and PNG import, not every possible long-chain build or authored combo. JPG/WebP use the same browser decoding and normalized-PNG storage path.
