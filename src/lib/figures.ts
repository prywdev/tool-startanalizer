import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, RedFormat, ShaderMaterial, TextureLoader, Vector3 } from 'three';

export interface FigureRow { con: string; file: string; matrix: number[] }

const GRID = 12; // divisiones para que la ilustración siga la curva del cielo
const RADIUS = 5;

/** Punto [u, v] de la ilustración (origen arriba a la izquierda) en dirección ecuatorial J2000. */
export function figurePoint(m: number[], u: number, v: number, out = new Vector3()): Vector3 {
  return out.set(m[0] * u + m[1] * v + m[2], m[3] * u + m[4] * v + m[5], m[6] * u + m[7] * v + m[8]).normalize();
}

interface Figure { mesh: Mesh<BufferGeometry, ShaderMaterial>; file: string; center: Vector3; reach: number; state: 'idle' | 'loading' | 'ready' }

/** Siluetas de las constelaciones. Cada imagen se descarga solo cuando entra en la vista. */
export class FigureLayer {
  readonly group = new Group();
  private figures: Figure[];
  private loader = new TextureLoader();
  private world = new Vector3();

  constructor(rows: FigureRow[]) {
    this.figures = rows.map(({ file, matrix }) => {
      const position: number[] = [], uv: number[] = [], index: number[] = [];
      const p = new Vector3();
      for (let y = 0; y <= GRID; y++) for (let x = 0; x <= GRID; x++) {
        figurePoint(matrix, x / GRID, y / GRID, p);
        position.push(p.x * RADIUS, p.y * RADIUS, p.z * RADIUS);
        uv.push(x / GRID, 1 - y / GRID);
        if (x < GRID && y < GRID) {
          const i = y * (GRID + 1) + x;
          index.push(i, i + 1, i + GRID + 1, i + 1, i + GRID + 2, i + GRID + 1);
        }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
      geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
      geometry.setIndex(index);
      const mesh = new Mesh(geometry, new ShaderMaterial({
        side: DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
        uniforms: { art: { value: null }, strength: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv; varying float vHeight;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vUv = uv; vHeight = world.y;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D art; uniform float strength; varying vec2 vUv; varying float vHeight;
          void main() {
            float ink = max(0.0, texture2D(art, vUv).r - 0.03) * strength * smoothstep(0.0, 0.3, vHeight);
            gl_FragColor = vec4(0.62, 0.78, 1.0, ink);
          }`,
      }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.visible = false;
      this.group.add(mesh);
      const center = figurePoint(matrix, 0.5, 0.5);
      const reach = Math.max(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => figurePoint(matrix, u, v, p).angleTo(center)));
      return { mesh, file, center, reach, state: 'idle' };
    });
  }

  /** `view` es la dirección de la mirada; `halfView`, el ángulo del centro a la esquina de la pantalla. */
  update(view: Vector3, halfView: number) {
    for (const f of this.figures) {
      this.world.copy(f.center).applyMatrix4(this.group.matrixWorld);
      const away = this.world.angleTo(view);
      const inView = away < halfView + f.reach && Math.asin(Math.min(1, Math.max(-1, this.world.y))) > -f.reach;
      if (inView && f.state === 'idle') this.load(f);
      f.mesh.visible = inView && f.state === 'ready';
      // Resalta la que se está mirando para que las vecinas no compitan con ella.
      const focus = 1 - Math.min(1, Math.max(0, (away - 0.12) / 0.45));
      f.mesh.material.uniforms.strength.value = 0.3 + 0.4 * focus;
    }
  }

  private load(f: Figure) {
    f.state = 'loading';
    this.loader.load(`/figures/${f.file}`, (texture) => {
      texture.format = RedFormat; // un solo canal: cuatro veces menos memoria en el celular
      texture.anisotropy = 4;
      f.mesh.material.uniforms.art.value = texture;
      f.state = 'ready';
    }, undefined, () => { setTimeout(() => { f.state = 'idle'; }, 5000); });
  }
}
