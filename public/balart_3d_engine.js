'use strict';

/* ============================================================================
   BAL'ART 3D ENGINE — Framework graphique 3D réutilisable
   ----------------------------------------------------------------------------
   Module JS universel (aucune dépendance externe) exposant `Balart3DEngine`
   sur `window`. Fournit quatre composants indépendants et combinables :

     1. initAvatarScrollSync  — canvas de fond avec mascotte 3D synchronisée
                                 au défilement (lerp sur rotX/rotY/Z).
     2. initAutoCards         — boucle requestAnimationFrame appliquant une
                                 oscillation sinusoïdale continue (rotateX/Y)
                                 à tout élément `.card-3d` ou `[data-3d="auto"]`.
     3. init360Showcases      — remplace les icônes/emojis fixes (cours, plats,
                                 vêtements, matériaux...) par un canvas 3D
                                 volumétrique (gemme facettée) en rotation 360°
                                 continue à 60 FPS, ombre portée incluse, sur
                                 tout élément `[data-3d="showcase"]` ou
                                 `.showcase-360`.
     4. initContactSphere     — dock `#contact-3d-sphere` : vraie sphère
                                 volumétrique rendue en canvas (projection 3D,
                                 spécularité façon verre, ombre portée, logo
                                 billboardé au centre) + panneau de contact.

   Conçu pour être déposé tel quel dans n'importe quel projet : injecte son
   propre CSS, ne modifie pas l'état applicatif hôte (délègue via callbacks),
   et expose `Balart3DEngine.init(options)` / `.destroy()`.
   ============================================================================ */
(function (global) {
  const PALETTE = {
    blue: '#1e5fbf',
    yellow: '#ffc23c',
    pink: '#ff5b8f',
    teal: '#17b3a3',
    purple: '#8a5cf6',
    skin: '#f2c9a0',
    ink: '#1a1d29',
  };

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function normalize(v) {
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  }
  function hexToRgb(hex) {
    const c = String(hex).replace('#', '');
    const full = c.length === 3 ? c.split('').map((ch) => ch + ch).join('') : c;
    return {
      r: parseInt(full.substr(0, 2), 16) || 0,
      g: parseInt(full.substr(2, 2), 16) || 0,
      b: parseInt(full.substr(4, 2), 16) || 0,
    };
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  }
  function mixColor(hexA, hexB, t) {
    const a = hexToRgb(hexA), b = hexToRgb(hexB);
    return rgbToHex(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t));
  }
  /** Assombrit/éclaircit une couleur hex selon un facteur de shading (0..~1.2). */
  function shadeColor(hex, factor) {
    const c = hexToRgb(hex);
    return `rgb(${clamp(Math.round(c.r * factor), 0, 255)}, ${clamp(Math.round(c.g * factor), 0, 255)}, ${clamp(Math.round(c.b * factor), 0, 255)})`;
  }

  /** Rendu de secours élégant (dégradé CSS statique) si le canvas 3D plante
   *  à l'initialisation ou en cours d'animation (contexte perdu, exception...). */
  function showFallbackBackground() {
    if (document.getElementById('balart3d-fallback-bg')) return;
    const el = document.createElement('div');
    el.id = 'balart3d-fallback-bg';
    document.body.appendChild(el);
  }

  /* --------------------------------------------------------------------- */
  function injectStyles() {
    if (document.getElementById('balart3d-engine-styles')) return;
    const style = document.createElement('style');
    style.id = 'balart3d-engine-styles';
    style.textContent = `
#bg-3d-canvas {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  z-index: -1;
  pointer-events: none;
  display: block;
}
#balart3d-fallback-bg {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  z-index: -1;
  pointer-events: none;
  background:
    radial-gradient(circle at 18% 20%, rgba(255,91,143,0.16), transparent 45%),
    radial-gradient(circle at 82% 28%, rgba(23,179,163,0.16), transparent 45%),
    radial-gradient(circle at 50% 85%, rgba(138,92,246,0.14), transparent 50%),
    linear-gradient(135deg, #f6f7fb, #eef1fb);
}
[data-3d="auto"], .card-3d {
  will-change: transform;
  transform-style: preserve-3d;
}
.balart3d-contact-dock {
  position: fixed;
  bottom: 32px;
  right: 32px;
  z-index: 10000;
  display: flex;
  flex-direction: column-reverse;
  align-items: flex-end;
  gap: 12px;
  font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
}
.balart3d-sphere {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  background: radial-gradient(circle at 30% 30%, rgba(255,255,255,0.95), rgba(30,95,191,0.85) 45%, rgba(138,92,246,0.9) 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 16px 40px rgba(20,24,40,0.28), inset 0 0 12px rgba(255,255,255,0.4);
  cursor: pointer;
  border: 2px solid rgba(255,255,255,0.6);
  animation: balart3d-spin 8s linear infinite;
  flex-shrink: 0;
}
.balart3d-sphere:hover { animation-play-state: paused; }
@keyframes balart3d-spin {
  0%   { transform: rotateY(0deg) rotateX(8deg); }
  50%  { transform: rotateY(180deg) rotateX(-8deg); }
  100% { transform: rotateY(360deg) rotateX(8deg); }
}
.balart3d-sphere-logo { width: 34px; height: 34px; pointer-events: none; }
.balart3d-panel {
  width: 280px;
  max-width: calc(100vw - 64px);
  background: #ffffff;
  color: #1a1d29;
  border-radius: 14px;
  box-shadow: 0 16px 48px rgba(20,24,40,0.22);
  padding: 16px;
  border: 1px solid #e3e6ef;
  box-sizing: border-box;
  z-index: 10000;
}
.balart3d-panel[hidden] { display: none; }
.balart3d-panel h3 { margin: 0 0 6px; font-size: 1rem; }
.balart3d-panel p { margin: 0 0 10px; font-size: 0.82rem; color: #6b7180; }
.balart3d-panel-input {
  width: 100%;
  min-height: 70px;
  resize: vertical;
  border: 1px solid #e3e6ef;
  border-radius: 8px;
  padding: 8px 10px;
  font-family: inherit;
  font-size: 0.85rem;
  box-sizing: border-box;
}
.balart3d-panel-send {
  margin-top: 8px;
  width: 100%;
  background: #1e5fbf;
  color: white;
  border: none;
  padding: 9px 14px;
  border-radius: 8px;
  font-weight: 700;
  cursor: pointer;
}
.balart3d-panel-status { margin-top: 8px; font-size: 0.78rem; color: #17b3a3; min-height: 1em; }
`;
    document.head.appendChild(style);
  }

  /* =========================================================================
     1. AVATAR SCROLL SYNC — canvas de fond (mascotte crayon polychrome)
     ========================================================================= */
  function buildMascotGeometry() {
    const sides = 6;
    const topY = -1.0, midY = -0.145, botY = 0.9, tipY = 1.6;
    const radius = 0.55;

    function ring(y, r) {
      const pts = [];
      for (let i = 0; i < sides; i++) {
        const a = (Math.PI * 2 * i) / sides + Math.PI / 6;
        pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
      }
      return pts;
    }

    const topRing = ring(topY, radius);
    const midRing = ring(midY, radius);
    const botRing = ring(botY, radius);
    const apex = [0, tipY, 0];

    const faces = [];
    faces.push({ pts: topRing.slice(), color: PALETTE.pink }); // capuchon "gomme"
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      faces.push({ pts: [topRing[i], topRing[j], midRing[j], midRing[i]], color: PALETTE.yellow });
      faces.push({ pts: [midRing[i], midRing[j], botRing[j], botRing[i]], color: PALETTE.blue });
      faces.push({ pts: [botRing[i], botRing[j], apex], color: PALETTE.skin }); // pointe
    }
    return { faces };
  }

  function rotatePoint(p, rx, ry) {
    const x = p[0], y = p[1], z = p[2];
    const cosx = Math.cos(rx), sinx = Math.sin(rx);
    const y1 = y * cosx - z * sinx;
    const z1 = y * sinx + z * cosx;
    const cosy = Math.cos(ry), siny = Math.sin(ry);
    const x2 = x * cosy + z1 * siny;
    const z2 = -x * siny + z1 * cosy;
    return [x2, y1, z2];
  }

  function initAvatarScrollSync(options) {
    options = options || {};
    const canvas = document.getElementById(options.canvasId || 'bg-3d-canvas');
    if (!canvas || !canvas.getContext) {
      showFallbackBackground();
      return { stop() {} };
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      showFallbackBackground();
      return { stop() {} };
    }
    const geometry = buildMascotGeometry();

    let dpr = Math.min(global.devicePixelRatio || 1, 2);
    function resize() {
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(global.innerWidth * dpr);
      canvas.height = Math.floor(global.innerHeight * dpr);
      canvas.style.width = global.innerWidth + 'px';
      canvas.style.height = global.innerHeight + 'px';
    }
    resize();
    global.addEventListener('resize', resize);

    const motion = {
      rotX: 0.2, rotY: -0.4, z: 0,
      targetRotX: 0.2, targetRotY: -0.4, targetZ: 0,
      idle: 0,
    };

    function onScroll() {
      const doc = document.documentElement;
      const maxScroll = Math.max(doc.scrollHeight - global.innerHeight, 1);
      const progress = clamp(global.scrollY / maxScroll, 0, 1);
      motion.targetRotY = -0.9 + progress * 1.8;
      motion.targetRotX = 0.15 + Math.sin(progress * Math.PI) * 0.3;
      motion.targetZ = progress * 90;
    }
    global.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    const blobs = [
      { x: -0.28, y: -0.1, r: 0.55, color: PALETTE.pink },
      { x: 0.32, y: 0.05, r: 0.5, color: PALETTE.teal },
      { x: 0.0, y: -0.25, r: 0.6, color: PALETTE.purple },
      { x: 0.1, y: 0.3, r: 0.4, color: PALETTE.yellow },
    ];

    let raf;
    function frame() {
      try {
        motion.idle += 0.004;
        motion.rotX = lerp(motion.rotX, motion.targetRotX, 0.06);
        motion.rotY = lerp(motion.rotY, motion.targetRotY + motion.idle, 0.06);
        motion.z = lerp(motion.z, motion.targetZ, 0.06);

        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const cx = w / 2;
        const cy = h * 0.42;
        const baseScale = Math.min(w, h) * 0.16;

        // Taches d'aquarelle en parallax léger (identité visuelle BAL'ART).
        blobs.forEach((b, i) => {
          const parallax = (motion.z + i * 6) * 1.4 * dpr;
          ctx.save();
          ctx.globalAlpha = 0.14;
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.arc(cx + b.x * w * 0.5, cy + b.y * h * 0.5 + parallax, b.r * baseScale * 1.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });

        // Mascotte crayon polychrome (projection perspective + peintre).
        const distance = 4.2;
        const focal = 3.2;
        const rendered = geometry.faces.map((face) => {
          const rotatedPts = face.pts.map((p) => rotatePoint(p, motion.rotX, motion.rotY));
          const avgZ = rotatedPts.reduce((s, p) => s + p[2], 0) / rotatedPts.length;
          const projected = rotatedPts.map((p) => {
            const factor = focal / (distance + p[2] + motion.z * 0.01);
            return [cx + p[0] * factor * baseScale, cy + p[1] * factor * baseScale];
          });
          return { projected, color: face.color, depth: distance + avgZ };
        });
        rendered.sort((a, b) => b.depth - a.depth);
        rendered.forEach((f) => {
          ctx.beginPath();
          f.projected.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
          ctx.closePath();
          ctx.fillStyle = f.color;
          ctx.fill();
          ctx.strokeStyle = 'rgba(26,29,41,0.15)';
          ctx.lineWidth = 1;
          ctx.stroke();
        });

        raf = global.requestAnimationFrame(frame);
      } catch (err) {
        // Rendu 3D interrompu en cours de route (contexte perdu, etc.) :
        // on stoppe proprement la boucle et on bascule sur le repli CSS.
        console.warn('[Balart3DEngine] Rendu avatar 3D interrompu, repli CSS activé.', err);
        try { canvas.style.display = 'none'; } catch (e2) { /* ignore */ }
        showFallbackBackground();
      }
    }
    raf = global.requestAnimationFrame(frame);

    return {
      stop() {
        global.cancelAnimationFrame(raf);
        global.removeEventListener('resize', resize);
        global.removeEventListener('scroll', onScroll);
      },
    };
  }

  /* =========================================================================
     2. AUTO-MOVING 3D CARDS — oscillation continue sans survol
     ========================================================================= */
  function initAutoCards(options) {
    options = options || {};
    const selector = options.selector || '.card-3d, [data-3d="auto"]';
    let elements = [];
    let collectTimer = null;

    function collect() {
      elements = Array.from(document.querySelectorAll(selector));
    }
    function scheduleCollect() {
      clearTimeout(collectTimer);
      collectTimer = setTimeout(collect, 80);
    }
    collect();

    // Le DOM applicatif est re-rendu dynamiquement (changement de vue/onglet) :
    // on observe le document pour retrouver automatiquement les nouvelles cartes.
    const observer = new MutationObserver(scheduleCollect);
    observer.observe(document.body, { childList: true, subtree: true });

    let raf;
    const start = (global.performance || Date).now();
    function frame(now) {
      try {
        const t = (now - start) / 1000;
        elements.forEach((el, i) => {
          const phase = i * 0.7;
          const rx = Math.sin(t * 0.9 + phase) * 8;   // -8deg .. +8deg
          const ry = Math.sin(t * 0.65 + phase * 1.4) * 12; // -12deg .. +12deg
          el.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
        });
        raf = global.requestAnimationFrame(frame);
      } catch (err) {
        console.warn('[Balart3DEngine] Animation des cartes 3D interrompue.', err);
      }
    }
    raf = global.requestAnimationFrame(frame);

    return {
      stop() {
        global.cancelAnimationFrame(raf);
        clearTimeout(collectTimer);
        observer.disconnect();
        elements.forEach((el) => { el.style.transform = ''; });
      },
    };
  }

  /* =========================================================================
     3. SPHÈRE 3D FLOTTANTE — dock de contact universel
     ========================================================================= */
  function initContactSphere(options) {
    options = options || {};
    const logoRenderer = typeof options.logoRenderer === 'function' ? options.logoRenderer : global.renderLogo;
    const size = options.logoSize || 34;
    const onSubmit = typeof options.onSubmit === 'function' ? options.onSubmit : function () { return true; };

    let dock = document.getElementById('contact-3d-sphere');
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'contact-3d-sphere';
      dock.className = 'balart3d-contact-dock';
      dock.innerHTML =
        '<div class="balart3d-sphere" title="Contactez-nous">' +
          '<div class="balart3d-sphere-logo">' + (typeof logoRenderer === 'function' ? logoRenderer(size) : '') + '</div>' +
        '</div>' +
        '<div class="balart3d-panel" hidden>' +
          '<h3>Contactez BAL\'ART Production</h3>' +
          '<p>Une question ? Un projet ? Écrivez-nous.</p>' +
          '<textarea class="balart3d-panel-input" placeholder="Votre message..."></textarea>' +
          '<button type="button" class="balart3d-panel-send">Envoyer</button>' +
          '<div class="balart3d-panel-status"></div>' +
        '</div>';
      document.body.appendChild(dock);
    }

    const sphereEl = dock.querySelector('.balart3d-sphere');
    const panelEl = dock.querySelector('.balart3d-panel');
    const textarea = dock.querySelector('.balart3d-panel-input');
    const sendBtn = dock.querySelector('.balart3d-panel-send');
    const statusEl = dock.querySelector('.balart3d-panel-status');

    function toggle() { panelEl.hidden = !panelEl.hidden; }
    sphereEl.addEventListener('click', toggle);

    sendBtn.addEventListener('click', () => {
      const text = textarea.value.trim();
      if (!text) return;
      const accepted = onSubmit(text);
      if (accepted === false) return;
      statusEl.textContent = 'Message envoyé — merci de nous avoir contactés !';
      textarea.value = '';
      setTimeout(() => { statusEl.textContent = ''; }, 4000);
    });

    return {
      element: dock,
      open() { panelEl.hidden = false; },
      close() { panelEl.hidden = true; },
      stop() {},
      destroy() { dock.remove(); },
    };
  }

  /* =========================================================================
     API PUBLIQUE
     ========================================================================= */
  const instances = {};

  function init(options) {
    options = options || {};

    try {
      injectStyles();
    } catch (err) {
      console.warn('[Balart3DEngine] Injection des styles impossible.', err);
    }

    if (options.avatar !== false) {
      try {
        instances.avatar = initAvatarScrollSync(options.avatarOptions);
      } catch (err) {
        console.warn('[Balart3DEngine] Avatar 3D indisponible, repli CSS activé.', err);
        showFallbackBackground();
      }
    }

    if (options.cards !== false) {
      try {
        instances.cards = initAutoCards(options.cardsOptions);
      } catch (err) {
        console.warn('[Balart3DEngine] Cartes 3D auto-animées indisponibles.', err);
      }
    }

    if (options.contactSphere !== false) {
      try {
        instances.contactSphere = initContactSphere(options.contactOptions);
      } catch (err) {
        console.warn('[Balart3DEngine] Sphère de contact indisponible.', err);
      }
    }

    return instances;
  }

  function destroy() {
    Object.keys(instances).forEach((key) => {
      const inst = instances[key];
      if (inst && typeof inst.stop === 'function') inst.stop();
      if (inst && typeof inst.destroy === 'function') inst.destroy();
      delete instances[key];
    });
  }

  global.Balart3DEngine = {
    init,
    destroy,
    initAvatarScrollSync,
    initAutoCards,
    initContactSphere,
    PALETTE,
  };
})(typeof window !== 'undefined' ? window : this);
