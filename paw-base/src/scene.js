import * as T from "three";
const colors = {
  house: 0xf6d5a0,
  fire: 0xff713a,
  person: 0xffd09b,
  animal: 0xd2a16a,
  tree: 0x29b891,
  rock: 0x8999ab,
  truck: 0xf25558,
  water: 0x37baf4,
};
function mesh(geometry, color, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({ color, roughness: 0.65 }),
  );
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
const box = (x, y, z, c, a = 0, b = 0, d = 0) =>
  mesh(new T.BoxGeometry(x, y, z), c, a, b, d);
const ball = (r, c, x = 0, y = 0, z = 0) =>
  mesh(new T.SphereGeometry(r, 16, 12), c, x, y, z);
export function objectModel(kind) {
  const g = new T.Group();
  const c = colors[kind];
  if (kind === "house") {
    g.add(
      box(1, 1, 0.8, c, 0, 0.5),
      mesh(new T.ConeGeometry(0.85, 0.6, 4), 0xec705c, 0, 1.3),
    );
    g.children[1].rotation.y = Math.PI / 4;
    g.add(
      box(0.23, 0.5, 0.03, 0x39536b, 0, 0.25, 0.42),
      box(0.22, 0.24, 0.04, 0x9fe6ee, -0.3, 0.65, 0.42),
      box(0.22, 0.24, 0.04, 0x9fe6ee, 0.3, 0.65, 0.42),
    );
  }
  if (kind === "fire") {
    for (let i = 0; i < 5; i++) {
      const flame = mesh(
        new T.ConeGeometry(
          0.16 + Math.random() * 0.1,
          0.6 + Math.random() * 0.5,
          7,
        ),
        i % 2 ? 0xffcc50 : c,
        (i - 2) * 0.17,
        0.4,
        Math.sin(i) * 0.12,
      );
      flame.userData.flame = true;
      g.add(flame);
    }
    for (let i = 0; i < 3; i++) {
      const smoke = ball(0.18, 0x8094a5, (i - 1) * 0.15, 1.1 + i * 0.24, 0);
      smoke.material.transparent = true;
      smoke.material.opacity = 0.35;
      smoke.userData.smoke = true;
      g.add(smoke);
    }
  }
  if (kind === "person") {
    g.add(
      ball(0.17, c, 0, 0.95),
      box(0.35, 0.42, 0.22, 0x53a2e8, 0, 0.57),
      box(0.11, 0.38, 0.12, 0x33465b, -0.11, 0.2),
      box(0.11, 0.38, 0.12, 0x33465b, 0.11, 0.2),
    );
    g.add(box(0.45, 0.1, 0.1, c, 0.3, 0.72));
  }
  if (kind === "animal") {
    g.add(
      box(0.48, 0.35, 0.7, c, 0, 0.4),
      ball(0.25, c, 0, 0.7, 0.32),
      ball(0.065, 0x25354a, 0, 0.67, 0.55),
    );
    for (const x of [-0.17, 0.17]) {
      g.add(mesh(new T.ConeGeometry(0.1, 0.25, 4), c, x, 0.98, 0.32));
      for (const z of [-0.22, 0.22]) g.add(box(0.1, 0.3, 0.1, c, x, 0.15, z));
    }
  }
  if (kind === "tree") {
    g.add(
      box(0.18, 0.8, 0.18, 0x9c7047, 0, 0.4),
      mesh(new T.ConeGeometry(0.6, 1, 8), c, 0, 1.1),
      mesh(new T.ConeGeometry(0.43, 0.85, 8), 0x63d0a1, 0, 1.6),
    );
  }
  if (kind === "rock") {
    g.add(mesh(new T.DodecahedronGeometry(0.48), c, 0, 0.3));
    g.scale.set(1, 0.75, 0.85);
  }
  if (kind === "truck") {
    g.add(
      box(0.8, 0.45, 1.4, c, 0, 0.45),
      box(0.7, 0.45, 0.6, 0xfec951, 0, 0.87, 0.36),
      box(0.72, 0.25, 0.03, 0x99dfed, 0, 0.91, 0.68),
      box(0.48, 0.12, 0.15, 0x58c7ff, 0, 1.15, 0.36),
    );
    for (const x of [-0.43, 0.43])
      for (const z of [-0.43, 0.43]) {
        const w = mesh(
          new T.CylinderGeometry(0.18, 0.18, 0.12, 16),
          0x24344c,
          x,
          0.25,
          z,
        );
        w.rotation.z = Math.PI / 2;
        g.add(w);
      }
    g.add(box(0.45, 0.1, 1, 0xe8eef4, 0, 0.9, -0.35));
  }
  if (kind === "water") {
    g.add(mesh(new T.CylinderGeometry(0.65, 0.7, 0.07, 28), c, 0, 0.025));
  }
  g.userData.kind = kind;
  return g;
}
export class RescueScene {
  constructor(canvas, onPlace, onSelect) {
    this.canvas = canvas;
    this.onPlace = onPlace;
    this.onSelect = onSelect;
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.xr.enabled = true;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(45, 1, 0.05, 100);
    this.camera.position.set(5, 5.5, 7);
    this.camera.lookAt(0, 0.35, 0);
    this.scene.add(new T.HemisphereLight(0xc6edff, 0x253c59, 3));
    const light = new T.DirectionalLight(0xffe4c6, 4);
    light.position.set(3, 8, 5);
    this.scene.add(light);
    this.root = new T.Group();
    this.scene.add(this.root);
    this.objects = new T.Group();
    this.root.add(this.objects);
    this.floor = mesh(
      new T.CylinderGeometry(4, 4.1, 0.16, 64),
      0x16354c,
      0,
      -0.14,
    );
    this.root.add(this.floor);
    const grid = new T.GridHelper(8, 16, 0x2a7187, 0x23475c);
    this.root.add(grid);
    this.grid = grid;
    this.reticle = new T.Mesh(
      new T.RingGeometry(0.12, 0.16, 32).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ color: 0x59efce }),
    );
    this.reticle.matrixAutoUpdate = false;
    this.reticle.visible = false;
    this.scene.add(this.reticle);
    this.ray = new T.Raycaster();
    this.plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    this.cameraMode = false;
    this.tool = new T.Group();
    this.camera.add(this.tool);
    this.scene.add(this.camera);
    this.selected = null;
    this.activeTool = "";
    this.usingUntil = 0;
    this.pointer = (e) => {
      if (this.renderer.xr.isPresenting) return;
      const r = canvas.getBoundingClientRect();
      this.ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          (-(e.clientY - r.top) / r.height) * 2 + 1,
        ),
        this.camera,
      );
      const hit = this.ray.intersectObjects(this.objects.children, true)[0];
      if (hit) {
        let item = hit.object;
        while (item.parent !== this.objects && item.parent) item = item.parent;
        this.onSelect?.(item.userData.id);
        return;
      }
      const target = new T.Vector3();
      if (this.ray.ray.intersectPlane(this.plane, target))
        this.onPlace?.({
          x: T.MathUtils.clamp(target.x, -3.5, 3.5),
          z: T.MathUtils.clamp(target.z, -3.5, 3.5),
        });
    };
    canvas.addEventListener("pointerdown", this.pointer);
    this.resize = new ResizeObserver(() => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!this.renderer.xr.isPresenting) {
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
      }
    });
    this.resize.observe(canvas);
    this.renderer.setAnimationLoop((time, frame) => this.draw(time, frame));
    this.setObjects([
      { id: "preview1", kind: "house", x: 0, z: 0, scale: 1.3, rotation: 0 },
      {
        id: "preview2",
        kind: "truck",
        x: 1.7,
        z: 1,
        scale: 0.9,
        rotation: 0.2,
      },
      { id: "preview3", kind: "tree", x: -1.6, z: -1, scale: 1.1, rotation: 0 },
      {
        id: "preview4",
        kind: "animal",
        x: -1.3,
        z: 1,
        scale: 1,
        rotation: 0.4,
      },
    ]);
  }
  setObjects(list) {
    for (const obj of [...this.objects.children]) {
      this.disposeObject(obj);
      this.objects.remove(obj);
    }
    for (const item of list) {
      const m = objectModel(item.kind);
      m.position.set(item.x, 0, item.z);
      m.scale.multiplyScalar(item.scale);
      m.rotation.y = item.rotation;
      m.userData.id = item.id;
      this.objects.add(m);
    }
  }
  disposeObject(o) {
    o.traverse((m) => {
      m.geometry?.dispose();
      if (m.material)
        for (const a of Array.isArray(m.material) ? m.material : [m.material])
          a.dispose();
    });
  }
  select(id) {
    this.selected = id;
    for (const o of this.objects.children)
      o.traverse((m) => {
        if (m.material?.emissive)
          m.material.emissive.set(o.userData.id === id ? 0x193d55 : 0x000000);
      });
  }
  cameraView(active) {
    this.cameraMode = active;
    this.floor.visible = !active;
    this.grid.visible = !active;
    if (active) {
      this.camera.position.set(0, 2.4, 6);
      this.camera.lookAt(0, 0.4, 0);
    } else {
      this.camera.position.set(5, 5.5, 7);
      this.camera.lookAt(0, 0.35, 0);
    }
  }
  setTool(name) {
    this.activeTool = name;
    for (const o of [...this.tool.children]) {
      this.disposeObject(o);
      this.tool.remove(o);
    }
    const g = new T.Group();
    if (["net", "hook", "rescue"].includes(name)) {
      g.add(box(0.07, 0.6, 0.07, 0xaac6d4, 0, -0.2));
      const ring = mesh(
        new T.TorusGeometry(
          0.23,
          name === "rescue" ? 0.065 : 0.035,
          8,
          24,
          name === "hook" ? Math.PI * 1.5 : Math.PI * 2,
        ),
        name === "net" ? 0x55d4db : 0xfac85c,
        0,
        0.12,
      );
      g.add(ring);
      if (name === "net")
        for (let i = -2; i <= 2; i++) {
          g.add(
            box(0.4, 0.008, 0.008, 0xb9f4f1, 0, i * 0.07 + 0.12),
            box(0.008, 0.4, 0.008, 0xb9f4f1, i * 0.07, 0.12),
          );
        }
    } else if (name === "water" || name === "foam") {
      g.add(
        box(0.17, 0.18, 0.42, 0xffbc50, 0, 0),
        mesh(
          new T.CylinderGeometry(0.07, 0.1, 0.3, 12),
          0xa2bed0,
          0,
          0.02,
          -0.2,
        ),
      );
      for (let i = 0; i < 22; i++) {
        const p = ball(0.025, name === "foam" ? 0xf0fbff : 0x62d9ff);
        p.userData.particle = i;
        g.add(p);
      }
    } else if (name === "ladder") {
      for (const x of [-0.16, 0.16])
        g.add(box(0.035, 0.8, 0.035, 0xebd68e, x, 0));
      for (let i = 0; i < 6; i++)
        g.add(box(0.32, 0.025, 0.025, 0xebd68e, 0, -0.35 + i * 0.13));
    } else if (name === "medic") {
      g.add(
        box(0.5, 0.38, 0.2, 0xf16464),
        box(0.25, 0.07, 0.03, 0xffffff, 0, 0, 0.12),
        box(0.07, 0.25, 0.03, 0xffffff, 0, 0, 0.12),
      );
    } else if (name === "boat") {
      g.add(
        box(0.6, 0.13, 0.85, 0xffac5b, 0, 0),
        box(0.13, 0.2, 1, 0x60d9d2, -0.32, 0.08),
        box(0.13, 0.2, 1, 0x60d9d2, 0.32, 0.08),
        box(0.6, 0.18, 0.12, 0x60d9d2, 0, 0.07, 0.48),
        box(0.5, 0.1, 0.15, 0xffdf9c, 0, 0.18),
      );
      for (const x of [-0.45, 0.45]) {
        const paddle = box(0.08, 0.05, 0.65, 0xccedee, x, 0.16);
        paddle.userData.paddle = true;
        g.add(paddle);
      }
    } else if (name === "camera") {
      g.add(
        box(0.55, 0.33, 0.22, 0x698fc5),
        box(0.17, 0.1, 0.16, 0xa4cfec, -0.13, 0.22),
        ball(0.15, 0x163247, 0, 0, 0.17),
        ball(0.085, 0x7fe0df, 0, 0, 0.28),
      );
    } else if (name === "flight") {
      g.add(
        ball(0.18, 0xd3e7f4),
        box(0.8, 0.06, 0.15, 0x7ab7e5),
        box(0.12, 0.38, 0.12, 0xaedbd6, 0, 0, -0.2),
      );
      const rotor = box(0.85, 0.025, 0.07, 0xfddd8e, 0, 0.25);
      rotor.userData.rotor = true;
      g.add(rotor);
    } else if (name === "repair") {
      g.add(
        box(0.1, 0.6, 0.07, 0xf6c66e, 0, -0.1),
        box(0.35, 0.1, 0.1, 0xc5dfe6, 0, 0.24),
        box(0.09, 0.2, 0.1, 0xc5dfe6, -0.13, 0.34),
        box(0.09, 0.2, 0.1, 0xc5dfe6, 0.13, 0.34),
      );
    } else if (name === "snow") {
      g.add(
        box(0.05, 0.6, 0.05, 0x9ac5da, 0, 0.1),
        box(0.48, 0.23, 0.1, 0x8adbe6, 0, -0.3),
        box(0.23, 0.05, 0.05, 0xf5d07c, 0, 0.43),
      );
    } else if (name === "drill") {
      g.add(
        box(0.35, 0.2, 0.3, 0xfbc75c),
        box(0.1, 0.3, 0.12, 0x364b65, 0.1, -0.2),
      );
      const bit = mesh(
        new T.ConeGeometry(0.065, 0.38, 7),
        0xcce5ea,
        -0.23,
        0.04,
      );
      bit.rotation.z = Math.PI / 2;
      bit.userData.drill = true;
      g.add(bit);
    } else if (name === "siren") {
      g.add(box(0.5, 0.1, 0.3, 0xd7e8f1, 0, -0.2), ball(0.2, 0xff7970, 0, 0));
    } else {
      g.add(
        mesh(new T.ConeGeometry(0.22, 0.4, 16), 0x64bdfc, 0, 0.1),
        box(0.1, 0.3, 0.1, 0xe4edf4, 0, -0.2),
      );
    }
    g.position.set(0.55, -0.4, -1.8);
    g.scale.setScalar(0.65);
    this.tool.add(g);
  }
  useTool() {
    this.usingUntil = performance.now() + 1800;
  }
  async startAR() {
    if (
      !navigator.xr ||
      !(await navigator.xr.isSessionSupported("immersive-ar"))
    )
      throw Error(
        "AR فضایی روی این دستگاه پشتیبانی نمی‌شود؛ حالت دوربین را استفاده کن.",
      );
    const session = await navigator.xr.requestSession("immersive-ar", {
      requiredFeatures: ["hit-test"],
      optionalFeatures: ["local-floor"],
    });
    this.renderer.xr.setReferenceSpaceType("local");
    await this.renderer.xr.setSession(session);
    const viewer = await session.requestReferenceSpace("viewer");
    this.hitSource = await session.requestHitTestSource({ space: viewer });
    this.cameraView(true);
    this.root.visible = false;
    this.root.scale.setScalar(0.3);
    this.tool.visible = true;
    session.addEventListener("select", () => {
      if (this.reticle.visible) {
        this.root.position.setFromMatrixPosition(this.reticle.matrix);
        this.root.visible = true;
      }
    });
    session.addEventListener("end", () => {
      this.hitSource?.cancel();
      this.hitSource = null;
      this.root.scale.setScalar(1);
      this.root.position.set(0, 0, 0);
      this.root.visible = true;
      this.reticle.visible = false;
      this.tool.visible = true;
      this.cameraView(false);
    });
    return session;
  }
  draw(time, frame) {
    const t = time / 1000;
    this.objects.traverse((o) => {
      if (o.userData.flame)
        o.scale.y = 0.8 + Math.sin(t * 8 + o.position.x * 4) * 0.22;
      if (o.userData.smoke) o.position.x = Math.sin(t + o.position.y) * 0.15;
    });
    const active = performance.now() < this.usingUntil;
    for (const g of this.tool.children) {
      g.rotation.z = active ? Math.sin(t * 12) * 0.17 : Math.sin(t * 2) * 0.025;
      g.position.y = -0.4 + (active ? Math.sin(t * 6) * 0.06 : 0);
      if (this.activeTool === "net") g.scale.setScalar(active ? 0.85 : 0.65);
      g.traverse((o) => {
        if (o.userData.rotor) o.rotation.y = active ? t * 28 : 0;
        if (o.userData.drill) o.rotation.x = active ? t * 40 : 0;
        if (o.userData.paddle)
          o.rotation.x = active ? Math.sin(t * 7) * 0.65 : 0;
        if (o.userData.particle !== undefined) {
          o.visible = active;
          const n = o.userData.particle;
          const f = (t * 2 + n / 22) % 1;
          o.position.set(
            Math.sin(n * 3) * 0.18 * f,
            0.05 - f * 0.2,
            -0.35 - f * 2.8,
          );
        }
      });
      if (this.activeTool === "ladder") g.scale.y = active ? 1.2 : 0.65;
    }
    if (frame && this.hitSource) {
      const hit = frame.getHitTestResults(this.hitSource)[0];
      this.reticle.visible = Boolean(hit);
      if (hit) {
        const pose = hit.getPose(this.renderer.xr.getReferenceSpace());
        this.reticle.matrix.fromArray(pose.transform.matrix);
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
