// The cutaway model. It is given a plan and a time of day and shows that moment.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { HOMES, doneAt, floorOf } from './plan.js';
import { COLORS, furnish } from './furniture.js';

const D = 3.6; // depth of the rooms
const H = 2.65; // floor to ceiling
const SLAB = 0.2;
const WALL = 0.16;
const LEVEL = H + SLAB;
const BOX = 0.54;
const WHITE = new THREE.Color('#ffffff');
const CARD = new THREE.Color('#f3f5fb');
const NIGHT = new THREE.Color('#5566ad');

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v) => ((v = clamp(v)), v * v * (3 - 2 * v));
const mix = (a, b, k) => a + (b - a) * k;
// Overshoots a touch, so things land instead of stopping.
const land = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : 1 + 2.2 * (v - 1) ** 3 + 1.2 * (v - 1) ** 2);
const noise = (n) => ((Math.sin(n * 127.1) * 43758.5453) % 1 + 1) % 1;

// Sun and sky through the day.
const LIGHT = [
  { t: 480, sun: '#fff0d2', power: 1.9, fill: 2.3, tint: '#ffffff', lamps: 0.25 },
  { t: 720, sun: '#ffffff', power: 2.0, fill: 2.35, tint: '#ffffff', lamps: 0.1 },
  { t: 960, sun: '#fff3dc', power: 1.9, fill: 2.3, tint: '#ffffff', lamps: 0.2 },
  { t: 1065, sun: '#ffd296', power: 1.9, fill: 2.1, tint: '#fff0dc', lamps: 0.45 },
  { t: 1125, sun: '#ffa877', power: 1.4, fill: 1.95, tint: '#eedcff', lamps: 0.85 },
  { t: 1200, sun: '#a9a6ff', power: 0.8, fill: 1.8, tint: '#b9b6ff', lamps: 1 },
  { t: 1260, sun: '#8f95ff', power: 0.6, fill: 1.6, tint: '#9a9cf5', lamps: 1 },
];
export function between(stops, t) {
  let i = stops.findIndex((s) => s.t >= t);
  if (i < 0) i = stops.length - 1;
  if (i === 0) return [stops[0], stops[0], 0];
  return [stops[i - 1], stops[i], clamp((t - stops[i - 1].t) / (stops[i].t - stops[i - 1].t))];
}

export function createHouse(canvas, { still = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(19, 1, 1, 200);
  const fill = new THREE.HemisphereLight('#ffffff', '#dfe6ff', 1.8);
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(fill, sun, sun.target);

  const geoCache = new Map();
  const cached = (key, build) => geoCache.get(key) ?? geoCache.set(key, build()).get(key);
  const block = (w, h, d) => cached(`${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(0.045, w / 3, h / 3, d / 3)));

  let model = null; // everything belonging to the current home
  let plan = null;
  let time = 480;
  let look = { x: 0, y: 0 };
  let lookNow = { x: 0, y: 0 };
  let hovered = null;
  let lively = false; // the crew only bobs while the day runs
  let odd = false;
  let frame = null; // camera framing, eased between homes
  let size = { w: 1, h: 1 };

  const glowTexture = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,226,160,.95)');
    r.addColorStop(0.35, 'rgba(255,212,130,.42)');
    r.addColorStop(1, 'rgba(255,200,110,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();

  function buildHome(home) {
    if (model) {
      scene.remove(model.group);
      model.group.traverse((o) => o.material && [o.material].flat().forEach((m) => m.dispose()));
    }
    const group = new THREE.Group();
    const spec = HOMES[home];
    const mainAt = spec.floors.findIndex((f) => f.rooms.some(([r]) => r === 'kitchen'));
    const W = Math.max(...spec.floors.map((f) => f.rooms.reduce((s, [, w]) => s + w, 0)));
    const rooms = {};
    const floors = [];
    const mat = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
    const put = (parent, geo, material, x, y, z, cast = true) => {
      const m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const shell = mat('#ffffff');
    const cut = mat('#2b3a67');
    const slab = (parent, w, h, d, x, y, z) => put(parent, new THREE.BoxGeometry(w, h, d), [shell, shell, shell, shell, cut, shell], x, y, z);

    spec.floors.forEach((floor, fi) => {
      const y = (mainAt - fi) * LEVEL;
      const g = new THREE.Group();
      g.userData = { y, drop: still ? 1 : 0, wait: (spec.floors.length - 1 - fi) * 0.13 };
      group.add(g);
      floors.push(g);
      const fw = floor.rooms.reduce((s, [, w]) => s + w, 0);
      let x = -fw / 2;
      slab(g, (floor.attic ? W : fw) + WALL * 2, SLAB, D + WALL, 0, -SLAB / 2, -D / 2 - WALL / 2);
      if (!floor.attic) slab(g, WALL, H, D + WALL, -fw / 2 - WALL / 2, H / 2, -D / 2 - WALL / 2);
      for (const [id, w] of floor.rooms) {
        const room = (rooms[id] = { id, w, x, y, floor: g, items: [], lamps: [], alive: 0, hush: 0, lit: 0, tint: new THREE.Color(COLORS[id]).lerp(WHITE, 0.66) });
        const rg = new THREE.Group();
        rg.position.set(x, 0, 0);
        g.add(rg);
        room.wall = mat('#ffffff');
        room.floorMat = mat('#ffffff');
        const h = floor.attic ? 2.3 : H;
        // Under the roof the walls follow its slope.
        const low = floor.attic ? 2.35 * (1 - w / 2 / (W / 2 + 0.45)) - 0.03 : h;
        const back = floor.attic
          ? new THREE.ShapeGeometry(new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, low], [0, 2.3], [-w / 2, low]].map(([a, b]) => new THREE.Vector2(a, b))))
          : new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
        put(rg, back, room.wall, w / 2, 0, -D, false);
        const fl = put(rg, new THREE.PlaneGeometry(w, D), room.floorMat, w / 2, 0.005, -D / 2, false);
        fl.rotation.x = -Math.PI / 2;
        // side walls and ceiling pick up the room colour too
        const l = put(rg, new THREE.PlaneGeometry(D, low), room.wall, 0.004, low / 2, -D / 2, false);
        l.rotation.y = Math.PI / 2;
        const r = put(rg, new THREE.PlaneGeometry(D, low), room.wall, w - 0.004, low / 2, -D / 2, false);
        r.rotation.y = -Math.PI / 2;
        const hit = new THREE.Mesh(new THREE.PlaneGeometry(w, H), new THREE.MeshBasicMaterial({ visible: false }));
        hit.position.set(w / 2, H / 2, 0.02);
        hit.userData.room = id;
        rg.add(hit);
        room.hit = hit;
        furnishRoom(room, rg, put, mat);
        x += w;
        if (!floor.attic) slab(g, WALL, H, D + WALL, Math.abs(x - fw / 2) < 1e-6 ? x + WALL / 2 : x, H / 2, -D / 2 - WALL / 2);
      }
      if (floor.attic) {
        roof(g, W, 2.35, true, floor.rooms[0][1]);
      } else {
        put(g, new THREE.BoxGeometry(fw, H, WALL), shell, 0, H / 2, -D - WALL / 2 - 0.03);
        if (fi === 0) {
          const top = new THREE.Group();
          top.position.y = LEVEL;
          g.add(top);
          slab(top, fw + WALL * 2, SLAB, D + WALL, 0, -SLAB / 2, -D / 2 - WALL / 2);
          roof(top, W, 1.75, false);
        }
      }
    });

    function roof(parent, w, h, open, roomW = 0) {
      const over = 0.45;
      const half = w / 2 + over;
      const thick = 0.2;
      const angle = Math.atan2(h, half);
      const len = Math.hypot(h, half) + 0.1;
      const tile = mat('#ff6b57');
      for (const side of [-1, 1]) {
        const p = put(parent, new THREE.BoxGeometry(len, thick, D + 0.7), [tile, tile, tile, tile, cut, tile], (side * half) / 2, h / 2 + 0.06, -D / 2 - 0.05);
        p.rotation.z = -side * angle;
      }
      const tri = (hw, th) => {
        const s = new THREE.Shape([new THREE.Vector2(-hw, 0), new THREE.Vector2(hw, 0), new THREE.Vector2(0, th)]);
        return new THREE.ShapeGeometry(s);
      };
      put(parent, tri(w / 2 + WALL, h - 0.02), shell, 0, 0, -D - 0.02, false).material = mat('#ffffff', { side: THREE.DoubleSide });
      if (!open) put(parent, tri(w / 2 + WALL, h - 0.1), mat('#eef2fc'), 0, 0, -0.35, false);
      else {
        for (const side of [-1, 1]) {
          const kh = h * (1 - roomW / 2 / half) - 0.02;
          slab(parent, WALL, kh, D, side * (roomW / 2 + WALL / 2), kh / 2, -D / 2);
        }
      }
      // chimney
      put(parent, new THREE.BoxGeometry(0.55, 1.3, 0.55), shell, w * 0.27, h * 0.62 + 0.35, -D * 0.72);
    }

    // The base the model stands on, cut through like the house.
    const below = spec.floors.length - 1 - mainAt;
    const depth = below ? below * LEVEL + 0.75 : 0.7;
    const [left, right] = [1.35, 2.15];
    const soil = mat('#c9b3e6');
    const grass = mat('#7ed3a0');
    const baseGroup = new THREE.Group();
    group.add(baseGroup);
    const chunk = (x0, x1, top, bottom, green) => {
      const w = x1 - x0;
      put(baseGroup, new THREE.BoxGeometry(w, top - bottom - (green ? 0.16 : 0), D + 1.5), soil, x0 + w / 2, (top + bottom - (green ? 0.16 : 0)) / 2, -D / 2 + 0.35);
      if (green) put(baseGroup, new THREE.BoxGeometry(w, 0.16, D + 1.5), grass, x0 + w / 2, top - 0.08, -D / 2 + 0.35);
    };
    const edge = W / 2 + WALL;
    const top = -SLAB + 0.12;
    if (below) {
      chunk(-edge - left, -edge, top, -depth, true);
      chunk(edge, edge + right, top, -depth, true);
      chunk(-edge, edge, -below * LEVEL - SLAB, -depth, false);
    } else chunk(-edge - left, edge + right, -SLAB, -depth, true);
    // a tree, so the lawn is a lawn
    put(baseGroup, new THREE.CylinderGeometry(0.07, 0.1, 1.1, 8), mat('#a5764a'), -edge - 0.75, top + 0.5, -2.6);
    put(baseGroup, new THREE.IcosahedronGeometry(0.72, 2), mat('#4fbf86'), -edge - 0.75, top + 1.6, -2.6);
    put(baseGroup, new THREE.IcosahedronGeometry(0.45, 2), mat('#63cc95'), -edge - 0.4, top + 1.15, -2.3);

    scene.add(group);
    const roofTop = spec.floors[0].attic ? mainAt * LEVEL + 2.5 : (mainAt + 1) * LEVEL + 1.9;
    model = {
      home, group, rooms, floors, W, edge, top, mainAt,
      pile: { x: edge + 1.1, y: top, z: -1.2 },
      bounds: new THREE.Box3(new THREE.Vector3(-edge - left, -depth, -D), new THREE.Vector3(edge + right, roofTop, 0.6)),
      boxes: null,
      people: model?.people ?? [],
    };
    model.people.forEach((p) => group.add(p.mesh));
    const s = sun.shadow.camera;
    s.left = -W * 0.9; s.right = W * 0.9; s.top = 11; s.bottom = -9; s.near = 1; s.far = 60;
    s.updateProjectionMatrix();
    aim();
  }

  function furnishRoom(room, rg, put, mat) {
    const item = (mesh, color, at, pop, spin = 0) => {
      mesh.rotation.z = spin;
      mesh.geometry.computeBoundingSphere();
      if (mesh.geometry.boundingSphere.radius < 0.3) mesh.castShadow = false; // too small to miss
      const it = { mesh, color: new THREE.Color(color), at, pop, now: 0, y: mesh.position.y };
      room.items.push(it);
      return it;
    };
    const solid = (geo, c, x, y, z, at, pop, spin) => item(put(rg, geo, mat('#ffffff'), x, y, z), c, at, pop, spin);
    const b = {
      stay: (w, h, d, c, x, y, z, at) => solid(block(w, h, d), c, x, y + h / 2, z, at, false),
      pop: (w, h, d, c, x, y, z, at, spin) => solid(block(w, h, d), c, x, y + h / 2, z, at, true, spin),
      cyl: (r, h, c, x, y, z, at) => solid(cached(`c${r},${h}`, () => new THREE.CylinderGeometry(r, r * 0.92, h, 18)), c, x, y + h / 2, z, at, at > 0.4),
      ball: (r, c, x, y, z, at) => solid(cached(`b${r}`, () => new THREE.SphereGeometry(r, 18, 12)), c, x, y, z, at, true),
      disc: (r, c, x, y, z, at) => {
        const it = solid(cached(`d${r}`, () => new THREE.CylinderGeometry(r, r, 0.05, 24)), c, x, y, z, at, false);
        it.mesh.rotation.x = Math.PI / 2;
      },
      flat: (w, d, c, x, y, z, at) => solid(block(w, 0.05, d), c, x, y, z, at, true),
      lamp(x, y, z, r, c, hang = true, stand = false) {
        const shade = solid(cached(`l${r}`, () => new THREE.CylinderGeometry(r * 0.55, r, r * 1.1, 20, 1)), c, x, y, z, 0.5, false);
        shade.lamp = true;
        if (hang) put(rg, new THREE.CylinderGeometry(0.012, 0.012, H - y, 5), mat('#2b3a67'), x, (H + y) / 2, z, false);
        if (stand) put(rg, new THREE.CylinderGeometry(0.02, 0.02, y, 6), mat('#2b3a67'), x, y / 2, z, false);
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
        const s = Math.min(room.w * 1.25, 4.4) / 5;
        glow.scale.set(s, s * 0.9, 1);
        glow.position.set(clamp(x, room.w * 0.3, room.w * 0.7), Math.min(y, 1.5), -D + 0.03);
        rg.add(glow);
        room.lamps.push(glow);
      },
      steam(x, y, z) {
        room.steam = [0, 1, 2].map((i) => {
          const m = new THREE.Mesh(cached('puff', () => new THREE.SphereGeometry(0.06, 10, 8)), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0 }));
          m.position.set(x, y, z);
          m.userData = { x, y, i };
          rg.add(m);
          return m;
        });
      },
      mobile(x, y, z, colors, at) {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        rg.add(g);
        put(rg, new THREE.CylinderGeometry(0.01, 0.01, H - y, 5), mat('#2b3a67'), x, (H + y) / 2, z, false);
        colors.forEach((c, i) => {
          const a = (i / colors.length) * Math.PI * 2;
          const it = item(put(g, cached('bead', () => new THREE.SphereGeometry(0.1, 14, 10)), mat('#ffffff'), Math.cos(a) * 0.42, -0.22 - (i % 2) * 0.12, Math.sin(a) * 0.42), c, at, true);
          it.y = it.mesh.position.y;
        });
        room.mobile = g;
      },
    };
    furnish[room.id](b, room.w);
  }

  const boxTexture = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(30,40,90,.16)';
    g.fillRect(26, 0, 12, 64);
    g.strokeStyle = 'rgba(30,40,90,.13)';
    g.lineWidth = 3;
    g.strokeRect(1, 1, 62, 62);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const labelGeo = new THREE.PlaneGeometry(BOX * 0.42, BOX * 0.26).translate(-BOX * 0.18, -BOX * 0.16, BOX / 2 + 0.006);

  // One drawn box for every box in the plan.
  function buildBoxes() {
    const old = model.boxes;
    const list = [];
    for (const id of plan.order) {
      const room = model.rooms[id];
      const count = plan.rooms[id].boxes;
      const nx = Math.max(1, Math.floor((room.w - 0.3) / (BOX + 0.06)));
      const rows = Math.min(3, Math.ceil(count / (nx * 3)));
      const spots = [];
      const per = Math.ceil(count / (nx * rows));
      const cols = Math.ceil(count / per);
      for (let i = 0; i < count; i++) {
        const col = i % cols;
        const layer = Math.floor(i / cols);
        const cx = col % nx;
        const row = Math.floor(col / nx);
        const rowCols = Math.min(nx, cols - row * nx);
        const n = noise(i * 3.7 + room.w * 11 + layer);
        spots.push({
          layer, row,
          x: room.x + room.w / 2 + (cx - (rowCols - 1) / 2) * (BOX + 0.055) + (n - 0.5) * 0.05,
          y: BOX / 2 + layer * BOX + 0.01,
          z: -0.75 - row * (BOX + 0.07) + (noise(i * 9.1) - 0.5) * 0.07,
          turn: (n - 0.5) * 0.22,
        });
      }
      // top of the stack first, front row first
      spots.sort((a, b) => b.layer - a.layer || a.row - b.row || a.x - b.x);
      spots.forEach((s, i) => list.push({ ...s, room: id, i, count, key: `${id}${i}` }));
    }
    const was = new Map(old?.list.map((b) => [b.key, b]) ?? []);
    for (const b of list) {
      const p = was.get(b.key);
      b.now = p?.now ?? 0;
      b.born = p && model === old?.owner ? p.born : still ? 1 : 0;
      b.rank = p?.rank ?? 0;
    }
    if (old) {
      model.group.remove(old.body, old.label);
      old.body.dispose();
      old.label.dispose();
    }
    const n = list.length;
    const body = new THREE.InstancedMesh(cached('box', () => new THREE.BoxGeometry(BOX, BOX, BOX)), new THREE.MeshLambertMaterial({ map: boxTexture }), n);
    const label = new THREE.InstancedMesh(labelGeo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), n);
    body.castShadow = body.receiveShadow = true;
    body.frustumCulled = label.frustumCulled = false;
    const c = new THREE.Color();
    list.forEach((b, i) => body.setColorAt(i, c.set(COLORS[b.room])));
    model.group.add(body, label);
    model.boxes = { list, body, label, owner: model };
  }

  function rankPile() {
    // The order boxes get flattened in is the order they lie in the pile.
    const finishAt = (b) => {
      const r = plan.rooms[b.room];
      const want = Math.min(1, (b.i + 2.5) / (b.count + 1.5));
      const s = r.stints.find((x) => x.after >= want - 1e-9);
      return s ? s.from + ((want - s.before) / (s.after - s.before)) * (s.to - s.from) : Infinity;
    };
    [...model.boxes.list].map((b) => [finishAt(b), b]).sort((a, b) => a[0] - b[0]).forEach(([, b], i) => (b.rankTo = i));
    model.slab = Math.min(0.062, 5.2 / model.boxes.list.length);
  }

  function setPeople(n) {
    const body = cached('person', () => new THREE.CapsuleGeometry(0.17, 0.72, 5, 14));
    const head = cached('head', () => new THREE.SphereGeometry(0.155, 16, 12));
    while (model.people.length < n) {
      const mesh = new THREE.Group();
      const m = new THREE.MeshLambertMaterial({ color: '#2b3a67' });
      const a = new THREE.Mesh(body, m);
      a.position.y = 0.54;
      a.scale.set(1, 1, 0.8);
      const h = new THREE.Mesh(head, m);
      h.position.y = 1.29;
      const apron = new THREE.Mesh(cached('apron', () => new THREE.CapsuleGeometry(0.15, 0.36, 4, 12)), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
      apron.position.set(0, 0.52, 0.05);
      apron.scale.set(0.9, 1, 0.72);
      h.material = new THREE.MeshLambertMaterial({ color: ['#e9b48f', '#8a5a3c', '#f3cdb0', '#c68a5f'][model.people.length % 4] });
      const hair = new THREE.Mesh(cached('hair', () => new THREE.SphereGeometry(0.168, 16, 10, 0, 6.3, 0, 1.5)), m);
      hair.position.set(0, 1.3, -0.02);
      hair.rotation.x = -0.35;
      a.castShadow = h.castShadow = true;
      mesh.add(a, h, apron, hair);
      mesh.position.set(-model.edge - 0.5, 9, 0.3);
      model.group.add(mesh);
      model.people.push({ mesh, from: mesh.position.clone(), to: null, k: 1, room: null, spot: '' });
    }
    while (model.people.length > n) model.group.remove(model.people.pop().mesh);
  }

  // Who is where. People already in the right room stay put.
  function placePeople() {
    const span = plan.spans.find((s) => time >= s.from && time < s.to);
    const need = [];
    if (span) for (const [id, n] of Object.entries(span.people)) for (let i = 0; i < n; i++) need.push({ id, i, n });
    const free = [...model.people];
    const give = (spot, person) => {
      free.splice(free.indexOf(person), 1);
      person.room = spot?.id ?? null;
      const r = spot && model.rooms[spot.id];
      const to = r
        ? new THREE.Vector3(r.x + (r.w * (spot.i + 1)) / (spot.n + 1), r.y, -0.3)
        : null;
      if (to) go(person, to, `${spot.id}${spot.i}/${spot.n}`);
    };
    for (const s of [...need]) {
      const p = free.find((f) => f.room === s.id);
      if (p) (give(s, p), need.splice(need.indexOf(s), 1));
    }
    for (const s of need) if (free.length) give(s, free[0]);
    [...free].forEach((p, i) => {
      p.room = null;
      const right = i % 2;
      const k = Math.floor(i / 2);
      go(p, new THREE.Vector3(right ? model.edge + 0.45 + k * 0.4 : -model.edge - 0.35 - k * 0.28, model.top, right ? 0.35 : 0.1 - (k % 2) * 0.6), `out${i}`);
    });
  }
  function go(p, to, spot) {
    if (p.spot === spot && p.to?.equals(to)) return;
    p.from = p.mesh.position.clone();
    p.to = to;
    p.spot = spot;
    p.k = still ? 1 : 0;
  }

  function aim() {
    // Frame the whole model for this canvas shape.
    const b = model.bounds;
    const corners = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) corners.push(new THREE.Vector3(x, y, z));
    const target = b.getCenter(new THREE.Vector3());
    const dir = direction(0, 0);
    let dist = 30;
    const v = new THREE.Vector3();
    for (let k = 0; k < 12; k++) {
      camera.position.copy(target).addScaledVector(dir, dist);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      let [x0, x1, y0, y1] = [9, -9, 9, -9];
      for (const c of corners) {
        v.copy(c).project(camera);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      const half = Math.tan((camera.fov * Math.PI) / 360) * dist;
      target.x += ((x0 + x1) / 2) * half * camera.aspect;
      target.y += ((y0 + y1) / 2) * half;
      dist *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) * 1.035;
    }
    model.view = { target, dist };
    if (!frame || still) frame = { target: target.clone(), dist };
  }
  function direction(lx, ly) {
    const yaw = -0.24 + lx * 0.16;
    const pitch = 0.1 + ly * 0.06;
    return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  }

  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const P = new THREE.Vector3();
  const S = new THREE.Vector3();
  const C = new THREE.Color();
  const C2 = new THREE.Color();

  // Moves everything a step closer to the moment `time`. Returns true while something still moves.
  function step(dt, wall) {
    let busy = false;
    const chase = (now, to, rate) => {
      if (still) return to;
      const v = now + (to - now) * (1 - Math.exp(-rate * dt));
      if (Math.abs(v - to) < 0.002) return to;
      busy = true;
      return v;
    };
    const walk = (now, to, speed) => {
      if (now === to || still) return to;
      busy = true;
      return now < to ? Math.min(to, now + dt * speed) : Math.max(to, now - dt * speed);
    };

    const [a, b, k] = between(LIGHT, time);
    sun.color.set(a.sun).lerp(C.set(b.sun), k);
    sun.intensity = mix(a.power, b.power, k);
    fill.color.set(a.tint).lerp(C.set(b.tint), k);
    fill.groundColor.copy(fill.color).lerp(C.set('#c9d2ff'), 0.35);
    fill.intensity = mix(a.fill, b.fill, k);
    const lamps = mix(a.lamps, b.lamps, k);
    const day = clamp((time - 480) / 720);
    sun.position.set(mix(-11, 10, day), 7.5 - Math.abs(day - 0.45) * 6, 15);
    sun.target.position.set(0, 1, -2);

    for (const g of model.floors) {
      const u = g.userData;
      if (u.wait > 0 && !still) { u.wait -= dt; busy = true; }
      else u.drop = walk(u.drop, 1, 2.1);
      g.position.y = u.y + (1 - land(u.drop)) * 5;
      g.visible = u.drop > 0 || still;
    }

    for (const room of Object.values(model.rooms)) {
      const r = plan.rooms[room.id];
      const done = doneAt(plan, room.id, time);
      const ready = r.end !== null && time >= r.end;
      const hushed = plan.state.twists.some((t) => t.effects.some((e) => e.kind === 'hush' && e.napping && time >= e.from && time < e.to && floorOf(model.home, e.room) === floorOf(model.home, room.id)));
      room.alive = chase(room.alive, done, 6);
      room.lit = chase(room.lit, ready ? 1 : 0, 5);
      room.hush = chase(room.hush, hushed ? 1 : 0, 4);
      room.lift = chase(room.lift ?? 0, hovered === room.id ? 1 : 0, 14);
      C.copy(CARD).lerp(room.tint, smooth(room.alive));
      C.lerp(NIGHT, room.hush * 0.62);
      if (room.lift) C.lerp(C2.set(COLORS[room.id]), room.lift * 0.35);
      room.wall.color.copy(C);
      room.wall.emissive.copy(C).multiply(C2.set('#ffdfae')).multiplyScalar(room.lit * lamps * 0.42 * (1 - room.hush));
      room.floorMat.color.set('#ffffff').lerp(C2.set('#f0d3b0'), smooth(room.alive * 1.4)).lerp(NIGHT, room.hush * 0.5);
      room.floorMat.emissive.copy(room.floorMat.color).multiplyScalar(room.lit * lamps * 0.2);
      for (const g of room.lamps) g.material.opacity = room.lit * lamps * 0.75 * (1 - room.hush * 0.6);
      for (const it of room.items) {
        const on = done >= it.at && done > 0;
        it.now = walk(it.now, on ? 1 : 0, 3.6);
        const v = it.now;
        C.copy(it.pop ? it.color : CARD).lerp(it.color, smooth(v)).lerp(NIGHT, room.hush * 0.4);
        it.mesh.material.color.copy(C);
        it.mesh.material.emissive.copy(C).multiplyScalar(it.lamp ? room.lit * (0.25 + lamps * 0.6) : room.lit * lamps * 0.34);
        if (it.pop) {
          it.mesh.visible = v > 0.001;
          it.mesh.scale.setScalar(Math.max(0.001, land(v)));
          it.mesh.position.y = it.y + Math.sin(clamp(v) * Math.PI) * 0.3;
        }
      }
      if (room.steam) for (const m of room.steam) {
        const u = still ? 0.3 * (m.userData.i + 1) : (wall * 0.32 + m.userData.i / 3) % 1;
        m.position.set(m.userData.x + Math.sin(u * 5 + m.userData.i) * 0.06, m.userData.y + u * 0.6, m.position.z);
        m.scale.setScalar(0.7 + u * 1.3);
        m.material.opacity = room.lit * Math.sin(u * Math.PI) * 0.75;
      }
      if (room.mobile && !still) room.mobile.rotation.y = wall * 0.35 * (room.lit > 0 ? 1 : 0);
    }

    const { list, body, label } = model.boxes;
    const doneIn = Object.fromEntries(plan.order.map((id) => [id, doneAt(plan, id, time)]));
    const pile = model.pile;
    list.forEach((b, i) => {
      const room = model.rooms[b.room];
      const done = doneIn[b.room];
      const to = clamp((done * (b.count + 1.5) - b.i) / 2.5);
      b.now = walk(b.now, to, 2.6);
      if (Math.abs(b.now - to) > 0.5) b.now = chase(b.now, to, 5);
      b.rank = chase(b.rank, b.rankTo, 7);
      const fu = room.floor.userData;
      if (fu.drop >= 0.75 || still) b.born = walk(b.born, 1, 2.6);
      const born = land(b.born);
      const lift = smooth(b.now / 0.4);
      const fly = smooth((b.now - 0.35) / 0.65);
      const x0 = b.x;
      const y0 = room.y + b.y + (1 - born) * 2.4 + lift * 0.18;
      const flat = model.slab / BOX;
      P.set(mix(x0, pile.x + (noise(i) - 0.5) * 0.16, fly), mix(y0, pile.y + (b.rank + 0.5) * model.slab, fly) + Math.sin(fly * Math.PI) * 1.1, mix(b.z, pile.z + (noise(i + 9) - 0.5) * 0.12, fly) + Math.sin(fly * Math.PI) * 2.2);
      const squash = mix(1, flat * 0.9, smooth((b.now - 0.3) / 0.35));
      const wide = mix(1, 1.9, smooth((b.now - 0.3) / 0.35));
      S.set(wide, squash, wide * 0.95).multiplyScalar(b.born > 0 ? 1 : 0.0001);
      E.set(0, mix(b.turn, (noise(i + 4) - 0.5) * 0.3, fly), Math.sin(fly * Math.PI) * -0.7);
      M.compose(P, Q.setFromEuler(E), S);
      body.setMatrixAt(i, M);
      if (b.now > 0.3) S.setScalar(0.0001);
      M.compose(P, Q, S);
      label.setMatrixAt(i, M);
    });
    body.instanceMatrix.needsUpdate = label.instanceMatrix.needsUpdate = true;

    model.people.forEach((p, i) => {
      if (!p.to) return;
      p.k = walk(p.k, 1, 1.7);
      const e = smooth(p.k);
      const far = p.from.distanceTo(p.to) > 0.9;
      p.mesh.position.lerpVectors(p.from, p.to, e);
      // Moved like a piece on a board: lifted out in front, then set down.
      if (far) {
        p.mesh.position.z += Math.sin(e * Math.PI) * 2.4;
        p.mesh.position.y += Math.sin(e * Math.PI) * 0.7;
      }
      const at = p.room && p.k === 1 && !still && lively ? 1 : 0;
      p.mesh.position.y += at * Math.abs(Math.sin(wall * 5 + i * 1.7)) * 0.07;
      p.mesh.rotation.z = at * Math.sin(wall * 5 + i * 1.7) * 0.06;
    });

    lookNow.x = chase(lookNow.x, look.x, 5);
    lookNow.y = chase(lookNow.y, look.y, 5);
    const ease = still ? 1 : 1 - Math.exp(-4 * dt);
    frame.target.lerp(model.view.target, ease);
    frame.dist = mix(frame.dist, model.view.dist, ease);
    if (Math.abs(frame.dist - model.view.dist) > 0.02) busy = true;
    camera.position.copy(frame.target).addScaledVector(direction(lookNow.x, lookNow.y), frame.dist);
    camera.lookAt(frame.target);
    // Shadows every other frame: nobody sees the difference and slow phones do half the work.
    odd = !odd;
    renderer.shadowMap.needsUpdate = still || odd || !busy;
    renderer.render(scene, camera);
    // Some drivers show the frame before the last pieces are in it. This waits for them.
    renderer.getContext().flush();
    return busy;
  }

  const ray = new THREE.Raycaster();
  const point = new THREE.Vector2();
  return {
    setPlan(next) {
      const newHome = !model || model.home !== next.state.home;
      plan = next;
      if (newHome) buildHome(plan.state.home);
      const counts = plan.order.map((id) => id + plan.rooms[id].boxes).sort().join();
      if (newHome || model.counts !== counts) buildBoxes();
      model.counts = counts;
      rankPile();
      setPeople(plan.state.crew);
      placePeople();
    },
    setTime(t) {
      time = t;
      if (plan) placePeople();
    },
    setLively: (v) => (lively = v),
    step,
    close() { renderer.setAnimationLoop(null); renderer.dispose(); },
    look(x, y) { look = { x, y }; },
    hover(id) { const changed = hovered !== id; hovered = id; return changed; },
    roomAt(x, y) {
      point.set((x / size.w) * 2 - 1, 1 - (y / size.h) * 2);
      ray.setFromCamera(point, camera);
      return ray.intersectObjects(Object.values(model.rooms).map((r) => r.hit))[0]?.object.userData.room ?? null;
    },
    // Where the top middle of a room is on the canvas.
    spot(id) {
      const r = model.rooms[id];
      P.set(r.x + r.w / 2, r.y + H * 0.93, 0).project(camera);
      return { x: ((P.x + 1) / 2) * size.w, y: ((1 - P.y) / 2) * size.h };
    },
    resize(w, h) {
      size = { w, h };
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (model) { aim(); frame = { target: model.view.target.clone(), dist: model.view.dist }; }
    },
  };
}
