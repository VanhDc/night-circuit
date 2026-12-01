// The live scenes on screens narrower than they were framed for (the responsive pass, 2026-11-30). Each scene was framed
// at 16:9 with a fixed vertical field of view, so a portrait screen kept its height and lost most of its width (the paint
// shop's racer cut at both ends, the editions' outer two off the screen). Here the horizontal view is kept, a share of
// it on the narrowest screens; landscape (aspect 1.3 and wider) is unchanged.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
// how portrait a screen is: 0 at aspect 1.3 and wider, 1 at 0.8 and narrower (as src/journey/framing.js)
export const portraitK = (aspect) => clamp((1.3 - aspect) / 0.5);
// the vertical field of view (degrees) that keeps `keep` of the view's width at `design` aspect, never narrower than vfov
export function fitFov(vfov, aspect, design = 16 / 9, keep = 1) {
  const k = portraitK(aspect);
  if (k <= 0) return vfov;
  const t = Math.tan((vfov * Math.PI) / 360), want = (t * design * keep) / aspect;
  const f = (2 * Math.atan(Math.max(t, want)) * 180) / Math.PI;
  return vfov + (f - vfov) * k;
}
