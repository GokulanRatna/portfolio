// The quiet middle: one circuit as a strip in space, a pale curtain down to the ground to show its height,
// and the cars as small beads in their team colours.
import { Scene, PerspectiveCamera, WebGLRenderer, Color, BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Line, LineBasicMaterial, AmbientLight, DirectionalLight, SphereGeometry, Vector3, DoubleSide,
  SRGBColorSpace, OrbitControls } from "/vendor/three-0.188.0/three-f1.js";
import { frame } from "./logic.js";

const INK = 0x13213d, MINT = 0x00704a, ROLL = 0x1d4f9c;

export function stage(canvas, tagsEl) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new Scene();
  scene.background = new Color(0xffffff);
  scene.add(new AmbientLight(0xffffff, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.4);
  sun.position.set(40, 80, 30);
  scene.add(sun);
  const camera = new PerspectiveCamera(34, 4 / 3, 1, 1000);
  camera.position.set(0, 64, 92);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 40;
  controls.maxDistance = 260;
  controls.maxPolarAngle = Math.PI * 0.48;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  controls.autoRotate = !still.matches;
  controls.autoRotateSpeed = 0.5;

  let track = null, place = null, beads = [], tags = [], dirty = true;
  const bead = new SphereGeometry(1.1, 16, 12);

  function clear() {
    for (const o of [...scene.children]) if (o.userData.race) { scene.remove(o); o.geometry?.dispose(); o.material?.dispose?.(); }
    beads = []; tagsEl.replaceChildren(); tags = [];
  }

  function setTrack(points) {
    clear();
    place = frame(points, 100, 4);
    const p = points.map(place), n = p.length, w = .75;
    const strip = [], curtain = [], floor = [];
    for (let i = 0; i <= n; i++) {
      const a = p[i % n], b = p[(i + 1) % n];
      let dx = b[0] - a[0], dz = b[2] - a[2];
      const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
      strip.push(a[0] - dz * w, a[1] + .05, a[2] + dx * w, a[0] + dz * w, a[1] + .05, a[2] - dx * w);
      curtain.push(a[0], a[1], a[2], a[0], 0, a[2]);
      floor.push(a[0], 0, a[2]);
    }
    const ribbon = mesh(strip, new MeshLambertMaterial({ color: INK, side: DoubleSide }));
    const wall = mesh(curtain, new MeshBasicMaterial({ color: ROLL, transparent: true, opacity: .12, side: DoubleSide, depthWrite: false }));
    const shadow = new Line(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(floor, 3)),
      new LineBasicMaterial({ color: MINT, transparent: true, opacity: .55 }));
    for (const o of [ribbon, wall, shadow]) { o.userData.race = true; scene.add(o); }
    track = p; dirty = true;
  }

  function mesh(pairs, material) {
    const idx = [];
    for (let i = 0; i < pairs.length / 6 - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pairs, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return new Mesh(g, material);
  }

  function setCars(cars) {
    for (const c of cars) {
      const m = new Mesh(bead, new MeshLambertMaterial({ color: new Color(c.colour || "#8a93a6") }));
      m.userData.race = true; m.visible = false; scene.add(m); beads.push(m);
      const tag = document.createElement("span");
      tag.textContent = c.code; tag.style.borderLeftColor = c.colour || "#8a93a6"; tag.hidden = true;
      tagsEl.append(tag); tags.push(tag);
    }
    dirty = true;
  }

  /** positions: one [x, y, z] in raw OpenF1 units or null per car, same order as setCars. */
  function move(positions) {
    positions.forEach((pos, i) => {
      const m = beads[i];
      if (!pos || !place) { m.visible = false; tags[i].hidden = true; return; }
      const [x, y, z] = place(pos);
      m.position.set(x, y + 1.1, z); m.visible = true;
    });
    dirty = true;
  }

  const v = new Vector3();
  function label() {
    const { clientWidth: w, clientHeight: h } = canvas;
    beads.forEach((m, i) => {
      if (!m.visible) { tags[i].hidden = true; return; }
      v.copy(m.position).project(camera);
      tags[i].hidden = v.z > 1;
      tags[i].style.left = `${(v.x + 1) / 2 * w}px`; tags[i].style.top = `${(1 - v.y) / 2 * h}px`;
    });
  }

  function size() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;   // hidden: a zero size would leave the camera at NaN
    if (canvas.width !== Math.round(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      // A narrow screen needs the camera further back to keep the whole circuit in view.
      camera.position.setLength(128 * Math.max(1, (4 / 3) / camera.aspect) ** .9);
      dirty = true;
    }
  }

  let raf = 0;
  function loop() {
    raf = requestAnimationFrame(loop);
    size();
    const turned = controls.update();
    if (!turned && !dirty && !controls.autoRotate) return;
    renderer.render(scene, camera); label(); dirty = false;
  }
  loop();
  controls.addEventListener("start", () => { controls.autoRotate = false; });
  document.addEventListener("visibilitychange", () => { cancelAnimationFrame(raf); if (!document.hidden) loop(); });

  return { setTrack, setCars, move, clear, hasTrack: () => !!track, spin: (on) => { controls.autoRotate = on && !still.matches; } };
}
