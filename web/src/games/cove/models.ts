import * as T from 'three';
import { colors, catalog, X, Z, size, clamp, type Park, type Lot } from '../../../../games/cove';

export const V = T.Vector3,
  tau = Math.PI * 2;
const up = new V(0, 1, 0);
const cream = '#fff3cd',
  red = '#f3334f',
  navy = '#174264',
  yellow = '#ffb519',
  aqua = '#05c8c2',
  blue = '#3575eb',
  pink = '#ff7094',
  wood = '#99502c';
const paints = [red, yellow, aqua, blue, pink, '#9a52d7'];
const paint = (i: number) => paints[i % paints.length]!;
const noise = (i: number) => {
  const a = Math.sin(i * 451.51 + 23.17) * 10001;
  return a - Math.floor(a);
};
function shapes() {
  return {
    box: new T.BoxGeometry(),
    ball: new T.IcosahedronGeometry(0.5, 0),
    round: new T.SphereGeometry(0.5, 10, 7),
    disk: new T.CylinderGeometry(0.5, 0.5, 1, 16),
    cone: new T.CylinderGeometry(0.05, 0.5, 1, 10),
    tube: new T.CylinderGeometry(0.5, 0.5, 1, 6),
    glow: new T.IcosahedronGeometry(0.5, 0),
  };
}
type Shape = keyof ReturnType<typeof shapes>;
// Batch by shape, including the moving pieces. A crowd or a long track adds instances,
// without one WebGL draw call for each support, cross tie or person.
export class Batch {
  group = new T.Group();
  geometry = shapes();
  mat = new T.MeshLambertMaterial({ flatShading: true });
  glow = new T.MeshBasicMaterial();
  parts = new Map<Shape, T.InstancedMesh>();
  ids = new Map<Shape, number[]>();
  root = new T.Object3D();
  obj = new T.Object3D();
  color = new T.Color();
  id = 0;
  constructor(public cast = true) {}
  reset() {
    for (const m of this.parts.values()) m.count = 0;
    this.origin();
  }
  origin(x = 0, z = 0, angle = 0, y = 0, id = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(0, angle, 0);
    this.root.updateMatrix();
    this.id = id;
  }
  part(key: Shape, c: string, x: number, y: number, z: number, w: number, h = w, d = w, q?: T.Quaternion) {
    let mesh = this.parts.get(key);
    const i = mesh?.count ?? 0;
    if (!mesh || i === mesh.instanceMatrix.count) {
      const m = new T.InstancedMesh(this.geometry[key], key === 'glow' ? this.glow : this.mat, Math.max(64, i * 2));
      m.castShadow = this.cast && key !== 'glow';
      m.receiveShadow = this.cast;
      m.frustumCulled = false;
      m.count = i;
      m.setColorAt(0, this.color);
      if (mesh) {
        m.instanceMatrix.array.set(mesh.instanceMatrix.array);
        m.instanceColor!.array.set(mesh.instanceColor!.array);
        this.group.remove(mesh);
        mesh.dispose();
      } else this.ids.set(key, []);
      mesh = m;
      this.group.add(m);
      this.parts.set(key, m);
    }
    const o = this.obj;
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    if (q) o.quaternion.copy(q);
    else o.quaternion.identity();
    o.updateMatrix();
    o.matrix.premultiply(this.root.matrix);
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, this.color.set(c));
    mesh.count++;
    this.ids.get(key)![i] = this.id;
  }
  box(c: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.part('box', c, x, y, z, w, h, d);
  }
  ball(c: string, x: number, y: number, z: number, w: number, h = w, d = w) {
    this.part('ball', c, x, y, z, w, h, d);
  }
  disk(c: string, x: number, y: number, z: number, w: number, h: number) {
    this.part('disk', c, x, y, z, w, h);
  }
  bulb(x: number, y: number, z: number, w = 0.08, c = '#fff59e') {
    this.part('glow', c, x, y, z, w);
  }
  beam(c: string, a: T.Vector3, b: T.Vector3, w: number) {
    const v = b.clone().sub(a);
    this.part(
      'tube',
      c,
      (a.x + b.x) / 2,
      (a.y + b.y) / 2,
      (a.z + b.z) / 2,
      w,
      v.length() + 0.008,
      w,
      new T.Quaternion().setFromUnitVectors(up, v.normalize()),
    );
  }
  finish() {
    for (const m of this.parts.values()) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
      m.boundingSphere = null;
    }
  }
  pick(ray: T.Raycaster) {
    const hit = ray.intersectObjects(this.group.children, false)[0];
    if (hit) for (const [k, m] of this.parts) if (m === hit.object) return this.ids.get(k)![hit.instanceId!];
    return 0;
  }
  dispose() {
    for (const m of this.parts.values()) m.dispose();
    for (const g of Object.values(this.geometry)) g.dispose();
    this.mat.dispose();
    this.glow.dispose();
  }
}
function tree(b: Batch, x: number, z: number, h: number, seed: number) {
  b.box(wood, x, h * 0.25, z, h * 0.11, h * 0.5, h * 0.11);
  if (seed % 3) {
    b.part('cone', seed % 2 ? '#118369' : '#258856', x, h * 0.53, z, h * 0.62, h * 0.76);
    b.part('cone', seed % 2 ? '#28b275' : '#64b944', x, h * 0.77, z, h * 0.49, h * 0.69);
  } else {
    b.ball('#3e9e49', x, h * 0.58, z, h * 0.79, h * 0.68);
    b.ball(seed % 2 ? '#98ce36' : '#69c341', x - 0.05, h * 0.81, z, h * 0.66, h * 0.65);
  }
}
function flag(b: Batch, x: number, y: number, z: number, c: string) {
  b.box(cream, x, y + 0.27, z, 0.028, 0.58, 0.028);
  b.box(c, x + 0.16, y + 0.46, z, 0.32, 0.18, 0.032);
  b.bulb(x, y + 0.58, z, 0.07);
}
export function terrain(b: Batch) {
  b.origin();
  b.box('#23bcd3', 10, -0.58, 10, 160, 0.2, 160);
  for (let i = 0; i < 520; i++) {
    const x = noise(i) * 56 - 18,
      z = noise(i + 800) * 56 - 18;
    if (Math.abs(x - 10) < 12 && Math.abs(z - 10) < 12) continue;
    b.box(i % 4 ? '#76e3e7' : '#c9f8e9', x, -0.469, z, 0.15 + noise(i + 40) * 0.85, 0.01, 0.052);
  }
  for (let i = 0; i < 20; i++) {
    const a = (i * tau) / 20,
      x = 10 + Math.sin(a) * 27,
      z = 10 + Math.cos(a) * 27;
    b.ball('#479b8c', x, -1, z, 12, 5 + noise(i) * 9, 10);
    b.ball('#7ab968', x, -1, z, 10, 6 + noise(i) * 9, 9);
  }
  b.box('#ffe09b', 10, -0.39, 10, 22.7, 0.47, 22.7);
  b.box('#88ca52', 10, -0.13, 10, 21, 0.25, 21);
  for (let i = 0; i < 76; i++) {
    const angle = (i * tau) / 76,
      r = 13 + noise(i) * 1.1;
    const x = 10 + Math.sin(angle) * r,
      z = 10 + Math.cos(angle) * r;
    if (z > 20 || (Math.abs(x - 10) < 10 && z > 0)) continue;
    b.ball('#ffeeae', x, -0.52, z, 4, 0.88, 4);
    b.ball('#67b945', x, -0.42, z, 3.8, 1.17, 3.8);
    tree(b, x, z, 1.2 + noise(i) * 1.6, i);
  }
  for (const [x, z] of [
    [-4, 15],
    [17, 24],
    [6, 26],
    [24, 9],
    [15, -6],
  ] as const) {
    b.part('round', cream, x, -0.43, z, 1.8, 0.6, 0.76);
    b.box(wood, x, 0.4, z, 0.046, 1.8, 0.046);
    for (let j = 0; j < 9; j++)
      b.box(j < 3 ? red : cream, x + 0.04 * (9 - j), 0.04 + j * 0.14, z, 0.08 * (9 - j), 0.15, 0.03);
  }
  for (let i = 0; i < 21; i++)
    for (let edge = 0; edge < 4; edge++) {
      if (edge === 0 && i === 10) continue;
      b.origin(10, 10, (edge * Math.PI) / 2);
      b.box(wood, i - 10, 0.16, 10.48, 0.08, 0.32, 0.08);
      b.box('#d08a44', i - 10, 0.21, 10.48, 1, 0.087, 0.056);
    }
  b.origin(10, 20);
  b.box('#c88446', 0, -0.076, 2, 2, 0.15, 4);
  for (let j = 0; j < 13; j++) b.box('#eeb974', 0, 0.01, j * 0.29 + 0.25, 1.98, 0.05, 0.273);
  for (const x of [-0.83, 0.83]) {
    b.box(red, x, 0.57, 0, 0.52, 1.15, 0.56);
    b.box('#a2f4f4', x, 0.68, 0, 0.54, 0.43, 0.58);
    b.part('cone', blue, x, 1.32, 0, 0.95, 0.59);
    flag(b, x, 1.61, 0, red);
  }
  b.box(navy, 0, 1.17, 0, 1.45, 0.37, 0.26);
  for (let j = -3; j <= 3; j++) b.bulb(j * 0.17, 1.17, 0.14, 0.11);
  b.disk(yellow, 0, 1.47, 0, 0.34, 0.25);
  b.finish();
}

export class Rail extends T.CatmullRomCurve3 {
  constructor(
    l: Lot,
    public roll = !!l.roll,
  ) {
    super(
      l.track.map(([x, z, h]) => new V(x - 3, h / 8, z - 2)),
      true,
      'centripetal',
    );
  }
}
export function frame(curve: Rail, t: number) {
  t = (t + 10) % 1;
  const p = curve.getPointAt(t),
    f = curve.getTangentAt(t);
  const side = up.clone().cross(f).normalize();
  // Bank into curves. Rotate around the rider's chest so the seat stays
  // clear of the supports during the inversion.
  const bend = curve.getTangentAt((t + 0.012) % 1).sub(curve.getTangentAt((t + 0.988) % 1));
  const turn = clamp((t - 0.39) / 0.27, 1);
  const roll = curve.roll ? tau * turn * turn * (3 - 2 * turn) : 0;
  const bank = clamp(bend.dot(side) * 0.54, 0.32, -0.32);
  const vertical = f.clone().cross(side);
  side.applyAxisAngle(f, roll - bank);
  const normal = f.clone().cross(side);
  p.addScaledVector(vertical, 0.27).addScaledVector(normal, -0.27);
  return {
    p,
    f,
    side,
    normal,
    q: new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(side, normal, f)),
  };
}
function track(b: Batch, l: Lot, curve: Rail) {
  const c = colors[l.color]!;
  const n = Math.ceil(curve.getLength() * 3) * 2;
  let prev = frame(curve, 0);
  for (let j = 1; j <= n; j++) {
    const a = frame(curve, j / n),
      p = a.p;
    for (const s of [-0.13, 0.13]) {
      b.beam(c, prev.p.clone().addScaledVector(prev.side, s), p.clone().addScaledVector(a.side, s), 0.061);
    }
    b.beam(c, prev.p.clone().addScaledVector(prev.normal, -0.105), p.clone().addScaledVector(a.normal, -0.105), 0.078);
    if (j % 2 === 0) b.part('box', c, p.x, p.y - 0.046, p.z, 0.37, 0.1, 0.062, a.q);
    if (j % 6 === 0 && a.normal.y > 0.74) {
      b.disk(navy, p.x, (p.y - 0.12) / 2, p.z, 0.093, p.y - 0.12);
      b.disk(cream, p.x, 0.075, p.z, 0.22, 0.15);
      if (p.y > 1.25) {
        const base = p.clone().addScaledVector(a.side, 0.38);
        base.y = 0.06;
        b.beam('#236182', base, new V(p.x, p.y * 0.76, p.z), 0.065);
        b.bulb(p.x, p.y + 0.04, p.z, 0.085);
      }
    }
    prev = a;
  }
  b.box(wood, 0, 0.16, 2, 1.7, 0.31, 0.81);
  b.box(yellow, 0, 0.315, 2, 1.73, 0.06, 0.85);
  for (const x of [-0.74, 0.74]) for (const z of [1.64, 2.36]) b.box(navy, x, 0.63, z, 0.052, 0.66, 0.052);
  for (let j = 0; j < 9; j++) b.box(j % 2 ? cream : c, (j - 4) * 0.21, 1, 2, 0.213, 0.12, 1);
  flag(b, 0.74, 1.05, 2, yellow);
  for (let j = 0; j < 5; j++) {
    const x = noise(j) * 3 - 1.5,
      z = noise(j + 15) * 0.93 - 0.52;
    if (curve.getPoints(60).every((p) => Math.hypot(p.x - x, p.z - z) > 0.56))
      tree(b, x, z, 0.6 + noise(j + 3) * 0.58, j);
  }
}
function stall(b: Batch, k: string) {
  const c = k === 'burger' ? red : k === 'ice' ? pink : aqua;
  b.box(c, 0, 0.32, 0, 0.89, 0.64, 0.78);
  b.box(navy, 0, 0.58, 0, 0.78, 0.29, 0.8);
  b.box(cream, 0, 0.44, 0.44, 0.95, 0.09, 0.18);
  for (let i = -3; i <= 3; i++) b.box(i % 2 ? c : cream, i * 0.142, 0.79, 0, 0.143, 0.19, 0.97);
  if (k === 'burger') {
    b.disk(wood, 0, 1.04, 0, 0.69, 0.12);
    b.disk('#71b834', 0, 1.13, 0, 0.75, 0.068);
    b.part('round', '#ffac39', 0, 1.18, 0, 0.68, 0.36, 0.68);
    b.disk('#ffac39', 0, 0.94, 0, 0.68, 0.09);
  } else if (k === 'ice') {
    b.part(
      'cone',
      '#f5a84b',
      0,
      1.13,
      0,
      0.42,
      0.53,
      0.42,
      new T.Quaternion().setFromAxisAngle(new V(1, 0, 0), Math.PI),
    );
    b.part('round', cream, 0, 1.43, 0, 0.52);
    b.ball(red, 0, 1.72, 0, 0.18);
  } else
    for (let i = 0; i < 7; i++)
      b.part('round', paint(i), Math.sin(i) * 0.28, 1.15 + i * 0.047, Math.cos(i) * 0.25, 0.34, 0.46);
}
export function buildings(b: Batch, p: Park) {
  b.reset();
  const rails = new Map<number, Rail>();
  const busy = new Set(p.paths);
  for (let i = 0; i < size * size; i++) {
    const x = X(i),
      z = Z(i);
    if (busy.has(i)) {
      b.box('#f8d39a', x, 0.016, z, 0.997, 0.05, 0.997);
      for (const sign of [-1, 1]) {
        if (!busy.has(i + sign)) b.box(cream, x + 0.46 * sign, 0.052, z, 0.079, 0.055, 1);
        if (!busy.has(i + sign * size)) b.box(cream, x, 0.052, z + 0.46 * sign, 1, 0.055, 0.079);
      }
      b.box('#e8b883', x + 0.17, 0.042, z - 0.22, 0.29, 0.005, 0.14);
    } else if (noise(i) > 0.34) {
      b.box(noise(i) > 0.7 ? '#96d358' : '#83c949', x, 0, z, 1, 0.011, 1);
      if (i % 3 === 0)
        for (let j = 0; j < 3; j++) b.ball(j ? '#c4e455' : cream, x + 0.18 * j, 0.03, z + noise(i + j) * 0.32, 0.096);
    }
  }
  for (const l of p.lots) {
    b.origin(X(l.at), Z(l.at), (l.turn * tau) / 4, 0, l.id);
    const k = l.k;
    if (catalog[k].thrill && k !== 'coaster') {
      const w = catalog[k].w - 0.16;
      b.disk(cream, 0, 0.051, 0, w, 0.13);
      b.disk('#50bfd1', 0, 0.12, 0, w - 0.22, 0.08);
      for (let i = 0; i < 16; i++)
        b.bulb(Math.sin((i * tau) / 16) * (w / 2 - 0.09), 0.146, Math.cos((i * tau) / 16) * (w / 2 - 0.09));
    }
    if (k === 'coaster') {
      const curve = new Rail(l);
      rails.set(l.id, curve);
      track(b, l, curve);
    } else if (k === 'wheel') {
      for (const z of [-0.27, 0.27])
        for (const x of [-0.83, 0.83]) b.beam(navy, new V(x, 0.15, z), new V(0, 1.87, z), 0.105);
    } else if (k === 'tower') {
      b.box('#fff7d7', 0, 2.17, 0, 0.26, 4.2, 0.26);
      for (let i = 0; i < 9; i++) b.box(red, 0, i * 0.46 + 0.31, 0, 0.274, 0.21, 0.274);
      b.disk(yellow, 0, 4.29, 0, 0.64, 0.2);
      b.part('cone', red, 0, 4.58, 0, 0.64, 0.45);
      flag(b, 0, 4.77, 0, blue);
    } else if (k === 'carousel' || k === 'swing') {
      const h = k === 'swing' ? 2.13 : 1.38,
        r = k === 'swing' ? 0.83 : 1.36,
        c = k === 'swing' ? blue : red;
      b.disk(yellow, 0, h / 2, 0, 0.29, h);
      b.disk(c, 0, h, 0, r * 2, 0.19);
      b.disk(yellow, 0, h - 0.1, 0, r * 2 + 0.02, 0.059);
      for (let i = 0; i < 24; i++) {
        const a = (i * tau) / 24;
        b.bulb(r * Math.cos(a), h, r * Math.sin(a), 0.09);
        b.beam(
          i % 2 ? cream : c,
          new V(0.04 * Math.sin(a), h + 0.67, 0.04 * Math.cos(a)),
          new V(0.91 * r * Math.sin(a), h + 0.13, 0.91 * r * Math.cos(a)),
          0.26 * r,
        );
      }
      flag(b, 0, h + 0.65, 0, c);
    } else if (k === 'grove') {
      tree(b, -0.16, 0.11, 1.34, l.at);
      tree(b, 0.25, -0.24, 0.88, l.at + 1);
    } else if (k === 'lamp') {
      b.disk(navy, 0, 0.54, 0, 0.072, 1.08);
      b.bulb(0, 1.12, 0, 0.32);
      b.part('cone', navy, 0, 1.31, 0, 0.35, 0.19);
    } else if (k === 'flowers') {
      b.box('#30864c', 0, 0.12, 0, 0.92, 0.22, 0.88);
      for (let i = 0; i < 16; i++)
        b.ball([pink, cream, yellow, red][i % 4]!, noise(i) * 0.8 - 0.4, 0.25, noise(i + 37) * 0.76 - 0.38, 0.21);
    } else if (k === 'fountain') {
      b.disk(cream, 0, 0.16, 0, 0.99, 0.31);
      b.disk('#1ab4f4', 0, 0.32, 0, 0.87, 0.06);
      b.disk(cream, 0, 0.51, 0, 0.17, 0.4);
      b.disk(aqua, 0, 0.73, 0, 0.45, 0.12);
    } else if (k !== 'cups') stall(b, k);
    if (!l.open || l.wear >= 100) b.box(red, 0, 0.27, 0.39, 0.78, 0.19, 0.06);
  }
  b.finish();
  return rails;
}
export function moving(b: Batch, l: Lot, t: number, curve?: Rail, progress = 0, riding = false) {
  b.origin(X(l.at), Z(l.at), (l.turn * tau) / 4, 0, l.id);
  if (curve) {
    for (let i = 0; i < 5; i++) {
      const a = frame(curve, progress - (i * 0.39) / curve.getLength()),
        p = a.p;
      if (i === 0 && riding) continue;
      const seat = p.clone().addScaledVector(a.normal, 0.13);
      b.part('box', i ? yellow : blue, seat.x, seat.y, seat.z, 0.36, 0.21, 0.36, a.q);
      seat.addScaledVector(a.normal, 0.1);
      b.ball(navy, seat.x, seat.y, seat.z, 0.21);
      seat.addScaledVector(a.normal, 0.1);
      b.ball('#ffb270', seat.x, seat.y, seat.z, 0.152);
    }
  } else if (l.k === 'wheel') {
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16 + t * 0.31,
        f = a + tau / 16;
      const x = 1.48 * Math.cos(a),
        y = 1.87 + 1.48 * Math.sin(a);
      for (const z of [-0.16, 0.16]) {
        b.beam(red, new V(x, y, z), new V(1.48 * Math.cos(f), 1.87 + 1.48 * Math.sin(f), z), 0.076);
        b.beam(cream, new V(0, 1.87, z), new V(x, y, z), 0.032);
        b.bulb(x, y, z, 0.11);
      }
      if (i % 2 === 0) {
        const c = paint(i / 2);
        b.box(c, x, y - 0.15, 0, 0.41, 0.25, 0.49);
        b.box('#baf8f5', x, y + 0.037, 0, 0.34, 0.16, 0.4);
        b.box(c, x, y + 0.146, 0, 0.43, 0.074, 0.51);
      }
    }
    b.part('round', yellow, 0, 1.87, 0, 0.59, 0.59, 0.74);
    b.part('round', red, 0, 1.87, 0, 0.38, 0.38, 0.81);
  } else if (l.k === 'tower') {
    const u = (t % 7) / 7,
      y = 0.44 + 3.41 * (u < 0.68 ? u / 0.68 : u < 0.8 ? 1 : Math.max(0, 1 - ((u - 0.8) / 0.12) ** 2));
    b.disk(navy, 0, y, 0, 0.78, 0.28);
    b.disk(yellow, 0, y + 0.07, 0, 0.81, 0.14);
  } else if (['carousel', 'swing', 'cups'].includes(l.k)) {
    const swing = l.k === 'swing',
      cups = l.k === 'cups';
    for (let i = 0; i < 8; i++) {
      const a = (i * tau) / 8 + t * (swing ? 1.61 : 0.9),
        x = Math.cos(a),
        z = Math.sin(a),
        c = paint(i);
      if (swing) {
        b.beam(cream, new V(x * 0.73, 2.09, z * 0.73), new V(x * 1.23, 0.85, z * 1.23), 0.025);
        b.box(c, x * 1.23, 0.8, z * 1.23, 0.37, 0.25, 0.37);
      } else if (cups) {
        b.disk(c, x * 0.94, 0.39, z * 0.94, 0.59, 0.43);
        b.disk(cream, x * 0.94, 0.62, z * 0.94, 0.61, 0.07);
        b.disk(c, x * 0.94, 0.66, z * 0.94, 0.49, 0.04);
        b.ball(c, x * 0.94 + 0.32 * Math.cos(a * 4), 0.49, z * 0.94 + 0.32 * Math.sin(a * 4), 0.19);
      } else {
        const h = 0.67 + Math.sin(a * 3) * 0.12;
        b.disk(yellow, x, 0.72, z, 0.036, 1.14);
        b.ball(c, x, h, z, 0.37, 0.29, 0.44);
        b.ball(cream, x - z * 0.17, h + 0.14, z + x * 0.17, 0.21, 0.29);
      }
    }
  } else if (l.k === 'fountain')
    for (let i = 0; i < 9; i++) {
      const u = (t * 1.35 + i * 0.31) % 1;
      b.bulb(Math.sin(i * 5) * u * 0.4, 0.72 + u * (1.6 - 1.96 * u), Math.cos(i * 5) * u * 0.4, 0.084, '#b2faff');
    }
}
export function person(b: Batch, id: number, x: number, z: number, h: number, balloon: boolean) {
  b.origin(x, z, 0, h, -id);
  const skin = ['#ffcd8c', '#ad6237', '#ffb877', '#81452c'][id % 4]!;
  b.box(navy, 0, 0.105, 0, 0.102, 0.13, 0.095);
  b.box(paint(id), 0, 0.228, 0, 0.158, 0.16, 0.14);
  b.ball(skin, 0, 0.37, 0, 0.204, 0.218);
  b.ball(id % 3 ? wood : navy, 0, 0.428, 0, 0.206, 0.135, 0.21);
  if (balloon) {
    b.box(cream, 0.09, 0.52, 0, 0.014, 0.58, 0.014);
    b.part('round', paint(id + 2), 0.09, 0.87, 0, 0.25, 0.33);
  }
}
