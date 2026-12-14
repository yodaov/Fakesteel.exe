import { Quaternion, Euler } from "three";
import { CHAIN, SIDES } from "./attachments.js";
// All gameplay tuning lives here. Units: metres, kilograms, seconds, radians.
export const BALANCE = {
  hp: 100,
  density: 330,
  // Weapons retain collision/inertia, but use 25% of their former physical mass.
  weaponMassScale: 0.25,
  chainLinearDamping: 1.2,
  chainAngularDamping: 2.5,
  chainFriction: 0.05,
  chainSolverIterations: 2,
  chainCcdSubsteps: 2,
  chainInertiaFloor: 0.0002,
  chainMinimumSolverHz: 120,
  chainJointSlackRatio: 0.15,
  chainJointMaxSlack: 0.015,
  comboKnockbackPerHit: 0.06,
  dt: 1 / 120,
  arena: 10,
  gravity: 9.81,
  walkSpeed: 0.65,
  retreatSpeed: 0.325,
  separation: 2.25,
  globalCooldown: 1.9,
  speedReduction: 0.65,
  powerScale: 0.009,
  defenseScale: 0.014,
  head: 1.45,
  temple: 1.95,
  chin: 1.8,
  joint: 1.35,
  fallen: 1.4,
  groundThreshold: 3.4,
  groundScale: 1.25,
  groundMax: 12,
  finalImpulse: 4.2,
  slowMotion: 0.24,
  slowSeconds: 1.6,
  rootAttackK: 520,
  rootAttackD: 65,
  rootAttackTorque: 500,
  animationWeightMax: 2,
  animationVelocityCap: 4,
  staggerSeconds: 0.9,
  staggerStrength: 0.08,
  headTorqueScale: 0.65,
  sweepTorqueScale: 1.8,
  weaponStrengthCap: 30,
  knockdownTorque: 230,
  weaponStrengthPerKg: 0.65,
  motorK: 105,
  motorD: 9,
  supportTorque: 350,
  balanceK: 400,
  balanceD: 100,
  gaitPeriod: 0.9,
  stepLift: 0.11,
  stepLead: 0.4,
  recoveryTorque: 480,
  recoveryK: 600,
  recoveryD: 80,
  tractionGain: 12,
  tractionMax: 4,
  classes: {
    Light: { damage: 4, impulse: 7, cooldown: 3.2 },
    Medium: { damage: 6, impulse: 12, cooldown: 5.2 },
    Heavy: { damage: 9.5, impulse: 38, cooldown: 13 },
    "Ultra Heavy": { damage: 15, impulse: 65, cooldown: 28 },
  },
};
// Joint anchors and rest centres define a single immutable standardized rig.
export function animationDrive(weight = 0.5, disruption = 1) {
  const value = clamp(weight, 0, BALANCE.animationWeightMax);
  const overdrive = Math.max(0, value - 1);
  const influence = Math.min(value, 1) * 2;
  return {
    influence,
    dampingInfluence: value <= 1 ? influence : Math.sqrt(2 * influence),
    poseBlend: Math.min(1, value * 2),
    standing: clamp((1 - value) * 2, 0, 1),
    // Above 100%, ordinary stagger no longer turns the pose motors limp.
    disruption: disruption + overdrive * (1 - disruption),
  };
}
export const PARTS = [
  {
    id: "lowerTorso",
    label: "Lower torso",
    p: [0, 1.06, 0],
    s: [0.32, 0.24, 0.24],
    mass: 8,
  },
  {
    id: "upperTorso",
    label: "Upper torso",
    parent: "lowerTorso",
    p: [0, 1.36, 0],
    a: [0, 1.18, 0],
    s: [0.48, 0.36, 0.27],
    mass: 13,
  },
  {
    id: "neck",
    label: "Neck",
    parent: "upperTorso",
    p: [0, 1.6, 0],
    a: [0, 1.55, 0],
    s: [0.12, 0.12, 0.12],
    mass: 1,
  },
  {
    id: "head",
    label: "Head",
    parent: "neck",
    p: [0, 1.79, 0],
    a: [0, 1.66, 0],
    s: [0.25, 0.27, 0.24],
    mass: 5,
  },
  ...["L", "R"].flatMap((side, i) => {
    const x = i ? 1 : -1;
    return [
      {
        id: `upperArm${side}`,
        label: `${side} upper arm`,
        parent: "upperTorso",
        p: [x * 0.35, 1.35, 0],
        a: [x * 0.28, 1.49, 0],
        s: [0.15, 0.29, 0.16],
        mass: 2.5,
      },
      {
        id: `lowerArm${side}`,
        label: `${side} lower arm`,
        parent: `upperArm${side}`,
        p: [x * 0.39, 1.08, 0],
        a: [x * 0.39, 1.21, 0],
        s: [0.13, 0.26, 0.14],
        mass: 1.8,
        hinge: true,
        limits: [-2.55, 0.08],
      },
      {
        id: `hand${side}`,
        label: `${side} hand`,
        parent: `lowerArm${side}`,
        p: [x * 0.39, 0.88, 0.02],
        a: [x * 0.39, 0.95, 0],
        s: [0.15, 0.15, 0.18],
        mass: 0.7,
      },
      {
        id: `upperLeg${side}`,
        label: `${side} thigh`,
        parent: "lowerTorso",
        p: [x * 0.115, 0.79, 0],
        a: [x * 0.115, 0.95, 0],
        s: [0.17, 0.34, 0.19],
        mass: 6,
      },
      {
        id: `lowerLeg${side}`,
        label: `${side} shin`,
        parent: `upperLeg${side}`,
        p: [x * 0.115, 0.44, 0],
        a: [x * 0.115, 0.62, 0],
        s: [0.145, 0.34, 0.16],
        mass: 4,
        hinge: true,
        limits: [-0.08, 2.55],
      },
      {
        id: `foot${side}`,
        label: `${side} foot`,
        parent: `lowerLeg${side}`,
        p: [x * 0.115, 0.14, 0.075],
        a: [x * 0.115, 0.26, 0],
        s: [0.21, 0.18, 0.4],
        mass: 1.5,
      },
    ];
  }),
].map((p) => ({
  ...p,
  mass: p.s.reduce((volume, side) => volume * side, 1) * BALANCE.density,
}));
export const PART_MAP = Object.fromEntries(PARTS.map((p) => [p.id, p]));
export const DAMAGE_PARTS = [
  ...PARTS.map((p) => p.id),
  "kneeL",
  "kneeR",
  "elbowL",
  "elbowR",
  "weapon",
  ...PARTS.map((p) => `weapon:${p.id}`),
];
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function defaultAttack(name = "Straight", side = "R") {
  return {
    id: uid(),
    name,
    class: "Light",
    duration: 0.85,
    animationWeight: 0.5,
    distance: 1.05,
    priority: 1,
    damaging: [`hand${side}`],
    keys: [
      {
        t: 0,
        pose: {
          [`upperArm${side}`]: [-0.65, 0, 0],
          [`lowerArm${side}`]: [-1.3, 0, 0],
        },
      },
      {
        t: 0.28,
        pose: {
          [`upperArm${side}`]: [-1.48, 0, 0],
          [`lowerArm${side}`]: [-0.12, 0, 0],
          upperTorso: [0, side === "R" ? -0.2 : 0.2, 0],
        },
      },
      {
        t: 0.6,
        pose: {
          [`upperArm${side}`]: [-0.7, 0, 0],
          [`lowerArm${side}`]: [-1.2, 0, 0],
        },
      },
      { t: 0.85, pose: {} },
    ],
  };
}
export function newRobot(name = "Untitled robot") {
  return {
    id: uid(),
    name,
    stats: { Defense: 34, Speed: 33, Power: 33 },
    appearance: { colors: {}, textures: {}, shapes: [] },
    weapon: null,
    attacks: [defaultAttack()],
  };
}
export const cooldownFactor = (s) =>
  1 - (BALANCE.speedReduction * clamp(s, 0, 100)) / 100;
export function attackDamage(attack, power, defense, zone = 1, fallen = false) {
  return (
    ((BALANCE.classes[attack.class].damage * (1 + power * BALANCE.powerScale)) /
      (1 + defense * BALANCE.defenseScale)) *
    zone *
    (fallen ? BALANCE.fallen : 1)
  );
}
export function availableAttack(robot, time, globalReady, ready) {
  if (time < globalReady) return null;
  return (
    [...robot.attacks]
      .filter((a) => time >= (ready[a.id] ?? 0))
      .sort((a, b) => b.priority - a.priority)[0] ?? null
  );
}
export function samplePose(attack, t) {
  const keys = attack.keys;
  if (!keys.length) return {};
  let a = keys[0],
    b = keys.at(-1);
  for (let i = 0; i < keys.length - 1; i++)
    if (t >= keys[i].t && t <= keys[i + 1].t) {
      a = keys[i];
      b = keys[i + 1];
      break;
    }
  if (t <= keys[0].t) a = b = keys[0];
  if (t >= keys.at(-1).t) a = b = keys.at(-1);
  const f = a === b ? 0 : clamp((t - a.t) / (b.t - a.t), 0, 1),
    out = {};
  for (const p of PARTS) {
    const x = a.pose[p.id] ?? [0, 0, 0],
      y = b.pose[p.id] ?? [0, 0, 0];
    if (p.hinge) out[p.id] = [x[0] + (y[0] - x[0]) * f, 0, 0];
    else {
      const rotation = new Quaternion().setFromEuler(new Euler(...x));
      rotation.slerp(new Quaternion().setFromEuler(new Euler(...y)), f);
      const e = new Euler().setFromQuaternion(rotation);
      out[p.id] = [e.x, e.y, e.z];
    }
  }
  return out;
}
const finite = (x, min, max) =>
  typeof x === "number" && Number.isFinite(x) && x >= min && x <= max;
function assert(ok, msg) {
  if (!ok) throw new Error(msg);
}
function vector(v, min, max) {
  return (
    Array.isArray(v) && v.length === 3 && v.every((x) => finite(x, min, max))
  );
}
export function validateAttack(a) {
  assert(
    a.hitCount === undefined ||
      (Number.isInteger(a.hitCount) && a.hitCount >= 1 && a.hitCount <= 10),
    "Multi-attack must have 1–10 hits.",
  );
  assert(
    a && typeof a.name === "string" && a.name.length <= 80,
    "Attack needs a name (80 characters maximum).",
  );
  assert(Object.hasOwn(BALANCE.classes, a.class), "Invalid attack class.");
  assert(
    a.animationWeight === undefined ||
      finite(a.animationWeight, 0, BALANCE.animationWeightMax),
    "Animation priority must be 0–200%.",
  );
  assert(
    a.knockback === undefined || typeof a.knockback === "boolean",
    "Attack knockback must be on or off.",
  );
  assert(finite(a.duration, 0.2, 10), "Duration must be 0.2–10 seconds.");
  assert(finite(a.distance, 0.2, 4), "Use distance must be 0.2–4 metres.");
  assert(
    Number.isInteger(a.priority) && a.priority >= 1 && a.priority <= 999,
    "Priority must be 1–999.",
  );
  assert(
    Array.isArray(a.damaging) &&
      a.damaging.length > 0 &&
      a.damaging.every((p) => DAMAGE_PARTS.includes(p)),
    "Choose at least one valid damaging part.",
  );
  assert(
    Array.isArray(a.keys) && a.keys.length >= 1 && a.keys.length <= 200,
    "Attack needs 1–200 keyframes.",
  );
  let prev = -1;
  for (const k of a.keys) {
    assert(
      finite(k.t, 0, a.duration) && k.t > prev,
      "Keyframe times must be unique and ordered within duration.",
    );
    prev = k.t;
    assert(k.pose && typeof k.pose === "object", "Invalid keyframe pose.");
    for (const [p, v] of Object.entries(k.pose))
      assert(
        Object.hasOwn(PART_MAP, p) && vector(v, -Math.PI, Math.PI),
        "Invalid pose rotation.",
      );
  }
  return a;
}
export function validateShape(s) {
  assert(
    s && typeof s.id === "string" && s.id.length > 0 && s.id.length <= 128,
    "Shape needs a unique ID.",
  );
  assert(
    s &&
      [
        "cube",
        "sphere",
        "cylinder",
        "cone",
        "capsule",
        "wedge",
        "chain",
      ].includes(s.kind),
    "Unknown primitive.",
  );
  assert(Object.hasOwn(PART_MAP, s.part), "Invalid attachment.");
  assert(
    vector(s.position, -3, 3) &&
      vector(s.rotation, -Math.PI * 2, Math.PI * 2) &&
      vector(s.scale, 0.02, 2),
    "Invalid shape transform.",
  );
  assert(/^#[0-9a-f]{6}$/i.test(s.color), "Invalid shape color.");
  if (s.kind === "chain")
    assert(
      Number.isInteger(s.links) && s.links >= 1 && s.links <= CHAIN.maxLinks,
      "Chain must contain 1–32 links.",
    );
  assert(
    s.chainId === undefined ||
      (typeof s.chainId === "string" &&
        s.chainId.length > 0 &&
        s.kind !== "chain"),
    "Invalid chain-end attachment.",
  );
  if (s.texture !== undefined) validateTexture(s.texture);
  if (s.decals !== undefined) validateDecals(s.decals);
  return s;
}
function validateTexture(t) {
  assert(
    typeof t === "string" &&
      /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(t) &&
      t.length < 400000,
    "Invalid paint or image texture.",
  );
}
function validateDecals(d) {
  assert(
    d && typeof d === "object" && !Array.isArray(d),
    "Invalid surface images.",
  );
  for (const [side, t] of Object.entries(d)) {
    assert(Object.hasOwn(SIDES, side), "Invalid image side.");
    validateTexture(t);
  }
}
function validateAttachments(shapes) {
  assert(
    shapes.filter((s) => s.kind === "chain").reduce((n, s) => n + s.links, 0) <=
      CHAIN.maxRobotLinks,
    "At most 96 physical chain links per robot.",
  );
  for (const s of shapes)
    if (s.chainId !== undefined) {
      assert(
        shapes.some(
          (c) => c.id === s.chainId && c.kind === "chain" && c.part === s.part,
        ),
        "Chain-end shape must reference a chain on the same body part.",
      );
    }
}
export function validateAppearance(a) {
  assert(
    a &&
      a.colors &&
      a.textures &&
      Array.isArray(a.shapes) &&
      a.shapes.length <= 100,
    "Invalid appearance.",
  );
  for (const [p, c] of Object.entries(a.colors))
    assert(
      Object.hasOwn(PART_MAP, p) && /^#[0-9a-f]{6}$/i.test(c),
      "Invalid body color.",
    );
  for (const [p, t] of Object.entries(a.textures))
    assert(
      Object.hasOwn(PART_MAP, p) &&
        typeof t === "string" &&
        t.startsWith("data:image/png;base64,") &&
        t.length < 400000,
      "Invalid paint texture.",
    );
  a.shapes.forEach(validateShape);
  validateAttachments(a.shapes);
  if (a.decals !== undefined) {
    assert(
      a.decals && typeof a.decals === "object" && !Array.isArray(a.decals),
      "Invalid body surface images.",
    );
    for (const [part, sides] of Object.entries(a.decals)) {
      assert(Object.hasOwn(PART_MAP, part), "Invalid image body part.");
      validateDecals(sides);
    }
  }
  assert(
    new Set(a.shapes.map((s) => s.id)).size === a.shapes.length,
    "Duplicate shape IDs.",
  );
  return a;
}
export function validateRobot(r) {
  assert(
    r && typeof r.name === "string" && r.name.length > 0 && r.name.length <= 80,
    "Robot needs a name (1–80 characters).",
  );
  assert(
    r.stats &&
      ["Defense", "Speed", "Power"].every((k) => finite(r.stats[k], 0, 100)) &&
      Object.values(r.stats).reduce((a, b) => a + b, 0) <= 100,
    "Stats must total at most 100.",
  );
  validateAppearance(r.appearance);
  if (r.weapon) {
    assert(
      Array.isArray(r.weapon.shapes) && r.weapon.shapes.length <= 30,
      "Invalid weapon.",
    );
    r.weapon.shapes.forEach(validateShape);
    validateAttachments(r.weapon.shapes);
  }
  assert(
    Array.isArray(r.attacks) && r.attacks.length <= 40,
    "Invalid attack library.",
  );
  r.attacks.forEach(validateAttack);
  const shapes = [...r.appearance.shapes, ...(r.weapon?.shapes ?? [])];
  assert(
    new Set(shapes.map((s) => s.id)).size === shapes.length,
    "Duplicate shape IDs.",
  );
  return r;
}
export function encode(kind, data) {
  return JSON.stringify(
    { format: "FakeSteel", version: 1, kind, data },
    null,
    2,
  );
}
export function decode(text) {
  assert(text.length < 12000000, "File exceeds 12 MB.");
  const d = JSON.parse(text);
  assert(
    d.format === "FakeSteel" && d.version === 1,
    "Expected a FakeSteel version 1 file.",
  );
  assert(
    ["robot", "appearance", "attack"].includes(d.kind),
    "Unknown file kind.",
  );
  ({
    robot: validateRobot,
    appearance: validateAppearance,
    attack: validateAttack,
  })[d.kind](d.data);
  return d;
}
