import { View, THREE } from "../src/visuals.js";
import {
  normalizePreferences,
  DEFAULT_PREFERENCES,
  GRAPHICS_QUALITY,
} from "../src/preferences.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  BALANCE as B,
  PARTS,
  newRobot,
  defaultAttack,
  availableAttack,
  attackDamage,
  cooldownFactor,
  samplePose,
  encode,
  decode,
  validateRobot,
} from "../src/model.js";
test("all three export formats round-trip and reject wrong versions", () => {
  const r = newRobot("Round trip");
  for (const [k, v] of [
    ["robot", r],
    ["appearance", r.appearance],
    ["attack", r.attacks[0]],
  ])
    assert.deepEqual(decode(encode(k, v)).data, v);
  assert.throws(() =>
    decode(encode("robot", r).replace('"version": 1', '"version": 2')),
  );
});
test("stats cannot exceed budget and nonfinite/malformed input is rejected", () => {
  const r = newRobot();
  r.stats.Power = 99;
  assert.throws(() => validateRobot(r));
  r.stats.Power = 33;
  r.stats.Speed = NaN;
  assert.throws(() => validateRobot(r));
  r.stats.Speed = 33;
  r.appearance.shapes.push({
    kind: "cube",
    part: "head",
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [-1, 1, 1],
    color: "#ffffff",
  });
  assert.throws(() => validateRobot(r));
});
test("priority selection waits for global and individual cooldowns, independent of range", () => {
  const r = newRobot();
  const high = defaultAttack("High");
  high.priority = 9;
  high.distance = 0.2;
  r.attacks.push(high);
  assert.equal(availableAttack(r, 10, 11, {}), null);
  assert.equal(availableAttack(r, 10, 9, {}).id, high.id);
  assert.equal(
    availableAttack(r, 10, 9, { [high.id]: 11 }).id,
    r.attacks[0].id,
  );
});
test("damage and cooldown allocation have the intended monotonic effect", () => {
  const a = defaultAttack();
  assert(attackDamage(a, 100, 0) > attackDamage(a, 0, 0));
  assert(attackDamage(a, 0, 100) < attackDamage(a, 0, 0));
  assert(attackDamage(a, 0, 0, B.temple) > attackDamage(a, 0, 0, B.head));
  assert(attackDamage(a, 0, 0, 1, true) > attackDamage(a, 0, 0));
  assert(cooldownFactor(100) < cooldownFactor(0));
  assert.equal(B.retreatSpeed, B.walkSpeed / 2);
});
test("animation interpolation includes every rig part and preserves key values", () => {
  const a = defaultAttack();
  const pose = samplePose(a, 0.28);
  assert.equal(Object.keys(pose).length, PARTS.length);
  assert.equal(pose.upperArmR[0], -1.48);
  assert(Math.abs(pose.lowerArmR[0] + 0.12) < 1e-10);
});
test("each standardized body mass derives from body density", () => {
  for (const p of PARTS)
    assert.equal(p.mass, p.s[0] * p.s[1] * p.s[2] * B.density);
});

test("rotations cross the angle wrap by the short path", () => {
  const a = defaultAttack();
  a.duration = 1;
  a.keys = [
    { t: 0, pose: { lowerTorso: [0, (170 * Math.PI) / 180, 0] } },
    { t: 1, pose: { lowerTorso: [0, (-170 * Math.PI) / 180, 0] } },
  ];
  const result = samplePose(a, 0.5).lowerTorso;
  const forwardZ = Math.cos(result[0]) * Math.cos(result[1]);
  assert(forwardZ < -0.99);
});
test("animation fixer accepts legacy attacks and validates new values", () => {
  const r = newRobot();
  validateRobot(r);
  for (const value of [0, 0.5, 1, 1.25, 2]) {
    r.attacks[0].animationWeight = value;
    validateRobot(r);
  }
  r.attacks[0].animationWeight = 2.01;
  assert.throws(() => validateRobot(r));
});

test("multi-attachment weapons and independent weapon attack selections round-trip", () => {
  const r = newRobot();
  r.weapon = {
    shapes: [
      {
        id: "sword",
        kind: "cube",
        part: "handR",
        position: [0, 0, 0.3],
        rotation: [0, 0, 0],
        scale: [0.08, 0.08, 0.5],
        color: "#999999",
      },
      {
        id: "shield",
        kind: "cube",
        part: "handL",
        position: [0, 0, 0.2],
        rotation: [0, 0, 0],
        scale: [0.3, 0.4, 0.06],
        color: "#888888",
      },
    ],
  };
  r.attacks[0].damaging = ["weapon:handR"];
  validateRobot(r);
  const imported = decode(encode("robot", r)).data;
  assert.equal(imported.weapon.shapes.length, 2);
  assert.deepEqual(imported.attacks[0].damaging, ["weapon:handR"]);
  r.attacks[0].damaging = ["weapon:nonsense"];
  assert.throws(() => validateRobot(r));
});

test("saved preferences default safely and constrain the physics rate", () => {
  assert.deepEqual(normalizePreferences(), DEFAULT_PREFERENCES);
  assert.deepEqual(
    normalizePreferences({ shadows: false, quality: "low", physicsHz: 75 }),
    { ...DEFAULT_PREFERENCES, shadows: false, quality: "low", physicsHz: 75 },
  );
  assert.equal(
    normalizePreferences({ quality: "invalid", physicsHz: NaN }).quality,
    "high",
  );
  assert.equal(normalizePreferences({ physicsHz: 1 }).physicsHz, 60);
  assert.equal(normalizePreferences({ physicsHz: 200 }).physicsHz, 120);
  assert(
    GRAPHICS_QUALITY.low.renderScale < GRAPHICS_QUALITY.medium.renderScale,
  );
  assert(GRAPHICS_QUALITY.medium.shadowSize < GRAPHICS_QUALITY.high.shadowSize);
  assert(GRAPHICS_QUALITY.high.shadowSize < GRAPHICS_QUALITY.ultra.shadowSize);
});

test("cooldown preferences retain legacy defaults and safely persist custom class delays", () => {
  const custom = normalizePreferences({
    globalCooldown: 4.5,
    attackCooldowns: { Heavy: 22, "Ultra Heavy": 60, Light: 0 },
  });
  assert.equal(custom.globalCooldown, 4.5);
  assert.deepEqual(custom.attackCooldowns, {
    Light: 0,
    Medium: 5.2,
    Heavy: 22,
    "Ultra Heavy": 60,
  });
  assert.deepEqual(
    normalizePreferences(JSON.parse(JSON.stringify(custom))),
    custom,
  );
  const invalid = normalizePreferences({
    globalCooldown: NaN,
    attackCooldowns: {
      Light: -1,
      Medium: Infinity,
      Heavy: "2",
      "Ultra Heavy": 999,
    },
  });
  assert.equal(invalid.globalCooldown, 1.9);
  assert.deepEqual(invalid.attackCooldowns, {
    Light: 0,
    Medium: 5.2,
    Heavy: 13,
    "Ultra Heavy": 300,
  });
  assert.deepEqual(normalizePreferences(null), DEFAULT_PREFERENCES);
});

test("disabling shadows releases render targets and disables shadow passes", () => {
  const previousRatio = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 2;
  try {
    const view = Object.create(View.prototype);
    view.container = { clientWidth: 640, clientHeight: 480 };
    view.renderer = {
      shadowMap: { enabled: true, autoUpdate: true },
      setPixelRatio(v) {
        this.ratio = v;
      },
      setSize(w, h) {
        this.size = [w, h];
      },
    };
    view.sun = new THREE.DirectionalLight();
    view.scene = new THREE.Scene();
    let disposed = 0;
    view.sun.shadow.map = {
      dispose() {
        disposed++;
      },
    };
    view.sun.shadow.mapPass = {
      dispose() {
        disposed++;
      },
    };
    view.applyPreferences({ shadows: false, quality: "low", physicsHz: 60 });
    assert.equal(disposed, 2);
    assert.equal(view.sun.shadow.map, null);
    assert.equal(view.sun.shadow.mapPass, null);
    assert.equal(view.sun.castShadow, false);
    assert.equal(view.renderer.shadowMap.enabled, false);
    assert.equal(view.renderer.shadowMap.autoUpdate, false);
    assert(Math.abs(view.renderer.ratio - 1.05) < 1e-9);
    view.applyPreferences({ shadows: true, quality: "ultra", physicsHz: 120 });
    assert(
      view.sun.castShadow &&
        view.renderer.shadowMap.enabled &&
        view.renderer.shadowMap.autoUpdate,
    );
    assert.equal(view.sun.shadow.mapSize.x, 4096);
    assert(Math.abs(view.renderer.ratio - 2.1) < 1e-9);
  } finally {
    if (previousRatio === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = previousRatio;
  }
});

test("painted shapes, side images, chains and multi-attacks round-trip without migrating legacy files", () => {
  const r = newRobot();
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
  const chain = {
    id: "chain",
    kind: "chain",
    part: "handR",
    position: [0, 0, 0.2],
    rotation: [0, 0, 0],
    scale: [0.2, 0.2, 0.2],
    color: "#888888",
    links: 8,
    texture: png,
  };
  const tip = {
    ...chain,
    id: "tip",
    kind: "sphere",
    chainId: "chain",
    decals: { front: png },
  };
  delete tip.links;
  r.weapon = { shapes: [chain, tip] };
  r.appearance.decals = { head: { front: png } };
  r.appearance.shapes = [{ ...tip, id: "cosmetic", chainId: undefined }];
  r.attacks[0].hitCount = 3;
  assert.deepEqual(
    decode(encode("robot", r)).data,
    JSON.parse(JSON.stringify(r)),
  );
  assert.deepEqual(
    decode(encode("appearance", r.appearance)).data,
    JSON.parse(JSON.stringify(r.appearance)),
  );
  assert.deepEqual(decode(encode("attack", r.attacks[0])).data, r.attacks[0]);
  assert.doesNotThrow(() => validateRobot(newRobot()));
  tip.chainId = "missing";
  assert.throws(() => validateRobot(r), /reference a chain/);
  tip.chainId = "chain";
  chain.links = 33;
  assert.throws(() => validateRobot(r), /1–32/);
  chain.links = 8;
  r.attacks[0].hitCount = 0;
  assert.throws(() => validateRobot(r), /1–10/);
  r.attacks[0].hitCount = 3;
  tip.decals = { unknown: png };
  assert.throws(() => validateRobot(r), /image side/);
});

test("multi-attacks debounce resting contact, require separation, and cap reduced hit damage", async () => {
  const { registerAttackContact, finishAttackContacts, multiHitScale } =
    await import("../src/attachments.js");
  const attack = { duration: 3, hitCount: 3 },
    active = { attack, hit: false };
  assert(Math.abs(multiHitScale(attack) - 0.4) < 1e-10);
  assert.equal(multiHitScale({}), 1);
  assert(registerAttackContact(active, 0));
  for (let i = 0; i < 100; i++) {
    active.contacting = false;
    assert.equal(registerAttackContact(active, i * 0.01), false);
    finishAttackContacts(active, 0.01);
  }
  for (const time of [1.1, 2.1]) {
    active.contacting = false;
    finishAttackContacts(active, 0.03);
    assert.equal(active.armed, false);
    finishAttackContacts(active, 0.04);
    assert(registerAttackContact(active, time));
    assert.equal(registerAttackContact(active, time), false);
  }
  active.contacting = false;
  finishAttackContacts(active, 0.2);
  assert.equal(registerAttackContact(active, 2.9), false);
  assert.equal(active.hits, 3);
  assert.equal(active.hit, true);
  assert(Math.abs(active.hits * multiHitScale(attack) - 1.2) < 1e-10);
});

test("paintable wedge faces and cylinder caps use separate UV regions", async () => {
  const { geometry } = await import("../src/visuals.js");
  for (const kind of [
    "cube",
    "sphere",
    "cylinder",
    "cone",
    "capsule",
    "wedge",
    "chain",
  ]) {
    const g = geometry(kind),
      uv = g.attributes.uv;
    assert(uv, `${kind} needs texture coordinates`);
    const poleOffset = ["sphere", "capsule"].includes(kind) ? 0.04 : 1e-6;
    for (let i = 0; i < uv.count; i++)
      assert(
        uv.getX(i) >= -poleOffset &&
          uv.getX(i) <= 1 + poleOffset &&
          uv.getY(i) >= -poleOffset &&
          uv.getY(i) <= 1 + poleOffset,
      );
    if (["cylinder", "cone"].includes(kind))
      for (const group of g.groups)
        for (let j = group.start; j < group.start + group.count; j++) {
          const i = g.index.getX(j),
            u = uv.getX(i),
            v = uv.getY(i);
          if (group.materialIndex === 0) assert(u <= 2 / 3 + 1e-6);
          else {
            assert(u >= 2 / 3 - 1e-6);
            assert(
              group.materialIndex === 1 ? v >= 0.5 - 1e-6 : v <= 0.5 + 1e-6,
            );
          }
        }
    g.dispose();
  }
});

test("animation priority preserves every legacy level and extends finite pose drive to 200%", async () => {
  const { animationDrive } = await import("../src/model.js");
  for (let i = 0; i <= 100; i++) {
    const weight = i / 100,
      drive = animationDrive(weight, B.staggerStrength);
    assert.equal(drive.influence, weight * 2);
    assert.equal(drive.dampingInfluence, weight * 2);
    assert.equal(drive.standing, Math.min(1, (1 - weight) * 2));
    assert.equal(drive.disruption, B.staggerStrength);
    assert.equal(drive.poseBlend, Math.min(1, weight * 2));
  }
  const max = animationDrive(2, B.staggerStrength),
    half = animationDrive(1.5, B.staggerStrength);
  assert.equal(max.disruption, 1);
  assert.equal(max.standing, 0);
  assert.equal(max.poseBlend, 1);
  assert.equal(max.influence, animationDrive(1).influence);
  assert(half.disruption > B.staggerStrength && half.disruption < 1);
  assert(Object.values(max).every(Number.isFinite));
});

test("extended priority and per-attack knockback settings round-trip with legacy defaults", () => {
  const r = newRobot();
  r.attacks[0].animationWeight = 2;
  r.attacks[0].knockback = false;
  assert.equal(decode(encode("robot", r)).data.attacks[0].knockback, false);
  assert.equal(decode(encode("attack", r.attacks[0])).data.animationWeight, 2);
  r.attacks[0].knockback = "off";
  assert.throws(() => validateRobot(r), /knockback/);
  delete r.attacks[0].knockback;
  delete r.attacks[0].animationWeight;
  assert.doesNotThrow(() => validateRobot(r));
});
