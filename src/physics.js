import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { normalizePreferences } from "./preferences.js";
import {
  CHAIN,
  chainCenter,
  chainPoints,
  chainVolume,
  multiHitScale,
  registerAttackContact,
  finishAttackContacts,
} from "./attachments.js";
import {
  BALANCE as B,
  PARTS,
  PART_MAP,
  clamp,
  cooldownFactor,
  availableAttack,
  attackDamage,
  animationDrive,
  samplePose,
} from "./model.js";
export const initPhysics = () => RAPIER.init();
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const vec = (a) => V(...a),
  q = (a) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...a));
const Q = (rb) => new THREE.Quaternion().copy(rb.rotation());
function torqueError(current, target) {
  const d = target.clone().multiply(current.clone().invert()).normalize();
  if (d.w < 0) {
    d.x *= -1;
    d.y *= -1;
    d.z *= -1;
    d.w *= -1;
  }
  const s = Math.hypot(d.x, d.y, d.z);
  return s < 1e-7
    ? V()
    : V(d.x, d.y, d.z).multiplyScalar((2 * Math.atan2(s, d.w)) / s);
}
export function shapeVolume(s) {
  const [x, y, z] = s.scale;
  switch (s.kind) {
    case "chain":
      return chainVolume(s);
    case "sphere":
      return (Math.PI * x * y * z) / 6;
    case "cylinder":
      return (Math.PI * x * y * z) / 4;
    case "cone":
      return (Math.PI * x * y * z) / 12;
    case "capsule":
      return Math.PI * x * y * z * (1 / 32 + 1 / 48);
    case "wedge":
      return (x * y * z) / 2;
    default:
      return x * y * z;
  }
}
export function weaponMass(s) {
  return shapeVolume(s) * B.density * B.weaponMassScale;
}
function weaponCollider(s) {
  const [x, y, z] = s.scale;
  if (s.kind === "cube") return RAPIER.ColliderDesc.cuboid(x / 2, y / 2, z / 2);
  // Convex hulls preserve nonuniform primitive scale and fixed local transforms.
  const pts = [];
  if (s.kind === "wedge") {
    for (const a of [
      [-0.5, -0.5, -0.5],
      [0.5, -0.5, -0.5],
      [-0.5, 0.5, -0.5],
      [0.5, 0.5, -0.5],
      [-0.5, -0.5, 0.5],
      [0.5, -0.5, 0.5],
    ])
      pts.push(a[0] * x, a[1] * y, a[2] * z);
  } else {
    for (let j = 0; j <= 12; j++) {
      let h = -0.5 + j / 12,
        r = 0.5;
      if (s.kind === "sphere") r = Math.sqrt(Math.max(0, 0.25 - h * h));
      if (s.kind === "cone") r = (0.5 - h) * 0.5;
      if (s.kind === "capsule") {
        const cy = clamp(h, -0.25, 0.25);
        r = Math.sqrt(Math.max(0, 0.0625 - (h - cy) ** 2));
      }
      for (let i = 0; i < 20; i++) {
        const a = (i * Math.PI) / 10;
        pts.push(Math.cos(a) * r * x, h * y, Math.sin(a) * r * z);
      }
    }
  }
  return RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
}
export class Simulation {
  constructor({
    physicsHz = 120,
    globalCooldown = B.globalCooldown,
    attackCooldowns = {},
  } = {}) {
    this.setCooldowns({ globalCooldown, attackCooldowns });
    this.world = new RAPIER.World({ x: 0, y: -B.gravity, z: 0 });
    this.setPhysicsHz(physicsHz);
    this.world.numSolverIterations = 12;
    this.events = new RAPIER.EventQueue(true);
    this.meta = new Map();
    this.fighters = [];
    this.time = 0;
    this.finished = false;
    this.slow = 0;
    this.logs = [];
    this.contactCount = 0;
    this.damageEvents = [];
    const box = (x, y, z, hx, hy, hz, kind) => {
      const c = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz)
          .setTranslation(x, y, z)
          .setFriction(1)
          .setRestitution(0.04),
      );
      this.meta.set(c.handle, { kind });
    };
    box(0, -0.1, 0, 5.2, 0.1, 5.2, "floor");
    box(-5.1, 5, 0, 0.1, 5, 5.2, "wall");
    box(5.1, 5, 0, 0.1, 5, 5.2, "wall");
    box(0, 5, -5.1, 5.2, 5, 0.1, "wall");
    box(0, 5, 5.1, 5.2, 5, 0.1, "wall");
    box(0, 10.1, 0, 5.2, 0.1, 5.2, "wall");
  }
  setCooldowns(settings) {
    const normalized = normalizePreferences(settings);
    this.globalCooldown = normalized.globalCooldown;
    this.attackCooldowns = normalized.attackCooldowns;
  }
  setPhysicsHz(hz) {
    if (!Number.isInteger(hz) || hz < 60 || hz > 120)
      throw new RangeError("Physics rate must be 60–120 Hz.");
    this.dt = 1 / hz;
    this.world.timestep = this.dt;
  }
  add(data, x, z, yaw) {
    const f = {
      data: structuredClone(data),
      bodies: {},
      chainLinks: {},
      colliders: {},
      joints: [],
      hp: 100,
      flashes: {},
      yaw,
      globalReady: 2,
      ready: {},
      active: null,
      fall: false,
      recovering: false,
      groundHits: new Set(),
      grounded: new Set(),
      stable: 0,
      fallTime: 0,
      phase: 0,
      serial: 0,
      damageCount: 0,
      weaponMass: 0,
      loadStrength: {},
      staggerUntil: 0,
      knockdown: null,
    };
    const baseQ = q([0, yaw, 0]);
    const origin = V(x, 0, z);
    const index = this.fighters.length;
    const membership = 1 << (index + 1);
    const filter = 0xffff ^ membership;
    const group = (membership << 16) | filter;
    for (const p of PARTS) {
      const pos = vec(p.p).applyQuaternion(baseQ).add(origin);
      const rb = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(...pos.toArray())
          .setRotation(baseQ)
          .setLinearDamping(0.15)
          .setAngularDamping(0.3)
          .setCcdEnabled(true)
          .setCanSleep(false),
      );
      f.bodies[p.id] = rb;
      const desc = RAPIER.ColliderDesc.cuboid(...p.s.map((n) => n / 2))
        .setMass(p.mass)
        .setFriction(p.id.startsWith("foot") ? 1.25 : 0.65)
        .setRestitution(0.04)
        .setCollisionGroups(group)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
      const c = this.world.createCollider(desc, rb);
      this.meta.set(c.handle, { kind: "body", f, part: p.id });
      f.colliders[p.id] = c;
      if (p.parent) {
        const par = PART_MAP[p.parent],
          a1 = vec(p.a).sub(vec(par.p)),
          a2 = vec(p.a).sub(vec(p.p));
        const desc = p.hinge
          ? RAPIER.JointData.revolute(a1, a2, { x: 1, y: 0, z: 0 })
          : RAPIER.JointData.spherical(a1, a2);
        const joint = this.world.createImpulseJoint(
          desc,
          f.bodies[p.parent],
          rb,
          true,
        );
        joint.setContactsEnabled(false);
        if (p.hinge) joint.setLimits(...p.limits);
        f.joints.push({ p, joint });
      }
    }
    // Anatomically small joint colliders make knees/elbows selectable damaging parts.
    for (const [name, part] of [
      ["kneeL", "lowerLegL"],
      ["kneeR", "lowerLegR"],
      ["elbowL", "lowerArmL"],
      ["elbowR", "lowerArmR"],
    ]) {
      const p = PART_MAP[part],
        offset = vec(p.a).sub(vec(p.p));
      const c = this.world.createCollider(
        RAPIER.ColliderDesc.ball(0.047)
          .setTranslation(...offset.toArray())
          .setMass(0)
          .setCollisionGroups(group)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS),
        f.bodies[part],
      );
      this.meta.set(c.handle, {
        kind: "body",
        f,
        part,
        damagePart: name,
        joint: true,
      });
    }
    // Chains are free dynamic links, never pose-driven or motorized. Editor
    // transforms only define their initial positions and the first attachment.
    for (const s of (data.weapon?.shapes ?? []).filter(
      (s) => s.kind === "chain",
    )) {
      this.world.maxCcdSubsteps = B.chainCcdSubsteps;
      const links = (f.chainLinks[s.id] = []);
      const parent = f.bodies[s.part];
      const orientation = Q(parent).multiply(q(s.rotation));
      const attachment = vec(s.position)
        .applyQuaternion(Q(parent))
        .add(V().copy(parent.translation()));
      const points = chainPoints(s.scale);
      const radius = CHAIN.radius * Math.min(...s.scale);
      // A single rounded convex envelope prevents limbs threading into a link's
      // hole and opposing capsule contacts trapping the limb. Visual links stay
      // hollow; collision is deliberately a smooth, snag-resistant approximation.
      const envelope = new Float32Array(
        points.flatMap(([x, y]) => [x, y, -radius / 2, x, y, radius / 2]),
      );
      for (let i = 0; i < s.links; i++) {
        const rotation = orientation
          .clone()
          .multiply(q([0, ((i % 2) * Math.PI) / 2, 0]));
        const position = vec(chainCenter(i, s.scale))
          .applyQuaternion(orientation)
          .add(attachment);
        const rb = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(...position.toArray())
            .setRotation(rotation)
            .setLinearDamping(B.chainLinearDamping)
            .setAngularDamping(B.chainAngularDamping)
            .setAdditionalSolverIterations(B.chainSolverIterations)
            .setSoftCcdPrediction(radius * 2)
            .setCcdEnabled(true),
        );
        links.push(rb);
        const mass = weaponMass(s) / s.links;
        // Tiny links otherwise have near-zero rotational inertia next to a heavy
        // flail tip. Regularize inertia only; the saved material mass is unchanged.
        const inertia = B.chainInertiaFloor;
        rb.setAdditionalMassProperties(
          0,
          V(),
          V(inertia, inertia, inertia),
          { x: 0, y: 0, z: 0, w: 1 },
          true,
        );
        {
          const desc = RAPIER.ColliderDesc.roundConvexHull(envelope, radius / 2)
            .setMass(mass)
            .setFriction(B.chainFriction)
            .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
            .setRestitution(0)
            .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
            .setContactSkin(radius * 0.1)
            .setCollisionGroups(group);
          const c = this.world.createCollider(desc, rb);
          this.meta.set(c.handle, {
            kind: "weapon",
            f,
            part: s.part,
            damagePart: "weapon",
            shapeId: s.id,
            chain: true,
          });
        }
        const anchorParent =
          i === 0
            ? vec(s.position)
            : V(0, (-CHAIN.spacing * s.scale[1]) / 2, 0);
        const joint = this.world.createImpulseJoint(
          // Tension-only connections give slightly under contact/compression.
          // They do not inject separating forces when two weapons crush a link.
          RAPIER.JointData.rope(
            Math.min(
              B.chainJointMaxSlack,
              CHAIN.spacing * s.scale[1] * B.chainJointSlackRatio,
            ),
            anchorParent,
            V(0, (CHAIN.spacing * s.scale[1]) / 2, 0),
          ),
          i === 0 ? parent : links[i - 1],
          rb,
          true,
        );
        joint.setContactsEnabled(false);
      }
    }
    for (const s of data.weapon?.shapes ?? []) {
      const nominalMass = shapeVolume(s) * B.density;
      const mass = weaponMass(s);
      if (s.kind !== "chain") {
        const desc = weaponCollider(s)
          .setTranslation(...s.position)
          .setRotation(q(s.rotation))
          .setMass(mass)
          .setFriction(0.65)
          .setCollisionGroups(group)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
        const c = this.world.createCollider(
          desc,
          s.chainId ? f.chainLinks[s.chainId].at(-1) : f.bodies[s.part],
        );
        this.meta.set(c.handle, {
          kind: "weapon",
          f,
          part: s.part,
          damagePart: "weapon",
          shapeId: s.id,
        });
      }
      f.weaponMass += mass;
      // Keep the previous wielding strength while reducing physical mass.
      // Geometry-based support strength follows the articulated chain.
      for (let id = s.part; id; id = PART_MAP[id].parent)
        f.loadStrength[id] =
          (f.loadStrength[id] ?? 0) +
          nominalMass * (1 + vec(s.position).length());
    }
    this.fighters.push(f);
    return f;
  }
  log(text) {
    this.logs.unshift({ time: this.time, text });
    this.logs = this.logs.slice(0, 40);
  }
  stop() {
    if (this.finished) return;
    this.finished = true;
    this.aborted = true;
    for (const f of this.fighters) f.active = null;
    this.log("Fight ended by player");
  }
  control(f, enemy) {
    if (f.hp <= 0) return;
    const root = f.bodies.lowerTorso,
      position = V().copy(root.translation()),
      up = V(0, 1, 0).applyQuaternion(Q(root));
    const tipped = position.y < 0.68 || up.y < 0.48;
    if (tipped && !f.fall) {
      f.fall = true;
      f.fallTime = this.time;
      f.stable = 0;
      f.knockdown = null;
      this.log(`${f.data.name} loses balance`);
    }
    f.recovering = f.fall;
    if (f.fall && position.y > 0.88 && up.y > 0.8) {
      f.stable += this.dt;
      if (f.stable > 0.4) {
        f.fall = false;
        f.recovering = false;
        f.groundHits.clear();
        f.stable = 0;
      }
    } else f.stable = 0;
    let move = V(),
      pose = {},
      targetYaw = f.yaw;
    if (enemy && enemy.hp > 0 && !this.finished) {
      const diff = V()
        .copy(enemy.bodies.lowerTorso.translation())
        .sub(position);
      diff.y = 0;
      const distance = diff.length();
      const direction = diff.clone().normalize();
      targetYaw = Math.atan2(direction.x, direction.z);
      if (!f.active && !f.fall) {
        const a = availableAttack(f.data, this.time, f.globalReady, f.ready);
        if (a) {
          if (distance <= a.distance) {
            f.active = {
              attack: a,
              start: this.time,
              yaw: f.yaw,
              hit: false,
              id: ++f.serial,
            };
            this.log(`${f.data.name} · ${a.name}`);
          } else move = direction.multiplyScalar(B.walkSpeed);
        } else if (distance < B.separation - 0.15)
          move = direction.multiplyScalar(-B.retreatSpeed);
        else if (distance > B.separation + 0.35)
          move = direction.multiplyScalar(B.walkSpeed * 0.65);
      }
    }
    const dy = Math.atan2(
      Math.sin(targetYaw - f.yaw),
      Math.cos(targetYaw - f.yaw),
    );
    if (!f.active) f.yaw += clamp(dy, -this.dt * 1.5, this.dt * 1.5);
    if (Math.abs(position.x) > 4.15) move.x += -Math.sign(position.x) * 0.45;
    if (Math.abs(position.z) > 4.15) move.z += -Math.sign(position.z) * 0.45;
    move.clampLength(0, B.walkSpeed);
    f.phase += this.dt / B.gaitPeriod;
    if (move.length() > 0.05 && !f.fall && !f.active) {
      pose = this.walkPose(f, move);
    } else f.steps = null;
    if (f.active) {
      pose = samplePose(f.active.attack, this.time - f.active.start);
      if (this.time - f.active.start >= f.active.attack.duration) {
        const a = f.active.attack,
          scale = cooldownFactor(f.data.stats.Speed);
        f.ready[a.id] = this.time + this.attackCooldowns[a.class] * scale;
        f.globalReady = this.time + this.globalCooldown * scale;
        f.active = null;
      }
    }
    if (f.recovering && !f.active) {
      const elapsed = this.time - f.fallTime;
      const crouch = position.y < 0.65 && elapsed % 5 < 1.25;
      pose = {
        upperTorso: [crouch ? 0.25 : 0, 0, 0],
        upperLegL: [crouch ? -0.9 : 0, 0, 0],
        upperLegR: [crouch ? -0.9 : 0, 0, 0],
        lowerLegL: [crouch ? 1.8 : 0, 0, 0],
        lowerLegR: [crouch ? 1.8 : 0, 0, 0],
        upperArmL: [crouch ? -1.1 : 0, 0, -0.15],
        upperArmR: [crouch ? -1.1 : 0, 0, 0.15],
        lowerArmL: [crouch ? -0.8 : 0, 0, 0],
        lowerArmR: [crouch ? -0.8 : 0, 0, 0],
      };
    }
    const weight = f.active ? (f.active.attack.animationWeight ?? 0.5) : 0.5;
    const disrupted = f.knockdown
      ? 0.03
      : this.time < f.staggerUntil
        ? B.staggerStrength
        : 1;
    const drive = animationDrive(weight, disrupted);
    const { influence, dampingInfluence } = drive;
    const standing = f.active ? drive.standing : 1;
    // Forced Ultra Heavy toppling remains physical and interruptible, including
    // at maximum priority. Ordinary staggers lose their motor penalty above 100%.
    const poseDisruption = f.knockdown
      ? disrupted
      : f.active
        ? drive.disruption
        : disrupted;
    const followingPose =
      f.active && weight > 1
        ? samplePose(f.active.attack, this.time - f.active.start + this.dt)
        : null;
    if (f.active) {
      // Blend desired poses, never the physical body's transforms.
      for (const id of Object.keys(pose)) {
        const rotation = new THREE.Quaternion().slerp(
          q(pose[id]),
          drive.poseBlend,
        );
        const e = new THREE.Euler().setFromQuaternion(rotation);
        pose[id] = [e.x, e.y, e.z];
      }
      const base = q([0, f.active.yaw ?? f.yaw, 0]);
      const target = base.clone().multiply(q(pose.lowerTorso ?? [0, 0, 0]));
      const next =
        followingPose ??
        samplePose(f.active.attack, this.time - f.active.start + this.dt);
      const nextRoot = new THREE.Quaternion().slerp(
        q(next.lowerTorso ?? [0, 0, 0]),
        drive.poseBlend,
      );
      const desiredVelocity = torqueError(
        target,
        base.clone().multiply(nextRoot),
      ).multiplyScalar(1 / this.dt);
      const motor = torqueError(Q(root), target)
        .multiplyScalar(B.rootAttackK * influence)
        .add(
          desiredVelocity
            .sub(V().copy(root.angvel()))
            .multiplyScalar(B.rootAttackD * dampingInfluence),
        )
        .clampLength(0, B.rootAttackTorque * influence)
        .multiplyScalar(this.dt * poseDisruption);
      if (
        f.active.attack.keys.some((k) =>
          k.pose.lowerTorso?.some((v) => Math.abs(v) > 0.001),
        )
      )
        root.applyTorqueImpulse(motor, true);
    }
    if (f.knockdown) {
      // Finite torque sustains a physical topple until the body actually tips.
      root.applyTorqueImpulse(
        f.knockdown.clone().multiplyScalar(B.knockdownTorque * this.dt),
        true,
      );
    }
    // Relative joint PD torque, always finite and applied with equal/opposite reaction.
    const intended = {
      lowerTorso: q([0, f.yaw, 0]).multiply(q(pose.lowerTorso ?? [0, 0, 0])),
    };
    for (const { p, joint } of f.joints) {
      let angles = [...(pose[p.id] ?? [0, 0, 0])];
      intended[p.id] = intended[p.parent].clone().multiply(q(angles));
      if (p.hinge) angles = [clamp(angles[0], ...p.limits), 0, 0];
      const baseStrength = p.id.includes("Leg")
        ? 5
        : p.id.includes("Torso")
          ? 3
          : p.id.startsWith("foot")
            ? 3
            : 0.8;
      let load =
        1 +
        Math.min(
          B.weaponStrengthCap,
          (f.loadStrength[p.id] ?? 0) * B.weaponStrengthPerKg,
        );
      let blocked = false;
      if (weight > 1 && f.active) {
        const collider = f.colliders[p.id];
        this.world.contactPairsWith(collider, (other) => {
          const meta = this.meta.get(other.handle);
          if (meta && meta.f !== f) blocked = true;
        });
        if (/Leg|foot/.test(p.id) && f.grounded.has(`foot${p.id.at(-1)}`))
          blocked = true;
        load = Math.min(load, 4);
      }
      const yielding = blocked ? 0.15 : 1;
      const strength =
        baseStrength *
        load *
        (f.active ? Math.max(0.025, influence) : 1) *
        poseDisruption *
        yielding;
      const dampingStrength =
        baseStrength *
        load *
        (f.active ? Math.max(0.025, dampingInfluence) : 1) *
        poseDisruption *
        yielding;
      for (let axis = 0; axis < (p.hinge ? 1 : 3); axis++) {
        this.world.impulseJoints.raw.jointConfigureMotorModel(
          joint.handle,
          3 + axis,
          1,
        );
        if (followingPose) {
          const nextAngles = [...(followingPose[p.id] ?? [0, 0, 0])];
          if (p.hinge) nextAngles[0] = clamp(nextAngles[0], ...p.limits);
          const change = nextAngles[axis] - angles[axis];
          const velocity =
            clamp(
              (p.hinge
                ? change
                : Math.atan2(Math.sin(change), Math.cos(change))) / this.dt,
              -B.animationVelocityCap,
              B.animationVelocityCap,
            ) *
            (weight - 1);
          this.world.impulseJoints.raw.jointConfigureMotor(
            joint.handle,
            3 + axis,
            angles[axis],
            blocked ? 0 : velocity,
            B.motorK * strength,
            B.motorD * dampingStrength,
          );
        } else
          this.world.impulseJoints.raw.jointConfigureMotorPosition(
            joint.handle,
            3 + axis,
            angles[axis],
            B.motorK * strength,
            B.motorD * dampingStrength,
          );
      }
    }
    // Finite virtual balance motor, enabled by support contact. It supplies torque,
    // never vertical lift or a positional constraint; impulses can overwhelm it.
    const supports = [...f.grounded].filter(
      (p) => p.startsWith("foot") || f.recovering,
    );
    if (supports.length && standing > 0) {
      const support = V();
      for (const id of supports)
        support.add(V().copy(f.bodies[id].translation()));
      support.multiplyScalar(1 / supports.length);
      const velocity = V().copy(root.linvel());
      let com = V(),
        mass = 0;
      for (const rb of [
        ...Object.values(f.bodies),
        ...Object.values(f.chainLinks).flat(),
      ]) {
        const m = rb.mass();
        com.addScaledVector(V().copy(rb.worldCom()), m);
        mass += m;
      }
      com.multiplyScalar(1 / mass);
      const error = com.clone().sub(support);
      const forward = V(0, 0, 1).applyQuaternion(q([0, f.yaw, 0]));
      const right = V(1, 0, 0).applyQuaternion(q([0, f.yaw, 0]));
      const leanX = clamp(
        error.dot(forward) * 1.7 + velocity.dot(forward) * 0.22,
        -0.35,
        0.35,
      );
      const leanZ = clamp(
        -error.dot(right) * 1.7 - velocity.dot(right) * 0.22,
        -0.35,
        0.35,
      );
      const target = q([0, f.active?.yaw ?? f.yaw, 0])
        .multiply(q(pose.lowerTorso ?? [0, 0, 0]))
        .multiply(q([-leanX, 0, -leanZ]));
      const torque = torqueError(Q(root), target)
        .multiplyScalar(f.recovering ? B.recoveryK : B.balanceK)
        .addScaledVector(
          V().copy(root.angvel()),
          f.recovering ? -B.recoveryD : -B.balanceD,
        )
        .clampLength(0, f.recovering ? B.recoveryTorque : B.supportTorque)
        .multiplyScalar(this.dt * standing * disrupted);
      root.applyTorqueImpulse(torque, true);
      // Virtual horizontal traction is gated by actual sole contact. No vertical
      // force, position write, or velocity override is applied to any body.
      if (!f.fall && !f.active) {
        const drive = move
          .clone()
          .sub(V(velocity.x, 0, velocity.z))
          .multiplyScalar(mass * B.tractionGain)
          .clampLength(0, mass * B.tractionMax);
        root.applyImpulse(drive.multiplyScalar(this.dt), true);
      }
    }
  }
  walkPose(f, move) {
    // Footstep planning produces joint targets only. Feet remain dynamic bodies.
    const root = f.bodies.lowerTorso,
      rotation = q([0, f.yaw, 0]),
      position = V().copy(root.translation()),
      out = {};
    f.steps ??= {};
    for (const [i, side] of ["L", "R"].entries()) {
      const phase = (f.phase + i * 0.5) % 1,
        swing = phase < 0.5;
      const foot = f.bodies[`foot${side}`];
      const ankle = V(0, 0.12, -0.075)
        .applyQuaternion(Q(foot))
        .add(V().copy(foot.translation()));
      const s = (f.steps[side] ??= {
        point: ankle.clone(),
        swing: false,
        start: ankle.clone(),
        end: ankle.clone(),
      });
      if (swing && !s.swing) {
        s.start.copy(ankle);
        s.end
          .copy(position)
          .add(V(i ? 0.115 : -0.115, 0, 0).applyQuaternion(rotation))
          .addScaledVector(move, B.stepLead);
        s.end.y = 0.21;
      }
      if (swing) {
        const t = phase * 2,
          ease = t * t * (3 - 2 * t);
        s.point.copy(s.start).lerp(s.end, ease);
        s.point.y = 0.21 + Math.sin(Math.PI * t) * B.stepLift;
      } else if (s.swing) s.point.copy(s.end);
      s.swing = swing;
      const hip = V(i ? 0.115 : -0.115, -0.11, 0)
        .applyQuaternion(Q(root))
        .add(position);
      hip.y = 0.9;
      const delta = s.point
        .clone()
        .sub(hip)
        .applyQuaternion(rotation.clone().invert());
      const length = clamp(delta.length(), 0.2, 0.689),
        a = 0.33,
        b = 0.36;
      const knee = Math.acos(
        clamp((length * length - a * a - b * b) / (2 * a * b), -1, 1),
      );
      const pitch =
        -Math.atan2(delta.z, -delta.y) -
        Math.acos(
          clamp((a * a + length * length - b * b) / (2 * a * length), -1, 1),
        );
      const roll = Math.atan2(delta.x, -delta.y);
      const thighWorld = rotation.clone().multiply(q([pitch, 0, roll]));
      const local = new THREE.Euler().setFromQuaternion(
        Q(root).invert().multiply(thighWorld),
      );
      out[`upperLeg${side}`] = [local.x, local.y, local.z];
      out[`lowerLeg${side}`] = [knee, 0, 0];
      out[`foot${side}`] = [-pitch - knee, 0, -roll];
      out[`upperArm${side}`] = [
        Math.sin((f.phase + i * 0.5) * Math.PI * 2) * 0.15,
        0,
        0,
      ];
    }
    return out;
  }
  hitLocation(meta, point) {
    if (meta.joint) return B.joint;
    const p = PART_MAP[meta.part];
    const rb = meta.f.bodies[meta.part],
      local = point
        .clone()
        .sub(V().copy(rb.translation()))
        .applyQuaternion(Q(rb).invert());
    if (meta.part === "head") {
      if (Math.abs(local.x) > 0.09 && local.y > -0.035 && local.y < 0.09)
        return B.temple;
      if (local.y < -0.065 && local.z > 0.045) return B.chin;
      return B.head;
    }
    if (p.parent && local.distanceTo(vec(p.a).sub(vec(p.p))) < 0.06)
      return B.joint;
    return 1;
  }
  damage(target, part, amount, source, impulse, point, attackClass = null) {
    if (this.finished || target.hp <= 0) return;
    target.hp = Math.max(0, target.hp - amount);
    target.flashes[part] = this.time;
    target.damageCount++;
    this.damageEvents.push({ time: this.time, part, amount, source });
    this.log(`${target.data.name} · −${amount.toFixed(1)} HP · ${source}`);
    const rb = target.bodies[part];
    if (target.hp <= 0) {
      impulse.multiplyScalar(B.finalImpulse);
      this.finished = true;
      this.slow = B.slowSeconds;
      target.active = null;
      for (const { p, joint } of target.joints)
        for (let axis = 0; axis < (p.hinge ? 1 : 3); axis++)
          this.world.impulseJoints.raw.jointConfigureMotorPosition(
            joint.handle,
            3 + axis,
            0,
            0,
            0,
          );
      if (part === "head" && ["Heavy", "Ultra Heavy"].includes(attackClass)) {
        const connection = target.joints.find((j) => j.p.id === "head");
        if (connection) {
          this.world.removeImpulseJoint(connection.joint, true);
          target.joints = target.joints.filter((j) => j !== connection);
          target.headDetached = true;
        }
      }
      for (const f of this.fighters) if (f !== target) f.active = null;
      this.winner = this.fighters.find((f) => f !== target);
      this.log(`${this.winner?.data.name ?? "Opponent"} wins`);
    }
    if (source !== "floor impact" || target.hp <= 0)
      rb.applyImpulseAtPoint(impulse, point, true);
  }
  strike(target, part, amount, attack, impulse, point, hitNumber = 1) {
    if (this.finished || target.hp <= 0) return;
    const hitCount = attack.hitCount ?? 1;
    const knockback = attack.knockback !== false && hitNumber >= hitCount;
    if (knockback)
      impulse.multiplyScalar(1 + B.comboKnockbackPerHit * (hitCount - 1));
    if (!knockback) impulse = V();
    const sweep = /Leg|foot/.test(part) && point.y < 0.65;
    const headHeavy =
      part === "head" && ["Heavy", "Ultra Heavy"].includes(attack.class);
    if (knockback && (sweep || headHeavy)) {
      target.staggerUntil = this.time + B.staggerSeconds;
      const root = target.bodies.lowerTorso;
      // Angular knockback uses the actual impact lever arm. Low sweeps and
      // high head strikes therefore destabilize in opposite directions.
      const angular = point
        .clone()
        .sub(V().copy(root.worldCom()))
        .cross(impulse)
        .multiplyScalar(sweep ? B.sweepTorqueScale : B.headTorqueScale);
      root.applyTorqueImpulse(angular, true);
    }
    if (knockback && attack.class === "Ultra Heavy" && !target.fall) {
      const direction = impulse.clone();
      direction.y = 0;
      direction.normalize();
      if (!direction.lengthSq()) direction.set(0, 0, 1);
      target.knockdown = V(0, 1, 0).cross(direction);
    }
    this.damage(
      target,
      part,
      amount,
      attack.name,
      impulse,
      point,
      attack.class,
    );
  }
  step() {
    this.time += this.dt;
    for (const f of this.fighters)
      this.control(
        f,
        this.fighters.find((x) => x !== f),
      );
    const before = new Map();
    for (const f of this.fighters)
      for (const [id, rb] of Object.entries(f.bodies))
        before.set(rb.handle, {
          linear: V().copy(rb.linvel()),
          angular: V().copy(rb.angvel()),
          com: V().copy(rb.worldCom()),
        });
    // Small articulated links need shorter contact integration than the optional
    // 60 Hz controller rate. Substep only chain matches, preserving game time.
    const hasChains = this.fighters.some(
      (f) => Object.keys(f.chainLinks).length > 0,
    );
    const substeps = hasChains
      ? Math.max(1, Math.ceil(this.dt * B.chainMinimumSolverHz - 1e-8))
      : 1;
    this.world.timestep = this.dt / substeps;
    for (let i = 0; i < substeps; i++) this.world.step(this.events);
    this.world.timestep = this.dt;
    for (const f of this.fighters) {
      f.grounded.clear();
      if (f.active) f.active.contacting = false;
    }
    // Inspect persistent manifolds each tick: a new attack can hit an existing contact.
    this.world.colliders.forEach((c) => {
      const m = this.meta.get(c.handle);
      if (!m?.f) return;
      this.world.contactPairsWith(c, (other) => {
        const n = this.meta.get(other.handle);
        if (!n) return;
        this.world.contactPair(c, other, (manifold, flipped) => {
          if (manifold.numSolverContacts() === 0) return;
          this.contactCount++;
          const point = V().copy(manifold.solverContactPoint(0));
          if (n.kind === "floor") {
            if (m.kind === "weapon") return;
            m.f.grounded.add(m.part);
            const prior = before.get(m.f.bodies[m.part].handle);
            const contactVelocity = prior.linear
              .clone()
              .add(prior.angular.clone().cross(point.clone().sub(prior.com)));
            const speed = Math.max(0, -contactVelocity.y);
            const eligible = !/Leg|foot/.test(m.part) && m.kind !== "weapon";
            if (
              eligible &&
              speed > B.groundThreshold &&
              m.f.groundHits.size === 0
            ) {
              if (!m.f.fall) {
                m.f.fall = true;
                m.f.fallTime = this.time;
              }
              m.f.groundHits.add(m.part);
              const amount =
                (clamp(
                  (speed - B.groundThreshold) * B.groundScale,
                  0,
                  B.groundMax,
                ) /
                  (1 + m.f.data.stats.Defense * B.defenseScale)) *
                B.fallen;
              this.damage(
                m.f,
                m.part,
                amount,
                "floor impact",
                V(0, Math.min(12, speed * 1.5), 0),
                point,
              );
            }
            return;
          }
          if (!n.f || m.f === n.f || this.finished) return;
          const a = m.f.active;
          if (
            !a ||
            !(
              a.attack.damaging.includes(m.damagePart ?? m.part) ||
              (m.kind === "weapon" &&
                a.attack.damaging.includes(`weapon:${m.part}`))
            )
          )
            return;
          if (n.kind === "weapon") return;
          if (!registerAttackContact(a, this.time)) return;
          const zone = this.hitLocation(n, point);
          const amount =
            multiHitScale(a.attack) *
            attackDamage(
              a.attack,
              m.f.data.stats.Power,
              n.f.data.stats.Defense,
              zone,
              n.f.fall,
            );
          const direction = V()
            .copy(n.f.bodies.lowerTorso.translation())
            .sub(V().copy(m.f.bodies.lowerTorso.translation()));
          direction.y = 0.16;
          direction
            .normalize()
            .multiplyScalar(B.classes[a.attack.class].impulse);
          this.strike(n.f, n.part, amount, a.attack, direction, point, a.hits);
        });
      });
    });
    for (const f of this.fighters)
      if (f.active) finishAttackContacts(f.active, this.dt);
    this.events.drainContactForceEvents(() => {});
  }
  dispose() {
    this.events.free();
    this.world.free();
  }
}
