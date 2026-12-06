// Isometric box (like IsoBox for Aseprite): a pixel-art box with 2:1 edges (two pixels across for
// one down). Left and right sizes count those 2-pixel steps, height counts pixels. The top and
// bottom tips are `corner` pixels wide (2 or 3).
//
//   top face: rows 0 .. a+b, from x = 2|a-y| to W-1-2|b-y|
//   left and right faces: the h pixels under the top face's lower edges
import type { Image } from '../io/png';
import type { RGB } from './colorShading';

export type IsoBoxOpts = {
  left: number; // a: 2-pixel steps along the left edge
  right: number; // b: along the right edge
  height: number; // h: pixels
  corner: 2 | 3;
  top: RGB;
  leftFace: RGB;
  rightFace: RGB;
  stroke: RGB | null; // outline, or none
  highlight: RGB | null; // inner front edges, or none
};

export const isoBoxSize = (o: Pick<IsoBoxOpts, 'left' | 'right' | 'height' | 'corner'>) => ({
  w: 2 * o.left + 2 * o.right + o.corner,
  h: o.left + o.right + o.height + 1
});

export function isoBox(o: IsoBoxOpts): Image {
  const a = Math.max(1, Math.round(o.left)), b = Math.max(1, Math.round(o.right)), hgt = Math.max(0, Math.round(o.height));
  const { w: W, h: H } = isoBoxSize({ left: a, right: b, height: hgt, corner: o.corner });
  // 0 = empty, 1 = top, 2 = left, 3 = right
  const face = new Uint8Array(W * H);
  const split = 2 * b + Math.floor(o.corner / 2); // first column of the right face
  for (let y = 0; y <= a + b; y++) {
    const x0 = 2 * Math.abs(a - y), x1 = W - 1 - 2 * Math.abs(b - y);
    for (let x = x0; x <= x1; x++) face[y * W + x] = 1;
  }
  for (let x = 0; x < W; x++) {
    // the top face's lowest row in this column
    let y = -1;
    for (let r = H - 1; r >= 0; r--) if (face[r * W + x] === 1) {
      y = r;
      break;
    }
    if (y < 0) continue;
    for (let k = 1; k <= hgt && y + k < H; k++) face[(y + k) * W + x] = x < split ? 2 : 3;
  }
  const data = new Uint8ClampedArray(W * H * 4);
  const put = (i: number, c: RGB) => {
    data.set(c, i * 4);
    data[i * 4 + 3] = 255;
  };
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : face[y * W + x]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const f = face[y * W + x];
      if (!f) continue;
      const i = y * W + x;
      put(i, f === 1 ? o.top : f === 2 ? o.leftFace : o.rightFace);
      // inner front edges: where the top meets a side, and where the two sides meet
      if (o.highlight && ((f === 1 && (at(x, y + 1) === 2 || at(x, y + 1) === 3)) || (f !== 1 && f !== at(x - 1, y) && at(x - 1, y) > 1))) put(i, o.highlight);
    }
  if (o.stroke) {
    // outline: the outermost pixels of the box
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (face[y * W + x] && (!at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1))) put(y * W + x, o.stroke);
  }
  return { width: W, height: H, data };
}
