import { BALANCE } from "./model.js";

export const DEFAULT_PREFERENCES = Object.freeze({
  shadows: true,
  quality: "high",
  physicsHz: 120,
  globalCooldown: BALANCE.globalCooldown,
  attackCooldowns: Object.freeze(
    Object.fromEntries(
      Object.entries(BALANCE.classes).map(([name, values]) => [
        name,
        values.cooldown,
      ]),
    ),
  ),
});
export const GRAPHICS_QUALITY = Object.freeze({
  low: { renderScale: 0.6, shadowSize: 512 },
  medium: { renderScale: 0.8, shadowSize: 1024 },
  high: { renderScale: 1, shadowSize: 2048 },
  ultra: { renderScale: 1.2, shadowSize: 4096 },
});
export function normalizePreferences(value = {}) {
  if (!value || typeof value !== "object") value = {};
  const seconds = (v, fallback) =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.max(0, Math.min(300, v))
      : fallback;
  return {
    shadows:
      typeof value.shadows === "boolean"
        ? value.shadows
        : DEFAULT_PREFERENCES.shadows,
    quality: Object.hasOwn(GRAPHICS_QUALITY, value.quality)
      ? value.quality
      : DEFAULT_PREFERENCES.quality,
    physicsHz:
      typeof value.physicsHz === "number" && Number.isFinite(value.physicsHz)
        ? Math.round(Math.max(60, Math.min(120, value.physicsHz)))
        : DEFAULT_PREFERENCES.physicsHz,
    globalCooldown: seconds(
      value.globalCooldown,
      DEFAULT_PREFERENCES.globalCooldown,
    ),
    attackCooldowns: Object.fromEntries(
      Object.entries(DEFAULT_PREFERENCES.attackCooldowns).map(
        ([name, fallback]) => [
          name,
          seconds(value.attackCooldowns?.[name], fallback),
        ],
      ),
    ),
  };
}
