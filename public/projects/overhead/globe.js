// The globe: Earth-fixed frame (the core already rotates orbits by sidereal time), units of Earth radii, y north.
import * as THREE from "./vendor/three-overhead.js";
import { OrbitControls } from "./vendor/three-overhead.js";

const INK = new THREE.Color("#1b2a17"), PINK = new THREE.Color("#ff3f86");
const SEA = "#dde7c9";

// Latitude/longitude to the core's viewer axes: [x, z, -y] of the usual Earth-fixed frame.
export const geo = (lat, lon, r = 1) => {
  const a = lat * Math.PI / 180, b = lon * Math.PI / 180;
  return [r * Math.cos(a) * Math.cos(b), r * Math.sin(a), -r * Math.cos(a) * Math.sin(b)];
};

export function globe(canvas, { types, coast }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 400);
  camera.position.set(7, 5.4, 12.5);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false; controls.enableDamping = true; controls.minDistance = 2.2; controls.maxDistance = 60;
  controls.rotateSpeed = 0.6;

  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 72, 48), new THREE.MeshBasicMaterial({ color: SEA })));

  // Coastlines and a 30-degree graticule, drawn as ink lines just above the surface.
  const seg = [];
  for (const ring of coast) for (let i = 1; i < ring.length; i++) seg.push(...geo(ring[i - 1][1], ring[i - 1][0], 1.002), ...geo(ring[i][1], ring[i][0], 1.002));
  const land = new THREE.BufferGeometry(); land.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
  scene.add(new THREE.LineSegments(land, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.7 })));
  const grat = [];
  for (let lat = -60; lat <= 60; lat += 30) for (let lon = 0; lon < 360; lon += 5) grat.push(...geo(lat, lon, 1.001), ...geo(lat, lon + 5, 1.001));
  for (let lon = 0; lon < 360; lon += 30) for (let lat = -90; lat < 90; lat += 5) grat.push(...geo(lat, lon, 1.001), ...geo(lat + 5, lon, 1.001));
  const g2 = new THREE.BufferGeometry(); g2.setAttribute("position", new THREE.Float32BufferAttribute(grat, 3));
  scene.add(new THREE.LineSegments(g2, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.12 })));

  // Every catalogued object: positions come straight from wasm memory (x, y, z, flag per object).
  const dpr = renderer.getPixelRatio();
  const dots = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ink: { value: INK }, px: { value: dpr } },
    vertexShader: `
      attribute float flag; attribute float kind; uniform float px; varying float a;
      void main() {
        if (flag < 0.5 || flag > 2.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // Fade dots near the surface so the low-orbit swarm reads as a haze over the coastlines, not a solid ball.
        float low = smoothstep(1.03, 1.25, length(position));
        gl_PointSize = px * mix(1.2, kind < 0.5 ? 2.6 : kind < 1.5 ? 2.2 : 1.6, low);
        a = mix(0.22, kind < 0.5 ? 0.9 : kind < 1.5 ? 0.7 : 0.45, low);
      }`,
    fragmentShader: `
      uniform vec3 ink; varying float a;
      void main() { vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard; gl_FragColor = vec4(ink, a); }`,
  });
  const objGeo = new THREE.BufferGeometry();
  objGeo.setAttribute("kind", new THREE.BufferAttribute(types, 1));
  let objBuf = null;
  const objPoints = new THREE.Points(objGeo, dots); objPoints.frustumCulled = false; scene.add(objPoints);

  // Flights in the air: pink beads and the arc flown so far.
  const CAP = 4096, TRAILS = 400, TN = 32;
  const flightPos = new Float32Array(CAP * 3);
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute("position", new THREE.BufferAttribute(flightPos, 3).setUsage(THREE.DynamicDrawUsage));
  const fMat = new THREE.ShaderMaterial({
    uniforms: { pink: { value: PINK }, px: { value: dpr } }, transparent: true,
    vertexShader: `uniform float px; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_PointSize = 7.0 * px; }`,
    fragmentShader: `uniform vec3 pink; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c); if (d > 0.25) discard; gl_FragColor = vec4(d > 0.13 ? vec3(0.106,0.165,0.09) : pink, 1.0); }`,
  });
  const fPoints = new THREE.Points(fGeo, fMat); fPoints.frustumCulled = false; scene.add(fPoints);
  const trailPos = new Float32Array(TRAILS * (TN - 1) * 6);
  const tGeo = new THREE.BufferGeometry();
  tGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage));
  const trails = new THREE.LineSegments(tGeo, new THREE.LineBasicMaterial({ color: PINK, transparent: true, opacity: 0.9 }));
  trails.frustumCulled = false; scene.add(trails);

  let dirty = true;
  controls.addEventListener("change", () => { dirty = true; });

  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true;
    }
  }

  let last = { positions: null, flights: new Float32Array(0) };
  return {
    camera,
    /** Show one moment: wasm positions view, flights (stride 8), and a trail function from the engine. */
    show({ positions, flights }, trailOf) {
      if (positions !== objBuf) {
        objBuf = positions;
        const ib = new THREE.InterleavedBuffer(positions, 4).setUsage(THREE.DynamicDrawUsage);
        objGeo.setAttribute("position", new THREE.InterleavedBufferAttribute(ib, 3, 0));
        objGeo.setAttribute("flag", new THREE.InterleavedBufferAttribute(ib, 1, 3));
      } else objGeo.getAttribute("position").data.needsUpdate = true;
      const n = Math.min(flights.length / 8, CAP);
      for (let i = 0; i < n; i++) flightPos.set(flights.subarray(i * 8, i * 8 + 3), i * 3);
      fGeo.setDrawRange(0, n); fGeo.attributes.position.needsUpdate = true;
      let s = 0;
      for (let i = 0; i < Math.min(n, TRAILS); i++) {
        const pts = trailOf(flights[i * 8 + 3]), upto = Math.max(1, Math.round(flights[i * 8 + 4] * (TN - 1)));
        for (let j = 1; j <= upto; j++) { trailPos.set(pts.subarray((j - 1) * 3, j * 3 + 3), s); s += 6; }
      }
      tGeo.setDrawRange(0, s / 3); tGeo.attributes.position.needsUpdate = true;
      last = { positions, flights };
      dirty = true;
    },
    frame() { size(); controls.update(); if (dirty) { renderer.render(scene, camera); dirty = false; } },
    /** The visible object or flight nearest a pixel, within 10 px, not hidden behind Earth. */
    pick(px, py) {
      const r = canvas.getBoundingClientRect(), v = new THREE.Vector3(), cam = camera.position;
      let best = null, bestD = 100;
      const test = (x, y, z, hit) => {
        v.set(x, y, z);
        // Hidden if the line from the camera to the point passes through the unit sphere first.
        const d = v.clone().sub(cam), len = d.length(); d.divideScalar(len);
        const b = cam.dot(d), c = cam.lengthSq() - 1, disc = b * b - c;
        if (disc > 0 && -b - Math.sqrt(disc) < len - 1e-3 && -b - Math.sqrt(disc) > 0) return;
        v.project(camera);
        const sx = (v.x + 1) / 2 * r.width, sy = (1 - v.y) / 2 * r.height, dd = (sx - px) ** 2 + (sy - py) ** 2;
        if (dd < bestD) { bestD = dd; best = hit; }
      };
      const p = last.positions, f = last.flights;
      for (let i = 0; i < f.length / 8; i++) test(f[i * 8], f[i * 8 + 1], f[i * 8 + 2], { kind: "flight", launch: f[i * 8 + 3], row: i });
      if (best) return best;
      if (p) for (let i = 0; i < p.length / 4; i++) if (p[i * 4 + 3] === 1 || p[i * 4 + 3] === 2) test(p[i * 4], p[i * 4 + 1], p[i * 4 + 2], { kind: "object", row: i });
      return best;
    },
  };
}
