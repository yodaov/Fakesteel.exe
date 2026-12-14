// Shared editor/simulation dimensions: links run along local -Y.
export const CHAIN = Object.freeze({
  maxLinks: 32,
  maxRobotLinks: 96,
  spacing: 0.72,
  radius: 0.06,
  segments: 12,
});
export const SIDES = Object.freeze({
  front: [0, 0, 1],
  back: [0, 0, -1],
  right: [1, 0, 0],
  left: [-1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
});
export function chainCenter(index, scale) {
  return [0, -(index + 0.5) * CHAIN.spacing * scale[1], 0];
}
export function chainPoints(scale) {
  return Array.from({ length: CHAIN.segments }, (_, i) => {
    const a = (i * Math.PI * 2) / CHAIN.segments;
    return [0.216 * Math.cos(a) * scale[0], 0.414 * Math.sin(a) * scale[1], 0];
  });
}
export function chainVolume(shape) {
  // Elliptical torus centerline, scaled cross-section, multiplied by link count.
  const a = 0.216,
    b = 0.414;
  const perimeter =
    Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  return (
    perimeter *
    Math.PI *
    CHAIN.radius ** 2 *
    shape.scale.reduce((x, y) => x * y, 1) *
    (shape.links ?? 8)
  );
}
export function multiHitScale(attack) {
  const count = attack.hitCount ?? 1;
  return (1 + 0.1 * (count - 1)) / count;
}
// Every additional hit requires a genuine gap in contact, with a debounce.
export function registerAttackContact(active, time) {
  active.contacting = true;
  const count = active.attack.hitCount ?? 1;
  const hits = active.hits ?? (active.hit ? count : 0);
  const interval = Math.max(0.12, (active.attack.duration / count) * 0.35);
  if (
    hits >= count ||
    active.armed === false ||
    time - (active.lastHitAt ?? -Infinity) < interval
  )
    return false;
  active.hits = hits + 1;
  active.hit = active.hits >= count;
  active.lastHitAt = time;
  active.armed = false;
  active.separated = 0;
  return true;
}
export function finishAttackContacts(active, dt) {
  if (active.contacting) active.separated = 0;
  else {
    active.separated = (active.separated ?? 0) + dt;
    if (active.separated >= 0.06) active.armed = true;
  }
}
