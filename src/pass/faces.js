// The page's faces for text drawn on a canvas (the card's engraving, its flat stand-in): read from the type tokens, so
// the card follows the page's type (css/type.css from stage 1; tokens.css alone at stage 0).
export function faces() {
  const css = getComputedStyle(document.documentElement);
  const v = (k) => css.getPropertyValue(k).trim();
  return { name: v('--f-name') || v('--f-display') || "'Arial Black', sans-serif", disp: v('--f-disp') || v('--f-name') || "'Arial Narrow', sans-serif", text: v('--f-text') || 'sans-serif', nameWeight: +v('--w-name') || 800 };
}
