// Texture painting with screen-space straight strokes and per-robot history.
// Each cuboid face occupies a distinct tile in the part's texture atlas.
export class Painter {
  constructor({ getRobot, getPreview, getPart, pick, save, onHistory }) {
    Object.assign(this, {
      getRobot,
      getPreview,
      getPart,
      pick,
      save,
      onHistory,
    });
    this.tool = null;
    this.histories = new Map();
    this.stroke = null;
  }
  history() {
    const id = this.getRobot().id;
    if (!this.histories.has(id)) this.histories.set(id, { undo: [], redo: [] });
    return this.histories.get(id);
  }
  snapshot(part) {
    return this.getPreview().paint[part].ctx.getImageData(0, 0, 256, 256);
  }
  restore(part, image) {
    const p = this.getPreview().paint[part];
    p.ctx.putImageData(image, 0, 0);
    p.texture.needsUpdate = true;
  }
  persist(part) {
    const p = this.getPreview().paint[part];
    const r = this.getRobot();
    const shape = [...r.appearance.shapes, ...(r.weapon?.shapes ?? [])].find(
      (s) => s.id === part,
    );
    if (shape) shape.texture = p.canvas.toDataURL("image/png");
    else r.appearance.textures[part] = p.canvas.toDataURL("image/png");
    this.save();
  }
  commit(part, before) {
    const h = this.history();
    h.undo.push({ part, before, after: this.snapshot(part) });
    if (h.undo.length > 40) h.undo.shift();
    h.redo = [];
    this.persist(part);
    this.onHistory();
  }
  async fill(color) {
    const part = this.getPart(),
      p = this.getPreview().paint[part];
    await p.loaded;
    if (p !== this.getPreview().paint[part]) return;
    const before = this.snapshot(part);
    p.ctx.fillStyle = color;
    p.ctx.fillRect(0, 0, 256, 256);
    p.texture.needsUpdate = true;
    const r = this.getRobot();
    const shape = [...r.appearance.shapes, ...(r.weapon?.shapes ?? [])].find(
      (s) => s.id === part,
    );
    if (shape) shape.color = color;
    else r.appearance.colors[part] = color;
    this.commit(part, before);
  }
  undo() {
    if (this.stroke) return;
    const h = this.history(),
      entry = h.undo.pop();
    if (!entry) return;
    if (!this.getPreview().paint[entry.part]) return this.undo();
    this.restore(entry.part, entry.before);
    h.redo.push(entry);
    this.persist(entry.part);
    this.onHistory();
  }
  redo() {
    if (this.stroke) return;
    const h = this.history(),
      entry = h.redo.pop();
    if (!entry) return;
    if (!this.getPreview().paint[entry.part]) return this.redo();
    this.restore(entry.part, entry.after);
    h.undo.push(entry);
    this.persist(entry.part);
    this.onHistory();
  }
  down(event, color, radius) {
    const hit = this.pick(event);
    if (
      !hit?.uv ||
      hit.object.userData.paintTarget !== this.getPart() ||
      !this.getPreview().paint[this.getPart()]?.ready
    )
      return false;
    this.stroke = {
      part: this.getPart(),
      before: this.snapshot(this.getPart()),
      start: { clientX: event.clientX, clientY: event.clientY },
      last: null,
      color,
      radius,
      touched: false,
    };
    this.dot(event);
    return true;
  }
  dot(event) {
    const s = this.stroke,
      hit = this.pick(event);
    if (!s || !hit?.uv || hit.object.userData.paintTarget !== s.part) {
      if (s) s.last = null;
      return;
    }
    const p = this.getPreview().paint[s.part],
      ctx = p.ctx,
      // Sphere/capsule poles can have a small seam UV offset; their material
      // uses clamp-to-edge sampling, so paint the corresponding edge texel.
      x = Math.min(255.999, Math.max(0, hit.uv.x * 256)),
      y = Math.min(255.999, Math.max(0, (1 - hit.uv.y) * 256)),
      face = p.tileByUV
        ? Math.min(2, Math.floor(hit.uv.x * 3)) +
          3 * Math.min(1, Math.floor(hit.uv.y * 2))
        : p.atlas
          ? Math.floor(hit.faceIndex / 2)
          : p.regions
            ? hit.uv.x < 2 / 3
              ? 0
              : hit.uv.y > 0.5
                ? 1
                : 2
            : 0;
    ctx.save();
    ctx.beginPath();
    if (p.atlas)
      ctx.rect(
        ((face % 3) * 256) / 3,
        (1 - Math.floor(face / 3)) * 128,
        256 / 3,
        128,
      );
    else if (p.regions) {
      const r = p.regions[face];
      ctx.rect(r.x * 256, r.y * 256, r.w * 256, r.h * 256);
    } else ctx.rect(0, 0, 256, 256);
    ctx.clip();
    ctx.strokeStyle = ctx.fillStyle = s.color;
    ctx.lineWidth = s.radius * 2;
    ctx.lineCap = "round";
    if (s.last?.face === face && Math.hypot(x - s.last.x, y - s.last.y) < 128) {
      ctx.beginPath();
      ctx.moveTo(s.last.x, s.last.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, s.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    p.texture.needsUpdate = true;
    s.last = { x, y, face };
    s.touched = true;
  }
  move(event) {
    const s = this.stroke;
    if (!s) return;
    if (this.tool === "line") {
      this.restore(s.part, s.before);
      s.last = null;
      const dx = event.clientX - s.start.clientX,
        dy = event.clientY - s.start.clientY,
        steps = Math.min(300, Math.max(1, Math.ceil(Math.hypot(dx, dy) / 2)));
      for (let i = 0; i <= steps; i++)
        this.dot({
          clientX: s.start.clientX + (dx * i) / steps,
          clientY: s.start.clientY + (dy * i) / steps,
        });
    } else this.dot(event);
  }
  up() {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    if (s.touched) this.commit(s.part, s.before);
  }
}
