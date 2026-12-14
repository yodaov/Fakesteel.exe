import "./style.css";
import { DEFAULT_PREFERENCES, normalizePreferences } from "./preferences.js";
import {
  BALANCE,
  PARTS,
  PART_MAP,
  DAMAGE_PARTS,
  newRobot,
  defaultAttack,
  uid,
  clamp,
  samplePose,
  encode,
  decode,
  validateRobot,
} from "./model.js";
import { View, RobotVisual, THREE } from "./visuals.js";
import { initPhysics, Simulation, weaponMass } from "./physics.js";
import { Painter } from "./painting.js";
import { CHAIN, multiHitScale } from "./attachments.js";
import { imageData } from "./surfaces.js";
const $ = (id) => document.getElementById(id),
  storageKey = "fakesteel.library.v1";
let library = [],
  selected = 0,
  part = "lowerTorso",
  mode = "appearance",
  attackIndex = 0,
  time = 0,
  pose = {},
  playing = false,
  painting = false,
  shapeId = "",
  preview,
  simulation = null,
  visuals = [],
  accumulator = 0,
  last = performance.now(),
  page = "arena";
const toast = (message) => {
  $("toast").textContent = message;
  $("toast").style.display = "block";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("toast").style.display = "none"), 4200);
};
try {
  const stored = localStorage.getItem(storageKey);
  if (stored) {
    const payload = JSON.parse(stored);
    if (payload.version !== 1 || !Array.isArray(payload.robots))
      throw Error("Unsupported local library.");
    payload.robots.forEach(validateRobot);
    library = payload.robots;
  }
} catch (e) {
  toast(
    `Could not load local library: ${e.message} Import a backup to recover.`,
  );
}
if (!library.length) {
  library = [newRobot("Prototype 01"), newRobot("Prototype 02")];
  library[1].attacks = [defaultAttack("Left straight", "L")];
}
const robot = () => library[selected],
  attack = () => robot().attacks[attackIndex];
function save() {
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ version: 1, robots: library }),
    );
    $("saveState").textContent = "SAVED LOCALLY";
  } catch (e) {
    $("saveState").textContent = "SAVE FAILED";
    toast(
      "Local storage is full or unavailable. Export your robot to keep your changes.",
    );
  }
}
function option(text, value) {
  const o = document.createElement("option");
  o.textContent = text;
  o.value = value;
  return o;
}
function button(text, fn) {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = fn;
  return b;
}
const arena = new View($("arenaView")),
  editor = new View($("editorView"), true);
const preferencesKey = "fakesteel.preferences.v1";
let preferences = { ...DEFAULT_PREFERENCES };
try {
  preferences = normalizePreferences(
    JSON.parse(localStorage.getItem(preferencesKey) ?? "{}"),
  );
} catch {}
arena.applyPreferences(preferences);
editor.applyPreferences(preferences);
$("preferencesOpen").onclick = () => {
  $("prefShadows").checked = preferences.shadows;
  $("prefQuality").value = preferences.quality;
  $("prefPhysicsHz").value = preferences.physicsHz;
  $("prefPhysicsLabel").textContent = `${preferences.physicsHz} Hz`;
  $("prefGlobalCooldown").value = preferences.globalCooldown;
  for (const [name, id] of cooldownControls)
    $(id).value = preferences.attackCooldowns[name];
  $("preferencesDialog").showModal();
};
$("prefPhysicsHz").oninput = () =>
  ($("prefPhysicsLabel").textContent = `${$("prefPhysicsHz").value} Hz`);
$("preferencesCancel").onclick = () => $("preferencesDialog").close();
const cooldownControls = [
  ["Light", "prefLightCooldown"],
  ["Medium", "prefMediumCooldown"],
  ["Heavy", "prefHeavyCooldown"],
  ["Ultra Heavy", "prefUltraCooldown"],
];
$("preferencesForm").onsubmit = (e) => {
  e.preventDefault();
  const next = normalizePreferences({
    shadows: $("prefShadows").checked,
    quality: $("prefQuality").value,
    physicsHz: Number($("prefPhysicsHz").value),
    globalCooldown: Number($("prefGlobalCooldown").value),
    attackCooldowns: Object.fromEntries(
      cooldownControls.map(([name, id]) => [name, Number($(id).value)]),
    ),
  });
  try {
    localStorage.setItem(preferencesKey, JSON.stringify(next));
  } catch {
    toast("Preferences could not be saved.");
    return;
  }
  preferences = next;
  arena.applyPreferences(preferences);
  editor.applyPreferences(preferences);
  simulation?.setPhysicsHz(preferences.physicsHz);
  simulation?.setCooldowns(preferences);
  accumulator = 0;
  $("preferencesDialog").close();
  toast("Preferences saved and applied.");
};
let poseSelected = true;
const posePivot = new THREE.Object3D();
editor.scene.add(posePivot);
let geometryTransform = "translate";
const painter = new Painter({
  getRobot: robot,
  getPreview: () => preview,
  getPart: () => shapeId || part,
  pick: (e) => pick(e, true),
  save,
  onHistory: () => {
    $("paintUndo").disabled = !painter.history().undo.length;
    $("paintRedo").disabled = !painter.history().redo.length;
  },
});
function syncPoseGizmo() {
  if (mode !== "attack" || !preview || !poseSelected) return;
  const p = PART_MAP[part],
    g = preview.parts[part].group;
  posePivot.position.copy(g.position);
  if (p.parent)
    posePivot.position.add(
      new THREE.Vector3(...p.a)
        .sub(new THREE.Vector3(...p.p))
        .applyQuaternion(g.quaternion),
    );
  posePivot.quaternion.copy(g.quaternion);
}
function attachEditorGizmo() {
  editor.gizmo.detach();
  editor.gizmo.showX = true;
  editor.gizmo.showY = true;
  editor.gizmo.showZ = true;
  if (mode === "attack" && preview && poseSelected) {
    syncPoseGizmo();
    editor.gizmo.setMode("rotate");
    editor.gizmo.setSpace("local");
    editor.gizmo.setSize(0.85);
    editor.gizmo.showY = editor.gizmo.showZ = !PART_MAP[part].hinge;
    editor.gizmo.attach(posePivot);
  } else if (shapeId && !painting && preview?.shapes[shapeId]) {
    editor.gizmo.setMode(geometryTransform);
    editor.gizmo.setSpace("local");
    editor.gizmo.setSize(0.85);
    editor.gizmo.attach(preview.shapes[shapeId]);
  }
}
function applyPreviewPose() {
  preview?.pose(mode === "attack" ? pose : {});
  syncPoseGizmo();
}
function selectPart(id) {
  painter.up();
  shapeId = "";
  part = id;
  poseSelected = true;
  document
    .querySelectorAll("#parts button")
    .forEach((b) => b.classList.toggle("active", b.dataset.id === id));
  $("selectedLabel").textContent = PART_MAP[id].label;
  renderPose();
  renderShapes();
}
function renderPartsTree() {
  $("parts").replaceChildren();
  for (const p of PARTS) {
    const b = button(p.label, () => selectPart(p.id));
    b.dataset.id = p.id;
    b.classList.toggle("active", poseSelected && part === p.id && !shapeId);
    $("parts").append(b);
    if (mode !== "appearance") continue;
    for (const shape of allShapes().filter((s) => s.part === p.id)) {
      const child = button(`↳ ${shapeLabel(shape)}`, () => {
        painter.up();
        part = p.id;
        shapeId = shape.id;
        poseSelected = true;
        renderPose();
        renderShapes();
      });
      child.className = "shape-branch";
      child.classList.toggle("active", shapeId === shape.id);
      child.dataset.shapeId = shape.id;
      $("parts").append(child);
    }
  }
}
function loadPreview() {
  editor.gizmo.detach();
  preview?.dispose();
  preview = new RobotVisual(robot(), editor.scene);
  preview.pose(mode === "attack" ? pose : {});
  renderShapes();
}
function refreshArenaSelectors() {
  for (const suffix of ["A", "B"]) {
    const select = $(`select${suffix}`),
      value = select.value;
    select.replaceChildren(
      option("Choose a robot…", ""),
      ...library.map((r) => option(r.name, r.id)),
    );
    select.value = library.some((r) => r.id === value) ? value : "";
    updateSlot(suffix);
  }
  updateFight();
}
function updateSlot(suffix) {
  const r = library.find((r) => r.id === $(`select${suffix}`).value);
  $(`summary${suffix}`).textContent = r
    ? `DEF ${r.stats.Defense} / SPD ${r.stats.Speed} / PWR ${r.stats.Power} · ${r.attacks.length} moves`
    : "Select a robot from your workshop";
}
function updateFight() {
  $("fight").disabled = !$("selectA").value || !$("selectB").value;
}
for (const suffix of ["A", "B"])
  $(`select${suffix}`).onchange = () => {
    updateSlot(suffix);
    updateFight();
  };
function renderRobotTabs() {
  $("robotTabs").replaceChildren(
    ...library.map((r, i) => {
      const b = button(r.name, () => {
        selected = i;
        loadRobot();
      });
      b.classList.toggle("active", selected === i);
      return b;
    }),
  );
}
function renderStats() {
  $("stats").replaceChildren();
  const total = Object.values(robot().stats).reduce((a, b) => a + b, 0);
  $("points").textContent = `${total}/100`;
  for (const name of ["Defense", "Speed", "Power"]) {
    const l = document.createElement("label");
    l.textContent = name;
    const input = document.createElement("input");
    input.type = "number";
    input.min = 0;
    input.max = 100;
    input.value = robot().stats[name];
    input.setAttribute("aria-label", name);
    input.onchange = input.onblur = () => {
      const other = Object.entries(robot().stats)
        .filter(([k]) => k !== name)
        .reduce((a, [, b]) => a + b, 0);
      robot().stats[name] = clamp(
        Math.round(Number(input.value) || 0),
        0,
        100 - other,
      );
      input.value = robot().stats[name];
      $("points").textContent =
        `${Object.values(robot().stats).reduce((a, b) => a + b, 0)}/100`;
      save();
      refreshArenaSelectors();
    };
    l.append(input);
    $("stats").append(l);
  }
}
function loadRobot() {
  painter.up();
  attackIndex = 0;
  time = 0;
  pose = {};
  shapeId = "";
  playing = false;
  $("play").textContent = "▶ Preview";
  $("robotName").value = robot().name;
  renderRobotTabs();
  renderStats();
  renderAttack();
  loadPreview();
  selectPart(part);
  save();
  refreshArenaSelectors();
  painter.onHistory();
}
$("robotName").onchange = () => {
  robot().name = $("robotName").value.trim() || "Untitled robot";
  $("robotName").value = robot().name;
  save();
  renderRobotTabs();
  refreshArenaSelectors();
};
$("newRobot").onclick = () => {
  if (library.length >= 30)
    return toast(
      "The local library holds up to 30 robots. Export some before removing them.",
    );
  library.push(newRobot(`Robot ${library.length + 1}`));
  selected = library.length - 1;
  loadRobot();
};
$("deleteRobot").onclick = () => {
  if (library.length <= 1)
    return toast("Keep at least one robot in your workshop.");
  if (
    !confirm(
      `Delete ${robot().name} from your local library? Export it first if you want a backup.`,
    )
  )
    return;
  library.splice(selected, 1);
  selected = Math.max(0, selected - 1);
  loadRobot();
};
function changePage(next) {
  page = next;
  $("arenaPage").hidden = next !== "arena";
  $("workshopPage").hidden = next !== "workshop";
  $("arenaTab").classList.toggle("active", next === "arena");
  $("workshopTab").classList.toggle("active", next === "workshop");
  if (next === "workshop") loadPreview();
}
$("arenaTab").onclick = () => changePage("arena");
$("workshopTab").onclick = $("goWorkshop").onclick = () =>
  changePage("workshop");
document.querySelectorAll("[data-mode]").forEach(
  (b) =>
    (b.onclick = () => {
      mode = b.dataset.mode;
      painting = false;
      painter.tool = null;
      $("brush").classList.remove("active");
      $("line").classList.remove("active");
      editor.controls.enabled = true;
      editor.gizmo.detach();
      document
        .querySelectorAll("[data-mode]")
        .forEach((x) => x.classList.toggle("active", x === b));
      $("appearanceTools").hidden = mode !== "appearance";
      $("attackTools").hidden = $("timeline").hidden = mode !== "attack";
      editor.range.visible = mode === "attack";
      if (mode === "attack") renderDamageParts();
      $("editorHint").textContent =
        mode === "attack"
          ? "Target pose preview · Physical results may differ in combat"
          : "Orbit to inspect · Select a body part to edit";
      preview.pose(mode === "attack" ? pose : {});
      renderPose();
      renderPartsTree();
      $("selectedLabel").textContent =
        mode === "attack"
          ? PART_MAP[part].label
          : selectedShape()
            ? `${PART_MAP[part].label} / ${selectedShape().kind}`
            : PART_MAP[part].label;
      attachEditorGizmo();
    }),
);
$("restPose").onclick = () => {
  pose = {};
  preview.pose({});
  syncPoseGizmo();
  renderPose();
};
$("bucket").onclick = () => {
  painter.fill($("color").value);
};
function setPaintTool(tool) {
  painter.up();
  painter.tool = painter.tool === tool ? null : tool;
  painting = !!painter.tool;
  $("brush").classList.toggle("active", painter.tool === "brush");
  $("line").classList.toggle("active", painter.tool === "line");
  editor.controls.enabled = !painting;
  attachEditorGizmo();
  $("editorHint").textContent = painting
    ? `${tool === "line" ? "Line" : "Brush"}: drag on the selected part · Ctrl+Z / Ctrl+Y`
    : "Orbit to inspect · Click geometry to select; click elsewhere to deselect";
}
$("brush").onclick = () => setPaintTool("brush");
$("line").onclick = () => setPaintTool("line");
$("paintUndo").onclick = () => painter.undo();
$("paintRedo").onclick = () => painter.redo();
window.addEventListener("keydown", (e) => {
  if (
    page !== "workshop" ||
    /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) ||
    e.target.isContentEditable
  )
    return;
  if (
    mode === "appearance" &&
    (e.ctrlKey || e.metaKey) &&
    ["z", "y"].includes(e.key.toLowerCase())
  ) {
    e.preventDefault();
    if (e.key.toLowerCase() === "y" || e.shiftKey) painter.redo();
    else painter.undo();
  }
  if (e.key === "Escape") {
    shapeId = "";
    if (painting) setPaintTool(painter.tool);
    renderShapes();
  }
});
const raycaster = new THREE.Raycaster(),
  pointer = new THREE.Vector2();
function pick(e, geometry = false) {
  const rect = editor.renderer.domElement.getBoundingClientRect();
  pointer.set(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    (-(e.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointer, editor.camera);
  return raycaster
    .intersectObjects(
      [
        ...Object.values(preview.parts).map((p) => p.mesh),
        ...(geometry ? Object.values(preview.shapes) : []),
      ],
      true,
    )
    .find((hit) => hit.object.userData.paintTarget);
}
let pointerStart = null;
editor.renderer.domElement.tabIndex = 0;
editor.renderer.domElement.addEventListener("pointerdown", (e) => {
  editor.renderer.domElement.focus({ preventScroll: true });
  pointerStart = {
    x: e.clientX,
    y: e.clientY,
    gizmo: editor.gizmo.dragging || !!editor.gizmo.axis,
  };
  if (painting) {
    painter.down(e, $("color").value, Number($("brushSize").value));
  }
});
editor.renderer.domElement.addEventListener("pointermove", (e) => {
  if (painting) painter.move(e);
});
window.addEventListener("pointerup", (e) => {
  if (painting) painter.up();
  else if (
    pointerStart &&
    !pointerStart.gizmo &&
    Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) < 5
  ) {
    const hit = pick(e, mode === "appearance");
    if (mode === "appearance") {
      const s = allShapes().find((s) => s.id === hit?.object.userData.shapeId);
      shapeId = s?.part === part ? s.id : "";
      if (hit?.object.userData.part) selectPart(hit.object.userData.part);
      else renderShapes();
    } else if (hit?.object.userData.part) selectPart(hit.object.userData.part);
    else if (farFromRobot(e)) {
      poseSelected = false;
      editor.gizmo.detach();
      document
        .querySelectorAll("#parts button")
        .forEach((b) => b.classList.remove("active"));
      $("selectedLabel").textContent = "No part selected";
      renderPose();
    }
  }
  pointerStart = null;
});
function farFromRobot(e) {
  const rect = editor.renderer.domElement.getBoundingClientRect();
  if (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  )
    return false;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const { group } of Object.values(preview.parts)) {
    const box = new THREE.Box3().setFromObject(group);
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const p = new THREE.Vector3(x, y, z).project(editor.camera);
          const sx = rect.left + ((p.x + 1) * rect.width) / 2;
          const sy = rect.top + ((1 - p.y) * rect.height) / 2;
          minX = Math.min(minX, sx);
          maxX = Math.max(maxX, sx);
          minY = Math.min(minY, sy);
          maxY = Math.max(maxY, sy);
        }
  }
  return (
    e.clientX < minX - 24 ||
    e.clientX > maxX + 24 ||
    e.clientY < minY - 24 ||
    e.clientY > maxY + 24
  );
}
const allShapes = () => [
  ...robot().appearance.shapes,
  ...(robot().weapon?.shapes ?? []),
];
const selectedShape = () => allShapes().find((s) => s.id === shapeId);
function shapeLabel(s) {
  const index =
    allShapes()
      .filter((x) => x.part === s.part && x.kind === s.kind)
      .indexOf(s) + 1;
  return `${robot().weapon?.shapes.includes(s) ? "Weapon" : "Shape"} · ${s.kind} ${index}`;
}
for (const kind of [
  "cube",
  "sphere",
  "cylinder",
  "cone",
  "capsule",
  "wedge",
  "chain",
])
  $("primitives").append(
    button(kind[0].toUpperCase() + kind.slice(1), () => {
      const weapon = kind === "chain" || $("geometryType").value === "weapon";
      const arr = weapon
        ? (robot().weapon ??= { shapes: [] }).shapes
        : robot().appearance.shapes;
      if (arr.length >= (weapon ? 30 : 100))
        return toast("Geometry limit reached.");
      const s = {
        id: uid(),
        kind,
        part,
        position: [0, 0, 0.22],
        rotation: [0, 0, 0],
        scale: [0.18, 0.18, 0.18],
        color: $("color").value,
      };
      if (kind === "chain") {
        s.links = Math.round(
          clamp(Number($("chainLinks").value) || 8, 1, CHAIN.maxLinks),
        );
        const count = arr
          .filter((s) => s.kind === "chain")
          .reduce((n, s) => n + s.links, 0);
        if (count + s.links > CHAIN.maxRobotLinks)
          return toast("At most 96 physical links per robot.");
      }
      arr.push(s);
      shapeId = s.id;
      loadPreview();
      save();
    }),
  );
function renderShapes() {
  const shapes = allShapes().filter((s) => s.part === part);
  $("shapeSelect").replaceChildren(
    option("Select a shape…", ""),
    ...shapes.map((s) => option(shapeLabel(s), s.id)),
  );
  if (!shapes.some((s) => s.id === shapeId)) shapeId = "";
  $("shapeSelect").value = shapeId;
  renderPartsTree();
  $("selectedLabel").textContent = selectedShape()
    ? `${PART_MAP[part].label} / ${selectedShape().kind}`
    : PART_MAP[part].label;
  $("duplicateShape").disabled = $("deleteShape").disabled = !selectedShape();
  $("chainLinks").value =
    selectedShape()?.kind === "chain"
      ? selectedShape().links
      : $("chainLinks").value;
  $("bucket").textContent = shapeId ? "▣ Fill shape" : "▣ Fill part";
  attachEditorGizmo();
  renderShapeValues();
  const mass = (robot().weapon?.shapes ?? []).reduce(
    (sum, s) => sum + weaponMass(s),
    0,
  );
  $("massInfo").textContent =
    `Base body: ${PARTS.reduce((s, p) => s + p.mass, 0).toFixed(1)} kg · Weapons: ${mass.toFixed(2)} kg. Cosmetic geometry adds no mass.`;
}
$("shapeSelect").onchange = () => {
  shapeId = $("shapeSelect").value;
  renderShapes();
};
function renderShapeValues() {
  $("shapeValues").replaceChildren();
  const s = selectedShape();
  if (!s) return;
  const colorLabel = document.createElement("label");
  colorLabel.textContent = "Shape color";
  const color = document.createElement("input");
  color.type = "color";
  color.value = s.color;
  color.setAttribute("aria-label", "Shape color");
  color.onchange = () => {
    $("color").value = color.value;
    painter.fill(color.value);
  };
  colorLabel.append(color);
  $("shapeValues").append(colorLabel);
  if (robot().weapon?.shapes.includes(s) && s.kind !== "chain") {
    const label = document.createElement("label");
    label.textContent = "Attach to";
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Shape attachment");
    select.append(
      option(PART_MAP[part].label, ""),
      ...robot()
        .weapon.shapes.filter((c) => c.kind === "chain" && c.part === part)
        .map((c) => option(`End of ${shapeLabel(c)} (${c.links} links)`, c.id)),
    );
    select.value = s.chainId ?? "";
    select.onchange = () => {
      if (select.value) {
        s.chainId = select.value;
        const chain = robot().weapon.shapes.find((c) => c.id === s.chainId);
        s.position = [0, (-CHAIN.spacing * chain.scale[1]) / 2, 0];
      } else {
        delete s.chainId;
        s.position = [0, 0, 0.22];
      }
      loadPreview();
      save();
    };
    label.append(select);
    $("shapeValues").append(label);
  }
  for (const field of ["position", "rotation", "scale"]) {
    const label = document.createElement("label");
    label.textContent = field === "rotation" ? "Rotate °" : field;
    const row = document.createElement("span");
    row.className = "vector";
    s[field].forEach((value, axis) => {
      const input = document.createElement("input");
      input.type = "number";
      input.step = field === "rotation" ? 5 : 0.02;
      input.value = (
        field === "rotation" ? (value * 180) / Math.PI : value
      ).toFixed(2);
      input.setAttribute("aria-label", `${field} ${"XYZ"[axis]}`);
      input.onchange = () => {
        s[field][axis] =
          clamp(
            Number(input.value) || 0,
            field === "scale" ? 0.02 : field === "position" ? -3 : -360,
            field === "scale" ? 2 : field === "position" ? 3 : 360,
          ) * (field === "rotation" ? Math.PI / 180 : 1);
        loadPreview();
        save();
      };
      row.append(input);
    });
    label.append(row);
    $("shapeValues").append(label);
  }
}
document.querySelectorAll("[data-transform]").forEach(
  (b) =>
    (b.onclick = () => {
      geometryTransform = b.dataset.transform;
      editor.gizmo.setMode(b.dataset.transform);
      document
        .querySelectorAll("[data-transform]")
        .forEach((x) => x.classList.toggle("active", x === b));
    }),
);
editor.gizmo.addEventListener("objectChange", () => {
  if (mode === "attack" && editor.gizmo.object === posePivot) {
    const p = PART_MAP[part];
    const rotation = posePivot.quaternion.clone();
    if (p.parent)
      rotation.premultiply(
        preview.parts[p.parent].group.quaternion.clone().invert(),
      );
    const e = new THREE.Euler().setFromQuaternion(rotation, "XYZ");
    pose[part] = p.hinge ? [clamp(e.x, ...p.limits), 0, 0] : [e.x, e.y, e.z];
    applyPreviewPose();
    renderPose();
    return;
  }
  const s = selectedShape(),
    o = editor.gizmo.object;
  if (!s || !o) return;
  s.position = o.position.toArray().map((x) => clamp(x, -3, 3));
  s.rotation = [o.rotation.x, o.rotation.y, o.rotation.z];
  s.scale = o.scale.toArray().map((x) => clamp(x, 0.02, 2));
  o.position.fromArray(s.position);
  o.scale.fromArray(s.scale);
  renderShapeValues();
  save();
});
editor.gizmo.addEventListener("mouseDown", () => {
  playing = false;
  $("play").textContent = "▶ Preview";
});
editor.gizmo.addEventListener("mouseUp", () => {
  if (mode === "appearance" && selectedShape()?.kind === "chain") loadPreview();
});
$("poseRotate").onclick = () => {
  attachEditorGizmo();
};
$("deleteShape").onclick = () => {
  for (const s of allShapes())
    if (s.chainId === shapeId) {
      delete s.chainId;
      s.position = [0, 0, 0.22];
    }
  robot().appearance.shapes = robot().appearance.shapes.filter(
    (s) => s.id !== shapeId,
  );
  if (robot().weapon) {
    robot().weapon.shapes = robot().weapon.shapes.filter(
      (s) => s.id !== shapeId,
    );
    if (!robot().weapon.shapes.length) robot().weapon = null;
  }
  shapeId = "";
  loadPreview();
  save();
};
$("duplicateShape").onclick = () => {
  painter.up();
  const source = selectedShape();
  if (!source) return;
  const arr = robot().weapon?.shapes.includes(source)
    ? robot().weapon.shapes
    : robot().appearance.shapes;
  if (arr.length >= (arr === robot().appearance.shapes ? 100 : 30))
    return toast("Geometry limit reached.");
  if (
    source.kind === "chain" &&
    arr.filter((s) => s.kind === "chain").reduce((n, s) => n + s.links, 0) +
      source.links >
      CHAIN.maxRobotLinks
  )
    return toast("At most 96 physical links per robot.");
  const copy = structuredClone(source);
  copy.id = uid();
  copy.position[0] = clamp(copy.position[0] + 0.06, -3, 3);
  arr.push(copy);
  shapeId = copy.id;
  loadPreview();
  save();
};
$("chainLinks").onchange = () => {
  const shape = selectedShape();
  let links = Math.round(
    clamp(Number($("chainLinks").value) || 8, 1, CHAIN.maxLinks),
  );
  if (shape?.kind === "chain") {
    const shapes = robot().weapon?.shapes.includes(shape)
      ? robot().weapon.shapes
      : robot().appearance.shapes;
    const others = shapes
      .filter((s) => s.kind === "chain" && s !== shape)
      .reduce((n, s) => n + s.links, 0);
    links = Math.min(links, CHAIN.maxRobotLinks - others);
    shape.links = links;
    loadPreview();
    save();
  }
  $("chainLinks").value = links;
};
let imageTarget = null;
$("addImage").onclick = () => {
  painter.up();
  imageTarget = {
    robot: robot(),
    id: shapeId || part,
    side: $("imageSide").value,
  };
  $("imageInput").click();
};
$("imageInput").onchange = async () => {
  const target = imageTarget,
    file = $("imageInput").files[0];
  $("imageInput").value = "";
  if (!target || !file) return;
  try {
    const data = await imageData(file);
    const shape = [
      ...target.robot.appearance.shapes,
      ...(target.robot.weapon?.shapes ?? []),
    ].find((s) => s.id === target.id);
    if (shape) (shape.decals ??= {})[target.side] = data;
    else if (PART_MAP[target.id])
      ((target.robot.appearance.decals ??= {})[target.id] ??= {})[target.side] =
        data;
    else return;
    if (robot() === target.robot) loadPreview();
    save();
    toast("Image attached to the selected side.");
  } catch (e) {
    toast(e.message);
  }
};
$("removeImage").onclick = () => {
  const shape = selectedShape();
  const decals = shape ? shape.decals : robot().appearance.decals?.[part];
  if (decals) delete decals[$("imageSide").value];
  loadPreview();
  save();
};
function renderAttack() {
  const a = attack();
  $("attackSelect").replaceChildren(
    ...robot().attacks.map((a, i) => option(a.name, i)),
  );
  $("attackSelect").value = attackIndex;
  for (const id of [
    "attackName",
    "attackClass",
    "hitCount",
    "animationWeight",
    "attackKnockback",
    "priority",
    "duration",
    "distance",
    "play",
    "keyAdd",
    "keyDelete",
  ])
    $(id).disabled = !a;
  if (!a) {
    $("damageParts").replaceChildren();
    $("keys").replaceChildren();
    return;
  }
  $("attackName").value = a.name;
  $("attackClass").value = a.class;
  $("hitCount").value = a.hitCount ?? 1;
  $("multiHitInfo").textContent =
    `${a.hitCount ?? 1} hit(s) · ${(multiHitScale(a) * 100).toFixed(0)}% damage per hit · ${((a.hitCount ?? 1) * multiHitScale(a) * 100).toFixed(0)}% total if every hit lands. Knockback only on the final hit: ${Math.round((1 + BALANCE.comboKnockbackPerHit * ((a.hitCount ?? 1) - 1)) * 100)}% when enabled.`;
  $("animationWeight").value = a.animationWeight ?? 0.5;
  $("attackKnockback").checked = a.knockback !== false;
  updateWeightLabel();
  $("priority").value = a.priority;
  $("duration").value = a.duration;
  $("distance").value = a.distance;
  $("scrubber").max = a.duration;
  editor.range.scale.setScalar(a.distance);
  renderDamageParts();
  renderKeys();
  renderPose();
}
function renderDamageParts() {
  $("damageParts").replaceChildren();
  const a = attack();
  if (!a) return;
  const equipped = new Set(
    (robot().weapon?.shapes ?? []).map((shape) => `weapon:${shape.part}`),
  );
  for (const id of DAMAGE_PARTS.filter(
    (id) =>
      !id.startsWith("weapon:") || equipped.has(id) || a.damaging.includes(id),
  )) {
    const l = document.createElement("label"),
      input = document.createElement("input");
    input.type = "checkbox";
    input.checked = a.damaging.includes(id);
    l.append(
      input,
      document.createTextNode(
        id === "weapon"
          ? "All weapons"
          : id.startsWith("weapon:")
            ? `${PART_MAP[id.slice(7)]?.label} weapon`
            : (PART_MAP[id]?.label ?? id),
      ),
    );
    input.onchange = () => {
      if (!input.checked && a.damaging.length === 1) {
        input.checked = true;
        return toast("An attack needs at least one damaging part.");
      }
      a.damaging = input.checked
        ? [...a.damaging, id]
        : a.damaging.filter((p) => p !== id);
      save();
    };
    $("damageParts").append(l);
  }
}
function renderPose() {
  $("poseInputs").replaceChildren();
  const p = PART_MAP[part];
  ["X", "Y", "Z"].forEach((axis, i) => {
    const l = document.createElement("label");
    l.textContent = `${axis} angle °`;
    const input = document.createElement("input");
    input.type = "number";
    input.step = 5;
    input.min =
      p.hinge && i === 0 ? Math.ceil((p.limits[0] * 180) / Math.PI) : -180;
    input.max =
      p.hinge && i === 0 ? Math.floor((p.limits[1] * 180) / Math.PI) : 180;
    input.value = Math.round(((pose[part]?.[i] ?? 0) * 180) / Math.PI);
    input.disabled = !poseSelected || (p.hinge && i > 0);
    input.oninput = () => {
      (pose[part] ??= [0, 0, 0])[i] =
        (clamp(Number(input.value) || 0, Number(input.min), Number(input.max)) *
          Math.PI) /
        180;
      applyPreviewPose();
    };
    l.append(input);
    $("poseInputs").append(l);
  });
}
function seek(t) {
  time = t;
  if ($("keyPlayhead") && attack())
    $("keyPlayhead").style.left = `${(t / attack().duration) * 100}%`;
  $("scrubber").value = t;
  $("timeLabel").textContent = `${t.toFixed(2)} s`;
  if (attack()) {
    pose = samplePose(attack(), t);
    applyPreviewPose();
    renderPose();
  }
}
function updateWeightLabel() {
  const v = Number($("animationWeight").value);
  $("animationWeightLabel").textContent =
    `${Math.round(v * 100)}% · ${v === 2 ? "Maximum priority" : v > 1 ? "Strong animation priority" : v < 0.5 ? "Loose" : v > 0.5 ? "Animation first" : "Balanced"}`;
}
$("animationWeight").oninput = () => {
  if (!attack()) return;
  attack().animationWeight = Number($("animationWeight").value);
  updateWeightLabel();
  save();
};
$("attackKnockback").onchange = () => {
  if (!attack()) return;
  attack().knockback = $("attackKnockback").checked;
  save();
};
function renderKeys() {
  const a = attack(),
    track = $("keys");
  track.replaceChildren();
  if (!a) return;
  const playhead = document.createElement("span");
  playhead.id = "keyPlayhead";
  playhead.style.left = `${(time / a.duration) * 100}%`;
  track.append(playhead);
  for (const [index, k] of a.keys.entries()) {
    const marker = button("◆", () => {
      playing = false;
      seek(k.t);
    });
    marker.className = "key-marker";
    const refresh = () => {
      marker.style.left = `${(k.t / a.duration) * 100}%`;
      marker.title = `Keyframe ${index + 1}: ${k.t.toFixed(2)} s · drag to move`;
      marker.setAttribute("aria-label", marker.title);
      marker.dataset.time = k.t.toFixed(2);
    };
    refresh();
    let dragging = false,
      startX = 0,
      startTime = 0;
    marker.onpointerdown = (e) => {
      e.preventDefault();
      playing = false;
      dragging = true;
      startX = e.clientX;
      startTime = k.t;
      marker.setPointerCapture(e.pointerId);
      seek(k.t);
    };
    marker.onpointermove = (e) => {
      if (!dragging) return;
      const width = track.getBoundingClientRect().width;
      k.t = clamp(
        startTime + ((e.clientX - startX) / width) * a.duration,
        index ? a.keys[index - 1].t + 0.001 : 0,
        index + 1 < a.keys.length ? a.keys[index + 1].t - 0.001 : a.duration,
      );
      refresh();
      seek(k.t);
    };
    marker.onpointerup = marker.onpointercancel = () => {
      if (dragging) {
        dragging = false;
        save();
      }
    };
    track.append(marker);
  }
}
$("attackSelect").onchange = () => {
  attackIndex = Number($("attackSelect").value);
  playing = false;
  time = 0;
  renderAttack();
  seek(0);
};
$("attackAdd").onclick = () => {
  if (robot().attacks.length >= 40)
    return toast("Maximum 40 attacks per robot.");
  robot().attacks.push(defaultAttack(`Movement ${robot().attacks.length + 1}`));
  attackIndex = robot().attacks.length - 1;
  renderAttack();
  seek(0);
  save();
  refreshArenaSelectors();
};
$("attackDelete").onclick = () => {
  if (!attack()) return;
  robot().attacks.splice(attackIndex, 1);
  attackIndex = Math.max(0, attackIndex - 1);
  playing = false;
  renderAttack();
  seek(0);
  save();
  refreshArenaSelectors();
};
for (const [id, key] of [
  ["attackName", "name"],
  ["attackClass", "class"],
  ["priority", "priority"],
  ["hitCount", "hitCount"],
  ["duration", "duration"],
  ["distance", "distance"],
])
  $(id).onchange = () => {
    const a = attack();
    if (!a) return;
    if (key === "name") a.name = $(id).value.trim() || "Movement";
    else if (key === "class") a.class = $(id).value;
    else {
      const val = Number($(id).value) || Number($(id).min);
      const bounded = clamp(val, Number($(id).min), Number($(id).max));
      if (key === "duration") {
        const scale = bounded / a.duration;
        a.keys.forEach((k) => (k.t *= scale));
        time *= scale;
      }
      a[key] = ["priority", "hitCount"].includes(key)
        ? Math.round(bounded)
        : bounded;
    }
    renderAttack();
    save();
  };
$("scrubber").oninput = () => {
  playing = false;
  $("play").textContent = "▶ Preview";
  seek(Number($("scrubber").value));
};
$("keyAdd").onclick = () => {
  const a = attack();
  if (!a) return;
  const key = { t: Math.round(time * 100) / 100, pose: structuredClone(pose) },
    i = a.keys.findIndex((k) => Math.abs(k.t - key.t) < 0.006);
  if (i >= 0) a.keys[i] = key;
  else if (a.keys.length < 200) a.keys.push(key);
  a.keys.sort((a, b) => a.t - b.t);
  save();
  renderKeys();
  toast("Keyframe saved.");
};
$("keyDelete").onclick = () => {
  const a = attack();
  if (!a || a.keys.length <= 1) return toast("Keep at least one keyframe.");
  const i = a.keys.findIndex((k) => Math.abs(k.t - time) < 0.015);
  if (i < 0) return toast("Click a keyframe marker first.");
  a.keys.splice(i, 1);
  save();
  renderKeys();
};
$("play").onclick = () => {
  playing = !playing;
  $("play").textContent = playing ? "Ⅱ Pause" : "▶ Preview";
};
$("export").onclick = () => {
  const kind = $("exportKind").value,
    data =
      kind === "robot"
        ? robot()
        : kind === "appearance"
          ? robot().appearance
          : attack();
  if (!data) return toast("Create an attack before exporting it.");
  const blob = new Blob([encode(kind, data)], { type: "application/json" }),
    url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = `${robot().name.replace(/[^a-z0-9_-]/gi, "_")}.${kind}.fsteel`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`${kind} exported.`);
};
$("import").onclick = () => $("fileInput").click();
$("fileInput").onchange = async () => {
  try {
    const f = $("fileInput").files[0];
    if (!f) return;
    if (f.size > 12000000) throw Error("File exceeds 12 MB.");
    const d = decode(await f.text());
    if (d.kind === "robot") {
      if (library.length >= 30) throw Error("Library is full.");
      d.data.id = uid();
      d.data.attacks.forEach((a) => (a.id = uid()));
      library.push(d.data);
      selected = library.length - 1;
      loadRobot();
    } else if (d.kind === "appearance") {
      robot().appearance = d.data;
      loadPreview();
      save();
    } else {
      if (robot().attacks.length >= 40) throw Error("Attack library is full.");
      d.data.id = uid();
      robot().attacks.push(d.data);
      attackIndex = robot().attacks.length - 1;
      renderAttack();
      save();
    }
    toast(`${d.kind} imported.`);
    refreshArenaSelectors();
  } catch (e) {
    toast(`Import rejected: ${e.message}`);
  } finally {
    $("fileInput").value = "";
  }
};
$("fight").onclick = () => {
  if ($("fight").disabled) return;
  simulation = new Simulation(preferences);
  visuals = [];
  for (const [i, suffix] of ["A", "B"].entries()) {
    const r = library.find((r) => r.id === $(`select${suffix}`).value);
    simulation.add(
      r,
      i === 0 ? -1.4 : 1.4,
      0,
      i === 0 ? Math.PI / 2 : -Math.PI / 2,
    );
    visuals.push(new RobotVisual(r, arena.scene));
    $(`select${suffix}`).disabled = true;
  }
  $("fight").hidden = true;
  $("endFight").hidden = false;
  $("matchOverlay").hidden = true;
  $("matchState").textContent = "LIVE / AUTONOMOUS";
  accumulator = 0;
};
$("endFight").onclick = () => simulation?.stop();
$("reset").onclick = () => {
  $("endFight").hidden = true;
  simulation?.dispose();
  simulation = null;
  visuals.forEach((v) => v.dispose());
  visuals = [];
  accumulator = 0;
  $("reset").hidden = true;
  $("fight").hidden = false;
  $("matchOverlay").hidden = false;
  $("matchOverlay").innerHTML =
    '<span class="eyebrow">AWAITING CONTENDERS</span><h2>The ring is yours.</h2><p>Select two robots to start a match.</p>';
  $("clock").textContent = "00:00";
  $("matchState").textContent = "STANDBY";
  $("events").replaceChildren(document.createTextNode("Waiting for a match."));
  for (const suffix of ["A", "B"]) {
    $(`select${suffix}`).disabled = false;
    $(`select${suffix}`).value = "";
    $(`hp${suffix}`).style.width = "100%";
    $(`health${suffix}`).textContent = "100 HP";
    updateSlot(suffix);
  }
  updateFight();
};
// Process at most one visible frame per 60 Hz time slot. Skipped callbacks do
// not advance `last`, so the existing fixed-step physics keeps real elapsed time.
let lastFrameSlot = -1;
function animate(now) {
  requestAnimationFrame(animate);
  const frameSlot = Math.floor((now * 60) / 1000);
  if (frameSlot === lastFrameSlot) return;
  lastFrameSlot = frameSlot;
  const elapsed = Math.min(0.08, (now - last) / 1000);
  last = now;
  if (simulation) {
    const slow = simulation.slow > 0;
    simulation.slow = Math.max(0, simulation.slow - elapsed);
    accumulator += elapsed * (slow ? BALANCE.slowMotion : 1);
    let steps = 0;
    while (accumulator >= simulation.dt && steps++ < 12) {
      simulation.step();
      accumulator -= simulation.dt;
    }
    visuals.forEach((v, i) => v.sync(simulation.fighters[i], simulation.time));
    const minutes = Math.floor(simulation.time / 60),
      seconds = Math.floor(simulation.time % 60);
    $("clock").textContent =
      `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    for (const [i, suffix] of ["A", "B"].entries()) {
      const f = simulation.fighters[i];
      $(`hp${suffix}`).style.width = `${f.hp}%`;
      $(`health${suffix}`).textContent =
        `${f.hp.toFixed(1)} HP${f.recovering ? " · RECOVERING" : ""}`;
    }
    $("events").replaceChildren(
      ...simulation.logs.slice(0, 12).map((log) => {
        const p = document.createElement("p");
        p.textContent = `${log.time.toFixed(1)}  ${log.text}`;
        return p;
      }),
    );
    if (simulation.finished) {
      $("reset").hidden = false;
      $("endFight").hidden = true;
      $("matchState").textContent = slow
        ? "FINAL BLOW / SLOW MOTION"
        : "MATCH COMPLETE";
      if (!slow) {
        $("matchOverlay").hidden = false;
        $("matchOverlay").replaceChildren();
        const label = document.createElement("span");
        label.className = "eyebrow";
        label.textContent = simulation.aborted ? "FIGHT ENDED" : "KNOCKOUT";
        const title = document.createElement("h2");
        title.textContent = simulation.aborted
          ? "No winner declared."
          : `${simulation.winner?.data.name ?? "Robot"} wins.`;
        $("matchOverlay").append(label, title);
      }
    }
  }
  if (page === "workshop") {
    if (playing && attack()) {
      time = (time + elapsed) % attack().duration;
      seek(time);
    }
    editor.render();
  } else arena.render();
}
try {
  await initPhysics();
  loadRobot();
  editor.range.visible = false;
  refreshArenaSelectors();
  requestAnimationFrame(animate);
} catch (e) {
  toast(`Physics initialization failed: ${e.message}`);
  console.error(e);
}
// Read-only diagnostics for automated acceptance runs.
window.fakeSteel = {
  get simulation() {
    return simulation;
  },
  get library() {
    return structuredClone(library);
  },
  get preview() {
    return preview;
  },
};
