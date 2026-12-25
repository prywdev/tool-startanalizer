/**
 * Matriz 3×3 (por filas) que lleva un punto [u, v, 1] de la ilustración, con (0,0) arriba
 * a la izquierda, a una dirección ecuatorial J2000. Sale de tres puntos con estrella conocida.
 */
export function imageToSky(anchors) {
  const rad = Math.PI / 180;
  const P = anchors.map(({ at }) => [at[0], at[1], 1]); // tres puntos, uno por fila
  const S = anchors.map(({ star: [ra, dec] }) => [
    Math.cos(dec * rad) * Math.cos(ra * rad), Math.cos(dec * rad) * Math.sin(ra * rad), Math.sin(dec * rad),
  ]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const det = dot(P[0], cross(P[1], P[2]));
  if (Math.abs(det) < 1e-4) throw new Error('Los tres puntos están alineados');
  const dual = [cross(P[1], P[2]), cross(P[2], P[0]), cross(P[0], P[1])];
  const out = [];
  for (let row = 0; row < 3; row++) {
    for (let c = 0; c < 3; c++) out.push(dual.reduce((sum, d, i) => sum + S[i][row] * d[c], 0) / det);
  }
  return out;
}
