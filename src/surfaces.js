import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import { SIDES } from "./attachments.js";

export function boxUV(geometry) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    uv.setXY(
      i,
      ((face % 3) + uv.getX(i)) / 3,
      (Math.floor(face / 3) + uv.getY(i)) / 2,
    );
  }
  return geometry;
}
export const CAP_REGIONS = [
  { x: 0, y: 0, w: 2 / 3, h: 1 },
  { x: 2 / 3, y: 0, w: 1 / 3, h: 0.5 },
  { x: 2 / 3, y: 0.5, w: 1 / 3, h: 0.5 },
];
export function capUV(geometry) {
  const uv = geometry.attributes.uv,
    index = geometry.index;
  for (const group of geometry.groups) {
    const vertices = new Set();
    for (let i = group.start; i < group.start + group.count; i++)
      vertices.add(index.getX(i));
    for (const i of vertices) {
      const u = uv.getX(i),
        v = uv.getY(i);
      uv.setXY(
        i,
        group.materialIndex === 0 ? (u * 2) / 3 : 2 / 3 + u / 3,
        group.materialIndex === 0
          ? v
          : group.materialIndex === 1
            ? 0.5 + v / 2
            : v / 2,
      );
    }
  }
  return geometry;
}
export function paintSurface(color, source, atlas = false) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const surface = { canvas, ctx, texture, atlas, ready: !source };
  surface.loaded = source
    ? new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, 256, 256);
          texture.needsUpdate = true;
          surface.ready = true;
          resolve();
        };
        img.onerror = () => {
          surface.ready = true;
          resolve();
        };
        img.src = source;
      })
    : Promise.resolve();
  return surface;
}
export function addSurfaceImages(mesh, decals = {}) {
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  const size = box.getSize(new THREE.Vector3()),
    center = box.getCenter(new THREE.Vector3());
  // Project in geometry-local space so images follow painting, transforms and
  // ragdoll motion without affecting any collider or mass.
  const source = new THREE.Mesh(mesh.geometry);
  source.updateMatrixWorld();
  for (const [side, data] of Object.entries(decals)) {
    const normal = new THREE.Vector3(...SIDES[side]);
    const axis = normal.x ? "x" : normal.y ? "y" : "z";
    const position = center
      .clone()
      .add(normal.clone().multiplyScalar(size[axis] / 2));
    const orientation = new THREE.Euler().setFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        normal,
      ),
    );
    const projectorSize =
      axis === "x"
        ? new THREE.Vector3(size.z, size.y, size.x * 0.5)
        : axis === "y"
          ? new THREE.Vector3(size.x, size.z, size.y * 0.5)
          : new THREE.Vector3(size.x, size.y, size.z * 0.5);
    const texture = new THREE.TextureLoader().load(data);
    texture.colorSpace = THREE.SRGBColorSpace;
    const decal = new THREE.Mesh(
      new DecalGeometry(source, position, orientation, projectorSize),
      new THREE.MeshStandardMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        roughness: 0.65,
        metalness: 0.1,
      }),
    );
    mesh.add(decal);
  }
}

export async function imageData(file) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw Error("Choose a PNG, JPG or WebP image.");
  if (file.size > 12000000) throw Error("Choose an image under 12 MB.");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    const fit = Math.min(256 / image.width, 256 / image.height);
    const w = image.width * fit,
      h = image.height * fit;
    ctx.drawImage(image, (256 - w) / 2, (256 - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    image.close();
  }
}
