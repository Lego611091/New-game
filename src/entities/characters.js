// Human-proportioned characters with faces, hair and clothing, animated by a
// small joint hierarchy. Each body part is one InstancedMesh shared by every
// character, so 100 players cost a few dozen draw calls.
import * as THREE from 'three';
import { RARITY, WEAPONS } from '../config.js';
import { OUTFITS, SKIN_TONES, outfitById } from './outfits.js';

const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 10);
const sphere = (r = 1) => new THREE.SphereGeometry(r, 12, 8);
const box = () => new THREE.BoxGeometry(1, 1, 1);

// slot: which outfit colour the part takes.
function partDefs() {
  return {
    pelvis: { geo: new THREE.CylinderGeometry(0.155, 0.145, 0.2, 14), slot: 'pants', scale: [1, 1, 0.68] },
    torso: { geo: new THREE.CylinderGeometry(0.19, 0.155, 0.44, 14), slot: 'shirt', scale: [1, 1, 0.62] },
    shoulders: { geo: capsule(0.075, 0.3).rotateZ(Math.PI / 2), slot: 'shirt', scale: [1, 1, 0.9] },
    neck: { geo: new THREE.CylinderGeometry(0.048, 0.055, 0.12, 10), slot: 'skin' },
    head: { geo: sphere(), slot: 'skin', scale: [0.102, 0.122, 0.112] },
    jaw: { geo: sphere(), slot: 'skin', scale: [0.085, 0.07, 0.09] },
    ear: { geo: sphere(), slot: 'skin', scale: [0.018, 0.032, 0.022], pair: true },
    eye: { geo: sphere(), slot: 'eyeWhite', scale: [0.019, 0.014, 0.01], pair: true },
    pupil: { geo: sphere(), slot: 'pupil', scale: [0.009, 0.009, 0.006], pair: true },
    brow: { geo: box(), slot: 'hair', scale: [0.038, 0.008, 0.01], pair: true },
    nose: { geo: sphere(), slot: 'skin', scale: [0.016, 0.026, 0.022] },
    mouth: { geo: box(), slot: 'lip', scale: [0.042, 0.009, 0.008] },
    hairShort: { geo: sphere(), slot: 'hair', scale: [0.11, 0.09, 0.12] },
    hairLong: { geo: sphere(), slot: 'hair', scale: [0.115, 0.1, 0.125] },
    hairBack: { geo: capsule(0.09, 0.14), slot: 'hair', scale: [1.05, 1, 0.55] },
    hairBuzz: { geo: sphere(), slot: 'hair', scale: [0.105, 0.085, 0.115] },
    hairBun: { geo: sphere(), slot: 'hair', scale: [0.055, 0.05, 0.055] },
    beanie: { geo: sphere(), slot: 'hat', scale: [0.115, 0.095, 0.122] },
    capTop: { geo: sphere(), slot: 'hat', scale: [0.112, 0.07, 0.12] },
    capBrim: { geo: new THREE.CylinderGeometry(1, 1, 1, 16, 1, false, Math.PI * 0.5, Math.PI), slot: 'hat', scale: [0.11, 0.012, 0.13] },
    upperArm: { geo: capsule(0.056, 0.2), slot: 'sleeve', pair: true },
    forearm: { geo: capsule(0.047, 0.18), slot: 'cuff', pair: true },
    hand: { geo: sphere(), slot: 'skin', scale: [0.042, 0.07, 0.028], pair: true },
    thigh: { geo: capsule(0.083, 0.3), slot: 'pants', pair: true },
    shin: { geo: capsule(0.062, 0.31), slot: 'pants', pair: true },
    foot: { geo: box(), slot: 'shoes', scale: [0.1, 0.075, 0.25], pair: true },
    pack: { geo: packGeo(), slot: 'pack' },
    gun: { geo: box(), slot: 'gun' },
    gunBarrel: { geo: new THREE.CylinderGeometry(0.5, 0.5, 1, 10).rotateX(Math.PI / 2), slot: 'steel' },
    gunStock: { geo: box(), slot: 'gunDark' },
    gunWood: { geo: box(), slot: 'wood' },
    gunMag: { geo: box(), slot: 'gunDark' },
    gunScope: { geo: new THREE.CylinderGeometry(0.5, 0.5, 1, 10).rotateX(Math.PI / 2), slot: 'gunDark' },
    gunGrip: { geo: box(), slot: 'gunDark', scale: [0.05, 0.14, 0.07] },
    pickHandle: { geo: new THREE.CylinderGeometry(0.018, 0.022, 0.8, 8), slot: 'wood' },
    pickHead: { geo: new THREE.ConeGeometry(0.045, 0.55, 8).rotateZ(Math.PI / 2), slot: 'accent' },
    glider: { geo: gliderGeo(), slot: 'accent', scale: [1, 1, 1] },
  };
}
const FIXED = { eyeWhite: '#f5f5f5', pupil: '#1d1a18', lip: '#9c5a4e', wood: '#7a5230', steel: '#9aa6b2', gunDark: '#2b2f36' };

const M = new THREE.Matrix4(), T = new THREE.Matrix4(), S = new THREE.Matrix4(), R = new THREE.Matrix4();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const col = new THREE.Color();
const Q = new THREE.Quaternion(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const tr = (x, y, z) => T.makeTranslation(x, y, z);
const rx = (a) => R.makeRotationX(a);
const ry = (a) => R.makeRotationY(a);
const rz = (a) => R.makeRotationZ(a);

// Joint frames reused every frame.
const F = {};
for (const k of ['root', 'pelvis', 'chest', 'neck', 'head', 'shL', 'shR', 'uaL', 'uaR', 'elL', 'elR', 'haL', 'haR', 'hipL', 'hipR', 'thL', 'thR', 'knL', 'knR', 'anL', 'anR', 'aim', 'tmp']) F[k] = new THREE.Matrix4();

// Rounded backpack body.
function packGeo() {
  const w = 0.28, h = 0.36, r = 0.07, sh = new THREE.Shape();
  sh.moveTo(-w / 2 + r, -h / 2); sh.lineTo(w / 2 - r, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  sh.lineTo(w / 2, h / 2 - r * 1.6); sh.quadraticCurveTo(w / 2, h / 2, w / 2 - r * 1.6, h / 2);
  sh.lineTo(-w / 2 + r * 1.6, h / 2); sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r * 1.6);
  sh.lineTo(-w / 2, -h / 2 + r); sh.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -0.04);
  return g;
}

// A delta-wing glider: swept wing with a slight droop and a centre keel.
function gliderGeo() {
  const sh = new THREE.Shape();
  sh.moveTo(0, -1.25); sh.lineTo(2.1, 0.55); sh.lineTo(1.7, 0.75); sh.lineTo(0, 0.35); sh.lineTo(-1.7, 0.75); sh.lineTo(-2.1, 0.55); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - Math.abs(p.getX(i)) * 0.16);
  g.computeVertexNormals();
  const keel = new THREE.BoxGeometry(0.08, 0.35, 1.4).translate(0, -0.18, -0.2).toNonIndexed();
  const gw = g.toNonIndexed();
  const pos = [...gw.attributes.position.array, ...keel.attributes.position.array];
  const nrm = [...gw.attributes.normal.array, ...keel.attributes.normal.array];
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}

export class CharacterRenderer {
  constructor(scene, cap, opt = {}) {
    this.cap = cap;
    this.defs = partDefs();
    this.pools = {};
    this.looks = [];
    // Characters are packed into the first n instances each frame, so only
    // the ones actually drawn cost anything. map: instance -> look slot.
    this.map = [];
    this.n = 0;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02 });
    // The pickaxe head glows in the outfit's accent colour.
    const glow = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    for (const k in this.defs) {
      const n = this.defs[k].pair ? cap * 2 : cap;
      const m = new THREE.InstancedMesh(this.defs[k].geo, k === 'pickHead' ? glow : mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = opt.shadows !== false && !['eye', 'pupil', 'brow', 'mouth', 'nose', 'ear'].includes(k);
      m.receiveShadow = !!opt.receive;
      m.frustumCulled = false;
      for (let i = 0; i < n; i++) { m.setMatrixAt(i, ZERO); m.setColorAt(i, col.set(0xffffff)); }
      scene.add(m);
      this.pools[k] = m;
    }
  }

  // look: { outfit: id, skin: index }
  setLook(slot, look) {
    const o = outfitById(look.outfit);
    const skin = SKIN_TONES[look.skin % SKIN_TONES.length];
    const c = { ...FIXED, skin, hair: o.hairColor, hat: o.hatColor || o.hairColor, shirt: o.shirt, pants: o.pants, shoes: o.shoes, pack: o.pack, accent: o.accent, gun: '#8a929c' };
    c.sleeve = o.sleeve === 'skin' ? skin : o.sleeve;
    c.cuff = o.cuff === 'skin' ? skin : o.cuff;
    this.looks[slot] = { o, c };
    for (let i = 0; i < this.map.length; i++) if (this.map[i] === slot) this.map[i] = -1;
    {
    }
  }

  put(k, slot, frame, x, y, z, side = 0, extra = null) {
    const d = this.defs[k];
    M.copy(frame).multiply(tr(x, y, z));
    if (extra) M.multiply(extra);
    if (d.scale) M.multiply(S.makeScale(d.scale[0], d.scale[1], d.scale[2]));
    this.pools[k].setMatrixAt(d.pair ? slot * 2 + side : slot, M);
  }
  hidePart(k, slot) {
    const d = this.defs[k];
    if (d.pair) { this.pools[k].setMatrixAt(slot * 2, ZERO); this.pools[k].setMatrixAt(slot * 2 + 1, ZERO); }
    else this.pools[k].setMatrixAt(slot, ZERO);
  }
  hide(slot) { for (const k in this.defs) this.hidePart(k, slot); }
  flush() {
    for (const k in this.pools) { const m = this.pools[k]; m.count = this.defs[k].pair ? this.n * 2 : this.n; m.instanceMatrix.needsUpdate = true; }
    this.n = 0;
  }

  // Poses and draws one character. a needs pos, yaw, pitch, state, walk,
  // moving, grounded, sel, item, swingT, emoteT, heal.
  draw(a, lookSlot, time) {
    const look = this.looks[lookSlot];
    if (!look) return;
    const slot = this.n++;
    if (this.map[slot] !== lookSlot) {
      this.map[slot] = lookSlot;
      for (const k in this.defs) {
        const d = this.defs[k], color = col.set(look.c[d.slot] || '#ff00ff');
        if (d.pair) { this.pools[k].setColorAt(slot * 2, color); this.pools[k].setColorAt(slot * 2 + 1, color); }
        else this.pools[k].setColorAt(slot, color);
        this.pools[k].instanceColor.needsUpdate = true;
      }
    }
    const p = pose(a, time);
    Q.setFromAxisAngle(V.set(0, 1, 0), a.vehicle ? a.vehicle.yaw : a.yaw);
    F.root.compose(a.pos, Q, ONE);
    if (p.drop) F.root.multiply(tr(0, -p.drop, 0));
    if (p.body) F.root.multiply(tr(0, 0.95, 0)).multiply(rx(p.body)).multiply(tr(0, -0.95, 0));
    F.pelvis.copy(F.root).multiply(tr(0, 0.95 + p.bob, 0)).multiply(ry(p.hipTwist)).multiply(rz(p.hipSway));
    F.chest.copy(F.pelvis).multiply(tr(0, 0.1, 0)).multiply(rx(p.lean)).multiply(ry(p.twist));
    F.neck.copy(F.chest).multiply(tr(0, 0.47, 0));
    F.head.copy(F.neck).multiply(rx(p.headPitch)).multiply(ry(p.headYaw)).multiply(tr(0, 0.15, 0));
    for (const [s, sign] of [['L', -1], ['R', 1]]) {
      const arm = p['arm' + s];
      F['sh' + s].copy(F.chest).multiply(tr(sign * 0.215, 0.39, 0));
      F['ua' + s].copy(F['sh' + s]).multiply(rz(sign * arm.out)).multiply(rx(arm.pitch)).multiply(ry(arm.twist || 0));
      F['el' + s].copy(F['ua' + s]).multiply(tr(0, -0.29, 0)).multiply(rx(arm.elbow));
      F['ha' + s].copy(F['el' + s]).multiply(tr(0, -0.27, 0));
      const leg = p['leg' + s];
      F['hip' + s].copy(F.pelvis).multiply(tr(sign * 0.095, -0.05, 0));
      F['th' + s].copy(F['hip' + s]).multiply(rz(sign * (leg.out || 0))).multiply(rx(leg.pitch));
      F['kn' + s].copy(F['th' + s]).multiply(tr(0, -0.44, 0)).multiply(rx(leg.knee));
      F['an' + s].copy(F['kn' + s]).multiply(tr(0, -0.43, 0)).multiply(rx(leg.ankle || 0));
    }
    const o = look.o;
    this.put('pelvis', slot, F.pelvis, 0, 0, 0);
    this.put('torso', slot, F.chest, 0, 0.21, 0);
    this.put('shoulders', slot, F.chest, 0, 0.39, 0);
    this.put('neck', slot, F.neck, 0, 0.02, 0);
    this.put('head', slot, F.head, 0, 0.02, 0);
    this.put('jaw', slot, F.head, 0, -0.045, -0.018);
    this.put('nose', slot, F.head, 0, -0.005, -0.112);
    this.put('mouth', slot, F.head, 0, -0.06, -0.098);
    this.put('pack', slot, F.chest, 0, 0.22, 0.17);
    for (const [side, sign] of [[0, -1], [1, 1]]) {
      const s = side ? 'R' : 'L';
      this.put('ear', slot, F.head, sign * 0.103, 0, 0.005, side);
      this.put('eye', slot, F.head, sign * 0.04, 0.022, -0.098, side);
      this.put('pupil', slot, F.head, sign * 0.04, 0.021, -0.107, side);
      this.put('brow', slot, F.head, sign * 0.042, 0.05, -0.103, side, rz(sign * -0.12));
      this.put('upperArm', slot, F['ua' + s], 0, -0.145, 0, side);
      this.put('forearm', slot, F['el' + s], 0, -0.13, 0, side);
      this.put('hand', slot, F['ha' + s], 0, -0.045, 0, side);
      this.put('thigh', slot, F['th' + s], 0, -0.22, 0, side);
      this.put('shin', slot, F['kn' + s], 0, -0.215, 0, side);
      this.put('foot', slot, F['an' + s], 0, -0.04, -0.06, side);
    }
    // Hair and hats.
    for (const k of ['hairShort', 'hairLong', 'hairBack', 'hairBuzz', 'hairBun', 'beanie', 'capTop', 'capBrim']) this.hidePart(k, slot);
    if (o.hair === 'short') this.put('hairShort', slot, F.head, 0, 0.05, 0.008);
    if (o.hair === 'long') { this.put('hairLong', slot, F.head, 0, 0.045, 0.012); this.put('hairBack', slot, F.head, 0, -0.06, 0.06); }
    if (o.hair === 'buzz') this.put('hairBuzz', slot, F.head, 0, 0.045, 0.006);
    if (o.hair === 'bun') { this.put('hairShort', slot, F.head, 0, 0.05, 0.008); this.put('hairBun', slot, F.head, 0, 0.1, 0.08); }
    if (o.hat === 'beanie') { this.put('beanie', slot, F.head, 0, 0.068, 0.004); this.hidePart('hairShort', slot); this.hidePart('hairBuzz', slot); }
    if (o.hat === 'cap') { this.put('capTop', slot, F.head, 0, 0.075, 0.004); this.put('capBrim', slot, F.head, 0, 0.07, -0.08); this.hidePart('hairShort', slot); }
    // Held item.
    const it = a.item;
    if (a.state === 'ground' && !a.vehicle && it && it.kind === 'gun') {
      if (it.rarity !== a._gunR) { this.pools.gun.setColorAt(slot, col.set(RARITY[it.rarity].color).multiplyScalar(0.8)); this.pools.gun.instanceColor.needsUpdate = true; a._gunR = it.rarity; }
      F.aim.copy(F.chest).multiply(tr(0.12, 0.3, -0.05)).multiply(rx(p.aimPitch));
      drawGun(this, slot, WEAPONS[it.w].kind, F.aim);
      this.hidePart('pickHandle', slot); this.hidePart('pickHead', slot);
    } else if (a.state === 'ground' && !a.vehicle && (!it || a.sel === 0) && !a.emoteT) {
      // Gripped near the end, hanging down past the hand; head at the bottom.
      F.tmp.copy(F.haR).multiply(tr(0, -0.05, 0)).multiply(rx(0.35));
      this.put('pickHandle', slot, F.tmp, 0, -0.3, 0);
      this.put('pickHead', slot, F.tmp, 0, -0.68, 0, 0, rx(-0.35));
      for (const k of GUN_PARTS) this.hidePart(k, slot);
    } else {
      for (const k of [...GUN_PARTS, 'pickHandle', 'pickHead']) this.hidePart(k, slot);
    }
    if (a.state === 'glide') this.put('glider', slot, F.root, 0, 2.75, 0);
    else this.hidePart('glider', slot);
  }
}

// Gun silhouettes by weapon class: [part, x, y, z, sx, sy, sz]. Forward is -z.
const GUN_PARTS = ['gun', 'gunGrip', 'gunBarrel', 'gunStock', 'gunWood', 'gunMag', 'gunScope'];
const GUNS = {
  ar: [['gun', 0, 0.02, -0.26, 0.075, 0.11, 0.5], ['gunBarrel', 0, 0.04, -0.62, 0.03, 0.03, 0.3], ['gunStock', 0, 0.0, 0.07, 0.055, 0.1, 0.24],
    ['gunMag', 0, -0.1, -0.3, 0.045, 0.17, 0.07], ['gunGrip', 0, -0.07, -0.1, 0.05, 0.14, 0.07], ['gunScope', 0, 0.1, -0.28, 0.04, 0.04, 0.16]],
  smg: [['gun', 0, 0.02, -0.2, 0.065, 0.1, 0.34], ['gunBarrel', 0, 0.035, -0.43, 0.028, 0.028, 0.14], ['gunStock', 0, 0.01, 0.04, 0.03, 0.06, 0.16],
    ['gunMag', 0, -0.12, -0.18, 0.04, 0.2, 0.05], ['gunGrip', 0, -0.07, -0.08, 0.05, 0.13, 0.07]],
  sg: [['gun', 0, 0.02, -0.22, 0.075, 0.1, 0.36], ['gunBarrel', 0, 0.045, -0.6, 0.045, 0.045, 0.48], ['gunStock', 0, -0.02, -0.55, 0.065, 0.065, 0.2],
    ['gunWood', 0, -0.01, 0.1, 0.055, 0.12, 0.28], ['gunGrip', 0, -0.07, -0.08, 0.05, 0.13, 0.07]],
  pi: [['gun', 0, 0.03, -0.14, 0.055, 0.09, 0.26], ['gunBarrel', 0, 0.045, -0.3, 0.03, 0.03, 0.08], ['gunGrip', 0, -0.06, -0.04, 0.05, 0.15, 0.08]],
  sn: [['gun', 0, 0.02, -0.3, 0.065, 0.1, 0.55], ['gunBarrel', 0, 0.035, -0.8, 0.03, 0.03, 0.46], ['gunScope', 0, 0.11, -0.28, 0.06, 0.06, 0.3],
    ['gunWood', 0, -0.01, 0.12, 0.055, 0.13, 0.32], ['gunMag', 0, -0.08, -0.3, 0.04, 0.08, 0.08], ['gunGrip', 0, -0.07, -0.1, 0.05, 0.13, 0.07]],
  // Machine guns: a fat body, a drum underneath and a long barrel cluster.
  mg: [['gun', 0, 0.02, -0.28, 0.12, 0.14, 0.6], ['gunBarrel', 0, 0.03, -0.78, 0.085, 0.085, 0.44], ['gunMag', 0, -0.13, -0.26, 0.1, 0.14, 0.16],
    ['gunGrip', 0, -0.08, -0.05, 0.05, 0.14, 0.07], ['gunStock', 0, 0.13, -0.3, 0.035, 0.07, 0.3], ['gunScope', 0, 0.12, -0.5, 0.03, 0.03, 0.08]],
  rl: [['gun', 0, 0.06, -0.25, 0.17, 0.17, 1.15], ['gunScope', 0.11, 0.12, -0.3, 0.05, 0.05, 0.18], ['gunGrip', 0, -0.08, -0.1, 0.05, 0.15, 0.07],
    ['gunStock', 0, -0.05, -0.45, 0.05, 0.12, 0.06]],
};
const GS = new THREE.Matrix4();
const used = new Set();
function drawGun(r, slot, kind, frame) {
  used.clear();
  for (const [k, x, y, z, sx, sy, sz] of GUNS[kind] || GUNS.ar) {
    // Two pieces of the same part on one gun: the second goes in the spare slot of a paired pool, so only use each part once.
    if (used.has(k)) continue;
    used.add(k);
    r.put(k, slot, frame, x, y, z, 0, GS.makeScale(sx, sy, sz));
  }
  for (const k of GUN_PARTS) if (!used.has(k)) r.hidePart(k, slot);
}

// ---------- animation ----------
const arm = (pitch, out, elbow, twist = 0) => ({ pitch, out, elbow, twist });
const leg = (pitch, knee, ankle = 0, out = 0) => ({ pitch, knee, ankle, out });

function pose(a, time) {
  const p = { body: 0, bob: 0, hipTwist: 0, hipSway: 0, lean: 0, twist: 0, headPitch: 0, headYaw: 0, aimPitch: a.pitch || 0 };
  const breathe = Math.sin(time * 2 + (a.id || 0)) * 0.015;
  if (a.state === 'sky') {
    p.body = -1.35;
    p.armL = arm(0.2, 1.25, 0.5); p.armR = arm(0.2, 1.25, 0.5);
    p.legL = leg(-0.15, -0.5, 0, 0.25); p.legR = leg(-0.15, -0.5, 0, 0.25);
    p.headPitch = 0.9;
    return p;
  }
  if (a.state === 'glide') {
    p.armL = arm(Math.PI - 0.25, 0.35, 0.1); p.armR = arm(Math.PI - 0.25, 0.35, 0.1);
    p.legL = leg(0.15 + Math.sin(time * 3) * 0.08, -0.25); p.legR = leg(0.1 - Math.sin(time * 3) * 0.08, -0.3);
    return p;
  }
  if (a.vehicle) {
    // Seated: thighs forward, shins down; the driver holds the wheel.
    p.legL = leg(1.5, -1.45, 0.1, 0.06); p.legR = leg(1.5, -1.45, 0.1, 0.06);
    p.lean = -0.08; p.headPitch = (a.pitch || 0) * 0.3;
    if (a.seat === 0) { p.armL = arm(0.95, 0.12, 0.55); p.armR = arm(0.95, 0.12, 0.55); }
    else { p.armL = arm(0.35, 0.18, 0.9); p.armR = arm(0.35, 0.18, 0.9); }
    return p;
  }
  if (a.down) {
    // Knocked: low on hands and knees. Moving, the arms and knees trade
    // places (left hand with right knee) and the body rocks; standing
    // still, the head hangs and the shoulders heave.
    const w = (a.walk || 0) * 0.9, amt = Math.min(1, (a.moving || 0) / 1.2), s = Math.sin(w), c = Math.cos(w);
    const heave = Math.sin(time * 3.2 + (a.id || 0)) * (1 - amt);
    p.drop = 0.47 + Math.abs(c) * 0.03 * amt; p.body = -1.2 + heave * 0.04;
    p.hipSway = s * 0.09 * amt; p.twist = -s * 0.14 * amt; p.lean = -0.05;
    p.headPitch = 0.95 - (1 - amt) * 0.35 + heave * 0.05; p.headYaw = s * 0.1 * amt;
    p.armL = arm(1.15 + s * 0.42 * amt, 0.14, 0.25 + Math.max(0, -s) * 0.45 * amt);
    p.armR = arm(1.15 - s * 0.42 * amt, 0.14, 0.25 + Math.max(0, s) * 0.45 * amt);
    p.legL = leg(1.2 - s * 0.32 * amt, -1.6 - Math.max(0, s) * 0.2 * amt, 0.6, 0.08);
    p.legR = leg(1.2 + s * 0.32 * amt, -1.6 - Math.max(0, -s) * 0.2 * amt, 0.6, 0.08);
    return p;
  }
  if (a.emoteT > 0) return (EMOTE_POSE[a.emote] || dance)(p, time);
  const amt = Math.min(1, (a.moving || 0) / 5.5);
  const w = a.walk || 0;
  const air = a.state === 'ground' && a.grounded === false;
  // Legs.
  if (air) {
    p.legL = leg(0.55, -1.0, 0.3); p.legR = leg(0.2, -0.6, 0.2);
  } else {
    const s = Math.sin(w), c = Math.cos(w);
    p.legL = leg(s * 0.62 * amt, -(0.08 + Math.max(0, -c) * 0.95) * amt - 0.04, Math.max(0, c) * 0.3 * amt);
    p.legR = leg(-s * 0.62 * amt, -(0.08 + Math.max(0, c) * 0.95) * amt - 0.04, Math.max(0, -c) * 0.3 * amt);
    p.bob = -Math.abs(Math.sin(w)) * 0.035 * amt + breathe * 0.3;
    p.hipTwist = s * 0.12 * amt;
  }
  const pitch = a.pitch || 0;
  p.lean = pitch * 0.3 - 0.06 * amt;
  p.headPitch = pitch * 0.55;
  const it = a.item;
  if (it && it.kind === 'gun' && a.state === 'ground') {
    // Rifle held at the shoulder, following the aim.
    p.twist = -0.18;
    p.armR = arm(1.15 + pitch * 0.7, 0.15, 0.75, 0.2);
    p.armL = arm(1.35 + pitch * 0.7, -0.35, 0.55, -0.3);
    p.aimPitch = pitch * 0.7;
  } else if (it && it.kind === 'cons' && a.sel) {
    p.armR = arm(0.9, 0.1, 1.2); p.armL = arm(0.9, -0.1, 1.2);
    if (a.heal) { p.headPitch = -0.35; p.armL.pitch = 0.6 + Math.sin(time * 10) * 0.15; }
  } else {
    // Pickaxe: arm swing, or the chop.
    const sw = a.swingT > 0 ? 1 - a.swingT / 0.25 : -1;
    p.armL = arm(-Math.sin(w) * 0.5 * amt + 0.05, 0.08, 0.25 + 0.3 * amt);
    p.armR = sw >= 0 ? arm(2.6 - sw * 2.4 + pitch, 0.1, 0.4 - sw * 0.3) : arm(Math.sin(w) * 0.5 * amt + 0.35, 0.1, 0.55);
    if (sw >= 0) p.twist = -0.3 + sw * 0.5;
  }
  p.armL.out += breathe; p.armR.out += breathe;
  return p;
}

function dance(p, time) {
  const t = time * 4.2, s = Math.sin(t), c = Math.cos(t);
  p.bob = -Math.abs(s) * 0.07;
  p.hipSway = s * 0.12;
  p.twist = s * 0.25;
  p.headYaw = -s * 0.2;
  p.headPitch = Math.abs(c) * 0.15;
  p.armL = arm(1.4 + s * 1.2, 0.5 + c * 0.3, 1.1 - s * 0.5);
  p.armR = arm(1.4 - s * 1.2, 0.5 - c * 0.3, 1.1 + s * 0.5);
  p.legL = leg(Math.max(0, s) * 0.5, -Math.max(0, s) * 0.9);
  p.legR = leg(Math.max(0, -s) * 0.5, -Math.max(0, -s) * 0.9);
  return p;
}

function wave(p, time) {
  const s = Math.sin(time * 9);
  p.bob = Math.sin(time * 3) * 0.01;
  p.headYaw = 0.1; p.headPitch = -0.08; p.lean = -0.04;
  p.armR = arm(2.75, 0.55 + s * 0.3, 0.5 + s * 0.35);
  p.armL = arm(0.1, 0.1, 0.2);
  p.legL = leg(0, -0.05); p.legR = leg(0, -0.05);
  return p;
}
function cheer(p, time) {
  const t = time * 5.5, j = Math.max(0, Math.sin(t));
  p.bob = j * 0.22;
  p.headPitch = -0.3;
  p.armL = arm(2.9 + j * 0.2, 0.45, 0.25 + Math.sin(t * 2) * 0.2);
  p.armR = arm(2.9 + j * 0.2, 0.45, 0.25 - Math.sin(t * 2) * 0.2);
  p.legL = leg((1 - j) * 0.35, -(1 - j) * 0.7, 0.2); p.legR = leg((1 - j) * 0.35, -(1 - j) * 0.7, 0.2);
  return p;
}
function robot(p, time) {
  // Stepped, jerky movement: snap between poses.
  const k = Math.floor(time * 3) % 4, f = [0, 1, 0, -1][k];
  p.twist = f * 0.3; p.headYaw = -f * 0.5; p.bob = (k % 2) * -0.03;
  p.armL = arm(1.45 + f * 0.4, 0.15, 1.57);
  p.armR = arm(1.45 - f * 0.4, 0.15, 1.57);
  p.legL = leg(f > 0 ? 0.3 : 0, f > 0 ? -0.6 : 0); p.legR = leg(f < 0 ? 0.3 : 0, f < 0 ? -0.6 : 0);
  return p;
}
const EMOTE_POSE = { dance, wave, cheer, robot };

// ---------- in-match wrapper ----------
let world = null;
export function initCharacters(scene) { world = new CharacterRenderer(scene, 110); }

export function randomLook() {
  return { outfit: OUTFITS[(Math.random() * OUTFITS.length) | 0].id, skin: (Math.random() * SKIN_TONES.length) | 0 };
}
export function assignLook(a, idx, look = randomLook()) {
  a.slot = idx;
  a.look = look;
  world.setLook(idx, look);
}

const toA = new THREE.Vector3(), fwd = new THREE.Vector3();
// Draws everyone near enough and in front of the camera (or close by, for
// shadows).
export function drawCharacters(actors, camPos, time, cam) {
  if (cam) cam.getWorldDirection(fwd);
  for (const a of actors) {
    if (a.state === 'dead' || a.state === 'bus') continue;
    if (!a.isPlayer) {
      toA.subVectors(a.pos, camPos);
      const d2 = toA.lengthSq();
      if (d2 > 300 * 300) continue;
      if (cam && d2 > 15 * 15 && toA.dot(fwd) < -2) continue;
    }
    world.draw(a, a.slot, time);
  }
  world.flush();
}
