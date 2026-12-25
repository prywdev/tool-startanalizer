export type StarRow = [
  ra: number, dec: number, mag: number, ci: number | null,
  lightYears: number | null, con: string, designation: string, name: string,
];
export interface Constellation { name: string; gen: string; at: [number, number] }
export interface SkyData {
  stars: StarRow[];
  cons: Record<string, Constellation>;
  lines: [number, number][][];
}

export async function loadSky(): Promise<SkyData> {
  const res = await fetch('/data/sky.json');
  if (!res.ok) throw new Error(`No se pudo cargar el catálogo (${res.status})`);
  return res.json();
}

/** Color aproximado en pantalla según el índice B−V. */
export function starColor(ci: number | null): [number, number, number] {
  const stops: [number, number, number, number][] = [
    [-0.3, 0.66, 0.77, 1], [0, 0.82, 0.88, 1], [0.4, 1, 0.98, 0.95],
    [0.8, 1, 0.9, 0.72], [1.2, 1, 0.78, 0.52], [1.8, 1, 0.62, 0.38],
  ];
  const v = Math.min(1.8, Math.max(-0.3, ci ?? 0.4));
  const i = Math.max(1, stops.findIndex((s) => s[0] >= v));
  const a = stops[i - 1], b = stops[i];
  const t = (v - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}

export function colorName(ci: number | null): string | null {
  if (ci === null) return null;
  if (ci < 0) return 'Blanco azulado';
  if (ci < 0.3) return 'Blanco';
  if (ci < 0.58) return 'Blanco amarillento';
  if (ci < 0.81) return 'Amarillo';
  if (ci < 1.4) return 'Naranja';
  return 'Rojizo';
}
