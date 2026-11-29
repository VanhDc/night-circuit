// Stage 1: the name fills the width it spans (the hero title and the footer), without losing a letter. Measured once
// the display face has loaded and again on resize.
export function fit() {
  for (const el of document.querySelectorAll('.title, .foot__name')) {
    const text = el.classList.contains('title') ? el : el.firstElementChild ?? el;   // (r13b: the hero's name is two word spans)
    el.style.fontSize = '100px';
    const cs = getComputedStyle(el);
    const pad = (parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)) / 100;   // padding per px of font size
    const r = document.createRange(); r.selectNodeContents(text);
    const w = r.getBoundingClientRect().width / 100;                                // text width per px of font size
    if (w > 0) el.style.fontSize = `${Math.floor((el.clientWidth / (w + pad)) * 0.995 * 100) / 100}px`;
  }
}
