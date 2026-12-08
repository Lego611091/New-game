// Blocky low-poly characters, drawn as one InstancedMesh per body part.
import * as THREE from 'three';
import { RARITY } from '../config.js';

const PARTS = {
  leg: { size: [0.24, 0.9, 0.3], color: 0x2c3340 },
  leg2: { size: [0.24, 0.9, 0.3], color: 0x2c3340 },
  torso: { size: [0.62, 0.72, 0.38], color: 0xffffff },
  head: { size: [0.44, 0.44, 0.44], color: 0xf2c79b },
  arms: { size: [0.72, 0.17, 0.62], color: 0xffffff },
  pack: { size: [0.46, 0.5, 0.2], color: 0x5b4632 },
  gun: { size: [0.13, 0.17, 0.95], color: 0xffffff },
  pickHandle: { size: [0.08, 0.08, 1.05], color: 0x6b4a2b },
  pickHead: { size: [0.7, 0.14, 0.14], color: 0x9ba7b4 },
  glider: { size: [3.2, 0.1, 1.4], color: 0xffffff },
};
const SKIN = [0xf2c79b, 0xd9a273, 0xa86f45, 0x7a4b2c, 0xffd9b8];
const CAP = 110;

const pools = {};
const M = new THREE.Matrix4(), R = new THREE.Matrix4(), S = new THREE.Matrix4(), TM = new THREE.Matrix4();
const ROOT = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const col = new THREE.Color();

export function initCharacters(scene) {
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (const k in PARTS) {
    const m = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: 0xffffff }), CAP);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = true;
    m.frustumCulled = false;
    for (let i = 0; i < CAP; i++) { m.setMatrixAt(i, ZERO); m.setColorAt(i, col.set(PARTS[k].color)); }
    scene.add(m);
    pools[k] = m;
  }
}

export function assignLook(a, idx) {
  a.slot = idx;
  pools.torso.setColorAt(idx, col.set(a.outfit));
  pools.arms.setColorAt(idx, col.set(a.outfit).multiplyScalar(0.8));
  pools.head.setColorAt(idx, col.set(SKIN[idx % SKIN.length]));
  pools.glider.setColorAt(idx, col.set(a.outfit).lerp(new THREE.Color(0xffffff), 0.35));
  for (const k in pools) pools[k].instanceColor.needsUpdate = true;
}

function put(part, idx, pivot, rotX, off, extra) {
  const s = PARTS[part].size;
  M.copy(ROOT).multiply(TM.makeTranslation(pivot[0], pivot[1], pivot[2]));
  if (rotX) M.multiply(R.makeRotationX(rotX));
  if (extra) M.multiply(extra);
  M.multiply(TM.makeTranslation(off[0], off[1], off[2])).multiply(S.makeScale(s[0], s[1], s[2]));
  pools[part].setMatrixAt(idx, M);
}
function hide(idx) { for (const k in pools) pools[k].setMatrixAt(idx, ZERO); }

const Q = new THREE.Quaternion(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);

export function drawCharacters(actors, camPos, hidePlayer) {
  for (const a of actors) {
    const i = a.slot;
    if (a.state === 'dead' || a.state === 'bus' || (a.isPlayer && hidePlayer) ||
        (!a.isPlayer && camPos.distanceToSquared(a.pos) > 420 * 420)) { hide(i); continue; }
    const air = a.state === 'sky';
    Q.setFromAxisAngle(V.set(0, 1, 0), a.yaw);
    ROOT.compose(a.pos, Q, ONE);
    if (air) ROOT.multiply(TM.makeTranslation(0, 1, 0)).multiply(R.makeRotationX(-1.2)).multiply(TM.makeTranslation(0, -1, 0));
    const swing = a.state === 'ground' ? Math.sin(a.walk) * Math.min(1, a.moving / 4) * 0.7 : air ? 0.3 : 0;
    put('leg', i, [-0.17, 0.9, 0], swing, [0, -0.45, 0]);
    put('leg2', i, [0.17, 0.9, 0], -swing, [0, -0.45, 0]);
    put('torso', i, [0, 1.26, 0], 0, [0, 0, 0]);
    put('head', i, [0, 1.62, 0], 0, [0, 0.2, 0]);
    put('pack', i, [0, 1.28, 0.28], 0, [0, 0, 0]);
    const aim = -(a.pitch || 0) * 0.8;
    const sw = a.swingT > 0 ? Math.sin((1 - a.swingT / 0.25) * Math.PI) * 1.4 : 0;
    put('arms', i, [0, 1.42, 0], aim + sw, [0, 0, -0.3]);
    const it = a.item;
    if (a.sel === 0 || !it || it.kind !== 'gun') {
      put('pickHandle', i, [0.2, 1.42, 0], aim + sw - 0.5, [0, 0.1, -0.75]);
      put('pickHead', i, [0.2, 1.42, 0], aim + sw - 0.5, [0, 0.1, -1.25]);
      pools.gun.setMatrixAt(i, ZERO);
    } else {
      if (it.rarity !== a._gunR) { pools.gun.setColorAt(i, col.set(RARITY[it.rarity].color).multiplyScalar(0.75)); pools.gun.instanceColor.needsUpdate = true; a._gunR = it.rarity; }
      put('gun', i, [0.16, 1.42, 0], aim, [0, 0.08, -0.72]);
      pools.pickHandle.setMatrixAt(i, ZERO); pools.pickHead.setMatrixAt(i, ZERO);
    }
    if (a.state === 'glide') put('glider', i, [0, 2.9, 0], 0, [0, 0, 0]);
    else pools.glider.setMatrixAt(i, ZERO);
  }
  for (const k in pools) pools[k].instanceMatrix.needsUpdate = true;
}

