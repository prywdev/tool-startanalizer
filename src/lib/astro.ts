import * as Astronomy from 'astronomy-engine';
import { Matrix4, Vector3 } from 'three';

// Mundo de Three.js: +x este, +y cenit, −z norte.
// Los objetos se guardan en ecuatoriales J2000 y una sola matriz los lleva al horizonte local.

export interface Place { lat: number; lon: number }

const rad = Math.PI / 180;

export function equatorialVector(raDeg: number, decDeg: number, out = new Vector3()): Vector3 {
  const c = Math.cos(decDeg * rad);
  return out.set(c * Math.cos(raDeg * rad), c * Math.sin(raDeg * rad), Math.sin(decDeg * rad));
}

export function skyMatrix(date: Date, place: Place, out = new Matrix4()): Matrix4 {
  const observer = new Astronomy.Observer(place.lat, place.lon, 0);
  // Salida de la librería: x norte, y oeste, z cenit.
  const { rot } = Astronomy.Rotation_EQJ_HOR(Astronomy.MakeTime(date), observer);
  const [a, b, c] = rot;
  return out.set(
    -a[1], -b[1], -c[1], 0,
    a[2], b[2], c[2], 0,
    -a[0], -b[0], -c[0], 0,
    0, 0, 0, 1,
  );
}

export function azAlt(v: Vector3): { az: number; alt: number } {
  return {
    az: (Math.atan2(v.x, -v.z) / rad + 360) % 360,
    alt: Math.asin(Math.min(1, Math.max(-1, v.y / v.length()))) / rad,
  };
}

const POINTS = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
export const compassName = (az: number) => POINTS[Math.round(az / 45) % 8];

export interface SkyBody {
  name: string;
  kind: string;
  color: string;
  radius: number;
  vector: Vector3;
  mag: number;
  distance: string;
  illuminated: number | null;
}

const BODIES: [Astronomy.Body, string, string, string, number][] = [
  [Astronomy.Body.Sun, 'Sol', 'Estrella', '#ffd76a', 13],
  [Astronomy.Body.Moon, 'Luna', 'Satélite de la Tierra', '#eeeae0', 12],
  [Astronomy.Body.Mercury, 'Mercurio', 'Planeta', '#c9b8a4', 4],
  [Astronomy.Body.Venus, 'Venus', 'Planeta', '#fff3cf', 6.5],
  [Astronomy.Body.Mars, 'Marte', 'Planeta', '#ff8a5c', 5],
  [Astronomy.Body.Jupiter, 'Júpiter', 'Planeta', '#f3d9b1', 6.5],
  [Astronomy.Body.Saturn, 'Saturno', 'Planeta', '#e8cf8e', 5],
  [Astronomy.Body.Uranus, 'Urano', 'Planeta', '#a8e3e6', 3],
  [Astronomy.Body.Neptune, 'Neptuno', 'Planeta', '#7fa3ff', 3],
];

export function bodiesAt(date: Date, place: Place): SkyBody[] {
  const observer = new Astronomy.Observer(place.lat, place.lon, 0);
  return BODIES.map(([body, name, kind, color, radius]) => {
    const eq = Astronomy.Equator(body, date, observer, false, true);
    const light = Astronomy.Illumination(body, date);
    const km = eq.dist * Astronomy.KM_PER_AU;
    return {
      name, kind, color, radius,
      vector: new Vector3(eq.vec.x, eq.vec.y, eq.vec.z).normalize(),
      mag: light.mag,
      distance: body === Astronomy.Body.Moon
        ? `${Math.round(km).toLocaleString('es')} km`
        : `${Math.round(km / 1e6).toLocaleString('es')} millones de km`,
      illuminated: body === Astronomy.Body.Sun ? null : light.phase_fraction,
    };
  });
}
