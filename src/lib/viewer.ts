import {
  AdditiveBlending, BackSide, BufferGeometry, Color, Float32BufferAttribute, Group, LineSegments, MathUtils, Mesh,
  PerspectiveCamera, Points, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { azAlt, bodiesAt, equatorialVector, skyMatrix, type Place, type SkyBody } from './astro.ts';
import { FigureLayer, type FigureRow } from './figures.ts';
import { starColor, type SkyData, type StarRow } from './catalog.ts';

export type Target =
  | { type: 'star'; star: StarRow; vector: Vector3 }
  | { type: 'body'; body: SkyBody; vector: Vector3 };

const rad = Math.PI / 180;
const CARDINALS: [string, number][] = [['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SO', 225], ['O', 270], ['NO', 315]];
const FONT = '"Instrument Sans Variable", system-ui, sans-serif';

const horizonVertex = /* glsl */ `
  varying float vHeight;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vHeight = world.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

export class SkyViewer {
  showLines = true;
  showFigures = false;
  /** Devuelve la orientación del celular, o null para moverse con el dedo. */
  orientation: ((out: Quaternion) => void) | null = null;
  onDragInSensorMode: ((radians: number) => void) | null = null;
  onSelect: (target: Target | null) => void = () => {};
  onFrame: () => void = () => {};
  idleDrift = false;
  selected: Target | null = null;
  bodies: SkyBody[] = [];

  private renderer: WebGLRenderer;
  private labels: CanvasRenderingContext2D;
  private scene = new Scene();
  private camera = new PerspectiveCamera(62, 1, 0.1, 20);
  private sky = new Group();
  private lines: LineSegments;
  private figures: FigureLayer | null = null;
  private dome: Mesh;
  private starMaterial: ShaderMaterial;
  private starRows: StarRow[];
  private starVectors: Vector3[]; // mismo orden que starRows
  private named: { star: StarRow; vector: Vector3 }[];
  private constellations: { name: string; vector: Vector3 }[];
  private place: Place = { lat: 4.7, lon: -74.1 };
  private yaw = 0;
  private pitch = 32 * rad;
  private fov = 62;
  private baseFov = 62;
  private video: HTMLVideoElement | null = null;
  private lastSky = -Infinity;
  private lastFrame = 0;
  private goal = new Quaternion();
  private pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private tmp = new Vector3();
  private width = 1;
  private height = 1;

  constructor(private stage: HTMLElement, glCanvas: HTMLCanvasElement, private labelCanvas: HTMLCanvasElement, data: SkyData) {
    this.renderer = new WebGLRenderer({ canvas: glCanvas, alpha: true, antialias: true });
    this.labels = labelCanvas.getContext('2d')!;
    this.camera.rotation.order = 'YXZ';

    this.starRows = data.stars;
    this.starVectors = data.stars.map((s) => equatorialVector(s[0], s[1]));
    this.named = data.stars.flatMap((star, i) => (star[7] ? [{ star, vector: this.starVectors[i] }] : []));
    this.constellations = Object.values(data.cons).map((c) => ({ name: c.name, vector: equatorialVector(...c.at) }));

    const stars = new BufferGeometry();
    stars.setAttribute('position', new Float32BufferAttribute(this.starVectors.flatMap((v) => [v.x * 5, v.y * 5, v.z * 5]), 3));
    stars.setAttribute('tint', new Float32BufferAttribute(data.stars.flatMap((s) => starColor(s[3])), 3));
    stars.setAttribute('mag', new Float32BufferAttribute(data.stars.map((s) => s[2]), 1));
    this.starMaterial = new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
      uniforms: { scale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 tint; attribute float mag; uniform float scale;
        varying vec3 vTint; varying float vAlpha;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vTint = tint;
          vAlpha = clamp(1.25 - mag * 0.15, 0.25, 1.0) * smoothstep(-0.01, 0.12, world.y);
          gl_PointSize = max(2.4, 17.0 - mag * 2.9) * scale;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vTint; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float core = smoothstep(0.55, 0.2, d);
          float halo = pow(max(0.0, 1.0 - d), 2.0) * 0.6;
          float a = (core + halo) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(vTint, vec3(1.0), core * 0.45), min(a, 1.0));
        }`,
    });
    const points = new Points(stars, this.starMaterial);

    const segments: number[] = [];
    for (const line of data.lines) {
      for (let i = 1; i < line.length; i++) {
        for (const p of [line[i - 1], line[i]]) {
          const v = equatorialVector(p[0], p[1]).multiplyScalar(5);
          segments.push(v.x, v.y, v.z);
        }
      }
    }
    const lineGeometry = new BufferGeometry();
    lineGeometry.setAttribute('position', new Float32BufferAttribute(segments, 3));
    this.lines = new LineSegments(lineGeometry, new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      vertexShader: horizonVertex,
      fragmentShader: /* glsl */ `
        varying float vHeight;
        void main() { gl_FragColor = vec4(0.55, 0.68, 0.82, 0.38 * smoothstep(0.0, 0.3, vHeight)); }`,
    }));

    this.dome = new Mesh(new SphereGeometry(10, 48, 32), new ShaderMaterial({
      side: BackSide, depthTest: false, depthWrite: false,
      uniforms: {
        zenith: { value: new Color('#050a14') }, low: { value: new Color('#15283a') }, ground: { value: new Color('#0b0d0c') },
      },
      vertexShader: horizonVertex.replace('world.y', 'normalize(world.xyz).y'),
      fragmentShader: /* glsl */ `
        uniform vec3 zenith; uniform vec3 low; uniform vec3 ground; varying float vHeight;
        void main() {
          vec3 sky = mix(low, zenith, pow(clamp(vHeight, 0.0, 1.0), 0.45));
          gl_FragColor = vec4(mix(ground, sky, smoothstep(-0.004, 0.004, vHeight)), 1.0);
          #include <colorspace_fragment>
        }`,
    }));

    this.dome.renderOrder = 0; this.lines.renderOrder = 2; points.renderOrder = 3; // las siluetas van en 1
    for (const o of [this.dome, this.lines, points]) o.frustumCulled = false;
    this.sky.matrixAutoUpdate = false;
    this.sky.add(this.lines, points);
    this.scene.add(this.dome, this.sky);

    new ResizeObserver(() => this.resize()).observe(stage);
    this.resize();
    this.bindPointers();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  get hasFigures() { return this.figures !== null; }

  setFigures(rows: FigureRow[]) {
    this.figures = new FigureLayer(rows);
    this.sky.add(this.figures.group);
  }

  setPlace(place: Place) { this.place = place; this.lastSky = -Infinity; }

  setVideo(video: HTMLVideoElement | null) {
    this.video = video;
    this.dome.visible = !video;
    this.updateBaseFov();
    this.fov = this.baseFov;
  }

  /** Continúa desde donde apuntaba el celular al pasar al modo manual. */
  setOrientation(source: ((out: Quaternion) => void) | null) {
    const { az, alt } = this.direction();
    this.yaw = -az * rad;
    this.pitch = alt * rad;
    this.orientation = source;
  }

  direction() { return azAlt(this.camera.getWorldDirection(this.tmp)); }

  /** Posición actual de un objeto en el cielo local. */
  locate(target: Target) { return azAlt(this.tmp.copy(target.vector).applyMatrix4(this.sky.matrix)); }

  sunAltitude() {
    const sun = this.bodies.find((b) => b.name === 'Sol');
    return sun ? azAlt(this.tmp.copy(sun.vector).applyMatrix4(this.sky.matrix)).alt : -90;
  }

  private resize() {
    this.width = this.stage.clientWidth || 1;
    this.height = this.stage.clientHeight || 1;
    const ratio = Math.min(devicePixelRatio, 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.labelCanvas.width = this.width * ratio;
    this.labelCanvas.height = this.height * ratio;
    this.labels.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.starMaterial.uniforms.scale.value = ratio;
    this.camera.aspect = this.width / this.height;
    const wasBase = this.fov === this.baseFov;
    this.updateBaseFov();
    if (wasBase) this.fov = this.baseFov;
  }

  private updateBaseFov() {
    const v = this.video;
    if (!v?.videoWidth) { this.baseFov = 62; return; }
    // El navegador no informa el ángulo del lente: 65° en el lado largo es lo típico.
    const long = Math.max(v.videoWidth, v.videoHeight);
    const cover = Math.max(this.width / v.videoWidth, this.height / v.videoHeight);
    this.baseFov = 2 * Math.atan(Math.tan(32.5 * rad) * (this.height / cover / long)) / rad;
  }

  private bindPointers() {
    const el = this.labelCanvas;
    const spread = () => {
      const [a, b] = [...this.pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const zoom = (factor: number) => {
      // Con cámara no se puede alejar más de lo que ve el lente.
      this.fov = MathUtils.clamp(this.fov * factor, 12, this.video ? this.baseFov : 95);
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved = this.pointers.size > 1 ? 99 : 0;
    });
    el.addEventListener('pointermove', (e) => {
      const last = this.pointers.get(e.pointerId);
      if (!last) return;
      const before = this.pointers.size === 2 ? spread() : 0;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      last.x = e.clientX; last.y = e.clientY;
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.pointers.size === 2) { zoom(before / Math.max(1, spread())); return; }
      if (this.moved < 8) return;
      const perPixel = (this.fov * rad) / this.height;
      if (this.orientation) { this.onDragInSensorMode?.(dx * perPixel); return; }
      this.yaw += (dx * perPixel) / Math.max(0.25, Math.cos(this.pitch));
      this.pitch = MathUtils.clamp(this.pitch + dy * perPixel, -80 * rad, 89.9 * rad);
    });
    el.addEventListener('pointerup', (e) => {
      const tap = this.pointers.size === 1 && this.moved < 8;
      this.pointers.delete(e.pointerId);
      if (tap) this.pick(e.clientX, e.clientY);
    });
    el.addEventListener('pointercancel', (e) => this.pointers.delete(e.pointerId));
    el.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    el.addEventListener('keydown', (e) => {
      const step = this.fov * rad * 0.08;
      if (e.key === 'ArrowLeft') this.yaw += step;
      else if (e.key === 'ArrowRight') this.yaw -= step;
      else if (e.key === 'ArrowUp') this.pitch = Math.min(89.9 * rad, this.pitch + step);
      else if (e.key === 'ArrowDown') this.pitch = Math.max(-80 * rad, this.pitch - step);
      else if (e.key === '+') zoom(0.85);
      else if (e.key === '-') zoom(1.18);
      else if (e.key === 'Enter') this.pick(this.width / 2, this.height / 2);
      else return;
      e.preventDefault();
    });
  }

  /** Posición en pantalla, o null si está detrás o bajo el horizonte. */
  private project(vector: Vector3, inSky = true): { x: number; y: number } | null {
    const v = this.tmp.copy(vector);
    if (inSky) v.applyMatrix4(this.sky.matrix);
    if (inSky && v.y < 0) return null;
    v.applyMatrix4(this.camera.matrixWorldInverse);
    if (v.z >= -0.01) return null;
    v.applyMatrix4(this.camera.projectionMatrix);
    if (Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return null;
    return { x: (v.x + 1) * this.width / 2, y: (1 - v.y) * this.height / 2 };
  }

  private pick(x: number, y: number) {
    let best: Target | null = null;
    let bestScore = Infinity;
    const consider = (target: Target, mag: number, reach: number) => {
      const p = this.project(target.vector);
      if (!p) return;
      const d = Math.hypot(p.x - x, p.y - y);
      // A distancia parecida gana la más brillante, que es la que se quiso tocar.
      const score = d + Math.max(-2, mag) * 5;
      if (d < reach && score < bestScore) { best = target; bestScore = score; }
    };
    this.bodies.forEach((body) => consider({ type: 'body', body, vector: body.vector }, Math.min(1, body.mag), 32));
    this.starRows.forEach((star, i) => consider({ type: 'star', star, vector: this.starVectors[i] }, star[2], 28));
    this.selected = best;
    this.onSelect(best);
  }

  private frame(now: number) {
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (now - this.lastSky > 1000) {
      const date = new Date();
      skyMatrix(date, this.place, this.sky.matrix);
      this.sky.matrixWorldNeedsUpdate = true;
      this.bodies = bodiesAt(date, this.place);
      this.lastSky = now;
    }
    if (this.orientation) {
      this.orientation(this.goal);
      this.camera.quaternion.slerp(this.goal, 1 - Math.exp(-dt / 0.06));
    } else {
      if (this.idleDrift) this.yaw -= dt * 0.012;
      this.camera.rotation.set(this.pitch, this.yaw, 0);
    }
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.lines.visible = this.showLines;
    if (this.figures) {
      this.figures.group.visible = this.showFigures;
      if (this.showFigures) {
        const halfView = Math.atan(Math.tan(this.fov * rad / 2) * Math.hypot(1, this.camera.aspect));
        this.figures.update(this.camera.getWorldDirection(this.tmp), halfView);
      }
    }
    if (this.video) {
      const zoom = Math.tan(this.baseFov * rad / 2) / Math.tan(this.fov * rad / 2);
      this.video.style.transform = `scale(${zoom})`;
    }
    this.renderer.render(this.scene, this.camera);
    this.drawLabels();
    this.onFrame();
  }

  private drawLabels() {
    const c = this.labels;
    c.clearRect(0, 0, this.width, this.height);
    this.drawHorizon();
    const taken: [number, number, number, number][] = [];
    const text = (label: string, x: number, y: number, size: number, color: string, weight = 500, force = false) => {
      c.font = `${weight} ${size}px ${FONT}`;
      const w = c.measureText(label).width;
      const box: [number, number, number, number] = [x - 3, y - size, x + w + 3, y + 4];
      if (!force && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return;
      taken.push(box);
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(5,10,20,.7)';
      c.strokeText(label, x, y);
      c.fillStyle = color;
      c.fillText(label, x, y);
    };

    const positions = this.bodies.map((body) => ({ body, p: this.project(body.vector) }));
    for (const { body, p } of positions) {
      if (!p) continue;
      const glow = c.createRadialGradient(p.x, p.y, body.radius * 0.6, p.x, p.y, body.radius * 2.4);
      glow.addColorStop(0, body.color + '66');
      glow.addColorStop(1, body.color + '00');
      c.fillStyle = glow;
      c.beginPath(); c.arc(p.x, p.y, body.radius * 2.4, 0, 7); c.fill();
      c.fillStyle = body.color;
      c.beginPath(); c.arc(p.x, p.y, body.radius, 0, 7); c.fill();
    }

    const chosen = this.selected && this.project(this.selected.vector);
    if (this.selected && chosen) {
      const r = this.selected.type === 'body' ? this.selected.body.radius + 9 : 15;
      c.strokeStyle = '#ff8b5e';
      c.lineWidth = 2;
      c.beginPath(); c.arc(chosen.x, chosen.y, r, 0, 7); c.stroke();
      const label = this.selected.type === 'body' ? this.selected.body.name : this.selected.star[7] || this.selected.star[6];
      text(label, chosen.x + r + 6, chosen.y + 5, 15, '#ffb394', 650, true);
    }
    for (const { body, p } of positions) {
      if (p && !(this.selected?.type === 'body' && this.selected.body.name === body.name)) {
        text(body.name, p.x + body.radius + 7, p.y + 5, 14, body.color, 600);
      }
    }
    for (const [name, az] of CARDINALS) {
      const p = this.project(new Vector3(Math.sin(az * rad), -0.035, -Math.cos(az * rad)), false);
      if (p) text(name, p.x - 6, p.y + 10, name.length === 1 ? 17 : 13, '#ff8b5e', 700);
    }
    const limit = this.fov > 45 ? 2.4 : this.fov > 25 ? 3.6 : 6.5;
    for (const { star, vector } of this.named) {
      if (star[2] > limit) break; // el catálogo está ordenado por brillo
      if (this.selected?.type === 'star' && this.selected.star === star) continue;
      const p = this.project(vector);
      if (p) text(star[7], p.x + 9, p.y + 4, 13, '#e9eef5');
    }
    if (this.showLines || this.showFigures) {
      for (const { name, vector } of this.constellations) {
        const p = this.project(vector);
        if (p) text(name, p.x, p.y, 12, '#8fabc6', 450);
      }
    }
  }

  private drawHorizon() {
    const c = this.labels;
    c.strokeStyle = 'rgba(255,139,94,.45)';
    c.lineWidth = 1;
    c.beginPath();
    let open = false;
    for (let az = 0; az <= 360; az += 3) {
      const p = this.project(new Vector3(Math.sin(az * rad), 0, -Math.cos(az * rad)), false);
      if (!p) { open = false; continue; }
      if (open) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y);
      open = true;
    }
    c.stroke();
  }
}
