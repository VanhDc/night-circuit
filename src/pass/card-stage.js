// The pass card's own canvas: one three.js renderer and the drive's Post (bloom, AgX, the page's look) covering the
// whole pass section (its ground is the section's ground, so no box shows), drawing the card (src/pass/card.js) into
// the view box.
//   const s = await createCardStage(sectionEl, viewEl, { low }); s.draw(state); s.card.exportPNG(...); s.dispose()
import * as THREE from 'three';
import { Post } from '../../drive/gfx/post.js';
import { createCard, CARD_POST } from './card.js';
import { LOOK } from '../look.js';

export async function createCardStage(secEl, viewEl, { low = false } = {}) {
  const canvas = document.createElement('canvas'); canvas.className = 'pass__gl'; canvas.setAttribute('aria-hidden', 'true');
  canvas.style.opacity = '0';   // (until src/pass/pass.js has it drawn and hands over to it: an undrawn canvas is black)
  secEl.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
  if (!(renderer.getContext() instanceof WebGL2RenderingContext)) throw new Error('card: WebGL2 required');
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.autoClear = false;
  const post = new Post(renderer, { samples: low ? 0 : 4, bloomLevels: 6 });
  post.look = LOOK;
  const empty = new THREE.Scene(), emptyCam = new THREE.PerspectiveCamera();
  const card = await createCard(renderer, { low });
  let W = 1, H = 1, dpr = 1;
  function resize() {
    const r = secEl.getBoundingClientRect();
    dpr = low ? 1 : Math.min(devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr); renderer.setSize(Math.max(1, r.width), Math.max(1, r.height), false);
    W = Math.round(r.width * dpr); H = Math.round(r.height * dpr); post.setSize(W, H);
  }
  resize(); const ro = new ResizeObserver(resize); ro.observe(secEl);
  return {
    card,
    draw(state, { exposure = 1 } = {}) {
      card.update(state);
      renderer.setRenderTarget(post.hdr);
      renderer.setClearColor(0x010101, 1); renderer.clear(true, true, false); renderer.setClearColor(0x000000, 1);
      renderer.render(empty, emptyCam);
      // the view box inside the section, GL convention (origin bottom-left)
      const sr = secEl.getBoundingClientRect(), vr = viewEl.getBoundingClientRect();
      card.render({ x: Math.round((vr.left - sr.left) * dpr), y: Math.round((sr.bottom - vr.bottom) * dpr), w: Math.round(vr.width * dpr), h: Math.round(vr.height * dpr) });
      post.finish({ ...CARD_POST, exposure: CARD_POST.exposure * exposure, near: 0.1, far: 100, time: state.t ?? 0, target: null });
    },
    dispose() { ro.disconnect(); card.dispose?.(); post.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); },
  };
}
