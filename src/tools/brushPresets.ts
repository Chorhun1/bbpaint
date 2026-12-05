// Built-in pattern brushes (always available, cannot be deleted; copy one to change it).
// '#' marks a pixel the brush paints.

export type BrushPreset = { id: string; key: string; rows: string[] };

export const BRUSH_PRESETS: BrushPreset[] = [
  { id: 'preset:diamond', key: 'diamond', rows: ['..#..', '.###.', '#####', '.###.', '..#..'] },
  { id: 'preset:plus', key: 'plus', rows: ['.#.', '###', '.#.'] },
  { id: 'preset:x', key: 'x', rows: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'] },
  { id: 'preset:ring', key: 'ring', rows: ['.###.', '#...#', '#...#', '#...#', '.###.'] },
  { id: 'preset:hollow', key: 'hollow', rows: ['####', '#..#', '#..#', '####'] },
  { id: 'preset:checker', key: 'checker', rows: ['#.#.', '.#.#', '#.#.', '.#.#'] },
  { id: 'preset:dither25', key: 'dither25', rows: ['#...', '....', '..#.', '....'] },
  { id: 'preset:dither75', key: 'dither75', rows: ['###.', '####', '#.##', '####'] },
  { id: 'preset:hline', key: 'hline', rows: ['#####'] },
  { id: 'preset:vline', key: 'vline', rows: ['#', '#', '#', '#', '#'] },
  { id: 'preset:slash', key: 'slash', rows: ['...#', '..#.', '.#..', '#...'] },
  { id: 'preset:backslash', key: 'backslash', rows: ['#...', '.#..', '..#.', '...#'] },
  { id: 'preset:spray', key: 'spray', rows: ['..#....', '#....#.', '...#...', '.#....#', '....#..', '#..#...', '.....#.'] },
  { id: 'preset:star', key: 'star', rows: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '##...##'] },
  { id: 'preset:heart', key: 'heart', rows: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'] },
  { id: 'preset:grass', key: 'grass', rows: ['#..#..#', '#.##.##', '##.###.', '.#####.'] },
  { id: 'preset:brick', key: 'brick', rows: ['########', '...#....', '...#....', '########', '.......#', '.......#'] },
  { id: 'preset:leaf', key: 'leaf', rows: ['..##', '.###', '###.', '##..', '#...'] }
];

/** RGBA (white where painted) as base64, the stored form of brushes. */
export function rowsToB64(rows: string[]): { w: number; h: number; b64: string } {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const data = new Uint8ClampedArray(w * h * 4);
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] === '#') data.set([255, 255, 255, 255], (y * w + x) * 4);
  });
  return { w, h, b64: bytesToB64(data) };
}

export function bytesToB64(data: Uint8ClampedArray): string {
  let s = '';
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

export const b64ToBytes = (b64: string): Uint8ClampedArray => Uint8ClampedArray.from(atob(b64), (c) => c.charCodeAt(0));
