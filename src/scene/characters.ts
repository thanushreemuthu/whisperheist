import * as THREE from 'three';
import { ClayMaterialLibrary, createSculptedClayGeometry } from './clayMaterials';

export interface PipRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  rightWing: THREE.Group;
  telegraphLever: THREE.Group;
  antennaPivot: THREE.Group;
  sparkMesh: THREE.Mesh;
  antennaTipWorld: THREE.Vector3;
}

export interface BrambleRig {
  root: THREE.Group;
  squashGroup: THREE.Group;
  headGroup: THREE.Group;
  earHorn: THREE.Group;
  satchelGroup: THREE.Group;
  lootPeek: THREE.Mesh;
  contactShadow: THREE.Mesh;
}

export interface ClankRig {
  root: THREE.Group;
  squashGroup: THREE.Group;
  headGroup: THREE.Group;
  hornPivot: THREE.Group;
  gaugeNeedle: THREE.Group;
  gaugeDialMat: THREE.MeshStandardMaterial;
  lanternMat: THREE.MeshStandardMaterial;
  sightPoolMesh: THREE.Mesh;
  contactShadow: THREE.Mesh;
}

function makeContactShadow(mats: ClayMaterialLibrary, radius = 0.42): THREE.Mesh {
  const geo = new THREE.CircleGeometry(radius, 20);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: mats.contactShadowTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.014;
  return mesh;
}

/**
 * 1. THE PLANNER — "Pip" (The Crow's-Nest Telegrapher)
 * Round stubby mustard-ochre clay owl archivist with oversized olive-drab headphones,
 * brass magnifying goggles, bent copper antenna + spark, wooden drafting desk,
 * rolled parchment blueprint, and Bakelite telegraph key.
 */
export function buildPipRig(mats: ClayMaterialLibrary): PipRig {
  const root = new THREE.Group();
  root.name = 'PipRig';

  // --- Miniature Wooden Scaffolding Balcony Platform ---
  const deckGeo = createSculptedClayGeometry(new THREE.BoxGeometry(1.55, 0.14, 1.35, 6, 2, 6), 0.012, 4.5, 1.2);
  const deck = new THREE.Mesh(deckGeo, mats.walnutPlinth);
  deck.position.set(0, 0, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  root.add(deck);

  // Corner wooden support stilts descending to tabletop
  const postGeo = createSculptedClayGeometry(new THREE.CylinderGeometry(0.065, 0.075, 1.7, 8, 4), 0.008, 5, 2.1);
  const postCoords: [number, number][] = [
    [-0.65, -0.55],
    [0.65, -0.55],
    [-0.65, 0.55],
    [0.65, 0.55],
  ];
  for (const [px, pz] of postCoords) {
    const post = new THREE.Mesh(postGeo, mats.walnutPlinth);
    post.position.set(px, -0.88, pz);
    post.castShadow = true;
    root.add(post);
  }

  // Balcony wooden railing posts & top rails (open toward vault center)
  const railPostGeo = createSculptedClayGeometry(new THREE.BoxGeometry(0.06, 0.36, 0.06, 2, 3, 2), 0.005, 6, 3.1);
  for (const [px, pz] of [
    [-0.7, -0.6],
    [0.0, -0.6],
    [0.7, -0.6],
    [-0.7, 0.0],
    [-0.7, 0.6],
  ]) {
    const rp = new THREE.Mesh(railPostGeo, mats.balsaWood);
    rp.position.set(px, 0.24, pz);
    rp.castShadow = true;
    root.add(rp);
  }
  const railBack = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.BoxGeometry(1.48, 0.055, 0.06, 6, 2, 2), 0.006, 5, 1.4),
    mats.balsaWood,
  );
  railBack.position.set(0, 0.42, -0.6);
  root.add(railBack);

  const railLeft = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.BoxGeometry(0.06, 0.055, 1.28, 2, 2, 6), 0.006, 5, 1.9),
    mats.balsaWood,
  );
  railLeft.position.set(-0.7, 0.42, 0);
  root.add(railLeft);

  // --- Miniature Wooden Drafting Desk + Rolled Blueprint + Bakelite Telegraph Key ---
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0.28, 0.07, 0.25);
  deskGroup.rotation.y = -0.35;
  root.add(deskGroup);

  const deskTop = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.BoxGeometry(0.74, 0.06, 0.46, 5, 2, 4), 0.008, 6, 4.1),
    mats.balsaWood,
  );
  deskTop.position.set(0, 0.3, 0);
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  const legGeo = new THREE.CylinderGeometry(0.03, 0.035, 0.3, 6);
  for (const [lx, lz] of [
    [-0.3, -0.17],
    [0.3, -0.17],
    [-0.3, 0.17],
    [0.3, 0.17],
  ]) {
    const leg = new THREE.Mesh(legGeo, mats.walnutPlinth);
    leg.position.set(lx, 0.15, lz);
    deskGroup.add(leg);
  }

  // Rolled parchment blueprint sitting on left corner of desk
  const scrollMesh = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.CylinderGeometry(0.055, 0.055, 0.36, 12, 4), 0.005, 8, 5.2),
    mats.parchmentPaper,
  );
  scrollMesh.rotation.z = Math.PI / 2;
  scrollMesh.rotation.y = 0.25;
  scrollMesh.position.set(-0.14, 0.38, -0.06);
  scrollMesh.castShadow = true;
  deskGroup.add(scrollMesh);

  // Ribbon band around blueprint
  const scrollBand = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.012, 6, 14), mats.terracotta);
  scrollBand.rotation.y = Math.PI / 2 + 0.25;
  scrollBand.position.set(-0.14, 0.38, -0.06);
  deskGroup.add(scrollBand);

  // Bakelite Telegraph Key Base + Animated Lever
  const keyBase = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.BoxGeometry(0.24, 0.045, 0.14, 4, 2, 3), 0.004, 8, 6.1),
    mats.bakelite,
  );
  keyBase.position.set(0.16, 0.35, 0.06);
  deskGroup.add(keyBase);

  const telegraphLever = new THREE.Group();
  telegraphLever.position.set(0.23, 0.38, 0.06);
  deskGroup.add(telegraphLever);

  const leverArm = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.022, 0.032), mats.brass);
  leverArm.position.set(-0.075, 0.015, 0);
  telegraphLever.add(leverArm);

  const keyKnob = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.CylinderGeometry(0.042, 0.036, 0.032, 12), 0.003, 10, 2.2),
    mats.bakelite,
  );
  keyKnob.position.set(-0.15, 0.038, 0);
  telegraphLever.add(keyKnob);

  // --- Pip Character Body (Perched behind desk looking across vault) ---
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(-0.16, 0.07, -0.08);
  bodyGroup.rotation.y = 0.62; // facing across diorama toward vault center
  root.add(bodyGroup);

  // Stubby owl clay feet
  const footGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.085, 10, 8), 0.009, 7, 1.3);
  footGeo.scale(1.15, 0.55, 1.4);
  for (const sx of [-0.12, 0.12]) {
    const foot = new THREE.Mesh(footGeo, mats.leatherBrown);
    foot.position.set(sx, 0.045, 0.04);
    foot.castShadow = true;
    bodyGroup.add(foot);
  }

  // Plump mustard-ochre sculpted clay owl body
  const torsoGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.31, 18, 16), 0.016, 4.5, 2.7);
  torsoGeo.scale(1.02, 1.12, 0.94);
  const torso = new THREE.Mesh(torsoGeo, mats.mustardOchre);
  torso.position.set(0, 0.36, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  // Cream speckled belly patch
  const bellyGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.22, 14, 12), 0.01, 5.2, 3.8);
  bellyGeo.scale(0.95, 1.05, 0.55);
  const belly = new THREE.Mesh(bellyGeo, mats.creamWool);
  belly.position.set(0, 0.34, 0.21);
  bodyGroup.add(belly);

  // Left resting wing
  const wingGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.14, 12, 10), 0.011, 5.5, 4.5);
  wingGeo.scale(0.55, 1.25, 0.9);
  const leftWing = new THREE.Mesh(wingGeo, mats.mustardOchre);
  leftWing.position.set(-0.31, 0.36, 0.02);
  leftWing.rotation.z = 0.22;
  leftWing.castShadow = true;
  bodyGroup.add(leftWing);

  // Right animated wing poised to tap telegraph
  const rightWing = new THREE.Group();
  rightWing.position.set(0.28, 0.41, 0.08);
  bodyGroup.add(rightWing);
  const rightWingMesh = new THREE.Mesh(wingGeo, mats.mustardOchre);
  rightWingMesh.position.set(0.05, -0.06, 0.1);
  rightWingMesh.rotation.set(0.55, 0, -0.35);
  rightWingMesh.castShadow = true;
  rightWing.add(rightWingMesh);

  // --- Pip Head Group ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.72, 0.02);
  bodyGroup.add(headGroup);

  const headGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.25, 18, 16), 0.014, 4.8, 5.1);
  headGeo.scale(1.12, 0.92, 0.98);
  const headMesh = new THREE.Mesh(headGeo, mats.mustardOchre);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Cute owl ear tufts
  const tuftGeo = createSculptedClayGeometry(new THREE.ConeGeometry(0.065, 0.14, 8), 0.008, 7, 1.9);
  for (const sx of [-0.18, 0.18]) {
    const tuft = new THREE.Mesh(tuftGeo, mats.mustardOchre);
    tuft.position.set(sx, 0.2, -0.02);
    tuft.rotation.z = sx < 0 ? 0.42 : -0.42;
    headGroup.add(tuft);
  }

  // Sculpted beak & dark clay bead eyes
  const beakGeo = createSculptedClayGeometry(new THREE.ConeGeometry(0.055, 0.12, 8), 0.005, 8, 6.2);
  beakGeo.rotateX(Math.PI / 2);
  const beak = new THREE.Mesh(beakGeo, mats.terracotta);
  beak.position.set(0, -0.02, 0.24);
  headGroup.add(beak);

  const eyeGeo = new THREE.SphereGeometry(0.042, 10, 8);
  for (const sx of [-0.1, 0.1]) {
    const eye = new THREE.Mesh(eyeGeo, mats.darkCharcoal);
    eye.position.set(sx, 0.04, 0.21);
    headGroup.add(eye);
  }

  // Chunky brass-wire magnifying goggles resting on brow
  const goggleRimGeo = new THREE.TorusGeometry(0.082, 0.018, 8, 18);
  const goggleLensMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9e8e2,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.52,
  });
  const lensGeo = new THREE.CircleGeometry(0.072, 14);
  for (const sx of [-0.095, 0.095]) {
    const rim = new THREE.Mesh(goggleRimGeo, mats.brass);
    rim.position.set(sx, 0.11, 0.21);
    rim.rotation.x = -0.35;
    headGroup.add(rim);

    const lens = new THREE.Mesh(lensGeo, goggleLensMat);
    lens.position.set(sx, 0.11, 0.215);
    lens.rotation.x = -0.35;
    headGroup.add(lens);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.022, 0.022), mats.brass);
  bridge.position.set(0, 0.11, 0.22);
  headGroup.add(bridge);

  // Oversized olive-drab clay radio headphones
  const earcupGeo = createSculptedClayGeometry(new THREE.CylinderGeometry(0.115, 0.105, 0.09, 14), 0.007, 6, 8.2);
  earcupGeo.rotateZ(Math.PI / 2);
  for (const sx of [-0.275, 0.275]) {
    const cup = new THREE.Mesh(earcupGeo, mats.oliveDrab);
    cup.position.set(sx, 0.02, 0);
    cup.castShadow = true;
    headGroup.add(cup);

    const pad = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.024, 8, 16), mats.leatherBrown);
    pad.rotation.y = Math.PI / 2;
    pad.position.set(sx * 0.9, 0.02, 0);
    headGroup.add(pad);
  }

  // Headphone headband arch
  const bandCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.27, 0.04, 0),
    new THREE.Vector3(-0.24, 0.24, 0),
    new THREE.Vector3(0, 0.31, 0),
    new THREE.Vector3(0.24, 0.24, 0),
    new THREE.Vector3(0.27, 0.04, 0),
  ]);
  const bandMesh = new THREE.Mesh(new THREE.TubeGeometry(bandCurve, 18, 0.026, 8, false), mats.oliveDrab);
  headGroup.add(bandMesh);

  // Bent copper antenna sticking out of right headphone with warm spark bead
  const antennaPivot = new THREE.Group();
  antennaPivot.position.set(0.28, 0.08, -0.02);
  headGroup.add(antennaPivot);

  const antCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.06, 0.26, -0.02),
    new THREE.Vector3(0.14, 0.52, 0.05),
  ]);
  const antMesh = new THREE.Mesh(new THREE.TubeGeometry(antCurve, 10, 0.014, 6, false), mats.brass);
  antennaPivot.add(antMesh);

  const antBead = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), mats.brass);
  antBead.position.set(0.14, 0.52, 0.05);
  antennaPivot.add(antBead);

  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.0,
  });
  const sparkMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), sparkMat);
  sparkMesh.position.set(0.14, 0.52, 0.05);
  antennaPivot.add(sparkMesh);

  return {
    root,
    bodyGroup,
    headGroup,
    rightWing,
    telegraphLever,
    antennaPivot,
    sparkMesh,
    antennaTipWorld: new THREE.Vector3(),
  };
}

/**
 * 2. THE BLIND RUNNER — "Bramble" (The Bandaged Courier)
 * Pear-shaped baked-terracotta clay creature with thick hand-wrapped cream wool blindfold
 * tied in a knotted bow at back, perked listening ears, moss-green cap with coiled brass
 * ear-horn, stubby boots, and leather satchel that swells & reveals gold glint with Loot.
 */
export function buildBrambleRig(mats: ClayMaterialLibrary): BrambleRig {
  const root = new THREE.Group();
  root.name = 'BrambleRig';

  const contactShadow = makeContactShadow(mats, 0.36);
  root.add(contactShadow);

  const squashGroup = new THREE.Group();
  root.add(squashGroup);

  // Chunky stubby clay boots
  const bootGeo = createSculptedClayGeometry(new THREE.CapsuleGeometry(0.075, 0.07, 6, 10), 0.008, 7, 1.1);
  for (const sx of [-0.11, 0.11]) {
    const boot = new THREE.Mesh(bootGeo, mats.leatherBrown);
    boot.position.set(sx, 0.09, 0.02);
    boot.rotation.x = 0.12;
    boot.castShadow = true;
    squashGroup.add(boot);
  }

  // Pear-shaped baked-terracotta clay torso (LatheGeometry sculpted with clay wobble)
  const pearPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.22, 0.03),
    new THREE.Vector2(0.27, 0.14),
    new THREE.Vector2(0.24, 0.28),
    new THREE.Vector2(0.18, 0.42),
    new THREE.Vector2(0.0, 0.46),
  ];
  const bodyGeo = createSculptedClayGeometry(new THREE.LatheGeometry(pearPoints, 18), 0.014, 4.6, 2.3);
  const bodyMesh = new THREE.Mesh(bodyGeo, mats.terracotta);
  bodyMesh.position.set(0, 0.11, 0);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  squashGroup.add(bodyMesh);

  // Stubby expressive clay arms
  const armGeo = createSculptedClayGeometry(new THREE.CapsuleGeometry(0.055, 0.11, 6, 10), 0.007, 6, 3.2);
  for (const sx of [-0.25, 0.25]) {
    const arm = new THREE.Mesh(armGeo, mats.terracotta);
    arm.position.set(sx, 0.34, 0.05);
    arm.rotation.z = sx < 0 ? 0.5 : -0.5;
    arm.rotation.x = 0.25;
    arm.castShadow = true;
    squashGroup.add(arm);
  }

  // Cross-body leather satchel strap + expandable satchel with golden loot peek
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.022, 6, 18), mats.leatherBrown);
  strap.position.set(0, 0.34, 0);
  strap.rotation.set(0.35, 0.55, 0.4);
  squashGroup.add(strap);

  const satchelGroup = new THREE.Group();
  satchelGroup.position.set(0.22, 0.25, -0.08);
  satchelGroup.rotation.y = 0.4;
  squashGroup.add(satchelGroup);

  const bagGeo = createSculptedClayGeometry(new THREE.BoxGeometry(0.14, 0.18, 0.18, 4, 4, 4), 0.011, 7, 4.4);
  const bagMesh = new THREE.Mesh(bagGeo, mats.leatherBrown);
  bagMesh.castShadow = true;
  satchelGroup.add(bagMesh);

  const flapMesh = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.BoxGeometry(0.155, 0.06, 0.19, 3, 2, 3), 0.006, 7, 4.9),
    mats.leatherBrown,
  );
  flapMesh.position.set(0, 0.075, 0);
  satchelGroup.add(flapMesh);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.04), mats.brass);
  buckle.position.set(0.078, 0.04, 0);
  satchelGroup.add(buckle);

  // Golden ceramic relic corner peeking out under satchel flap when hasLoot === true
  const lootPeek = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), mats.relicGold);
  lootPeek.position.set(0.04, 0.11, 0.02);
  lootPeek.visible = false;
  satchelGroup.add(lootPeek);

  // --- Head Group (tilts toward incoming radio tokens) ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.64, 0.01);
  squashGroup.add(headGroup);

  const headGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.21, 18, 16), 0.013, 5.1, 6.2);
  headGeo.scale(1.04, 0.96, 1.0);
  const headMesh = new THREE.Mesh(headGeo, mats.terracotta);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Large perked clay listening ears
  const earGeo = createSculptedClayGeometry(new THREE.ConeGeometry(0.075, 0.21, 10), 0.009, 6, 7.1);
  earGeo.scale(0.65, 1.0, 1.1);
  for (const sx of [-0.17, 0.17]) {
    const ear = new THREE.Mesh(earGeo, mats.terracotta);
    ear.position.set(sx, 0.15, -0.02);
    ear.rotation.z = sx < 0 ? 0.55 : -0.55;
    ear.castShadow = true;
    headGroup.add(ear);
  }

  // Thick hand-wrapped cream wool blindfold + knotted bow at back of head!
  const wrapBand = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.TorusGeometry(0.205, 0.054, 10, 22), 0.009, 8, 8.3),
    mats.creamWool,
  );
  wrapBand.rotation.x = Math.PI / 2;
  wrapBand.position.set(0, 0.02, 0.01);
  wrapBand.castShadow = true;
  headGroup.add(wrapBand);

  // Secondary overlapping wrap crease
  const wrapBand2 = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.TorusGeometry(0.208, 0.036, 8, 20), 0.007, 9, 8.7),
    mats.creamWool,
  );
  wrapBand2.rotation.set(Math.PI / 2 + 0.12, 0.1, 0);
  wrapBand2.position.set(0, 0.035, 0.01);
  headGroup.add(wrapBand2);

  // Knotted blindfold bow + twin trailing tails at back of head (-Z)
  const knot = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.SphereGeometry(0.058, 10, 8), 0.007, 9, 9.1),
    mats.creamWool,
  );
  knot.position.set(0, 0.02, -0.22);
  headGroup.add(knot);

  const tailGeo = createSculptedClayGeometry(new THREE.CapsuleGeometry(0.026, 0.12, 4, 8), 0.006, 8, 9.4);
  for (const sx of [-0.045, 0.045]) {
    const tail = new THREE.Mesh(tailGeo, mats.creamWool);
    tail.position.set(sx, -0.04, -0.26);
    tail.rotation.set(-0.45, 0, sx < 0 ? -0.35 : 0.35);
    headGroup.add(tail);
  }

  // Jaunty moss-green courier cap
  const capDome = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.SphereGeometry(0.185, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), 0.01, 5.5, 5.5),
    mats.mossSage,
  );
  capDome.position.set(0, 0.09, -0.02);
  capDome.rotation.x = -0.18;
  capDome.castShadow = true;
  headGroup.add(capDome);

  const capBrim = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.CylinderGeometry(0.19, 0.21, 0.035, 16), 0.006, 6, 5.9),
    mats.mossSage,
  );
  capBrim.position.set(0, 0.12, 0.06);
  capBrim.rotation.x = -0.06;
  capBrim.scale.set(0.95, 1, 1.15);
  headGroup.add(capBrim);

  // Tiny coiled brass ear-horn sticking out of moss-green cap
  const earHorn = new THREE.Group();
  earHorn.position.set(-0.18, 0.13, 0.02);
  headGroup.add(earHorn);

  const coilCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-0.07, 0.05, 0.02),
    new THREE.Vector3(-0.11, 0.13, 0.06),
  ]);
  const coilTube = new THREE.Mesh(new THREE.TubeGeometry(coilCurve, 10, 0.018, 8, false), mats.brass);
  earHorn.add(coilTube);

  const miniBell = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.095, 12, 1, true), mats.brass);
  miniBell.position.set(-0.125, 0.155, 0.08);
  miniBell.rotation.set(0.55, 0, 0.6);
  earHorn.add(miniBell);

  return {
    root,
    squashGroup,
    headGroup,
    earHorn,
    satchelGroup,
    lootPeek,
    contactShadow,
  };
}

/**
 * 3. THE GUARD — "Clank" (The Gramophone Sentinel)
 * Taller top-heavy Prussian-blue & pewter-grey clay clockwork inspector with
 * crooked domed sentinel helmet, furrowed clay brow, large swiveling brass
 * gramophone listening horn, warm amber chest lantern (+ 3x3 floor light pool),
 * and miniature analog decoding-confidence pressure gauge on helmet.
 */
export function buildClankRig(mats: ClayMaterialLibrary): ClankRig {
  const root = new THREE.Group();
  root.name = 'ClankRig';

  const contactShadow = makeContactShadow(mats, 0.42);
  root.add(contactShadow);

  // Soft 3x3 warm amber local sight light pool centered under Clank (Chebyshev radius = 1)
  const poolCanvas = document.createElement('canvas');
  poolCanvas.width = 128;
  poolCanvas.height = 128;
  const pCtx = poolCanvas.getContext('2d')!;
  const grad = pCtx.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(246, 185, 86, 0.34)');
  grad.addColorStop(0.72, 'rgba(232, 162, 68, 0.16)');
  grad.addColorStop(1, 'rgba(232, 162, 68, 0.0)');
  pCtx.fillStyle = grad;
  pCtx.fillRect(0, 0, 128, 128);
  // Subtle hand-painted 3x3 dashed sight perimeter border
  pCtx.strokeStyle = 'rgba(235, 174, 78, 0.38)';
  pCtx.lineWidth = 3;
  pCtx.setLineDash([7, 6]);
  pCtx.strokeRect(4, 4, 120, 120);

  const poolTex = new THREE.CanvasTexture(poolCanvas);
  poolTex.colorSpace = THREE.SRGBColorSpace;
  const sightPoolMat = new THREE.MeshBasicMaterial({
    map: poolTex,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sightPoolMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), sightPoolMat);
  sightPoolMesh.rotation.x = -Math.PI / 2;
  sightPoolMesh.position.y = 0.026;
  root.add(sightPoolMesh);

  const squashGroup = new THREE.Group();
  root.add(squashGroup);

  // Heavy marching clay boots
  const bootGeo = createSculptedClayGeometry(new THREE.BoxGeometry(0.14, 0.14, 0.21, 3, 3, 4), 0.01, 6, 1.7);
  for (const sx of [-0.13, 0.13]) {
    const boot = new THREE.Mesh(bootGeo, mats.darkCharcoal);
    boot.position.set(sx, 0.075, 0.03);
    boot.castShadow = true;
    squashGroup.add(boot);
  }

  // Top-heavy Prussian-blue inspector coat torso (wider at shoulders)
  const torsoPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.21, 0.02),
    new THREE.Vector2(0.25, 0.18),
    new THREE.Vector2(0.31, 0.42),
    new THREE.Vector2(0.27, 0.56),
    new THREE.Vector2(0.0, 0.58),
  ];
  const torsoGeo = createSculptedClayGeometry(new THREE.LatheGeometry(torsoPoints, 18), 0.015, 4.4, 2.5);
  const torsoMesh = new THREE.Mesh(torsoGeo, mats.prussianBlue);
  torsoMesh.position.set(0, 0.14, 0);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  squashGroup.add(torsoMesh);

  // Pewter-grey armored shoulder pauldrons & marching arms
  const pauldronGeo = createSculptedClayGeometry(new THREE.SphereGeometry(0.115, 12, 10), 0.008, 6, 3.3);
  const armGeo = createSculptedClayGeometry(new THREE.CapsuleGeometry(0.065, 0.2, 6, 10), 0.009, 5, 3.8);
  for (const sx of [-0.31, 0.31]) {
    const pauldron = new THREE.Mesh(pauldronGeo, mats.pewterGrey);
    pauldron.position.set(sx, 0.58, 0);
    pauldron.castShadow = true;
    squashGroup.add(pauldron);

    const arm = new THREE.Mesh(armGeo, mats.prussianBlue);
    arm.position.set(sx * 1.04, 0.39, 0.02);
    arm.rotation.z = sx < 0 ? 0.12 : -0.12;
    arm.castShadow = true;
    squashGroup.add(arm);
  }

  // Warm amber-glass chest lantern inside brass bezel cage
  const lanternFrame = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 8, 16), mats.brass);
  lanternFrame.position.set(0, 0.46, 0.28);
  squashGroup.add(lanternFrame);

  const lanternMat = mats.lanternAmber.clone();
  const lanternBulb = new THREE.Mesh(new THREE.SphereGeometry(0.088, 14, 12), lanternMat);
  lanternBulb.scale.set(1, 1, 0.55);
  lanternBulb.position.set(0, 0.46, 0.275);
  squashGroup.add(lanternBulb);

  // --- Head Group ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.84, 0.0);
  squashGroup.add(headGroup);

  // Pewter-grey clockwork head cylinder
  const headMesh = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.CylinderGeometry(0.195, 0.21, 0.24, 16, 4), 0.011, 5.5, 4.9),
    mats.pewterGrey,
  );
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Thick furrowed clay brow + serious clay bead eyes
  const brow = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.BoxGeometry(0.28, 0.055, 0.09, 4, 2, 2), 0.007, 8, 5.3),
    mats.prussianBlue,
  );
  brow.position.set(0, 0.045, 0.185);
  headGroup.add(brow);

  const eyeGeo = new THREE.SphereGeometry(0.032, 8, 8);
  for (const sx of [-0.075, 0.075]) {
    const eye = new THREE.Mesh(eyeGeo, mats.lanternAmber);
    eye.position.set(sx, 0.0, 0.195);
    headGroup.add(eye);
  }

  // Slightly crooked domed sentinel helmet
  const helmetGroup = new THREE.Group();
  helmetGroup.position.set(0, 0.1, 0);
  helmetGroup.rotation.z = -0.11; // crooked stop-motion charm
  headGroup.add(helmetGroup);

  const dome = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.SphereGeometry(0.23, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), 0.011, 5, 6.4),
    mats.prussianBlue,
  );
  dome.castShadow = true;
  helmetGroup.add(dome);

  const helmBrim = new THREE.Mesh(
    createSculptedClayGeometry(new THREE.TorusGeometry(0.235, 0.028, 8, 22), 0.006, 7, 6.7),
    mats.brassDark,
  );
  helmBrim.rotation.x = Math.PI / 2;
  helmetGroup.add(helmBrim);

  // Miniature Analog Decoding-Confidence Pressure Gauge mounted on helmet crest
  const gaugeGroup = new THREE.Group();
  gaugeGroup.position.set(0, 0.24, 0.12);
  gaugeGroup.rotation.x = -0.15;
  helmetGroup.add(gaugeGroup);

  const gaugeRim = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.018, 8, 18), mats.brass);
  gaugeGroup.add(gaugeRim);

  const gaugeDialMat = new THREE.MeshStandardMaterial({
    color: 0x5c6e7e,
    emissive: 0x263544,
    emissiveIntensity: 0.35,
    roughness: 0.45,
    metalness: 0.1,
  });
  const gaugeDial = new THREE.Mesh(new THREE.CircleGeometry(0.082, 16), gaugeDialMat);
  gaugeDial.position.z = -0.005;
  gaugeGroup.add(gaugeDial);

  const gaugeNeedle = new THREE.Group();
  gaugeNeedle.position.set(0, 0, 0.012);
  gaugeGroup.add(gaugeNeedle);

  const needleBar = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.068, 0.01), mats.darkCharcoal);
  needleBar.position.y = 0.024;
  gaugeNeedle.add(needleBar);

  // --- Large Sculpted Brass Gramophone Listening Horn (swivels toward Pip!) ---
  const hornPivot = new THREE.Group();
  hornPivot.position.set(0.22, 0.05, 0.0);
  headGroup.add(hornPivot);

  const elbowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.09, 0.03, 0.02),
    new THREE.Vector3(0.13, 0.13, 0.05),
  ]);
  const elbowMesh = new THREE.Mesh(new THREE.TubeGeometry(elbowCurve, 10, 0.034, 8, false), mats.brassDark);
  hornPivot.add(elbowMesh);

  // Flared gramophone horn bell via LatheGeometry
  const bellProfile = [
    new THREE.Vector2(0.032, 0.0),
    new THREE.Vector2(0.048, 0.07),
    new THREE.Vector2(0.085, 0.15),
    new THREE.Vector2(0.155, 0.24),
    new THREE.Vector2(0.195, 0.28),
  ];
  const bellGeo = new THREE.LatheGeometry(bellProfile, 18);
  const bellMat = mats.brass.clone();
  bellMat.side = THREE.DoubleSide;
  const bellMesh = new THREE.Mesh(bellGeo, bellMat);
  bellMesh.position.set(0.13, 0.13, 0.05);
  bellMesh.rotation.set(0.55, 0, -0.58);
  bellMesh.castShadow = true;
  hornPivot.add(bellMesh);

  return {
    root,
    squashGroup,
    headGroup,
    hornPivot,
    gaugeNeedle,
    gaugeDialMat,
    lanternMat,
    sightPoolMesh,
    contactShadow,
  };
}
