import * as THREE from "three";
import test from "node:test";
import assert from "node:assert/strict";
import { Simulation, initPhysics, shapeVolume } from "../src/physics.js";
import { BALANCE as B, PARTS, newRobot, defaultAttack } from "../src/model.js";
await initPhysics();
const step = (s, seconds) => {
  for (let i = 0; i < Math.round(seconds / B.dt); i++) s.step();
};

test("custom global and class cooldowns schedule real attacks with Speed scaling and live changes", () => {
  const delays = { Light: 2, Medium: 8, Heavy: 20, "Ultra Heavy": 50 };
  for (const speed of [0, 100]) {
    const s = new Simulation({ globalCooldown: 5, attackCooldowns: delays });
    const robot = newRobot();
    robot.stats = { Defense: 0, Speed: speed, Power: 0 };
    const f = s.add(robot, 0, 0, 0),
      enemy = s.add(newRobot(), 3, 0, 0);
    const factor = 1 - (speed * B.speedReduction) / 100;
    for (const attackClass of Object.keys(delays)) {
      const a = { ...defaultAttack(), class: attackClass };
      s.time = 10;
      f.active = { attack: a, start: 0, yaw: 0 };
      s.control(f, enemy);
      assert.equal(f.active, null);
      assert(
        Math.abs(f.ready[a.id] - (10 + delays[attackClass] * factor)) < 1e-9,
      );
      assert(Math.abs(f.globalReady - (10 + 5 * factor)) < 1e-9);
    }
    const previousTimer = f.globalReady;
    s.setCooldowns({ globalCooldown: 0, attackCooldowns: { Heavy: 40 } });
    assert.equal(f.globalReady, previousTimer);
    const next = { ...defaultAttack(), class: "Heavy" };
    f.active = { attack: next, start: 0, yaw: 0 };
    s.control(f, enemy);
    assert.equal(f.globalReady, 10);
    assert(Math.abs(f.ready[next.id] - (10 + 40 * factor)) < 1e-9);
    s.dispose();
  }
});
test("unarmed standardized rig stands under gravity with all 16 bodies dynamic", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  step(s, 10);
  assert.equal(Object.keys(f.bodies).length, 16);
  assert(Object.values(f.bodies).every((b) => b.isDynamic()));
  assert(f.bodies.lowerTorso.translation().y > 0.9);
  assert.equal(f.hp, 100);
  s.dispose();
});
test("cosmetics do not alter colliders or mass; compound weapons add both", () => {
  const shape = {
    id: "x",
    kind: "cube",
    part: "handR",
    position: [0, 0, 0.2],
    rotation: [0, 0, 0],
    scale: [0.2, 0.2, 0.2],
    color: "#999999",
  };
  const masses = [],
    counts = [];
  for (const kind of ["none", "cosmetic", "weapon"]) {
    const s = new Simulation(),
      r = newRobot();
    if (kind === "cosmetic") r.appearance.shapes.push(shape);
    if (kind === "weapon") r.weapon = { shapes: [shape] };
    const f = s.add(r, 0, 0, 0);
    step(s, 0.02);
    masses.push(Object.values(f.bodies).reduce((sum, b) => sum + b.mass(), 0));
    counts.push(s.world.colliders.len());
    s.dispose();
  }
  assert.equal(counts[0], counts[1]);
  assert.equal(masses[0], masses[1]);
  assert.equal(counts[2], counts[0] + 1);
  assert(
    Math.abs(
      masses[2] -
        masses[0] -
        shapeVolume(shape) * B.density * B.weaponMassScale,
    ) < 0.001,
  );
});
test("continuous multi-part contact damages only once during an attack execution", () => {
  const s = new Simulation(),
    r = newRobot("A"),
    b = newRobot("B");
  r.attacks = [];
  b.attacks = [];
  const f = s.add(r, -0.17, 0, Math.PI / 2),
    g = s.add(b, 0.17, 0, -Math.PI / 2);
  const a = defaultAttack("Contact test");
  a.duration = 5;
  a.keys = [{ t: 0, pose: {} }];
  a.damaging = PARTS.map((p) => p.id);
  f.active = { attack: a, start: 0, hit: false, id: 1 };
  step(s, 1);
  assert.equal(
    s.damageEvents.filter((e) => e.source === "Contact test").length,
    1,
  );
  assert.equal(f.active?.hit, true);
  assert(g.hp < 100);
  s.dispose();
});
test("idle body contact never causes attack HP damage", () => {
  const s = new Simulation(),
    r = newRobot();
  r.attacks = [];
  r.weapon = {
    shapes: [
      {
        id: "idle-weapon",
        kind: "cube",
        part: "handR",
        position: [0, 0, 0.25],
        rotation: [0, 0, 0],
        scale: [0.15, 0.15, 0.4],
        color: "#888888",
      },
    ],
  };
  s.add(r, -0.2, 0, Math.PI / 2);
  s.add(r, 0.2, 0, -Math.PI / 2);
  step(s, 1);
  assert(s.damageEvents.every((e) => e.source === "floor impact"));
  s.dispose();
});
test("ground damage occurs only once across all parts in one uninterrupted fall", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  s.control = () => {};
  for (const rb of Object.values(f.bodies)) {
    const p = rb.translation();
    rb.setTranslation({ x: p.x, y: p.y + 2, z: p.z }, true);
    rb.setLinvel({ x: 0, y: -6, z: 0 }, true);
  }
  step(s, 5);
  const events = s.damageEvents.filter((e) => e.source === "floor impact");
  assert(events.length > 0, "a hard uncontrolled landing should cause damage");
  assert.equal(events.length, 1);
  assert(events.every((e) => !/Leg|foot/.test(e.part)));
  s.dispose();
});
test("physical impulse displaces an active attack without canceling it", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  step(s, 1);
  const a = defaultAttack();
  a.duration = 3;
  f.active = { attack: a, start: s.time, hit: false, id: 1 };
  const z = f.bodies.upperTorso.translation().z;
  f.bodies.upperTorso.applyImpulse({ x: 0, y: 0, z: 100 }, true);
  step(s, 0.15);
  assert.equal(f.active?.id, 1);
  assert(Math.abs(f.bodies.upperTorso.translation().z - z) > 0.02);
  s.dispose();
});
test("strong external force can topple a robot and recovery can stand it up again", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  step(s, 2);
  f.bodies.upperTorso.applyImpulse({ x: 0, y: 0, z: 220 }, true);
  let fell = false,
    recovered = false;
  for (let i = 0; i < 120 * 30; i++) {
    s.step();
    fell ||= f.fall;
    if (fell && !f.fall) {
      recovered = true;
      break;
    }
  }
  assert(fell, "external force must be able to cause a fall");
  assert(recovered, "recovery must regain standing");
  s.dispose();
});
test("walking toward a distant opponent does not cause pendulum falls", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0),
    control = s.control.bind(s);
  const target = {
    hp: 100,
    bodies: { lowerTorso: { translation: () => ({ x: 0, y: 1, z: 4 }) } },
  };
  s.control = (actor) => control(actor, target);
  let minHeight = Infinity;
  for (let i = 0; i < 1440; i++) {
    s.step();
    assert.equal(f.fall, false);
    minHeight = Math.min(minHeight, f.bodies.lowerTorso.translation().y);
  }
  assert(
    f.bodies.lowerTorso.translation().z > 2,
    "robot must actually approach",
  );
  assert(minHeight > 0.85, "walking must not collapse into deep crouches");
  assert.equal(f.hp, 100);
  s.dispose();
});
test("balanced default match finishes and loser stays passive while winner stops attacking", () => {
  const s = new Simulation(),
    a = newRobot("A"),
    b = newRobot("B");
  b.attacks = [defaultAttack("Left straight", "L")];
  s.add(a, -1.4, 0, Math.PI / 2);
  s.add(b, 1.4, 0, -Math.PI / 2);
  while (s.time < 360 && !s.finished) s.step();
  assert(s.finished, "match must resolve");
  const finish = s.time;
  assert(finish > 60, "ordinary hits must not end the match in seconds");
  const loser = s.fighters.find((f) => f.hp === 0),
    winner = s.winner;
  assert(loser);
  assert.equal(winner.active, null);
  const serial = winner.serial;
  step(s, 8);
  assert.equal(winner.serial, serial);
  assert(winner.hp > 0);
  assert(
    winner.bodies.lowerTorso.translation().y > 0.85,
    "winner should retain active standing control",
  );
  assert.equal(loser.active, null);
  assert(
    loser.bodies.lowerTorso.translation().y < 0.7,
    "passive loser should collapse",
  );
  console.log(
    `Balanced match: ${finish.toFixed(2)} seconds, ${s.damageEvents.length} damage events`,
  );
  s.dispose();
});

for (const cls of ["Light", "Heavy", "Ultra Heavy", null]) {
  test(`head detachment is restricted to lethal heavy-family attacks: ${cls}`, () => {
    const s = new Simulation(),
      f = s.add(newRobot(), 0, 0, 0);
    s.add(newRobot(), 3, 0, 0);
    const point = new THREE.Vector3().copy(f.bodies.head.translation());
    s.damage(f, "head", 2, "nonlethal", new THREE.Vector3(), point, cls);
    assert(!f.headDetached);
    s.damage(
      f,
      "head",
      100,
      cls ? "attack" : "floor impact",
      new THREE.Vector3(0, 0, 5),
      point,
      cls,
    );
    assert.equal(!!f.headDetached, cls === "Heavy" || cls === "Ultra Heavy");
    step(s, 0.1);
    assert.equal(f.hp, 0);
    s.dispose();
  });
}
test("ultra heavy topples an upright physical opponent and permits recovery", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  step(s, 2);
  const a = defaultAttack();
  a.class = "Ultra Heavy";
  s.strike(
    f,
    "upperTorso",
    10,
    a,
    new THREE.Vector3(0, 0.16, B.classes[a.class].impulse),
    new THREE.Vector3().copy(f.bodies.upperTorso.translation()),
  );
  let fell = false,
    recovered = false;
  for (let i = 0; i < 3600; i++) {
    s.step();
    fell ||= f.fall;
    if (fell && !f.fall) {
      recovered = true;
      break;
    }
  }
  assert(fell);
  assert(recovered);
  assert(f.hp > 0);
  s.dispose();
});
test("end fight clears attacks, declares no winner, and preserves active standing", () => {
  const s = new Simulation();
  const f = s.add(newRobot(), 0, 0, 0);
  f.active = { attack: defaultAttack(), start: 0, hit: false };
  s.stop();
  step(s, 3);
  assert(s.finished && s.aborted);
  assert(!s.winner);
  assert.equal(f.active, null);
  assert.equal(f.hp, 100);
  assert(f.bodies.lowerTorso.translation().y > 0.9);
  s.dispose();
});
test("lower torso animation physically rotates the whole robot", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  step(s, 1);
  const a = defaultAttack();
  a.duration = 4;
  a.animationWeight = 1;
  a.keys = [0, 1, 2, 3, 4].map((t) => ({
    t,
    pose: {
      lowerTorso: [0, t <= 2 ? (t * Math.PI) / 2 : ((t - 4) * Math.PI) / 2, 0],
    },
  }));
  f.active = { attack: a, start: s.time, yaw: 0, hit: false };
  step(s, 1);
  const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(
    f.bodies.lowerTorso.rotation(),
  );
  console.log("root spin at 1 second", direction.toArray());
  assert(direction.x > 0.65, "root must follow the requested quarter-turn");
  f.bodies.upperTorso.applyImpulse({ x: 0, y: 0, z: 180 }, true);
  const pos = f.bodies.upperTorso.translation().z;
  step(s, 0.2);
  assert(f.active);
  assert(Math.abs(f.bodies.upperTorso.translation().z - pos) > 0.1);
  s.dispose();
});
test("load-aware motors lift a hammer with the configured lighter physical mass", () => {
  const s = new Simulation(),
    r = newRobot();
  const shape = {
    id: "hammer",
    kind: "cube",
    part: "handR",
    position: [0, 0, 0.45],
    rotation: [0, 0, 0],
    scale: [0.3, 0.3, 0.3],
    color: "#888888",
  };
  r.weapon = { shapes: [shape] };
  const f = s.add(r, 0, 0, 0);
  step(s, 1);
  const a = defaultAttack();
  a.duration = 4;
  a.keys = [
    { t: 0, pose: {} },
    { t: 1, pose: { upperArmR: [-1.3, 0, 0], lowerArmR: [-0.4, 0, 0] } },
    { t: 4, pose: { upperArmR: [-1.3, 0, 0], lowerArmR: [-0.4, 0, 0] } },
  ];
  f.active = { attack: a, start: s.time, hit: false, yaw: 0 };
  step(s, 2);
  console.log(
    "hammer hand height",
    f.bodies.handR.translation().y,
    "mass",
    f.weaponMass,
  );
  assert(
    Math.abs(
      f.weaponMass - shapeVolume(shape) * B.density * B.weaponMassScale,
    ) < 0.001,
  );
  assert(
    f.bodies.handR.translation().y > 1.15,
    "robot should lift the hammer above waist height",
  );
  s.dispose();
});

for (const part of ["head", "lowerLegR"]) {
  test(`a well-placed heavy ${part} impact can topple a standing robot`, () => {
    const s = new Simulation(),
      f = s.add(newRobot(), 0, 0, 0);
    step(s, 2);
    const a = defaultAttack();
    a.class = "Heavy";
    s.strike(
      f,
      part,
      5,
      a,
      new THREE.Vector3(B.classes.Heavy.impulse, 0, 0),
      new THREE.Vector3().copy(f.bodies[part].translation()),
    );
    let fell = false;
    for (let i = 0; i < 480; i++) {
      s.step();
      fell ||= f.fall;
    }
    assert(fell);
    assert(f.hp > 0);
    assert(!f.headDetached);
    s.dispose();
  });
}

test("lighter weapons track authored poses better while retaining wielding strength", () => {
  const originalScale = B.weaponMassScale;
  const results = [];
  try {
    for (const scale of [1, originalScale]) {
      B.weaponMassScale = scale;
      const s = new Simulation(),
        r = newRobot();
      r.weapon = {
        shapes: [
          {
            id: "tracking-hammer",
            kind: "cube",
            part: "handR",
            position: [0, 0, 0.45],
            rotation: [0, 0, 0],
            scale: [0.3, 0.3, 0.3],
            color: "#888888",
          },
        ],
      };
      const f = s.add(r, 0, 0, 0);
      step(s, 1);
      const a = defaultAttack();
      a.duration = 4;
      const pose = { upperArmR: [-1.3, 0, 0], lowerArmR: [-0.4, 0, 0] };
      a.keys = [
        { t: 0, pose: {} },
        { t: 1, pose },
        { t: 4, pose },
      ];
      f.active = { attack: a, start: s.time, hit: false, yaw: 0 };
      let error = 0,
        samples = 0;
      for (let i = 0; i < 360; i++) {
        s.step();
        if (i < 120) continue;
        for (const [id, parent] of [
          ["upperArmR", "upperTorso"],
          ["lowerArmR", "upperArmR"],
        ]) {
          const relative = new THREE.Quaternion()
            .copy(f.bodies[parent].rotation())
            .invert()
            .multiply(new THREE.Quaternion().copy(f.bodies[id].rotation()));
          const desired = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(...pose[id]),
          );
          error += relative.angleTo(desired);
          samples++;
        }
      }
      results.push({
        error: error / samples,
        mass: f.weaponMass,
        strength: f.loadStrength.handR,
      });
      s.dispose();
    }
  } finally {
    B.weaponMassScale = originalScale;
  }
  console.log("Weapon tracking comparison", results);
  assert.equal(results[0].strength, results[1].strength);
  assert(Math.abs(results[1].mass / results[0].mass - 0.25) < 0.0001);
  assert(
    results[1].error < results[0].error * 0.9,
    "lighter mass should reduce average joint pose error",
  );
});

for (const hz of [60, 90, 120]) {
  test(`standing and walking stay physical at ${hz} Hz`, () => {
    const s = new Simulation({ physicsHz: hz }),
      f = s.add(newRobot(), 0, 0, 0);
    for (let i = 0; i < hz * 2; i++) s.step();
    assert(Math.abs(s.time - 2) < 0.00001);
    assert(Math.abs(s.world.timestep - s.dt) < 1e-8);
    assert(f.bodies.lowerTorso.translation().y > 0.85);
    assert(!f.fall);
    const control = s.control.bind(s),
      target = {
        hp: 100,
        bodies: { lowerTorso: { translation: () => ({ x: 0, y: 1, z: 4 }) } },
      };
    s.control = (actor) => control(actor, target);
    for (let i = 0; i < hz * 8; i++) {
      s.step();
      assert(!f.fall, "walking should retain balance");
    }
    assert(f.bodies.lowerTorso.translation().z > 1.5);
    assert.equal(f.hp, 100);
    s.setPhysicsHz(hz === 60 ? 120 : 60);
    const time = s.time;
    s.step();
    assert(Math.abs(s.time - time - s.dt) < 1e-9);
    assert.throws(() => s.setPhysicsHz(30));
    s.dispose();
  });
}
test("sword and shield colliders attach to different bodies and share no attachment restriction", () => {
  const s = new Simulation(),
    r = newRobot();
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
  const f = s.add(r, 0, 0, 0);
  s.step();
  const weapons = [...s.meta.values()].filter(
    (m) => m.f === f && m.kind === "weapon",
  );
  assert.deepEqual(weapons.map((m) => m.part).sort(), ["handL", "handR"]);
  assert(f.loadStrength.handL > 0 && f.loadStrength.handR > 0);
  s.dispose();
});

test("an attack only activates weapons on the designated attachment", () => {
  for (const attachment of ["handR", "handL"]) {
    const s = new Simulation(),
      r = newRobot(),
      other = newRobot();
    r.attacks = [];
    other.attacks = [];
    r.weapon = {
      shapes: [
        {
          id: "blade",
          kind: "cube",
          part: "handR",
          position: [0, 0, 0.3],
          rotation: [0, 0, 0],
          scale: [0.4, 0.4, 0.7],
          color: "#999999",
        },
      ],
    };
    const f = s.add(r, -0.17, 0, Math.PI / 2);
    s.add(other, 0.17, 0, -Math.PI / 2);
    const a = defaultAttack("Weapon selection");
    a.duration = 5;
    a.keys = [{ t: 0, pose: {} }];
    a.damaging = [`weapon:${attachment}`];
    f.active = { attack: a, start: 0, hit: false, id: 1, yaw: f.yaw };
    step(s, 0.2);
    const count = s.damageEvents.filter((e) => e.source === a.name).length;
    assert.equal(count, attachment === "handR" ? 1 : 0);
    s.dispose();
  }
});

test("chain links are free dynamic bodies with smooth collision and a rigid flail head", async () => {
  const { weaponMass } = await import("../src/physics.js");
  const { CHAIN } = await import("../src/attachments.js");
  const s = new Simulation(),
    r = newRobot();
  r.attacks = [];
  const chain = {
    id: "chain",
    kind: "chain",
    part: "handR",
    position: [0, 0.1, 0.2],
    rotation: [0, 0, Math.PI / 2],
    scale: [0.16, 0.16, 0.16],
    color: "#888888",
    links: 6,
  };
  const tip = {
    id: "tip",
    kind: "sphere",
    part: "handR",
    chainId: "chain",
    position: [0, -0.06, 0],
    rotation: [0, 0, 0],
    scale: [0.18, 0.18, 0.18],
    color: "#888888",
  };
  r.weapon = { shapes: [tip, chain] }; // File order must not affect chain-end attachments.
  const f = s.add(r, 0, 0, 0),
    links = f.chainLinks.chain;
  assert.equal(links.length, 6);
  assert(links.every((b) => b.isDynamic()));
  assert.equal(links[0].numColliders(), 1);
  assert.equal(links.at(-1).numColliders(), 2);
  assert.equal(s.world.maxCcdSubsteps, B.chainCcdSubsteps);
  assert(Math.abs(links[0].collider(0).friction() - B.chainFriction) < 1e-7);
  step(s, 0.05);
  const mass = [...Object.values(f.bodies), ...links].reduce(
    (n, b) => n + b.mass(),
    0,
  );
  assert(
    Math.abs(
      mass -
        PARTS.reduce((n, p) => n + p.mass, 0) -
        weaponMass(chain) -
        weaponMass(tip),
    ) < 0.001,
  );
  const first = new THREE.Vector3().copy(links.at(-1).translation());
  step(s, 0.8);
  assert(
    first.distanceTo(new THREE.Vector3().copy(links.at(-1).translation())) >
      0.04,
    "gravity should swing the chain from its static preview pose",
  );
  assert.equal(f.hp, 100, "an idle chain causes no HP damage");
  assert.equal(Object.keys(f.bodies).length, 16);
  assert(
    f.bodies.lowerTorso.translation().y > 0.85,
    "a lightweight flail should not collapse its holder",
  );
  s.dispose();
});

test("multi-hit physical contact cannot damage repeatedly within the same physics frame", () => {
  const s = new Simulation(),
    r = newRobot();
  r.attacks = [];
  const f = s.add(r, -0.17, 0, Math.PI / 2),
    g = s.add(r, 0.17, 0, -Math.PI / 2);
  const a = defaultAttack("Multi contact");
  a.duration = 5;
  a.hitCount = 3;
  a.keys = [{ t: 0, pose: {} }];
  a.damaging = PARTS.map((p) => p.id);
  f.active = { attack: a, start: 0, hit: false, id: 1 };
  s.step();
  const events = s.damageEvents.filter((e) => e.source === a.name);
  assert.equal(events.length, 1);
  assert.equal(f.active.hits, 1);
  assert.equal(f.active.hit, false);
  assert(g.hp < 100);
  s.dispose();
});

for (const physicsHz of [60, 120]) {
  test(`a long chain crossing an opponent resolves contact without launching it at ${physicsHz} Hz`, () => {
    const s = new Simulation({ physicsHz });
    const r = newRobot();
    r.attacks = [];
    r.weapon = {
      shapes: [
        {
          id: "stress-chain",
          kind: "chain",
          part: "handR",
          position: [0, 0.4, 0],
          rotation: [0, 0, Math.PI / 2],
          scale: [0.22, 0.22, 0.22],
          color: "#888888",
          links: 24,
        },
      ],
    };
    const holder = s.add(r, 0, 0, 0);
    const victim = s.add({ ...newRobot(), attacks: [] }, 1.3, 0, 0);
    let contacts = 0,
      peakSpeed = 0,
      peakHeight = 0;
    for (let i = 0; i < physicsHz * 5; i++) {
      s.step();
      for (const id of ["head", "upperTorso", "lowerTorso"]) {
        const rb = victim.bodies[id];
        peakSpeed = Math.max(
          peakSpeed,
          new THREE.Vector3().copy(rb.linvel()).length(),
        );
        peakHeight = Math.max(peakHeight, rb.translation().y);
      }
      s.world.colliders.forEach((c) => {
        if (s.meta.get(c.handle)?.chain)
          s.world.contactPairsWith(c, (other) => {
            if (s.meta.get(other.handle)?.f === victim) contacts++;
          });
      });
    }
    assert(contacts > 20, "the test must exercise chain/opponent collisions");
    assert(peakSpeed < 4, `unexpected victim launch speed: ${peakSpeed}`);
    assert(peakHeight < 2.4, `unexpected victim launch height: ${peakHeight}`);
    assert(holder.chainLinks["stress-chain"].every((rb) => rb.isDynamic()));
    assert.equal(victim.hp, 100, "idle chains must not cause attack damage");
    console.log("Long-chain contact stability", {
      physicsHz,
      contacts,
      peakSpeed,
      peakHeight,
    });
    s.dispose();
  });
}

test("a three-hit execution damages on three separated physical impacts and rearms on a new execution", () => {
  const s = new Simulation(),
    r = newRobot();
  r.attacks = [];
  const f = s.add(r, -0.17, 0, Math.PI / 2),
    g = s.add(r, 0.17, 0, -Math.PI / 2);
  s.control = () => {};
  const original = new Map(
    [...Object.values(f.bodies), ...Object.values(g.bodies)].map((b) => [
      b.handle,
      { p: { ...b.translation() }, q: { ...b.rotation() } },
    ]),
  );
  const reset = (fighter, offset = 0) => {
    for (const rb of Object.values(fighter.bodies)) {
      const o = original.get(rb.handle);
      rb.setTranslation({ ...o.p, x: o.p.x + offset }, true);
      rb.setRotation(o.q, true);
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      rb.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  };
  const a = defaultAttack("Triple impact");
  a.hitCount = 3;
  a.duration = 5;
  a.damaging = PARTS.map((p) => p.id);
  f.active = { attack: a, start: 0, hit: false, id: 1 };
  for (let hit = 0; hit < 4; hit++) {
    reset(f);
    reset(g);
    step(s, 0.025);
    if (hit < 3) {
      assert.equal(f.active.hits, hit + 1);
      assert.equal(
        s.damageEvents.filter((e) => e.source === a.name).length,
        hit + 1,
      );
    } else
      assert.equal(s.damageEvents.filter((e) => e.source === a.name).length, 3);
    reset(f);
    reset(g, 3);
    step(s, 0.75);
  }
  assert.equal(f.active.hit, true);
  f.active = { attack: a, start: s.time, hit: false, id: 2 };
  reset(f);
  reset(g);
  step(s, 0.025);
  assert.equal(s.damageEvents.filter((e) => e.source === a.name).length, 4);
  assert.equal(f.active.hits, 1);
  s.dispose();
});

test("nonuniform chain preview and combat visuals agree with independent physical link transforms", async () => {
  const { RobotVisual, shapeMesh } = await import("../src/visuals.js");
  const s = new Simulation(),
    r = newRobot();
  r.attacks = [];
  const shape = {
    id: "chain",
    kind: "chain",
    part: "handR",
    position: [0.1, 0, 0.2],
    rotation: [0.2, 0.4, 0.1],
    scale: [0.12, 0.2, 0.18],
    color: "#888888",
    links: 4,
  };
  r.weapon = { shapes: [shape] };
  const f = s.add(r, 0.4, -0.7, 0.5);
  const view = { group: new THREE.Group(), parts: {}, shapes: {}, data: r };
  for (const p of PARTS) {
    const group = new THREE.Group();
    group.position.copy(f.bodies[p.id].translation());
    group.quaternion.copy(f.bodies[p.id].rotation());
    view.group.add(group);
    view.parts[p.id] = { group, mat: { color: new THREE.Color() } };
  }
  const chain = shapeMesh(shape);
  view.shapes.chain = chain;
  view.parts.handR.group.add(chain);
  view.group.updateMatrixWorld(true);
  for (let i = 0; i < shape.links; i++)
    assert(
      chain.children[i]
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(
          new THREE.Vector3().copy(f.chainLinks.chain[i].translation()),
        ) < 1e-6,
    );
  step(s, 0.4);
  RobotVisual.prototype.sync.call(view, f, s.time);
  view.group.updateMatrixWorld(true);
  for (let i = 0; i < shape.links; i++) {
    const mesh = chain.children[i],
      rb = f.chainLinks.chain[i];
    assert(
      mesh
        .getWorldPosition(new THREE.Vector3())
        .distanceTo(new THREE.Vector3().copy(rb.translation())) < 1e-6,
    );
    assert(
      mesh
        .getWorldQuaternion(new THREE.Quaternion())
        .angleTo(new THREE.Quaternion().copy(rb.rotation())) < 0.001,
    );
    assert.deepEqual(mesh.scale.toArray(), shape.scale);
  }
  view.group.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  s.dispose();
});

function priorityCombo(weight) {
  const a = defaultAttack("Repeated high strikes");
  a.duration = 2;
  a.animationWeight = weight;
  a.hitCount = 3;
  a.keys = [
    { t: 0, pose: {} },
    ...[
      [0.2, -1.6],
      [0.5, -0.2],
      [0.75, -1.6],
      [1.05, -0.2],
      [1.3, -1.6],
      [2, -1.6],
    ].map(([t, angle]) => ({
      t,
      pose: { upperArmR: [angle, 0, 0], lowerArmR: [-0.4, 0, 0] },
    })),
  ];
  return a;
}

test("maximum priority visibly follows authored limbs while colliders remain physical", async () => {
  const { RobotVisual } = await import("../src/visuals.js");
  const { samplePose } = await import("../src/model.js");
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  const a = priorityCombo(2);
  f.active = { attack: a, start: 0, yaw: 0 };
  const view = {
    parts: Object.fromEntries(
      PARTS.map((p) => [
        p.id,
        { group: new THREE.Group(), mat: { color: new THREE.Color() } },
      ]),
    ),
    shapes: {},
    group: new THREE.Group(),
  };
  const original = { ...f.bodies.upperArmR.rotation() };
  RobotVisual.prototype.sync.call(view, f, 0.75);
  const local = view.parts.upperTorso.group.quaternion
    .clone()
    .invert()
    .multiply(view.parts.upperArmR.group.quaternion);
  const expected = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(...samplePose(a, 0.75).upperArmR),
  );
  assert(local.angleTo(expected) < 1e-6);
  assert.deepEqual({ ...f.bodies.upperArmR.rotation() }, original);
  f.active = null;
  RobotVisual.prototype.sync.call(view, f, 0.8);
  assert(
    view.parts.upperArmR.group.position.distanceTo(
      new THREE.Vector3().copy(f.bodies.upperArmR.translation()),
    ) < 1e-6,
  );
  s.dispose();
});

for (const physicsHz of [60, 120]) {
  test(`maximum-priority kicks with a heavy flail against a sword stay bounded at ${physicsHz} Hz`, () => {
    const s = new Simulation({ physicsHz });
    const r = newRobot();
    r.attacks = [];
    r.weapon = {
      shapes: [
        {
          id: "c",
          kind: "chain",
          part: "handR",
          position: [0, 0.4, 0],
          rotation: [0, 0, Math.PI / 2],
          scale: [0.08, 0.08, 0.08],
          color: "#888888",
          links: 24,
        },
        {
          id: "tip",
          kind: "sphere",
          part: "handR",
          chainId: "c",
          position: [0, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.45, 0.45, 0.45],
          color: "#888888",
        },
      ],
    };
    const f = s.add(r, -0.4, 0, Math.PI / 2);
    const other = newRobot();
    other.attacks = [];
    other.weapon = {
      shapes: [
        {
          id: "s",
          kind: "cube",
          part: "handR",
          position: [0, 0, 0.7],
          rotation: [0, 0, 0],
          scale: [0.14, 0.14, 1.8],
          color: "#888888",
        },
      ],
    };
    const g = s.add(other, 0.4, 0, -Math.PI / 2);
    const sword = [...s.meta.entries()].find(
      ([, meta]) => meta.f === g && meta.shapeId === "s",
    )[0];
    const crossing = new THREE.Vector3()
      .copy(f.chainLinks.c[12].translation())
      .sub(new THREE.Vector3().copy(g.bodies.handR.translation()))
      .applyQuaternion(
        new THREE.Quaternion().copy(g.bodies.handR.rotation()).invert(),
      );
    s.world.getCollider(sword).setTranslationWrtParent(crossing);
    const a = defaultAttack();
    a.duration = 2;
    a.animationWeight = 2;
    a.knockback = false;
    a.hitCount = 3;
    a.keys = [
      { t: 0, pose: {} },
      ...[0.25, 0.85, 1.45].flatMap((t) => [
        {
          t,
          pose: {
            upperLegR: [-1.7, 0, 0.4],
            lowerLegR: [2, 0, 0],
            upperArmR: [-1.8, 0, 1],
          },
        },
        {
          t: t + 0.2,
          pose: {
            upperLegR: [0.5, 0, -0.2],
            lowerLegR: [0, 0, 0],
            upperArmR: [0.6, 0, -1],
          },
        },
      ]),
      { t: 2, pose: {} },
    ];
    let peak = 0,
      weaponContacts = 0,
      rootHeight = 0;
    for (let i = 0; i < physicsHz * 60; i++) {
      if (!f.active) f.active = { attack: a, start: s.time, yaw: f.yaw, id: i };
      s.step();
      rootHeight = Math.max(
        rootHeight,
        f.bodies.lowerTorso.translation().y,
        g.bodies.lowerTorso.translation().y,
      );
      s.world.colliders.forEach((c) => {
        if (s.meta.get(c.handle)?.chain)
          s.world.contactPairsWith(c, (otherCollider) => {
            const meta = s.meta.get(otherCollider.handle);
            if (meta?.f === g && meta.kind === "weapon") weaponContacts++;
          });
      });
      for (const rb of [...Object.values(f.bodies), ...Object.values(g.bodies)])
        peak = Math.max(peak, new THREE.Vector3().copy(rb.linvel()).length());
    }
    console.log("Flail/sword kick stress", {
      physicsHz,
      peak,
      time: s.time,
      weaponContacts,
      rootHeight,
    });
    assert(peak < 15, "constraint impulses must remain bounded");
    assert(weaponContacts > 0, "exercise actual chain/sword contacts");
    assert(
      rootHeight < 3,
      "the attacker must not launch itself high into the arena",
    );
    s.dispose();
  });
}

test("200% priority keeps successive strikes driving after a hit instead of going limp", async () => {
  const { samplePose } = await import("../src/model.js");
  const errors = [];
  for (const weight of [1, 2]) {
    const s = new Simulation(),
      r = newRobot();
    r.attacks = [];
    const f = s.add(r, 0, 0, 0);
    step(s, 1);
    const a = priorityCombo(weight);
    f.active = { attack: a, start: s.time, yaw: 0, hit: false, hits: 1, id: 1 };
    const hit = defaultAttack();
    hit.class = "Heavy";
    s.strike(
      f,
      "head",
      0.1,
      hit,
      new THREE.Vector3(),
      new THREE.Vector3().copy(f.bodies.head.translation()),
    );
    let error = 0;
    for (let i = 0; i < 108; i++) {
      s.step();
      const target = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(...samplePose(a, (i + 1) * s.dt).upperArmR),
      );
      const actual = new THREE.Quaternion()
        .copy(f.bodies.upperTorso.rotation())
        .invert()
        .multiply(new THREE.Quaternion().copy(f.bodies.upperArmR.rotation()));
      error += actual.angleTo(target);
    }
    errors.push(error / 108);
    assert.equal(f.active.id, 1);
    assert.equal(f.active.hits, 1);
    s.dispose();
  }
  console.log("Post-hit combo tracking error (100%,200%)", errors);
  assert(
    errors[1] < errors[0] * 0.7,
    "higher priority should measurably improve the later raises",
  );
});

for (const physicsHz of [60, 120]) {
  test(`thin elongated links with a heavy head stay connected during weapon contact at ${physicsHz} Hz`, () => {
    const s = new Simulation({ physicsHz }),
      r = newRobot();
    r.attacks = [];
    r.weapon = {
      shapes: [
        {
          id: "c",
          kind: "chain",
          part: "handR",
          position: [0, 0.4, 0],
          rotation: [0, 0, Math.PI / 2],
          scale: [0.025, 0.22, 0.025],
          color: "#888888",
          links: 16,
        },
        {
          id: "tip",
          kind: "sphere",
          part: "handR",
          chainId: "c",
          position: [0, -0.1, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          color: "#888888",
        },
      ],
    };
    const f = s.add(r, -0.4, 0, Math.PI / 2),
      other = newRobot();
    other.attacks = [];
    other.weapon = {
      shapes: [
        {
          id: "s",
          kind: "cube",
          part: "handR",
          position: [0, 0, 0.7],
          rotation: [0, 0, 0],
          scale: [0.2, 0.2, 1.8],
          color: "#888888",
        },
      ],
    };
    const g = s.add(other, 0.4, 0, -Math.PI / 2);
    const handle = [...s.meta].find(
      ([, m]) => m.f === g && m.shapeId === "s",
    )[0];
    s.world
      .getCollider(handle)
      .setTranslationWrtParent(
        new THREE.Vector3()
          .copy(f.chainLinks.c[8].translation())
          .sub(new THREE.Vector3().copy(g.bodies.handR.translation()))
          .applyQuaternion(
            new THREE.Quaternion().copy(g.bodies.handR.rotation()).invert(),
          ),
      );
    let contacts = 0,
      gap = 0,
      speed = 0;
    for (let i = 0; i < physicsHz * 15; i++) {
      s.step();
      for (const bot of [f, g]) {
        for (const rb of Object.values(bot.bodies))
          speed = Math.max(
            speed,
            new THREE.Vector3().copy(rb.linvel()).length(),
          );
        for (const { p } of bot.joints) {
          const par = PARTS.find((part) => part.id === p.parent);
          const a = new THREE.Vector3(...p.a)
            .sub(new THREE.Vector3(...par.p))
            .applyQuaternion(
              new THREE.Quaternion().copy(bot.bodies[p.parent].rotation()),
            )
            .add(new THREE.Vector3().copy(bot.bodies[p.parent].translation()));
          const b = new THREE.Vector3(...p.a)
            .sub(new THREE.Vector3(...p.p))
            .applyQuaternion(
              new THREE.Quaternion().copy(bot.bodies[p.id].rotation()),
            )
            .add(new THREE.Vector3().copy(bot.bodies[p.id].translation()));
          gap = Math.max(gap, a.distanceTo(b));
        }
      }
      s.world.colliders.forEach((c) => {
        if (s.meta.get(c.handle)?.chain)
          s.world.contactPairsWith(c, (o) => {
            if (
              s.meta.get(o.handle)?.f === g &&
              s.meta.get(o.handle)?.kind === "weapon"
            )
              contacts++;
          });
      });
    }
    assert(contacts > 20);
    assert(gap < 0.02, `body joints separated by ${gap}`);
    assert(speed < 6, `unexpected launch speed ${speed}`);
    assert(!s.finished && !s.aborted);
    assert(Math.abs(s.time - 15) < 1e-8);
    s.dispose();
  });
}

for (const count of [1, 3, 10]) {
  test(`a ${count}-hit combo reserves all added knockback for its last registered hit`, () => {
    const s = new Simulation(),
      f = s.add(newRobot(), 0, 0, 0);
    const a = defaultAttack();
    a.class = "Ultra Heavy";
    a.hitCount = count;
    const impulses = [];
    const damage = s.damage.bind(s);
    s.damage = (...args) => {
      impulses.push(args[4].length());
      damage(...args);
    };
    for (let hit = 1; hit <= count; hit++) {
      s.strike(
        f,
        "head",
        0.1,
        a,
        new THREE.Vector3(10, 0, 0),
        new THREE.Vector3(0, 1.7, 0),
        hit,
      );
      if (hit < count) {
        assert.equal(impulses.at(-1), 0);
        assert.equal(f.staggerUntil, 0);
        assert.equal(f.knockdown, null);
      } else {
        assert(
          Math.abs(
            impulses.at(-1) - 10 * (1 + B.comboKnockbackPerHit * (count - 1)),
          ) < 1e-9,
        );
        assert(f.staggerUntil > s.time);
        assert(f.knockdown);
      }
    }
    assert(Math.abs(f.hp - (100 - count * 0.1)) < 1e-9);
    s.dispose();
  });
}

test("disabled combo knockback suppresses the last hit too", () => {
  const s = new Simulation(),
    f = s.add(newRobot(), 0, 0, 0);
  const a = defaultAttack();
  a.class = "Ultra Heavy";
  a.hitCount = 3;
  a.knockback = false;
  let impulse;
  s.damage = (...args) => {
    impulse = args[4];
  };
  s.strike(
    f,
    "head",
    1,
    a,
    new THREE.Vector3(10, 0, 0),
    new THREE.Vector3(0, 1.7, 0),
    3,
  );
  assert.equal(impulse.length(), 0);
  assert.equal(f.staggerUntil, 0);
  assert.equal(f.knockdown, null);
  s.dispose();
});

test("maximum priority with knockback off remains a dynamic ragdoll affected by outside forces", () => {
  const s = new Simulation(),
    r = newRobot();
  r.attacks = [];
  const f = s.add(r, 0, 0, 0);
  step(s, 1);
  const a = priorityCombo(2);
  a.knockback = false;
  f.active = { attack: a, start: s.time, yaw: 0, hit: false, id: 1 };
  step(s, 0.2);
  const before = f.bodies.upperTorso.translation().z;
  f.bodies.upperTorso.applyImpulse({ x: 0, y: 0, z: 180 }, true);
  step(s, 0.08);
  assert(Math.abs(f.bodies.upperTorso.translation().z - before) > 0.1);
  assert.equal(f.active.id, 1);
  assert(Object.values(f.bodies).every((b) => b.isDynamic()));
  s.dispose();
});

for (const attackClass of ["Light", "Medium", "Heavy", "Ultra Heavy"])
  test(`knockback off preserves damage without strike impulses or scripted toppling: ${attackClass}`, () => {
    const s = new Simulation(),
      r = newRobot();
    r.attacks = [];
    s.add(r, -2, 0, 0);
    const f = s.add(r, 2, 0, 0);
    step(s, 0.1);
    const a = defaultAttack();
    a.class = attackClass;
    a.knockback = false;
    const before = new Map(
      Object.entries(f.bodies).map(([id, rb]) => [
        id,
        { v: { ...rb.linvel() }, w: { ...rb.angvel() } },
      ]),
    );
    s.strike(
      f,
      "head",
      1,
      a,
      new THREE.Vector3(0, 0, 65),
      new THREE.Vector3().copy(f.bodies.head.translation()),
    );
    s.strike(
      f,
      "lowerLegR",
      1,
      a,
      new THREE.Vector3(0, 0, 65),
      new THREE.Vector3().copy(f.bodies.lowerLegR.translation()),
    );
    assert.equal(f.hp, 98);
    assert.equal(f.staggerUntil, 0);
    assert.equal(f.knockdown, null);
    for (const [id, rb] of Object.entries(f.bodies)) {
      assert.deepEqual({ ...rb.linvel() }, before.get(id).v);
      assert.deepEqual({ ...rb.angvel() }, before.get(id).w);
    }
    s.dispose();
  });

test("knockback off also removes final-blow impulse without removing knockout effects", () => {
  const s = new Simulation(),
    r = newRobot();
  r.attacks = [];
  s.add(r, -2, 0, 0);
  const f = s.add(r, 2, 0, 0);
  step(s, 0.1);
  const a = defaultAttack();
  a.class = "Ultra Heavy";
  a.knockback = false;
  f.hp = 0.5;
  const before = { ...f.bodies.head.linvel() };
  s.strike(
    f,
    "head",
    1,
    a,
    new THREE.Vector3(0, 0, 65),
    new THREE.Vector3().copy(f.bodies.head.translation()),
  );
  assert.equal(f.hp, 0);
  assert.equal(f.headDetached, true);
  assert.equal(s.finished, true);
  assert(s.slow > 0);
  assert.equal(f.knockdown, null);
  assert.deepEqual({ ...f.bodies.head.linvel() }, before);
  s.dispose();
});
