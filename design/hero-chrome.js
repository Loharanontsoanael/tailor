// Rendu chromé en three.js : l'environnement reprend le sarcelle et le crème de la page pour que les reflets s'accordent.
import * as THREE from "https://unpkg.com/three@0.160.0/build/three.module.js";

function envScene() {
  const scene = new THREE.Scene();
  // Dégradé du haut (crème) vers le bas (sarcelle sombre)
  const geo = new THREE.SphereGeometry(10, 64, 32);
  const col = [];
  const top = new THREE.Color("#f2e9df"), mid = new THREE.Color("#3f6e6c"), bot = new THREE.Color("#0c1211");
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 10;
    const c = t > 0 ? mid.clone().lerp(top, Math.pow(t, 0.7)) : mid.clone().lerp(bot, Math.pow(-t, 0.5));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  // Boîtes à lumière pour les reflets nets
  const light = (w, h, x, y, z, c, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); scene.add(m);
  };
  light(6, 0.5, -3, 6, 4, "#ffffff", 5);
  light(0.35, 7, 7, 1, 2, "#ffffff", 4);
  light(0.25, 7, -7, 0, 3, "#f2e9df", 3);
  light(5, 0.3, 2, -4, 6, "#9cc9c4", 3);
  light(9, 0.4, 0, 1.5, 8, "#ffffff", 2.5);
  light(9, 0.25, 0, -1, 8, "#f2e9df", 2);
  light(8, 2, 0, 3, -8, "#ffffff", 1.5);
  // Bandes sombres pour découper les reflets
  for (const [y, h] of [[0.4, 0.5], [-2, 0.8], [3, 0.4]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(30, h), new THREE.MeshBasicMaterial({ color: "#050807", side: THREE.DoubleSide }));
    m.position.set(0, y, 9.5); m.lookAt(0, 0, 0); scene.add(m);
  }
  return scene;
}

function blob() {
  const geo = new THREE.IcosahedronGeometry(1, 96);
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = 0.22 * Math.sin(3.1 * v.x + 1.3) * Math.sin(2.7 * v.y + 0.4) + 0.12 * Math.sin(4.3 * v.z + 2.1 * v.x) + 0.08 * Math.sin(7.0 * v.y - 1.0) * Math.cos(5.0 * v.z);
    v.multiplyScalar(1 + n); p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Ruban plat qui se vrille le long d'une courbe, comme un ruban de tailleur
function ribbon() {
  const pts = [[-7.6, -1.8, 0], [-5.7, -2.4, 1.0], [-4.0, -1.9, 0.4], [-3.2, -2.75, 1.2], [-4.5, -3.3, 0.6], [-6.3, -3.1, 1.0], [-7.8, -3.5, 0]].map((a) => new THREE.Vector3(...a));
  const curve = new THREE.CatmullRomCurve3(pts);
  const N = 600, W = 0.17, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, c = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const side0 = new THREE.Vector3(0, 0, 1).cross(tan).normalize();
    const side = side0.applyAxisAngle(tan, t * Math.PI * 2.4).multiplyScalar(W);
    pos.push(c.x + side.x, c.y + side.y, c.z + side.z, c.x - side.x, c.y - side.y, c.z - side.z);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

export function draw(canvas, kind) {
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(2880, 1800, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(envScene(), 0).texture;
  const cam = new THREE.PerspectiveCamera(30, 1440 / 900, 0.1, 100);
  cam.position.set(0, 0, 16);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(kind === "blob" ? blob() : ribbon(), mat);
  if (kind === "blob") { mesh.scale.setScalar(0.72); mesh.position.set(-4.0, -2.45, 0); mesh.rotation.set(0.5, 0.9, 0.3); }
  scene.add(mesh);
  r.render(scene, cam);
}

// --- Compositions : plusieurs objets dans la même scène, placés en pixels de la page ---
const U = 105; // 1 unité de la scène = 105 px à z = 0 (caméra à 16, champ 30°)
const W3 = (x, y, z = 0) => new THREE.Vector3((x - 720) / U, (450 - y) / U, z);

function ribbonFrom(curve, width, twist, range = [0, 1]) {
  const N = 700, pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = range[0] + (range[1] - range[0]) * (i / N), c = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const side = new THREE.Vector3(0, 0, 1).cross(tan).normalize().applyAxisAngle(tan, t * Math.PI * twist).multiplyScalar(width / U / 2);
    pos.push(c.x + side.x, c.y + side.y, c.z + side.z, c.x - side.x, c.y - side.y, c.z - side.z);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

export function compose(canvas, items) {
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(2880, 1800, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(r).fromScene(envScene(), 0).texture;
  const cam = new THREE.PerspectiveCamera(30, 1440 / 900, 0.1, 100);
  cam.position.set(0, 0, 16);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, side: THREE.DoubleSide });
  for (const it of items) {
    let mesh;
    if (it.kind === "blob") {
      mesh = new THREE.Mesh(blob(), mat);
      mesh.position.copy(W3(it.at[0], it.at[1], it.z || 0));
      mesh.scale.setScalar(it.r / U / 1.2);
      mesh.rotation.set(...(it.rot || [0.5, 0.9, 0.3]));
    } else if (it.kind === "ribbon") {
      const curve = new THREE.CatmullRomCurve3(it.pts.map(([x, y, z]) => W3(x, y, z)), !!it.closed, "centripetal");
      // Effilé aux deux bouts : la largeur suit une courbe en cloche quand it.taper est vrai
      mesh = new THREE.Mesh(ribbonFrom(curve, it.w, it.twist || 2, it.range), mat);
    } else if (it.kind === "ring") {
      // Ruban enroulé autour d'un point, incliné, qui passe devant et derrière le blob
      const [cx, cy] = it.at, pts = [];
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        const wob = 1 + 0.12 * Math.sin(a * 3 + 1);
        pts.push([cx + Math.cos(a) * it.r * wob, cy + Math.sin(a) * it.r * 0.32 * wob, Math.sin(a + 0.3) * (it.r / U) * 0.9 + 0.2]);
      }
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => W3(x, y, z)), true, "centripetal");
      mesh = new THREE.Mesh(ribbonFrom(curve, it.w, it.twist || 2), mat);
      mesh.rotation.z = it.tilt || 0;
      // Faire tourner autour du centre de l'objet et non de l'origine de la scène
      const c = W3(cx, cy); mesh.position.copy(c); mesh.geometry.translate(-c.x, -c.y, 0);
    }
    scene.add(mesh);
  }
  r.render(scene, cam);
}

// --- Mètre ruban de couturière : crème mat, graduations encre, un chiffre sarcelle tous les 10 cm ---
function tapeTexture() {
  const cm = 150, W = 16384, H = Math.round(W / (cm / 1.6)); // ruban de 16 mm de large
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), px = W / cm;
  g.fillStyle = "#efe4d6"; g.fillRect(0, 0, W, H);
  for (let mm = 0; mm < cm * 10; mm++) {
    const x = mm * px / 10, big = mm % 10 === 0, half = mm % 5 === 0;
    g.fillStyle = "#1c1711";
    const h = big ? H * 0.34 : half ? H * 0.24 : H * 0.14;
    g.fillRect(x, 0, big ? 3 : 2, h); g.fillRect(x, H - h, big ? 3 : 2, h);
    if (big && mm > 0) {
      const n = mm / 10;
      g.fillStyle = n % 10 === 0 ? "#3f6e6c" : "#1c1711";
      g.font = `600 ${Math.round(H * 0.3)}px Geist, Inter, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(n), x, H / 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { tex: t, widths: cm / 1.6 };
}

function tapeGeo(curve, width, twist, range, widths) {
  const N = 900, pos = [], uv = [], idx = [], L = curve.getLength(), wU = width / U;
  for (let i = 0; i <= N; i++) {
    const t = range[0] + (range[1] - range[0]) * (i / N), c = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const side = new THREE.Vector3(0, 0, 1).cross(tan).normalize().applyAxisAngle(tan, t * Math.PI * twist).multiplyScalar(wU / 2);
    pos.push(c.x + side.x, c.y + side.y, c.z + side.z, c.x - side.x, c.y - side.y, c.z - side.z);
    const u = (t * L) / (wU * widths);
    uv.push(u, 1, u, 0);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

export function tape(canvas, pts, { width = 26, twist = 1.5, ranges = [[0, 1]] } = {}) {
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(2880, 1800, false);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(r).fromScene(envScene(), 0.04).texture;
  // Lumière chaude venant du haut à gauche, comme dans la photo du café
  const sun = new THREE.DirectionalLight("#ffe9cf", 1.6); sun.position.set(-6, 8, 10); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(30, 1440 / 900, 0.1, 100); cam.position.set(0, 0, 16);
  const { tex, widths } = tapeTexture();
  const mat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.55, metalness: 0, sheen: 0.4, sheenColor: new THREE.Color("#fff6ea"), side: THREE.FrontSide });
  // Dos du ruban : mêmes graduations, texture retournée pour que les chiffres se lisent à l'endroit
  const tb = tex.clone(); tb.repeat.set(-1, 1); tb.needsUpdate = true;
  const back = new THREE.MeshPhysicalMaterial({ map: tb, color: "#f4ede4", roughness: 0.6, metalness: 0, side: THREE.BackSide });
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => W3(x, y, z)), false, "centripetal");
  for (const rg of ranges) {
    const geo = tapeGeo(curve, width, twist, rg, widths);
    scene.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, back));
  }
  r.render(scene, cam);
}
