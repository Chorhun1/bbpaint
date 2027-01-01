// The hopping pudding slime of the update window. Same sprite, colours and motion as the app's
// download screen (src/ui/pudding.ts), so the app and this window read as one continuous screen.
// Kept free of Windows calls: `frame` returns plain rectangles that main.rs fills with GDI.

pub const SPRITE: [&str; 15] = [
    ".....OOOOOO.....",
    "...OOccCCCCOO...",
    "..OcCCCCCCCCCO..",
    ".OcCCCCCCCCCCCO.",
    ".OCCCCCCCCCCCCO.",
    "OBCCBCCCBBCCBCBO",
    "OHBBBBCBBBBCBBBO",
    "OHBBBBBBBBBBBBbO",
    "OBBBEEBBBBEEBBbO",
    "OBBBEEBBBBEEBBbO",
    "OBBPPBBOOBBPPBbO",
    "OBBBBBBBBBBBBbbO",
    ".ObbBBBBBBBBbbO.",
    "..OObbbbbbbbOO..",
    "....OOOOOOOO....",
];
pub const W: usize = 16;
pub const H: usize = SPRITE.len();

/// 0xRRGGBB for a sprite letter.
pub fn color(ch: u8) -> u32 {
    match ch {
        b'O' => 0x4a2616,
        b'C' => 0x964e20,
        b'c' => 0xc4763a,
        b'B' => 0xffd666,
        b'b' => 0xe6aa40,
        b'H' => 0xfff6c8,
        b'E' => 0x3a1e10,
        _ => 0xff968c, // 'P'
    }
}

pub const HOP_MS: u64 = 1000;
const KEYS: [(f64, f64, f64); 10] = [
    (0.0, 1.16, 0.84),
    (0.1, 0.88, 1.14),
    (0.34, 1.0, 1.0),
    (0.42, 1.0, 1.0),
    (0.62, 0.9, 1.12),
    (0.68, 1.26, 0.76),
    (0.78, 0.94, 1.07),
    (0.86, 1.06, 0.95),
    (0.93, 1.0, 1.0),
    (1.0, 1.16, 0.84),
];
const LIFT_FROM: f64 = 0.08;
const LIFT_TO: f64 = 0.66;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub sx: f64,
    pub sy: f64,
    pub lift: f64,
    pub blink: bool,
}

/// Shape at `ms` since the start (see poseAt in pudding.ts).
pub fn pose_at(ms: u64) -> Pose {
    let hop = ms / HOP_MS;
    let t = (ms % HOP_MS) as f64 / HOP_MS as f64;
    let mut i = 0;
    while i < KEYS.len() - 2 && t > KEYS[i + 1].0 {
        i += 1;
    }
    let (t0, sx0, sy0) = KEYS[i];
    let (t1, sx1, sy1) = KEYS[i + 1];
    let u = if t1 > t0 { ((t - t0) / (t1 - t0)).clamp(0.0, 1.0) } else { 0.0 };
    let e = 0.5 - 0.5 * (std::f64::consts::PI * u).cos();
    let lift = if t > LIFT_FROM && t < LIFT_TO {
        let k = (t - LIFT_FROM) / (LIFT_TO - LIFT_FROM);
        4.0 * k * (1.0 - k)
    } else {
        0.0
    };
    Pose { sx: sx0 + (sx1 - sx0) * e, sy: sy0 + (sy1 - sy0) * e, lift, blink: hop % 4 == 3 && t > 0.36 && t < 0.46 }
}

pub struct Frame {
    /// shadow ellipse: left, top, right, bottom, darkness 0..1
    pub shadow: (i32, i32, i32, i32, f64),
    /// filled pixels: left, top, right, bottom, 0xRRGGBB
    pub pixels: Vec<(i32, i32, i32, i32, u32)>,
}

/// Rectangles for the pudding standing on `floor_y`, centred on `cx`, one sprite pixel = `px`.
pub fn frame(cx: f64, floor_y: f64, px: f64, p: Pose) -> Frame {
    let jump = H as f64 * px * 0.55;
    let sw = W as f64 * px * (0.95 - 0.4 * p.lift) * p.sx;
    let sh = (px * 1.1 * (1.0 - 0.4 * p.lift)).max(1.0);
    let shadow = ((cx - sw / 2.0).round() as i32, (floor_y - sh).round() as i32, (cx + sw / 2.0).round() as i32, (floor_y + sh).round() as i32, 0.22 - 0.12 * p.lift);

    let w = W as f64 * px * p.sx;
    let h = H as f64 * px * p.sy;
    let left = cx - w / 2.0;
    let top = floor_y - px * 0.6 - h - p.lift * jump;
    let (pw, ph) = (w / W as f64, h / H as f64);
    let mut pixels = Vec::with_capacity(W * H);
    for (y, row) in SPRITE.iter().enumerate() {
        let y0 = (top + y as f64 * ph).round() as i32;
        let y1 = (top + (y + 1) as f64 * ph).round() as i32;
        for (x, &ch) in row.as_bytes().iter().enumerate() {
            if ch == b'.' {
                continue;
            }
            let ch = if p.blink && ch == b'E' && y == 8 { b'B' } else { ch };
            let x0 = (left + x as f64 * pw).round() as i32;
            let x1 = (left + (x + 1) as f64 * pw).round() as i32;
            pixels.push((x0, y0, x1, y1, color(ch)));
        }
    }
    Frame { shadow, pixels }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rows_are_even() {
        assert!(SPRITE.iter().all(|r| r.len() == W));
    }

    #[test]
    fn hop_goes_up_and_lands() {
        assert_eq!(pose_at(0).lift, 0.0);
        assert!(pose_at(370).lift > 0.99);
        assert_eq!(pose_at(700).lift, 0.0);
        // squashed when it lands, stretched when it leaves
        assert!(pose_at(680).sx > 1.2 && pose_at(680).sy < 0.8);
        assert!(pose_at(100).sy > 1.1);
        assert!(pose_at(3400).blink && !pose_at(400).blink);
    }

    #[test]
    fn squashed_pixels_leave_no_gaps() {
        let f = frame(100.0, 200.0, 7.0, pose_at(680));
        // row 5 is full: its 16 pixels follow each other with no gap or overlap
        let before: usize = SPRITE[..5].iter().map(|r| r.bytes().filter(|&c| c != b'.').count()).sum();
        let row = &f.pixels[before..before + W];
        for pair in row.windows(2) {
            assert_eq!(pair[1].0, pair[0].2);
            assert_eq!(pair[1].1, pair[0].1);
        }
        assert!(f.pixels.iter().all(|p| p.3 <= 200 && p.2 >= p.0 && p.3 > p.1));
    }
}
