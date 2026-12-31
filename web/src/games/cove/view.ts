import * as T from 'three';
import { X, Z, clamp, tile, footprint, network, dayLength, size, type Lot, type Park } from '../../../../games/cove';
import { Batch, Rail, V, buildings, terrain, moving, person, frame, tau } from './models';

type Tool = Lot | 'erase' | null;
export function parkView(canvas: HTMLCanvasElement, tap: (cell: number, id: number) => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new T.Scene(),
    map = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 120),
    cam = new T.PerspectiveCamera(76, 1, 0.017, 90);
  const ground = new Batch(),
    fixed = new Batch(),
    actors = new Batch(false),
    highlight = new Batch(false);
  const ambient = new T.HemisphereLight('#fffaff', '#ffd7c2', 1.96),
    sun = new T.DirectionalLight('#fff1dc', 2.1);
  sun.position.set(1, 17, 16);
  sun.target.position.set(10, 0, 10);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -16, right: 16, bottom: -16, top: 16, near: 0.1, far: 50 });
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.normalBias = 0.022;
  sun.shadow.bias = -0.0003;
  const grid = new T.GridHelper(size, size, 0xffffff, 0xffffff);
  grid.position.set(10, 0.078, 10);
  grid.material.opacity = 0.53;
  grid.material.transparent = true;
  const sky = new T.Color(),
    day = new T.Color('#87deff'),
    night = new T.Color('#364081');
  const fog = new T.Fog(sky, 22, 50);
  scene.background = sky;
  scene.fog = fog;
  scene.add(ground.group, fixed.group, actors.group, highlight.group, ambient, sun, sun.target, grid);
  terrain(ground);
  let width = 0,
    height = 0,
    zoom = 1,
    scale = 1,
    angle = 0.37,
    tilt = 0.72,
    center = new V(9.7, 0.6, 11.5);
  let riding = 0,
    structure = '',
    rails = new Map<number, Rail>();
  let tool: Tool = null;
  const trains = new Map<number, { u: number; velocity: number }>();
  let speed = 0;
  function camera() {
    scale = Math.min(width / 15.7, height / 14.3) * zoom;
    const w = width / scale / 2,
      h = height / scale / 2;
    Object.assign(map, { left: -w, right: w, top: h, bottom: -h });
    map.position
      .copy(center)
      .add(
        new V(Math.sin(angle) * Math.cos(tilt), Math.sin(tilt), Math.cos(angle) * Math.cos(tilt)).multiplyScalar(43),
      );
    map.lookAt(center);
    map.updateProjectionMatrix();
    map.updateMatrixWorld();
    cam.aspect = width / height;
    cam.fov = cam.aspect < 1 ? 93 : 73;
    cam.updateProjectionMatrix();
  }
  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8, Math.sqrt(1750000 / (width * height))));
    renderer.setSize(width, height, false);
    camera();
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  function focus(at: number) {
    center.set(X(at), 0, Z(at));
    camera();
  }
  function home() {
    center.set(9.7, 0.6, 11.5);
    angle = 0.37;
    tilt = 0.72;
    zoom = 1;
    camera();
  }
  function rotate() {
    angle += Math.PI / 2;
    camera();
  }
  function magnify(f: number) {
    zoom = clamp(zoom * f, 3.5, 0.47);
    camera();
  }
  function pan(dx: number, dy: number) {
    const x = dx / scale,
      z = dy / scale / Math.sin(tilt);
    center.x = clamp(center.x - x * Math.cos(angle) - z * Math.sin(angle), 20);
    center.z = clamp(center.z + x * Math.sin(angle) - z * Math.cos(angle), 20);
    camera();
  }
  const ray = new T.Raycaster(),
    plane = new T.Plane(new V(0, 1, 0), 0);
  function pick(x: number, y: number) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(((x - rect.left) * 2) / width - 1, 1 - ((y - rect.top) * 2) / height), map);
    const hit = ray.ray.intersectPlane(plane, new V());
    if (!hit) return;
    const u = Math.round(hit.x),
      v = Math.round(hit.z);
    let id = 0;
    if (!tool || tool === 'erase') id = actors.pick(ray) || fixed.pick(ray) || 0;
    tap(u < 0 || v < 0 || u >= size || v >= size ? -1 : tile(u, v), id);
  }
  const pointers = new Map<number, PointerEvent>();
  let down: PointerEvent,
    drag = false;
  function press(e: PointerEvent) {
    if (riding) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
    down = e;
    drag = pointers.size > 1;
  }
  function move(e: PointerEvent) {
    const a = pointers.get(e.pointerId);
    if (!a) return;
    const dist = (p: PointerEvent, q: PointerEvent) => Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY);
    if (!drag && dist(down, e) < 6) return;
    drag = true;
    const other = [...pointers.values()].find((p) => p !== a);
    if (other) {
      const angleTo = (p: PointerEvent) => Math.atan2(p.clientY - other.clientY, p.clientX - other.clientX);
      angle += angleTo(e) - angleTo(a);
      magnify(dist(e, other) / Math.max(2, dist(a, other)));
    } else if (e.buttons === 2 || e.shiftKey) {
      angle -= (e.clientX - a.clientX) * 0.009;
      tilt = clamp(tilt + (e.clientY - a.clientY) * 0.007, 1.42, 0.32);
      camera();
    } else pan(e.clientX - a.clientX, e.clientY - a.clientY);
    pointers.set(e.pointerId, e);
  }
  function release(e: PointerEvent) {
    pointers.delete(e.pointerId);
  }
  // Open panels on click. Opening one on pointerup can redirect the synthetic
  // touchscreen click onto the newly mounted panel or its dismiss button.
  function click(e: MouseEvent) {
    if (!drag && !riding && e.button === 0) pick(e.clientX, e.clientY);
  }
  const scroll = (e: WheelEvent) => {
    e.preventDefault();
    if (!riding) magnify(Math.exp(-e.deltaY * 0.0015));
  };
  const cancel = (e: Event) => e.preventDefault();
  canvas.addEventListener('contextmenu', cancel);
  canvas.addEventListener('pointerdown', press);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('click', click);
  canvas.addEventListener('wheel', scroll, { passive: false });
  let live = new Set<number>(),
    last: Park;
  function draw(
    p: Park,
    elapsed: number,
    fraction: number,
    dt: number,
    ride: number,
    preview: Tool,
    bad: boolean,
    selection: number,
    path: number[] | null,
  ) {
    riding = ride;
    tool = preview;
    const key =
      p.serial +
      '-' +
      p.built +
      '-' +
      p.lots.length +
      '-' +
      p.paths.length +
      '-' +
      p.lots
        .filter((l) => l.k === 'coaster' || !l.open || l.wear >= 100)
        .map((l) => [l.id, l.color, l.roll, l.open, l.wear >= 100, l.track].join())
        .join('|');
    if (key !== structure) {
      rails = buildings(fixed, p);
      structure = key;
      renderer.shadowMap.needsUpdate = true;
      for (const id of trains.keys()) if (!rails.has(id)) trains.delete(id);
    }
    if (last !== p) {
      live = new Set(network(p).live.map((l) => l.id));
      last = p;
    }
    const phase = ((p.tick + fraction) % dayLength) / dayLength;
    const dark = clamp(Math.min((phase - 0.68) * 12, (1 - phase) * 14), 1);
    sky.copy(day).lerp(night, dark);
    scene.fog!.color.copy(sky);
    ambient.intensity = 1.93 - dark * 0.82;
    ambient.color.set('#f6fcff').lerp(new T.Color('#879bff'), dark);
    sun.intensity = 2.05 - dark * 1.48;
    sun.color.set('#fff3e1').lerp(new T.Color('#ff9259'), Math.sin(dark * Math.PI));
    grid.visible = !!preview;
    actors.reset();
    let onboard = false;
    for (const l of p.lots) {
      const active = live.has(l.id) || l.k === 'fountain',
        curve = rails.get(l.id);
      const train = trains.get(l.id) ?? { u: 0.13, velocity: 1 };
      let u = train.u;
      if (curve) {
        // 8 metres per tile. Integrate gravity along the track with drag,
        // station brakes and a minimum chain-lift speed.
        if (active || ride === l.id) {
          for (let left = dt; left > 0; left -= 0.025) {
            const h = Math.min(left, 0.025);
            const slope = curve.getTangentAt(u).y;
            const brake = u > 0.92 || u < 0.04 ? Math.max(0, train.velocity - 0.87) * 3.8 : 0;
            train.velocity = clamp(
              train.velocity - h * ((slope * 9.81) / 8 + 0.04 * train.velocity ** 2 + brake),
              3.1,
              0.83,
            );
            u = (u + (train.velocity * h) / curve.getLength()) % 1;
          }
        }
        train.u = u;
        trains.set(l.id, train);
        if (ride === l.id) {
          onboard = true;
          speed = Math.round(train.velocity * 28.8);
          const root = new T.Matrix4().makeRotationY((l.turn * tau) / 4).setPosition(X(l.at), 0, Z(l.at));
          const seat = frame(curve, u),
            ahead = frame(curve, u + 0.53 / curve.getLength());
          cam.position.copy(seat.p).addScaledVector(seat.normal, 0.326).applyMatrix4(root);
          cam.up.copy(seat.normal).transformDirection(root);
          cam.lookAt(ahead.p.clone().addScaledVector(ahead.normal, 0.245).applyMatrix4(root));
        }
      }
      moving(actors, l, active ? elapsed : 0, curve, u, ride === l.id);
    }
    for (const g of p.guests) {
      const x = X(g.from) * (1 - fraction) + X(g.at) * fraction + Math.sin(g.id * 91) * 0.26;
      const z = Z(g.from) * (1 - fraction) + Z(g.at) * fraction + Math.cos(g.id * 13) * 0.28;
      person(actors, g.id, x, z, 0.045 + 0.022 * Math.abs(Math.sin(elapsed * 7 + g.id)), g.gift);
    }
    if (onboard) {
      actors.origin();
      for (let i = 0; i < 14; i++) {
        const a = (i * tau) / 14;
        for (let j = 0; j < 3; j++)
          actors.ball(
            '#fff9ea',
            10 + Math.sin(a) * 20 + j * 1.5,
            5 + Math.sin(i * 3) * 1.9 + (j % 2),
            10 + Math.cos(a) * 20,
            4,
            2 + (j % 2),
            3,
          );
      }
    }
    if (phase > 0.81 && phase < 0.98) {
      actors.origin();
      for (let i = 0; i < 4; i++) {
        const t = (elapsed * 0.56 + i * 0.25) % 1;
        for (let j = 0; j < 23; j++) {
          const a = (j * tau) / 23,
            r = t * (1.1 + (j % 3) * 0.57);
          actors.bulb(
            4 + i * 4 + r * Math.cos(a),
            4 + Math.sin(a) * r - 1.62 * t * t,
            7 + Math.sin(j * 24) * r,
            0.15 * (1 - t),
            ['#ff9ee4', '#fff670', '#61fff7', '#fca04e'][i],
          );
        }
      }
    }
    actors.finish();
    highlight.reset();
    const target = preview && preview !== 'erase' ? preview : p.lots.find((l) => l.id === selection);
    if (target && !onboard) {
      const c = bad || preview === 'erase' ? '#fa3450' : '#01f8cc';
      const cells = footprint(target);
      for (const i of cells.length ? cells : target.at < 0 ? [] : [target.at]) {
        const x = X(i),
          z = Z(i);
        if (preview) highlight.box(c, x, 0.088, z, 0.96, 0.066, 0.96);
        for (const sign of [-1, 1]) {
          if (!cells.includes(i + sign)) highlight.box(c, x + 0.47 * sign, 0.16, z, 0.055, 0.19, 1);
          if (!cells.includes(i + sign * size)) highlight.box(c, x, 0.16, z + 0.47 * sign, 1, 0.19, 0.055);
        }
      }
      if (preview && target.at >= 0) {
        highlight.bulb(X(target.at), 0.27, Z(target.at), 0.27);
        if (!bad && path) for (const i of path) highlight.box('#ffd451', X(i), 0.11, Z(i), 0.89, 0.09, 0.89);
        if (!bad && target.k === 'coaster') {
          highlight.origin(X(target.at), Z(target.at), (target.turn * tau) / 4);
          const points = new Rail(target).getPoints(100);
          for (let i = 1; i < points.length; i++) highlight.beam('#fffacc', points[i - 1]!, points[i]!, 0.125);
          highlight.box('#12628b', 0, 0.28, 2, 1.58, 0.39, 0.64);
        }
      }
    }
    highlight.finish();
    fog.near = onboard ? 15 : 65;
    fog.far = onboard ? 36 : 91;
    renderer.render(scene, onboard ? cam : map);
    return speed;
  }
  function dispose() {
    observer.disconnect();
    canvas.removeEventListener('contextmenu', cancel);
    canvas.removeEventListener('pointerdown', press);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', release);
    canvas.removeEventListener('pointercancel', release);
    canvas.removeEventListener('click', click);
    canvas.removeEventListener('wheel', scroll);
    for (const b of [ground, fixed, actors, highlight]) b.dispose();
    grid.dispose();
    sun.shadow.dispose();
    renderer.dispose();
  }
  return { draw, dispose, home, rotate, magnify, focus };
}
