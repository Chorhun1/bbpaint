// The jelly hop of the update window: the bbpaint logo hops in place with squash and stretch, like
// a pudding. Same motion as the app's download screen (src/ui/jelly.ts), so the app and this
// window read as one continuous screen. Kept free of Windows calls: main.rs draws the rectangles.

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
}

/// Shape at `ms` since the start (see poseAt in jelly.ts).
pub fn pose_at(ms: u64) -> Pose {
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
    Pose { sx: sx0 + (sx1 - sx0) * e, sy: sy0 + (sy1 - sy0) * e, lift }
}

/// Where the logo and its shadow go for a logo `size` pixels square standing on `floor_y`,
/// centred on `cx`: (logo left, top, width, height), (shadow left, top, right, bottom), shadow darkness.
/// left, top, right/width, bottom/height
pub type Rect4 = (i32, i32, i32, i32);

pub fn place(cx: f64, floor_y: f64, size: f64, p: Pose) -> (Rect4, Rect4, f64) {
    let jump = size * 0.55;
    let sw = size * 0.9 * (1.0 - 0.4 * p.lift) * p.sx;
    let sh = size * 0.07 * (1.0 - 0.4 * p.lift);
    let shadow = ((cx - sw / 2.0).round() as i32, (floor_y - sh).round() as i32, (cx + sw / 2.0).round() as i32, (floor_y + sh).round() as i32);
    let w = size * p.sx;
    let h = size * p.sy;
    let bottom = floor_y - size * 0.03 - p.lift * jump;
    let logo = ((cx - w / 2.0).round() as i32, (bottom - h).round() as i32, w.round() as i32, h.round() as i32);
    (logo, shadow, 0.24 - 0.13 * p.lift)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hop_goes_up_and_lands() {
        assert_eq!(pose_at(0).lift, 0.0);
        assert!(pose_at(370).lift > 0.99);
        assert_eq!(pose_at(700).lift, 0.0);
        // squashed when it lands, stretched when it leaves
        assert!(pose_at(680).sx > 1.2 && pose_at(680).sy < 0.8);
        assert!(pose_at(100).sy > 1.1);
    }

    #[test]
    fn stands_on_the_floor_and_keeps_its_centre() {
        let (logo, _, _) = place(100.0, 200.0, 80.0, pose_at(680));
        assert!((logo.0 + logo.2 / 2 - 100).abs() <= 1);
        assert!((logo.1 + logo.3 - 198).abs() <= 1);
        assert!(logo.2 > 80 && logo.3 < 80);
    }
}
