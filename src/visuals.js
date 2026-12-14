import * as THREE from "three";
import { normalizePreferences, GRAPHICS_QUALITY } from "./preferences.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { PARTS, PART_MAP, samplePose } from "./model.js";
import { CHAIN, chainCenter } from "./attachments.js";
import {
  boxUV,
  capUV,
  CAP_REGIONS,
  paintSurface,
  addSurfaceImages,
} from "./surfaces.js";
export { THREE };
export const v3 = (a) => new THREE.Vector3(...a);
export const quat = (a) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(...a, "XYZ"));
export function geometry(kind) {
  switch (kind) {
    case "sphere":
      return new THREE.SphereGeometry(0.5, 24, 16);
    case "cylinder":
      return capUV(new THREE.CylinderGeometry(0.5, 0.5, 1, 24));
    case "cone":
      return capUV(new THREE.ConeGeometry(0.5, 1, 24));
    case "capsule":
      return new THREE.CapsuleGeometry(0.25, 0.5, 6, 16);
    case "wedge": {
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [
            -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, -0.5,
            0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5,
            0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5, -0.5,
            -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, -0.5,
            0.5, -0.5, 0.5, 0.5, 0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5,
            -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5,
          ],
          3,
        ),
      );
      const positions = g.attributes.position;
      const uv = [];
      for (let i = 0; i < positions.count; i += 3) {
        const a = new THREE.Vector3().fromBufferAttribute(positions, i),
          b = new THREE.Vector3().fromBufferAttribute(positions, i + 1),
          c = new THREE.Vector3().fromBufferAttribute(positions, i + 2);
        const normal = b.sub(a).cross(c.sub(a));
        const axis =
          Math.abs(normal.x) > Math.abs(normal.y)
            ? Math.abs(normal.x) > Math.abs(normal.z)
              ? 0
              : 2
            : Math.abs(normal.y) > Math.abs(normal.z)
              ? 1
              : 2;
        for (let j = 0; j < 3; j++) {
          const v = new THREE.Vector3().fromBufferAttribute(positions, i + j);
          const tile = axis * 2 + (normal.getComponent(axis) < 0 ? 1 : 0);
          const u = axis === 0 ? v.z + 0.5 : v.x + 0.5,
            w = axis === 1 ? v.z + 0.5 : v.y + 0.5;
          uv.push(((tile % 3) + u) / 3, (Math.floor(tile / 3) + w) / 2);
        }
      }
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    }
    case "chain":
      return new THREE.TorusGeometry(0.3, 0.06, 6, 16).scale(0.72, 1.38, 1);
    default:
      return boxUV(new THREE.BoxGeometry(1, 1, 1));
  }
}
export function shapeMesh(s, surface) {
  const material = new THREE.MeshStandardMaterial({
    color: surface ? "#ffffff" : s.color,
    map: surface?.texture ?? null,
    roughness: 0.45,
    metalness: 0.55,
  });
  const m =
    s.kind === "chain"
      ? new THREE.Group()
      : new THREE.Mesh(geometry(s.kind), material);
  const decorate = (mesh) => {
    mesh.castShadow = true;
    mesh.userData.shapeId = s.id;
    mesh.userData.paintTarget = s.id;
    addSurfaceImages(mesh, s.decals);
  };
  if (s.kind === "chain") {
    for (let i = 0; i < s.links; i++) {
      const link = new THREE.Mesh(
        geometry("chain"),
        i === 0 ? material : material.clone(),
      );
      link.position.fromArray(chainCenter(i, [1, 1, 1]));
      link.rotation.y = ((i % 2) * Math.PI) / 2;
      if (i % 2)
        link.scale.set(s.scale[0] / s.scale[2], 1, s.scale[2] / s.scale[0]);
      decorate(link);
      m.add(link);
    }
  } else decorate(m);
  m.position.fromArray(s.position);
  m.rotation.set(...s.rotation);
  m.scale.fromArray(s.scale);
  m.userData.shapeId = s.id;
  return m;
}
export class RobotVisual {
  constructor(data, scene) {
    this.data = data;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.parts = {};
    this.paint = {};
    this.shapes = {};
    this.baseColors = {};
    for (const p of PARTS) {
      const g = new THREE.Group();
      g.position.fromArray(p.p);
      this.group.add(g);
      const surface = paintSurface(
        data.appearance.colors[p.id] ?? "#9ba3ad",
        data.appearance.textures[p.id],
        true,
      );
      const mat = new THREE.MeshStandardMaterial({
        map: surface.texture,
        roughness: 0.55,
        metalness: 0.55,
      });
      const geom = boxUV(new THREE.BoxGeometry(...p.s));
      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.part = p.id;
      mesh.userData.paintTarget = p.id;
      addSurfaceImages(mesh, data.appearance.decals?.[p.id]);
      g.add(mesh);
      if (p.parent) {
        const joint = new THREE.Mesh(
          new THREE.SphereGeometry(0.06, 12, 8),
          new THREE.MeshStandardMaterial({
            color: "#303640",
            metalness: 0.8,
            roughness: 0.45,
          }),
        );
        joint.position.copy(v3(p.a).sub(v3(p.p)));
        g.add(joint);
      }
      this.parts[p.id] = { group: g, mesh, mat };
      this.paint[p.id] = surface;
    }
    // Front visor is cosmetic, as are all user appearance additions.
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.19, 0.045, 0.008),
      new THREE.MeshStandardMaterial({
        color: "#162b30",
        emissive: "#285c63",
        emissiveIntensity: 0.4,
      }),
    );
    visor.position.set(0, 0.025, 0.124);
    this.parts.head.group.add(visor);
    for (const s of [
      ...data.appearance.shapes,
      ...(data.weapon?.shapes ?? []),
    ]) {
      const surface = paintSurface(
        s.color,
        s.texture,
        s.kind === "cube" || s.kind === "wedge",
      );
      this.paint[s.id] = surface;
      surface.tileByUV = s.kind === "wedge";
      if (["cone", "cylinder"].includes(s.kind)) surface.regions = CAP_REGIONS;
      const m = shapeMesh(s, surface);
      this.parts[s.part].group.add(m);
      this.shapes[s.id] = m;
    }
    // A flail head uses a local frame on the last link, both in preview and combat.
    for (const s of [...data.appearance.shapes, ...(data.weapon?.shapes ?? [])])
      if (s.chainId) {
        const chain = this.shapes[s.chainId],
          link = chain.children.at(-1);
        const anchor = new THREE.Group();
        anchor.userData.chainAnchor = true;
        anchor.scale.set(
          1 / chain.scale.x,
          1 / chain.scale.y,
          1 / chain.scale.z,
        );
        link.add(anchor);
        anchor.add(this.shapes[s.id]);
      }
  }
  pose(pose = {}, yaw = 0) {
    const qs = {},
      ps = {};
    for (const p of PARTS) {
      const local = quat(pose[p.id] ?? [0, 0, 0]);
      if (!p.parent) {
        qs[p.id] = quat([0, yaw, 0]).multiply(local);
        ps[p.id] = v3(p.p);
      } else {
        const par = PART_MAP[p.parent],
          pq = qs[p.parent];
        const anchor = v3(p.a)
          .sub(v3(par.p))
          .applyQuaternion(pq)
          .add(ps[p.parent]);
        qs[p.id] = pq.clone().multiply(local);
        ps[p.id] = v3(p.p).sub(v3(p.a)).applyQuaternion(qs[p.id]).add(anchor);
      }
      this.parts[p.id].group.position.copy(ps[p.id]);
      this.parts[p.id].group.quaternion.copy(qs[p.id]);
    }
  }
  sync(fighter, time) {
    const assist =
      fighter.active && fighter.hp > 0
        ? Math.max(
            0,
            Math.min(1, (fighter.active.attack.animationWeight ?? 0.5) - 1),
          )
        : 0;
    const pose = assist
      ? samplePose(fighter.active.attack, time - fighter.active.start)
      : null;
    const rotations = {},
      positions = {};
    for (const p of PARTS) {
      const item = this.parts[p.id],
        rb = fighter.bodies[p.id];
      item.group.position.copy(rb.translation());
      item.group.quaternion.copy(rb.rotation());
      if (assist && p.parent && !(p.id === "head" && fighter.headDetached)) {
        const par = PART_MAP[p.parent];
        const parentRotation = rotations[p.parent];
        const physicalRelative = new THREE.Quaternion()
          .copy(fighter.bodies[p.parent].rotation())
          .invert()
          .multiply(new THREE.Quaternion().copy(rb.rotation()));
        const local = physicalRelative.slerp(
          quat(pose[p.id] ?? [0, 0, 0]),
          assist,
        );
        item.group.quaternion.copy(parentRotation).multiply(local);
        const anchor = v3(p.a)
          .sub(v3(par.p))
          .applyQuaternion(parentRotation)
          .add(positions[p.parent]);
        item.group.position.copy(
          v3(p.p)
            .sub(v3(p.a))
            .applyQuaternion(item.group.quaternion)
            .add(anchor),
        );
      }
      rotations[p.id] = item.group.quaternion.clone();
      positions[p.id] = item.group.position.clone();
      const t = time - (fighter.flashes[p.id] ?? -10);
      const f = t < 2 ? Math.sin((Math.PI * Math.max(0, t)) / 2) * 0.72 : 0;
      item.mat.color.setRGB(1, 1 - f * 0.75, 1 - f * 0.75);
    }
    for (const [id, bodies] of Object.entries(fighter.chainLinks)) {
      const root = this.shapes[id];
      if (!root) continue;
      // Physical links have independent world transforms. Reparent once so a
      // rotated link is never sheared by its original nonuniform editor scale.
      if (root.parent !== this.group) {
        this.group.add(root);
        root.position.set(0, 0, 0);
        root.quaternion.identity();
        root.scale.set(1, 1, 1);
      }
      const shape = this.data.weapon.shapes.find((s) => s.id === id);
      for (let i = 0; i < bodies.length; i++) {
        const link = root.children[i],
          rb = bodies[i];
        link.position.copy(rb.translation());
        link.quaternion.copy(rb.rotation());
        link.scale.fromArray(shape.scale);
      }
    }
  }
  dispose() {
    this.group.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    this.group.removeFromParent();
  }
}
export class View {
  constructor(container, editor = false) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#10151c");
    this.scene.fog = new THREE.Fog("#10151c", 14, 32);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
    this.camera.position.set(
      editor ? 3.2 : 9,
      editor ? 2.2 : 7,
      editor ? 4 : 11,
    );
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.append(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, editor ? 1 : 0.7, 0);
    this.controls.minDistance = editor ? 1 : 5;
    this.controls.maxDistance = editor ? 9 : 23;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.update();
    this.scene.add(new THREE.HemisphereLight("#d8efff", "#33313a", 2));
    const sun = new THREE.DirectionalLight("#ffffff", 3);
    sun.position.set(3, 8, 4);
    this.sun = sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -7,
      right: 7,
      top: 7,
      bottom: -7,
    });
    sun.shadow.bias = -0.001;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight("#83aaff", 1.5);
    rim.position.set(-4, 3, -4);
    this.scene.add(rim);
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(editor ? 10 : 10.4, 0.2, editor ? 10 : 10.4),
      new THREE.MeshStandardMaterial({
        color: "#222c37",
        roughness: 0.85,
        metalness: 0.2,
      }),
    );
    floor.position.y = -0.1;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(10, 20, "#4c5e6c", "#313d4a");
    grid.position.y = 0.005;
    this.scene.add(grid);
    if (!editor) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: "#a8d3e0",
        transparent: true,
        opacity: 0.065,
        roughness: 0.15,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      for (const [x, y, z, sx, sy, sz] of [
        [-5, 5, 0, 0.03, 10, 10],
        [5, 5, 0, 0.03, 10, 10],
        [0, 5, -5, 10, 10, 0.03],
        [0, 5, 5, 10, 10, 0.03],
        [0, 10, 0, 10, 0.03, 10],
      ]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
        wall.position.set(x, y, z);
        this.scene.add(wall);
      }
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(10, 10, 10)),
        new THREE.LineBasicMaterial({
          color: "#446373",
          transparent: true,
          opacity: 0.4,
        }),
      );
      frame.position.y = 5;
      this.scene.add(frame);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(2.8, 2.82, 96),
        new THREE.MeshBasicMaterial({
          color: "#7e8b96",
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.012;
      this.scene.add(ring);
    }
    this.resize = new ResizeObserver(() => {
      const w = container.clientWidth,
        h = container.clientHeight;
      if (!w || !h) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
    this.resize.observe(container);
    if (editor) {
      this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
      this.scene.add(this.gizmo.getHelper());
      this.gizmo.addEventListener(
        "dragging-changed",
        (e) => (this.controls.enabled = !e.value),
      );
      this.range = new THREE.Mesh(
        new THREE.RingGeometry(0.97, 1, 96),
        new THREE.MeshBasicMaterial({
          color: "#e7ae63",
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
        }),
      );
      this.range.rotation.x = -Math.PI / 2;
      this.range.position.y = 0.013;
      this.scene.add(this.range);
    }
  }
  applyPreferences(value) {
    const settings = normalizePreferences(value);
    const quality = GRAPHICS_QUALITY[settings.quality];
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, 1.75) * quality.renderScale,
    );
    const w = this.container.clientWidth,
      h = this.container.clientHeight;
    if (w && h) this.renderer.setSize(w, h);
    const shadow = this.sun.shadow;
    // Release unused GPU targets; disabled shadows run no shadow passes.
    if (!settings.shadows || shadow.mapSize.x !== quality.shadowSize) {
      shadow.map?.dispose();
      shadow.map = null;
      shadow.mapPass?.dispose();
      shadow.mapPass = null;
    }
    shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    this.sun.castShadow = settings.shadows;
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.shadowMap.autoUpdate = settings.shadows;
    this.renderer.shadowMap.needsUpdate = settings.shadows;
    this.scene.traverse((object) => {
      const materials = object.material
        ? Array.isArray(object.material)
          ? object.material
          : [object.material]
        : [];
      for (const material of materials) material.needsUpdate = true;
    });
    this.preferences = settings;
  }
  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
