import * as THREE from "../vendor/three.module.min.js";

export const CHARACTERS_3D = {
  robot: { id: "robot", name: "Робот" },
  slime: { id: "slime", name: "Смайлик" },
};

const FACE_3D = {
  no_emotion: { accent: "#8b95a8", eye: 1, brow: 0, browY: 0, headTilt: 0, mouthTilt: 0, mouthCurve: -0.03, mouthOpen: 0.05, mouthScale: 1 },
  joy: { accent: "#ffb347", eye: 0.96, brow: 0, browY: 0.08, headTilt: -0.06, mouthTilt: 0, mouthCurve: -0.18, mouthOpen: 0.08, mouthScale: 1.08 },
  sadness: { accent: "#5aa9ff", eye: 0.8, brow: 0.38, browY: -0.01, headTilt: 0.09, mouthTilt: -0.08, mouthCurve: 0.11, mouthOpen: 0.04, mouthScale: 0.9 },
  surprise: { accent: "#b78cff", eye: 1.3, brow: 0, browY: 0.12, headTilt: 0.02, mouthTilt: 0, mouthCurve: 0.02, mouthOpen: 0.42, mouthScale: 0.95 },
  fear: { accent: "#64d6c4", eye: 1.24, brow: 0.22, browY: 0.06, headTilt: -0.05, mouthTilt: 0, mouthCurve: 0.02, mouthOpen: 0.28, mouthScale: 0.95 },
  anger: { accent: "#ff5d6c", eye: 0.9, brow: -0.46, browY: -0.04, headTilt: -0.03, mouthTilt: -0.1, mouthCurve: 0.13, mouthOpen: 0.06, mouthScale: 1.04 },
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function roundedRectShape(width, height, radius) {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function roundedBox(width, height, depth, radius) {
  const geometry = new THREE.ExtrudeGeometry(roundedRectShape(width, height, radius), {
    depth,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.04,
    bevelSegments: 3,
    curveSegments: 14,
  });
  geometry.center();
  return geometry;
}

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) {
      child.geometry.dispose();
    }
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((material) => material.dispose());
      } else {
        child.material.dispose();
      }
    }
  });
}

export class Avatar3D {
  constructor(canvas, characterId = "robot") {
    this.canvas = canvas;
    this.container = canvas.parentElement;
    this.characterId = CHARACTERS_3D[characterId] ? characterId : "robot";
    this.emotion = "no_emotion";
    this.face = { ...FACE_3D.no_emotion };
    this.mouthTarget = 0;
    this.mouth = 0;
    this.blinkScale = 1;
    this.blinkClock = 0;
    this.nextBlink = 2.4;
    this.blinking = false;
    this.blinkTime = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    this.camera.position.set(0, 0.16, 6.0);
    this.camera.lookAt(0, -0.05, 0);

    this.scene.add(new THREE.AmbientLight(0xcfe0ff, 0.75));

    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(3.4, 4.6, 5.2);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x7c9cff, 1.1);
    rim.position.set(-4.2, 1.4, -2.4);
    this.scene.add(rim);

    this.fill = new THREE.PointLight(0x42e6b0, 1.4, 12);
    this.fill.position.set(0, 0.4, 2.6);
    this.scene.add(this.fill);

    this.root = new THREE.Group();
    this.root.position.y = -0.05;
    this.scene.add(this.root);

    this.clock = new THREE.Clock();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);

    this.build();
    this.setEmotion("no_emotion", true);
    this.resize();

    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  build() {
    disposeObject(this.root);
    this.root.clear();
    this.parts = {};
    this.accentMaterials = [];
    this.colorTarget = new THREE.Color(FACE_3D[this.emotion].accent);

    if (this.characterId === "slime") {
      this.buildSlime();
      this.camera.position.set(0, 0.1, 5.3);
    } else {
      this.buildRobot();
      this.camera.position.set(0, 0.16, 6.0);
    }
    this.camera.lookAt(0, -0.05, 0);
    this.resize();
  }

  makeAccent(color = "#8b95a8") {
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      emissive: new THREE.Color(color),
      emissiveIntensity: 1.8,
      roughness: 0.3,
      metalness: 0.25,
      toneMapped: false,
    });
    this.accentMaterials.push(material);
    return material;
  }

  addPlatform(radius = 1.0) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.028, 14, 90),
      this.makeAccent(this.face.accent),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -1.56;
    this.root.add(ring);

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(radius + 0.04, radius + 0.34, 72),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(this.face.accent),
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -1.555;
    this.root.add(halo);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(radius - 0.03, 72),
      new THREE.MeshBasicMaterial({ color: 0x04070e, transparent: true, opacity: 0.55 }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -1.55;
    this.root.add(disc);
    this.parts.halo = halo;
  }

  buildRobot() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b3a4b, metalness: 0.72, roughness: 0.34 });
    const metalDark = new THREE.MeshStandardMaterial({ color: 0x172231, metalness: 0.6, roughness: 0.42 });
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x050d14, metalness: 0.25, roughness: 0.28 });

    const accent = this.makeAccent(this.face.accent);

    const head = new THREE.Group();
    head.position.y = 0.6;
    this.root.add(head);
    this.parts.head = head;

    const skull = new THREE.Mesh(roundedBox(1.72, 1.56, 1.2, 0.3), metal);
    head.add(skull);

    const screen = new THREE.Mesh(roundedBox(1.34, 1.14, 0.08, 0.22), screenMat);
    screen.position.set(0, 0.01, 0.62);
    head.add(screen);

    const eyeGeometry = new THREE.SphereGeometry(0.115, 24, 24);
    const eyes = [];
    for (const x of [-0.33, 0.33]) {
      const eye = new THREE.Mesh(eyeGeometry, accent);
      eye.position.set(x, 0.15, 0.69);
      eye.scale.z = 0.42;
      head.add(eye);
      eyes.push(eye);
    }
    this.parts.eyes = eyes;

    const brows = [];
    for (const x of [-0.33, 0.33]) {
      const brow = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.055), accent);
      brow.position.set(x, 0.39, 0.706);
      head.add(brow);
      brows.push(brow);
    }
    this.parts.brows = brows;

    const mouthGroup = new THREE.Group();
    mouthGroup.position.set(0, -0.31, 0.705);
    head.add(mouthGroup);
    this.parts.mouthGroup = mouthGroup;
    this.parts.mouthBaseY = -0.31;

    const mouthLine = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(-0.27, 0, 0),
          new THREE.Vector3(0, this.face.mouthCurve, 0),
          new THREE.Vector3(0.27, 0, 0),
        ),
        28,
        0.03,
        8,
        false,
      ),
      accent,
    );
    mouthGroup.add(mouthLine);
    this.parts.mouthLine = mouthLine;

    const mouthOpen = new THREE.Group();
    mouthOpen.position.set(0, -0.02, 0);
    mouthOpen.visible = false;
    mouthGroup.add(mouthOpen);
    this.parts.mouthOpenGroup = mouthOpen;

    const cavity = new THREE.Mesh(
      new THREE.ShapeGeometry(roundedRectShape(0.54, 0.32, 0.14)),
      new THREE.MeshBasicMaterial({ color: 0x050b12 }),
    );
    mouthOpen.add(cavity);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.024, 12, 64), accent);
    rim.scale.y = 0.59;
    rim.position.z = 0.006;
    mouthOpen.add(rim);

    const earGeometry = new THREE.CylinderGeometry(0.12, 0.12, 0.4, 20);
    for (const x of [-0.92, 0.92]) {
      const ear = new THREE.Mesh(earGeometry, metalDark);
      ear.rotation.z = Math.PI / 2;
      ear.position.set(x, 0.05, 0);
      head.add(ear);
    }

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 10), metalDark);
    antenna.position.set(0, 1.0, 0);
    head.add(antenna);
    const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 20), accent);
    antennaTip.position.set(0, 1.25, 0);
    head.add(antennaTip);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.38, 20), metalDark);
    neck.position.y = -0.42;
    this.root.add(neck);

    const body = new THREE.Mesh(roundedBox(1.18, 1.12, 0.78, 0.28), metal);
    body.position.y = -1.0;
    this.root.add(body);

    const chest = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.035, 12, 44), accent);
    chest.position.set(0, -0.98, 0.42);
    this.root.add(chest);

    const armGeometry = new THREE.CapsuleGeometry(0.13, 0.48, 8, 18);
    for (const x of [-0.82, 0.82]) {
      const arm = new THREE.Mesh(armGeometry, metalDark);
      arm.position.set(x, -0.88, 0);
      arm.rotation.z = x > 0 ? -0.14 : 0.14;
      this.root.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 18), metal);
      hand.position.set(x + (x > 0 ? 0.05 : -0.05), -1.28, 0);
      this.root.add(hand);
    }

    this.addPlatform(1.0);
  }

  buildSlime() {
    this.colorTarget = new THREE.Color("#59d98e");
    this.bodyMaterial = new THREE.MeshPhysicalMaterial({
      color: this.colorTarget.clone(),
      roughness: 0.18,
      metalness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      transparent: true,
      opacity: 0.96,
      emissive: this.colorTarget.clone(),
      emissiveIntensity: 0.08,
    });

    this.body = new THREE.Mesh(new THREE.SphereGeometry(1.12, 64, 64), this.bodyMaterial);
    this.body.position.y = -0.18;
    this.body.scale.set(1, 1.02, 1);
    this.root.add(this.body);

    const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
    const pupil = new THREE.MeshBasicMaterial({ color: 0x101820 });
    this.parts.eyes = [];
    for (const x of [-0.34, 0.34]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.2, 28, 28), eyeWhite);
      eye.position.set(x, 0.26, 1.02);
      eye.scale.z = 0.6;
      this.root.add(eye);
      this.parts.eyes.push(eye);

      const p = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 20), pupil);
      p.position.set(x, 0.25, 1.13);
      this.root.add(p);
      eye.userData.pupil = p;
    }

    const browMaterial = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 0.4 });
    this.parts.brows = [];
    for (const x of [-0.34, 0.34]) {
      const brow = new THREE.Mesh(roundedBox(0.26, 0.055, 0.05, 0.025), browMaterial);
      brow.position.set(x, 0.57, 1.04);
      this.root.add(brow);
      this.parts.brows.push(brow);
    }

    const mouthGroup = new THREE.Group();
    mouthGroup.position.set(0, -0.2, 1.14);
    this.root.add(mouthGroup);
    this.parts.mouthGroup = mouthGroup;
    this.parts.mouthBaseY = -0.2;

    const mouthMaterial = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 0.45 });
    const mouthLine = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(-0.28, 0.025, 0),
          new THREE.Vector3(0, this.face.mouthCurve, 0),
          new THREE.Vector3(0.28, 0.025, 0),
        ),
        28,
        0.032,
        8,
        false,
      ),
      mouthMaterial,
    );
    mouthGroup.add(mouthLine);
    this.parts.mouthLine = mouthLine;

    const openMouth = new THREE.Group();
    openMouth.position.set(0, -0.055, 0.004);
    openMouth.visible = false;
    mouthGroup.add(openMouth);
    this.parts.openMouth = openMouth;

    const cavityMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 32, 22),
      new THREE.MeshStandardMaterial({ color: 0x40121e, roughness: 0.6 }),
    );
    cavityMesh.scale.set(1.02, 0.3, 0.34);
    openMouth.add(cavityMesh);

    this.addPlatform(1.22);
    this.root.position.y = 0.1;
  }

  setCharacter(characterId) {
    if (!CHARACTERS_3D[characterId] || characterId === this.characterId) {
      return;
    }
    this.characterId = characterId;
    this.root.position.y = characterId === "slime" ? 0.1 : -0.05;
    this.build();
    this.setEmotion(this.emotion, true);
  }

  setEmotion(emotion, immediate = false) {
    const next = FACE_3D[emotion] ? emotion : "no_emotion";
    this.emotion = next;
    this.face = { ...FACE_3D[next] };
    this.colorTarget = new THREE.Color(this.face.accent);

    if (this.accentMaterials) {
      for (const material of this.accentMaterials) {
        material.color.copy(this.colorTarget);
        material.emissive.copy(this.colorTarget);
      }
    }
    if (this.fill) {
      this.fill.color.copy(this.colorTarget);
    }
    if (this.parts?.halo) {
      this.parts.halo.material.color.copy(this.colorTarget);
    }
    if (this.characterId === "slime" && this.bodyMaterial) {
      this.bodyMaterial.emissive.copy(this.colorTarget);
    }

    this.updateMouthCurve();

    if (immediate) {
      this.applyFaceTransforms(1);
    }
  }

  updateMouthCurve() {
    if (!this.parts?.mouthLine) {
      return;
    }

    const slime = this.characterId === "slime";
    const half = slime ? 0.28 : 0.27;
    const edgeY = slime ? 0.025 : 0;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-half, edgeY, 0),
      new THREE.Vector3(0, this.face.mouthCurve, 0),
      new THREE.Vector3(half, edgeY, 0),
    );
    const geometry = new THREE.TubeGeometry(curve, 28, slime ? 0.032 : 0.03, 8, false);

    this.parts.mouthLine.geometry.dispose();
    this.parts.mouthLine.geometry = geometry;
  }

  applyFaceTransforms(amount) {
    const f = this.face;
    if (!this.parts) {
      return;
    }
    if (this.parts.brows) {
      const [left, right] = this.parts.brows;
      if (this.characterId === "slime") {
        left.rotation.z = lerp(left.rotation.z, f.brow, amount);
        right.rotation.z = lerp(right.rotation.z, -f.brow, amount);
        left.position.y = lerp(left.position.y, 0.57 + f.browY, amount);
        right.position.y = lerp(right.position.y, 0.57 + f.browY, amount);
      } else {
        left.rotation.z = lerp(left.rotation.z, f.brow, amount);
        right.rotation.z = lerp(right.rotation.z, -f.brow, amount);
        left.position.y = lerp(left.position.y, 0.39 + f.browY, amount);
        right.position.y = lerp(right.position.y, 0.39 + f.browY, amount);
      }
    }
    if (this.parts.mouthGroup) {
      const tilt = this.characterId === "robot" ? 0 : f.mouthTilt;
      this.parts.mouthGroup.rotation.z = lerp(this.parts.mouthGroup.rotation.z, tilt, amount);
      this.parts.mouthGroup.scale.x = lerp(this.parts.mouthGroup.scale.x, f.mouthScale, amount);
    }
    if (this.parts.head) {
      this.parts.head.rotation.z = lerp(this.parts.head.rotation.z, f.headTilt, amount);
    }
  }

  setViseme(shape) {
    if (["A", "I", "U", "E", "O"].includes(shape)) this.viseme = shape;
  }

  setMouthOpen(value) {
    this.mouthTarget = Math.max(0, Math.min(1, Number(value) || 0));
  }

  loop() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;

    const [visemeWidth, visemeHeight] = ({ A: [1.05, 1], I: [1.3, .3], U: [.5, .55], E: [1.2, .6], O: [.7, .95] })[this.viseme || "A"];
    this.mouth = lerp(this.mouth, this.mouthTarget, Math.min(1, dt * 18));

    this.blinkClock += dt;
    if (!this.blinking && this.blinkClock > this.nextBlink) {
      this.blinking = true;
      this.blinkTime = 0;
    }
    if (this.blinking) {
      this.blinkTime += dt;
      if (this.blinkTime < 0.07) {
        this.blinkScale = 1 - this.blinkTime / 0.07;
      } else if (this.blinkTime < 0.14) {
        this.blinkScale = (this.blinkTime - 0.07) / 0.07;
      } else {
        this.blinking = false;
        this.blinkScale = 1;
        this.blinkClock = 0;
        this.nextBlink = 2.4 + Math.random() * 4;
      }
    }

    const amplitude = this.mouthTarget > 0.01 ? this.mouth : this.mouth * 0.25;
    this.applyFaceTransforms(Math.min(1, dt * 10));

    if (this.characterId === "robot") {
      const head = this.parts.head;
      head.rotation.y = Math.sin(t * 0.62) * 0.08;
      head.rotation.z = this.face.headTilt + Math.sin(t * 0.9) * 0.012;
      head.position.y = 0.6 + Math.sin(t * 1.15) * 0.035;

      const eyeScale = this.face.eye;
      for (const eye of this.parts.eyes) {
        eye.scale.x = eyeScale;
        eye.scale.y = eyeScale * this.blinkScale;
        eye.scale.z = 0.42;
      }
      const open = this.mouth;
      const showOpen = open > 0.08;
      this.parts.mouthLine.visible = !showOpen;
      this.parts.mouthOpenGroup.visible = showOpen;
      this.parts.mouthOpenGroup.scale.y = 0.35 + open * 1.15 * visemeHeight;
      this.parts.mouthOpenGroup.scale.x = (0.92 + open * 0.1) * (open > .08 ? visemeWidth : 1);
      this.parts.mouthGroup.position.y = this.parts.mouthBaseY - open * 0.006;

      this.root.rotation.y = Math.sin(t * 0.42) * 0.06;
      this.root.position.y = -0.05 + Math.sin(t * 1.1) * 0.02;
    } else {
      const eyeScale = this.face.eye;
      for (const eye of this.parts.eyes) {
        eye.scale.x = eyeScale;
        eye.scale.y = eyeScale * this.blinkScale;
        eye.scale.z = 0.6;
        if (eye.userData.pupil) {
          eye.userData.pupil.scale.setScalar(eyeScale);
        }
      }
      const open = this.mouth;
      const showOpen = open > 0.06;
      this.parts.mouthLine.visible = !showOpen;
      this.parts.openMouth.visible = showOpen;
      if (showOpen) {
        this.parts.openMouth.scale.set((0.9 + open * 0.12) * visemeWidth, 0.45 + open * 1.5 * visemeHeight, 1);
      }
      this.parts.mouthGroup.position.y = this.parts.mouthBaseY - open * 0.018;

      const wobble = Math.sin(t * 2.1);
      this.body.scale.set(1 + wobble * 0.018, 1.02 - wobble * 0.028, 1 + wobble * 0.018);
      this.root.position.y = 0.1 + Math.sin(t * 1.4) * 0.03;
      this.root.rotation.y = Math.sin(t * 0.5) * 0.12;
    }

    const pulse = 1.55 + Math.sin(t * 3.1) * 0.35 + amplitude * 1.4;
    for (const material of this.accentMaterials) {
      material.emissiveIntensity = pulse;
    }
    this.fill.intensity = 1.35 + amplitude * 1.8;

    if (this.bodyMaterial) {
      this.bodyMaterial.color.lerp(this.colorTarget, Math.min(1, dt * 4));
      this.bodyMaterial.emissive.copy(this.colorTarget);
      this.bodyMaterial.emissiveIntensity = 0.06 + amplitude * 0.18;
    }

    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.loop);
  }

  resize() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (!width || !height) {
      return;
    }
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    disposeObject(this.root);
    this.renderer.dispose();
  }
}
