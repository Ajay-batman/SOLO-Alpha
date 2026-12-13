import React, { useState, useEffect, useRef } from 'react';

// Expanded vibrant toy palette
const COLORS = {
  blue: '#5E9BFF',
  orange: '#FF8A4C',
  yellow: '#FDC836',
  green: '#47F08D',
  pink: '#FFBDF9',
  coral: '#FF6FB5',
  purple: '#B07CE8',
  cyan: '#4CE0E8',
};

const CONFETTI_COLORS = ['#FDC836', '#5E9BFF', '#FF8A4C', '#47F08D', '#FF6FB5', '#B07CE8'];

// CircularGallery WebGL2 Constants & Shaders
const CG_DEFAULT_FONT = 'bold 30px Fredoka';
const CG_DEFAULT_FONT_URL = 'https://fonts.googleapis.com/css2?family=Fredoka:wght@600;700&display=swap';
const CG_SEGMENTS_X = 32;
const CG_SEGMENTS_Y = 24;
const CG_INTRO_SECONDS = 1.4;
const CG_WORLD_HEIGHT = 16.57;
const CG_CLASSES = {
  root: 'circular-gallery',
  canvas: 'circular-gallery-canvas',
  labels: 'circular-gallery-labels',
  label: 'circular-gallery-label',
  caption: 'circular-gallery-caption',
  captionText: 'circular-gallery-caption-text',
  close: 'circular-gallery-close',
  hidden: 'circular-gallery-hidden',
};
const CG_STEPS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

const CG_VERTEX = `#version 300 es
in vec2 aPosition;
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform vec2 uSize;
uniform float uAngle;
uniform float uPad;
uniform float uWave;
uniform float uWaveTime;
uniform float uFocal;
out vec2 vLocal;
void main() {
  vec2 local = aPosition * (uSize + 2.0 * uPad);
  vec2 unit = local / max(uSize, vec2(1.0));
  float z = uWave * (sin(unit.x * 4.0 + uWaveTime) + cos(unit.y * 2.0 + uWaveTime)) * 0.5;
  float depth = uFocal / max(uFocal - z, 1.0);
  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 turned = vec2(c * local.x - s * local.y, s * local.x + c * local.y);
  vLocal = local;
  gl_Position = vec4((uCenter + turned * depth) / (uResolution * 0.5), 0.0, 1.0);
}`;

const CG_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform vec2 uSize;
uniform float uRadius;
uniform float uImageAspect;
uniform float uReady;
uniform vec3 uPlaceholder;
uniform float uGray;
uniform float uDim;
uniform float uAlpha;
uniform float uRing;
uniform vec3 uRingColor;
uniform float uRingWidth;
uniform float uRingGap;
uniform float uFade;
uniform float uShadow;
uniform float uBlur;
uniform vec2 uShadowOffset;
in vec2 vLocal;
out vec4 outColor;

float roundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float smoother(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
}

float edgeFade() {
  if (uFade <= 0.0) return 1.0;
  float u = gl_FragCoord.x / uResolution.x;
  return smoother(u / uFade) * smoother((1.0 - u) / uFade);
}

void main() {
  vec2 extent = uSize * 0.5;
  if (uShadow > 0.0) {
    float d = roundBox(vLocal - uShadowOffset, extent, uRadius);
    float a = uShadow * (1.0 - smoothstep(-uBlur, uBlur, d)) * uAlpha * edgeFade();
    outColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  float d = roundBox(vLocal, extent, uRadius);
  float pixel = max(length(vec2(dFdx(d), dFdy(d))), 1e-4);
  float cover = clamp(0.5 - d / pixel, 0.0, 1.0);
  vec2 uv = vLocal / uSize + 0.5;
  float aspect = uSize.x / uSize.y;
  vec2 crop = aspect > uImageAspect ? vec2(1.0, uImageAspect / aspect) : vec2(aspect / uImageAspect, 1.0);
  vec3 image = texture(uTexture, (uv - 0.5) * crop + 0.5).rgb;
  vec3 color = mix(uPlaceholder, image, uReady);
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(color, vec3(luma), uGray) * (1.0 - uDim);
  float body = cover * mix(0.08, 1.0, uReady);
  float band = abs(d - uRingGap - uRingWidth * 0.5) - uRingWidth * 0.5;
  float ring = clamp(0.5 - band / pixel, 0.0, 1.0) * uRing;
  vec4 card = vec4(color * body, body);
  vec4 outline = vec4(uRingColor * ring, ring);
  outColor = (card + outline * (1.0 - card.a)) * uAlpha * edgeFade();
}`;

const cgMix = (a, b, t) => a + (b - a) * t;
const cgEase = (value) => value * value * (3 - 2 * value);
const cgWrap = (value, length) => ((value % length) + length) % length;

function cgDeriveFontFamilyFromUrl(url) {
  const fileName = (url.split('/').pop() || 'custom-font').split('?')[0];
  const base = fileName.replace(/\.(woff2?|ttf|otf|eot)$/i, '');
  return base.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'CircularGalleryFont';
}

async function cgLoadFontFromStylesheet(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch font stylesheet (${response.status})`);
  const cssText = await response.text();
  const faceBlocks = cssText.match(/@font-face\s*{[^}]*}/g) || [];
  let family = null;
  const fontFaces = [];
  for (const block of faceBlocks) {
    const familyMatch = block.match(/font-family:\s*['"]?([^;'"]+)['"]?/);
    const urlMatch = block.match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/);
    if (!familyMatch || !urlMatch) continue;
    family = familyMatch[1].trim();
    const descriptors = {};
    const weightMatch = block.match(/font-weight:\s*([^;]+);/);
    const styleMatch = block.match(/font-style:\s*([^;]+);/);
    const rangeMatch = block.match(/unicode-range:\s*([^;]+);/);
    if (weightMatch) descriptors.weight = weightMatch[1].trim();
    if (styleMatch) descriptors.style = styleMatch[1].trim();
    if (rangeMatch) descriptors.unicodeRange = rangeMatch[1].trim();
    fontFaces.push(new FontFace(family, `url(${urlMatch[1]})`, descriptors));
  }
  if (!family) throw new Error('No @font-face rule found in the stylesheet');
  await Promise.allSettled(
    fontFaces.map(async (face) => {
      await face.load();
      document.fonts.add(face);
    })
  );
  return family;
}

async function cgLoadFontFromFile(url) {
  const family = cgDeriveFontFamilyFromUrl(url);
  const fontFace = new FontFace(family, `url(${url})`);
  await fontFace.load();
  document.fonts.add(fontFace);
  return family;
}

async function cgResolveFont(font, fontUrl) {
  const url = fontUrl || (font === CG_DEFAULT_FONT ? CG_DEFAULT_FONT_URL : null);
  if (!url) return font;
  try {
    const isStylesheet = url.includes('fonts.googleapis.com') || /\.css(\?.*)?$/i.test(url);
    const family = isStylesheet ? await cgLoadFontFromStylesheet(url) : await cgLoadFontFromFile(url);
    const sizeMatch = font.match(/^\s*(.*?\d+px)/);
    return `${sizeMatch ? sizeMatch[1].trim() : 'bold 30px'} "${family}"`;
  } catch {
    return font;
  }
}

const cgFontScale = (font) => {
  const match = String(font).match(/(\d+(?:\.\d+)?)px/);
  return match ? parseFloat(match[1]) / 30 : 1;
};

const cgCompile = (gl, type, source) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
};

const cgLink = (gl) => {
  const vertex = cgCompile(gl, gl.VERTEX_SHADER, CG_VERTEX);
  const fragment = cgCompile(gl, gl.FRAGMENT_SHADER, CG_FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, 'aPosition');
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
};

// Generate self-contained colorful SVG card data-URLs for A through Z
function buildAlphabetGalleryItems() {
  const entries = [
    ['A', 'Apple', '#FDC836', '#FF8A4C'],
    ['B', 'Ball', '#5E9BFF', '#4CE0E8'],
    ['C', 'Cat', '#FF8A4C', '#FDC836'],
    ['D', 'Dog', '#47F08D', '#5E9BFF'],
    ['E', 'Elephant', '#FFBDF9', '#B07CE8'],
    ['F', 'Fox', '#FF6FB5', '#FF8A4C'],
    ['G', 'Giraffe', '#FDC836', '#47F08D'],
    ['H', 'House', '#5E9BFF', '#B07CE8'],
    ['I', 'Ice Cream', '#FF6FB5', '#FFBDF9'],
    ['J', 'Jellyfish', '#4CE0E8', '#5E9BFF'],
    ['K', 'Kite', '#FF8A4C', '#FF6FB5'],
    ['L', 'Lion', '#FDC836', '#FF8A4C'],
    ['M', 'Moon', '#B07CE8', '#5E9BFF'],
    ['N', 'Nest', '#47F08D', '#FDC836'],
    ['O', 'Octopus', '#FF6FB5', '#B07CE8'],
    ['P', 'Penguin', '#5E9BFF', '#47F08D'],
    ['Q', 'Queen', '#B07CE8', '#FF6FB5'],
    ['R', 'Rainbow', '#FF8A4C', '#4CE0E8'],
    ['S', 'Sun', '#FDC836', '#FF6FB5'],
    ['T', 'Turtle', '#47F08D', '#4CE0E8'],
    ['U', 'Umbrella', '#5E9BFF', '#FF6FB5'],
    ['V', 'Violin', '#FF8A4C', '#B07CE8'],
    ['W', 'Whale', '#4CE0E8', '#5E9BFF'],
    ['X', 'Xylophone', '#FF6FB5', '#FDC836'],
    ['Y', 'Yacht', '#5E9BFF', '#FDC836'],
    ['Z', 'Zebra', '#B07CE8', '#47F08D'],
  ];

  return entries.map(([letter, word, c1, c2]) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="660" viewBox="0 0 520 660">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${c1}"/>
          <stop offset="100%" stop-color="${c2}"/>
        </linearGradient>
      </defs>
      <rect width="520" height="660" rx="44" fill="url(#bg)"/>
      <circle cx="435" cy="95" r="68" fill="#ffffff" fill-opacity="0.22"/>
      <circle cx="85" cy="560" r="82" fill="#ffffff" fill-opacity="0.18"/>
      <rect x="44" y="44" width="432" height="572" rx="34" fill="#ffffff" fill-opacity="0.18" stroke="#ffffff" stroke-opacity="0.48" stroke-width="6"/>
      <rect x="78" y="72" width="108" height="44" rx="22" fill="#ffffff" fill-opacity="0.9"/>
      <text x="132" y="101" text-anchor="middle" font-family="Fredoka, Nunito, sans-serif" font-weight="700" font-size="24" fill="#1a1a1a">${letter}${letter.toLowerCase()}</text>
      <circle cx="260" cy="310" r="142" fill="#ffffff" fill-opacity="0.94"/>
      <text x="260" y="366" text-anchor="middle" font-family="Fredoka, Nunito, sans-serif" font-weight="700" font-size="184" fill="#1a1a1a">${letter}</text>
    </svg>`;
    return {
      image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      text: letter,
      description: `Letter ${letter} — Tap or drag to explore all 26 letters.`,
      letter,
      word,
    };
  });
}

const ALPHABET_GALLERY_ITEMS = buildAlphabetGalleryItems();

// SpiderCursor Physics, Web-Weaving & Elastic Scroll Wrapper
const SC_FACE_W = 30;
const SC_FACE_H = 36;
const SC_WHEEL_GAIN = 3;
const SC_PULL_MS = 110;
const SC_SHOOT_MS = 90;
const SC_RELOAD_PX = 30;
const SC_EDGE_GAP = 28;
const SC_WEB_LIFE_MS = 1600;
const SC_COVER_LIFE_MS = 2600;
const SC_DRAG_LAG_MS = 180;
const SC_DRAG_HANG = 26;
const SC_CLICKABLE = "button, a, [role='button']";

const scFmt = (v) => v.toFixed(1);

function scDot(x, y, r) {
  return `M${scFmt(x - r)} ${scFmt(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

function scWeave([cx, cy], anchors, rings, blob = 0) {
  let spokes = '';
  let net = '';
  let knots = blob ? scDot(cx, cy, blob) : '';
  let reach = 0;
  let girth = 0;
  for (const [x, y] of anchors) {
    spokes += `M${scFmt(cx)} ${scFmt(cy)}L${scFmt(x)} ${scFmt(y)}`;
    knots += scDot(x, y, 1.4);
    reach = Math.max(reach, Math.hypot(x - cx, y - cy));
  }
  for (let k = 1; k <= rings; k++) {
    const t = k / (rings + 0.4);
    const at = ([x, y]) => [cx + (x - cx) * t, cy + (y - cy) * t];
    let prev = at(anchors[anchors.length - 1]);
    let length = 0;
    net += `M${scFmt(prev[0])} ${scFmt(prev[1])}`;
    for (const anchor of anchors) {
      const next = at(anchor);
      const qx = cx + ((prev[0] + next[0]) / 2 - cx) * 0.84;
      const qy = cy + ((prev[1] + next[1]) / 2 - cy) * 0.84;
      net += `Q${scFmt(qx)} ${scFmt(qy)} ${scFmt(next[0])} ${scFmt(next[1])}`;
      length += Math.hypot(next[0] - prev[0], next[1] - prev[1]);
      prev = next;
    }
    girth = Math.max(girth, length * 1.1);
  }
  return { spokes, net, knots, reach, girth };
}

function scRing([cx, cy], count, radius, wobble = 0) {
  const turn = wobble ? Math.random() * Math.PI * 2 : 0;
  return Array.from({ length: count }, (_, i) => {
    const a = turn + (i / count) * Math.PI * 2 + (Math.random() - 0.5) * wobble;
    return [cx + Math.cos(a) * radius(i), cy + Math.sin(a) * radius(i)];
  });
}

function scCover(x, y, w, h) {
  const c = [x + w / 2, y + h / 2];
  const rx = w / 2 + 2;
  const ry = h / 2 + 5;
  const anchors = scRing(c, 11, () => 0.9 + Math.random() * 0.2, 0.2);
  const oval = anchors.map(([ax, ay]) => [c[0] + (ax - c[0]) * rx, c[1] + (ay - c[1]) * ry]);
  return { ...scWeave(c, oval, 3), knots: '' };
}

const SC_THROWS = [
  (c) => scWeave(c, scRing(c, 9, () => 40 + Math.random() * 12, 0.25), 3),
  (c) => scWeave(c, scRing(c, 14, (i) => (i % 2 ? 16 : 30) + Math.random() * 6, 0.2), 1, 6),
  (c) => scWeave(c, scRing(c, 6, () => 34 + Math.random() * 30, 0.5), 2),
];

const SC_MASK_WEB = scWeave([0, 3], scRing([0, 3], 12, () => 30), 4);

function scWordAt(x, y) {
  const pos = document.caretPositionFromPoint?.(x, y);
  const node = pos?.offsetNode;
  if (!pos || !(node instanceof Text) || node.parentElement?.closest(SC_CLICKABLE)) return null;
  let start = pos.offset;
  let end = pos.offset;
  while (start > 0 && /\S/.test(node.data[start - 1])) start--;
  while (end < node.data.length && /\S/.test(node.data[end])) end++;
  if (start === end) return null;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const r = range.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? r : null;
}

function scSetStrand(g, d) {
  g?.querySelectorAll('path').forEach((p) => p.setAttribute('d', d));
}

function scStrandPath(x1, y1, x2, y2, stuck) {
  const tip = stuck
    ? `M${x2 - 6} ${y2}L${x2 + 6} ${y2}M${x2 - 4} ${y2 - 4}L${x2 + 4} ${y2 + 4}M${x2 + 4} ${y2 - 4}L${x2 - 4} ${y2 + 4}`
    : '';
  return `M${x1} ${y1}L${x2} ${y2}${tip}`;
}

function scSettle(el, dx, dy) {
  el.style.zIndex = '50';
  const start = performance.now();
  const duration = 380;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const p = Math.pow(1 - t, 3) * Math.cos(t * Math.PI * 1.5);
    if (t < 1) {
      el.style.translate = `${dx * p}px ${dy * p}px`;
      requestAnimationFrame(step);
    } else {
      el.style.translate = '';
      el.style.zIndex = '';
    }
  };
  requestAnimationFrame(step);
}

function SpiderSilk({ d, len, width, duration, delay = 0, still }) {
  const strokeLen = Math.ceil(len + 6);
  const style = still
    ? { strokeDasharray: strokeLen, strokeDashoffset: 0 }
    : {
        '--silk-len': strokeLen,
        strokeDasharray: strokeLen,
        strokeDashoffset: strokeLen,
        animation: `spiderSilkDraw ${duration}s ease-out ${delay}s forwards`,
      };
  return (
    <>
      <path d={d} fill="none" strokeLinecap="round" stroke="#111" strokeWidth={width + 1.1} style={style} />
      <path d={d} fill="none" strokeLinecap="round" stroke="#fff" strokeWidth={width} style={style} />
    </>
  );
}

function SpiderMaskIcon() {
  return (
    <svg viewBox="-20 -24 40 48" width={SC_FACE_W} height={SC_FACE_H} overflow="visible">
      <defs>
        <clipPath id="solo-spider-mask-clip">
          <ellipse rx="18" ry="22" />
        </clipPath>
      </defs>
      <ellipse rx="18" ry="22" fill="#dc2626" />
      <path
        d={SC_MASK_WEB.spokes + SC_MASK_WEB.net}
        clipPath="url(#solo-spider-mask-clip)"
        fill="none"
        stroke="#111"
        strokeWidth="0.7"
      />
      <ellipse rx="18" ry="22" fill="none" stroke="#111" strokeWidth="1.6" />
      <g fill="#fff" stroke="#111" strokeWidth="2" strokeLinejoin="round">
        <path d="M-3 1L-14 -8L-11 5Z" />
        <path d="M3 1L14 -8L11 5Z" />
      </g>
    </svg>
  );
}

function SpiderCursor({ className = '', active = true, children, onWebDrop, ...props }) {
  const scrollRef = useRef(null);
  const strandRef = useRef(null);
  const cursorWrapRef = useRef(null);
  const maskSpringRef = useRef(null);
  const dragRef = useRef(null);
  const idsRef = useRef(0);
  const scrollingRef = useRef(false);
  const pointerPosRef = useRef({ x: -100, y: -100 });
  const maskSpringState = useRef({
    sx: 1,
    sy: 1,
    lean: 0,
    vsx: 0,
    vsy: 0,
    vlean: 0,
    targetSx: 1,
    targetSy: 1,
    targetLean: 0,
    raf: 0,
  });

  const [visible, setVisible] = useState(false);
  const [webs, setWebs] = useState([]);
  const [mode, setMode] = useState('mask');
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      setWebs([]);
      scSetStrand(strandRef.current, '');
    }
  }, [active]);

  useEffect(() => {
    setReduceMotion(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  }, []);

  const applyMaskTransform = () => {
    const s = maskSpringState.current;
    if (maskSpringRef.current) {
      maskSpringRef.current.style.transform = `translateY(${s.lean.toFixed(2)}px) scale(${s.sx.toFixed(3)}, ${s.sy.toFixed(3)})`;
    }
  };

  const springMaskBack = (tx = 1, ty = 1, tlean = 0) => {
    const s = maskSpringState.current;
    s.targetSx = tx;
    s.targetSy = ty;
    s.targetLean = tlean;
    if (s.raf) return;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.04) || 0.016;
      last = now;
      const k = 520;
      const d = 14;
      const ax = (s.targetSx - s.sx) * k - s.vsx * d;
      const ay = (s.targetSy - s.sy) * k - s.vsy * d;
      const al = (s.targetLean - s.lean) * k - s.vlean * d;
      s.vsx += ax * dt;
      s.vsy += ay * dt;
      s.vlean += al * dt;
      s.sx += s.vsx * dt;
      s.sy += s.vsy * dt;
      s.lean += s.vlean * dt;
      applyMaskTransform();

      const done =
        Math.abs(s.targetSx - s.sx) < 0.002 &&
        Math.abs(s.targetSy - s.sy) < 0.002 &&
        Math.abs(s.targetLean - s.lean) < 0.05 &&
        Math.abs(s.vsx) < 0.01 &&
        Math.abs(s.vsy) < 0.01;

      if (done) {
        s.sx = s.targetSx;
        s.sy = s.targetSy;
        s.lean = s.targetLean;
        s.vsx = s.vsy = s.vlean = 0;
        applyMaskTransform();
        s.raf = 0;
      } else {
        s.raf = requestAnimationFrame(tick);
      }
    };
    s.raf = requestAnimationFrame(tick);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || reduceMotion || !active) return;
    let pos = 0;
    let target = 0;
    let queued = 0;
    let raf = 0;
    let last = 0;
    let stretch = 0;
    let shot = 0;
    let tipX = 0;
    let tipY = 0;

    const shoot = (t) => {
      const h = el.clientHeight;
      const max = el.scrollHeight - h;
      const dir = Math.sign(queued);
      const fy = Math.min(Math.max(pointerPosRef.current.y, 0), h);
      const edge = Math.max(dir > 0 ? h - fy : fy, h * 0.35) - SC_EDGE_GAP;
      const room = dir > 0 ? max - target : target;
      const reach = Math.min(Math.abs(queued), edge - Math.abs(target - pos), room);
      queued = room > reach ? queued - dir * reach : 0;
      if (reach < 1) return false;
      target += dir * reach;
      shot = t;
      tipX = pointerPosRef.current.x + (Math.random() - 0.5) * 50;
      tipY = fy + target;
      return true;
    };

    const step = (t) => {
      const dt = Math.min(t - last, 50) || 16;
      last = t;
      const h = el.clientHeight;
      const move = (target - pos) * (1 - Math.exp(-dt / SC_PULL_MS));
      pos += move;
      el.scrollTop = pos;
      const left = Math.abs(target - pos);
      const dir = Math.sign(target - pos);
      const fx = pointerPosRef.current.x;
      const fy = Math.min(Math.max(pointerPosRef.current.y, 0), h);

      stretch += (Math.min(1, Math.abs(move) / dt / 2.5) - stretch) * 0.25;
      const ms = maskSpringState.current;
      if (ms.raf) {
        cancelAnimationFrame(ms.raf);
        ms.raf = 0;
      }
      ms.sy = 1 + stretch * 0.3;
      ms.sx = 1 - stretch * 0.18;
      ms.lean = dir * stretch * 5;
      applyMaskTransform();

      if (left < SC_RELOAD_PX && queued && shoot(t)) {
        raf = requestAnimationFrame(step);
        return;
      }
      if (left < 0.5) {
        el.scrollTop = pos = target;
        raf = stretch = 0;
        queued = 0;
        scrollingRef.current = false;
        if (!dragRef.current) scSetStrand(strandRef.current, '');
        springMaskBack(1, 1, 0);
        return;
      }

      if (!dragRef.current) {
        const p = Math.min(1, (t - shot) / SC_SHOOT_MS);
        const ay = tipY - pos;
        scSetStrand(strandRef.current, scStrandPath(fx, fy, fx + (tipX - fx) * p, fy + (ay - fy) * p, p === 1));
      }
      raf = requestAnimationFrame(step);
    };

    const onWheel = (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (dragRef.current) return e.preventDefault();
      const max = el.scrollHeight - el.clientHeight;
      if (!raf) pos = target = el.scrollTop;
      if (!e.deltaY || (!raf && (e.deltaY > 0 ? pos >= max - 1 : pos <= 0))) return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1) * SC_WHEEL_GAIN;
      if (Math.sign(queued) !== Math.sign(delta)) queued = 0;
      queued += delta;
      const now = performance.now();
      if (raf && now - shot < SC_SHOOT_MS && Math.sign(target - pos) === Math.sign(delta)) {
        const keepX = tipX;
        const flying = shot;
        if (shoot(now)) [tipX, shot] = [keepX, flying];
      }
      if (raf) return;
      if (!shoot(now)) return;
      scrollingRef.current = true;
      setMode('mask');
      last = now;
      raf = requestAnimationFrame(step);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      cancelAnimationFrame(raf);
      scrollingRef.current = false;
    };
  }, [reduceMotion, active]);

  const track = (e) => {
    const el = scrollRef.current;
    if (!active || e.pointerType !== 'mouse' || !el) return;
    const rect = el.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    pointerPosRef.current = { x: px, y: py };
    if (cursorWrapRef.current) {
      cursorWrapRef.current.style.transform = `translate3d(${px}px, ${py}px, 0)`;
    }
    setVisible(true);
    if (dragRef.current || scrollingRef.current) return;
    const over = e.target;
    setMode(over.closest?.(SC_CLICKABLE) ? 'dot' : scWordAt(e.clientX, e.clientY) ? 'text' : 'mask');
  };

  const grab = (e, item) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.style.userSelect = 'none';
    item.style.zIndex = '50';
    dragRef.current = {
      el: item,
      px: pointerPosRef.current.x,
      py: pointerPosRef.current.y,
      cx: 0,
      cy: 0,
      t: performance.now(),
    };
    springMaskBack(0.85, 0.85, 0);

    const tick = (t) => {
      const d = dragRef.current;
      if (!d || !scrollRef.current) return;
      const k = reduceMotion ? 1 : 1 - Math.exp(-(t - d.t) / SC_DRAG_LAG_MS);
      const tx = pointerPosRef.current.x - d.px;
      d.t = t;
      d.cx += (tx - d.cx) * k;
      d.cy += (pointerPosRef.current.y - d.py + SC_DRAG_HANG - d.cy) * k;
      d.el.style.translate = `${d.cx}px ${d.cy}px`;
      d.el.style.rotate = `${Math.max(-7, Math.min(7, (tx - d.cx) * 0.06))}deg`;
      scSetStrand(
        strandRef.current,
        scStrandPath(pointerPosRef.current.x, pointerPosRef.current.y, d.px + d.cx, d.py + d.cy, true)
      );
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const release = (e) => {
    const d = dragRef.current;
    const root = scrollRef.current;
    if (!d || !root) return;
    dragRef.current = null;
    e.currentTarget.style.userSelect = '';
    scSetStrand(strandRef.current, '');
    springMaskBack(1, 1, 0);

    d.el.style.rotate = '';
    const from = d.el.getBoundingClientRect();
    const zone =
      document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((el) => !d.el.contains(el))
        ?.closest('[data-web-drop]') ?? null;
    onWebDrop?.(d.el, zone);

    const id = d.el.dataset.webDrag;
    const el = (id && root.querySelector(`[data-web-drag="${CSS.escape(id)}"]`)) || d.el;
    d.el.style.translate = d.el.style.zIndex = '';
    const to = el.getBoundingClientRect();
    if (!reduceMotion) scSettle(el, from.left - to.left, from.top - to.top);
  };

  const press = (e) => {
    const el = scrollRef.current;
    if (!active || e.pointerType !== 'mouse' || e.button !== 0 || !el) return;
    track(e);
    const target = e.target;
    const item = target.closest?.('[data-web-drag]');
    if (item && el.contains(item)) {
      setMode('mask');
      return grab(e, item);
    }
    if (scWordAt(e.clientX, e.clientY)) return;

    const rect = el.getBoundingClientRect();
    const ox = el.scrollLeft - rect.left;
    const oy = el.scrollTop - rect.top;
    const button = target.closest?.(SC_CLICKABLE);
    const b = button && el.contains(button) ? button.getBoundingClientRect() : null;
    const id = idsRef.current++;
    const web = b
      ? { id, life: SC_COVER_LIFE_MS, ...scCover(b.left + ox, b.top + oy, b.width, b.height) }
      : { id, life: SC_WEB_LIFE_MS, ...SC_THROWS[id % SC_THROWS.length]([e.clientX + ox, e.clientY + oy]) };
    setWebs((prev) => [...prev, web]);
    setTimeout(() => setWebs((prev) => prev.filter((w) => w.id !== id)), web.life);
    if (reduceMotion) return;
    const ms = maskSpringState.current;
    ms.sx = 0.72;
    ms.sy = 0.72;
    applyMaskTransform();
    springMaskBack(1, 1, 0);
  };

  return (
    <div
      data-slot="spider-cursor"
      className={`spider-cursor-root${active ? '' : ' is-disabled'} ${className}`}
      {...props}
      onPointerMove={track}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={() => setVisible(false)}
    >
      <div ref={scrollRef} className="spider-cursor-scroll">
        {children}
        {active && (
          <svg aria-hidden="true" className="spider-cursor-webs-svg">
            {webs.map((w) => (
              <g
                key={w.id}
                style={{
                  animation: `spiderWebFade ${w.life / 1000}s ease-in forwards`,
                }}
              >
                <SpiderSilk d={w.spokes} len={w.reach} width={1.2} duration={0.16} still={reduceMotion} />
                <SpiderSilk d={w.net} len={w.girth} width={0.9} duration={0.45} delay={0.1} still={reduceMotion} />
                <path
                  d={w.knots}
                  fill="#fff"
                  stroke="#111"
                  strokeWidth="0.7"
                  style={
                    reduceMotion
                      ? { opacity: 1 }
                      : { opacity: 0, animation: 'spiderKnotAppear 0.06s ease-out 0.14s forwards' }
                  }
                />
              </g>
            ))}
          </svg>
        )}
      </div>

      {active && (
        <>
          <svg aria-hidden="true" className="spider-cursor-strand-svg">
            <g ref={strandRef} fill="none" strokeLinecap="round">
              <path stroke="#111" strokeWidth="2.9" />
              <path stroke="#fff" strokeWidth="1.5" />
            </g>
          </svg>

          <div
            ref={cursorWrapRef}
            aria-hidden="true"
            className="spider-cursor-pointer"
            style={{ opacity: visible ? 1 : 0 }}
          >
            <div
              className="spider-cursor-mask-box"
              style={{
                left: -SC_FACE_W / 2,
                top: -SC_FACE_H / 2,
                transform: `scale(${mode === 'mask' ? 1 : 0})`,
              }}
            >
              <div ref={maskSpringRef}>
                <SpiderMaskIcon />
              </div>
            </div>
            <div
              className={`spider-cursor-dot${mode === 'dot' ? ' is-dot' : ''}${mode === 'text' ? ' is-text' : ''}`}
              style={{
                transform: `translate(-50%, -50%) scale(${mode === 'mask' ? 0 : 1})`,
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

// WebGL2 Navier-Stokes Fluid SwarmCursor for the A-Z Alphabet Lesson Page
const SWARM_MAX_PARTICLES = 2000;
const SWARM_INTRO_SECONDS = 1.4;
const SWARM_HIDDEN = 'swarm-cursor-hidden';
const SWARM_SHAPES = { dot: 0, square: 1, streak: 2 };
const SWARM_CELL = 16;
const SWARM_MAX_COLS = 72;
const SWARM_MAX_ROWS = 48;
const SWARM_PRESSURE_STEPS = 12;

const SWARM_VERTEX = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aAgent;
layout(location = 2) in vec4 aLook;
layout(location = 3) in vec2 aExtra;
uniform vec2 uView;
out vec2 vLocal;
out vec2 vHalf;
out float vAlpha;
out float vTint;
out float vSoft;
out float vShape;

void main() {
  vec2 dir = aAgent.zw;
  vec2 side = vec2(-dir.y, dir.x);
  vec2 extent = aLook.xy * 0.5;
  vec2 pad = extent + 1.0 + aExtra.x * 1.5;
  vec2 local = aCorner * pad;
  vec2 center = aAgent.xy - dir * (extent.x - extent.y);
  vec2 pos = center + dir * local.x + side * local.y;
  vLocal = local;
  vHalf = extent;
  vAlpha = aLook.z;
  vTint = aLook.w;
  vSoft = aExtra.x;
  vShape = aExtra.y;
  vec2 clip = pos / uView * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const SWARM_FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uRatio;
in vec2 vLocal;
in vec2 vHalf;
in float vAlpha;
in float vTint;
in float vSoft;
in float vShape;
out vec4 outColor;

void main() {
  float d;
  if (vShape > 0.5 && vShape < 1.5) {
    float corner = vHalf.y * 0.3;
    vec2 q = abs(vLocal) - vHalf + corner;
    d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
  } else {
    vec2 q = vLocal;
    q.x = max(abs(q.x) - (vHalf.x - vHalf.y), 0.0);
    d = length(q) - vHalf.y;
  }
  float edge = 0.6 / uRatio + vSoft;
  float cover = 1.0 - smoothstep(-edge, edge, d);
  float stretch = clamp(1.0 - vHalf.y / max(vHalf.x, 0.001), 0.0, 1.0);
  float head = clamp((vLocal.x + vHalf.x) / max(2.0 * vHalf.x, 0.001), 0.0, 1.0);
  cover *= mix(1.0, 0.12 + 0.88 * head * head, stretch);
  float alpha = cover * vAlpha;
  outColor = vec4(mix(uColor, uAccent, vTint) * alpha, alpha);
}`;

const swarmCompile = (gl, type, source) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
};

const swarmLink = (gl) => {
  const vertex = swarmCompile(gl, gl.VERTEX_SHADER, SWARM_VERTEX);
  const fragment = swarmCompile(gl, gl.FRAGMENT_SHADER, SWARM_FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
};

const swarmRandom = (seed) => {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
};

const swarmRectField = (x, y, hx, hy, r, out) => {
  const sx = x < 0 ? -1 : 1;
  const sy = y < 0 ? -1 : 1;
  const qx = Math.abs(x) - (hx - r);
  const qy = Math.abs(y) - (hy - r);
  if (qx > 0 && qy > 0) {
    const l = Math.hypot(qx, qy) || 1;
    out[0] = l - r;
    out[1] = (qx / l) * sx;
    out[2] = (qy / l) * sy;
  } else if (qx > qy) {
    out[0] = qx - r;
    out[1] = sx;
    out[2] = 0;
  } else {
    out[0] = qy - r;
    out[1] = 0;
    out[2] = sy;
  }
  return out;
};

function SwarmCursor({
  count = 800,
  size = 2.6,
  shape = 'dot',
  color,
  accentColor,
  spread = 90,
  speed = 1,
  swirl = 0.6,
  tail = 0.5,
  trail = 0.6,
  wander = 0.5,
  depth = 0.7,
  targets = 'a, button, [data-swarm-target]',
  idle = 'roam',
  clickEffect = 'burst',
  hideCursor = false,
  intro = true,
  enabled = true,
  lightMode = false,
  dpr,
  children,
  className = '',
  style,
  ...rest
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const wakeRef = useRef(null);
  const ink = lightMode ? '#18181b' : '#ffffff';
  const settings = {
    count: Math.round(clamp(count, 1, SWARM_MAX_PARTICLES)),
    size: clamp(size, 0.5, 16),
    shape: SWARM_SHAPES[shape] ?? 0,
    color: color || ink,
    accentColor: accentColor || color || ink,
    spread: clamp(spread, 20, 400),
    speed: clamp(speed, 0, 4),
    swirl: clamp(swirl, 0, 1),
    tail: clamp(tail, 0, 1),
    trail: clamp(trail, 0, 3),
    wander: clamp(wander, 0, 2),
    depth: clamp(depth, 0, 1),
    targets,
    idle,
    clickEffect,
    hideCursor,
    intro,
    enabled,
    lightMode,
    dpr,
  };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!container || !canvas || !gl) return undefined;
    const shader = swarmLink(gl);
    if (!shader) return undefined;
    const u = shader.uniforms;

    const slots = SWARM_MAX_PARTICLES + 1;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const cornerBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const agentData = new Float32Array(slots * 4);
    const lookData = new Float32Array(slots * 4);
    const extraData = new Float32Array(slots * 2);
    const instanced = (location, width, data) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, width, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(location, 1);
      return buffer;
    };
    const agentBuffer = instanced(1, 4, agentData);
    const lookBuffer = instanced(2, 4, lookData);
    const extraBuffer = instanced(3, 2, extraData);
    gl.bindVertexArray(null);

    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const colorCache = new Map();
    const parse = (value) => {
      const key = String(value);
      const cached = colorCache.get(key);
      if (cached) return cached;
      let rgb = [1, 1, 1];
      if (probe) {
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = '#000000';
        probe.fillStyle = key;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
        rgb = [r / 255, g / 255, b / 255];
      }
      colorCache.set(key, rgb);
      return rgb;
    };

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const view = { width: 1, height: 1, ratio: 1 };
    const px = new Float32Array(SWARM_MAX_PARTICLES);
    const py = new Float32Array(SWARM_MAX_PARTICLES);
    const pz = new Float32Array(SWARM_MAX_PARTICLES);
    const vx = new Float32Array(SWARM_MAX_PARTICLES);
    const vy = new Float32Array(SWARM_MAX_PARTICLES);
    const vz = new Float32Array(SWARM_MAX_PARTICLES);
    const home = new Float32Array(SWARM_MAX_PARTICLES);
    const heft = new Float32Array(SWARM_MAX_PARTICLES);
    const bob = new Float32Array(SWARM_MAX_PARTICLES);
    const bobRate = new Float32Array(SWARM_MAX_PARTICLES);
    const grain = new Float32Array(SWARM_MAX_PARTICLES);
    const glint = new Float32Array(SWARM_MAX_PARTICLES);
    const order = new Int32Array(SWARM_MAX_PARTICLES);
    const field = [0, 0, 0];
    let cols = 1;
    let rows = 1;
    let cell = SWARM_CELL;
    let flowX = new Float32Array(1);
    let flowY = new Float32Array(1);
    let lastX = new Float32Array(1);
    let lastY = new Float32Array(1);
    let pressure = new Float32Array(1);
    let divergence = new Float32Array(1);
    let curl = new Float32Array(1);
    const pointer = { x: 0, y: 0, inside: false };
    const anchor = { x: 0, y: 0, lastX: 0, lastY: 0, moveX: 0, moveY: 0 };
    const ring = { active: false, x: 0, y: 0, hx: 0, hy: 0, corner: 0, spin: 1 };
    const burst = { age: 10 };
    const ping = { age: 10, x: 0, y: 0 };
    let hovered = null;
    let time = 0;
    let presence = 1;
    let introClock = settingsRef.current.intro && !reduce ? 0 : 1;
    let raf = 0;
    let last = 0;
    let visible = true;
    let seeded = false;
    let hidden = false;
    let sorted = 0;

    const setHidden = (value) => {
      if (value === hidden) return;
      hidden = value;
      container.classList.toggle(SWARM_HIDDEN, value);
    };

    const allocate = () => {
      const nextCols = clamp(Math.round(view.width / SWARM_CELL), 8, SWARM_MAX_COLS);
      const nextRows = clamp(Math.round(view.height / SWARM_CELL), 8, SWARM_MAX_ROWS);
      cell = Math.max(view.width / nextCols, view.height / nextRows);
      if (nextCols === cols && nextRows === rows) return;
      cols = nextCols;
      rows = nextRows;
      const total = cols * rows;
      flowX = new Float32Array(total);
      flowY = new Float32Array(total);
      lastX = new Float32Array(total);
      lastY = new Float32Array(total);
      pressure = new Float32Array(total);
      divergence = new Float32Array(total);
      curl = new Float32Array(total);
    };

    const sample = (values, x, y) => {
      let gx = x / cell - 0.5;
      let gy = y / cell - 0.5;
      if (gx < 0) gx = 0;
      else if (gx > cols - 1.001) gx = cols - 1.001;
      if (gy < 0) gy = 0;
      else if (gy > rows - 1.001) gy = rows - 1.001;
      const i = gx | 0;
      const j = gy | 0;
      const fx = gx - i;
      const fy = gy - j;
      const k = i + j * cols;
      return (
        (values[k] * (1 - fx) + values[k + 1] * fx) * (1 - fy) +
        (values[k + cols] * (1 - fx) + values[k + cols + 1] * fx) * fy
      );
    };

    const walls = (values, axis) => {
      for (let j = 1; j < rows - 1; j++) {
        const left = j * cols;
        const right = left + cols - 1;
        values[left] = axis === 1 ? -values[left + 1] : values[left + 1];
        values[right] = axis === 1 ? -values[right - 1] : values[right - 1];
      }
      for (let i = 1; i < cols - 1; i++) {
        const bottom = i + (rows - 1) * cols;
        values[i] = axis === 2 ? -values[i + cols] : values[i + cols];
        values[bottom] = axis === 2 ? -values[bottom - cols] : values[bottom - cols];
      }
      values[0] = 0.5 * (values[1] + values[cols]);
      values[cols - 1] = 0.5 * (values[cols - 2] + values[2 * cols - 1]);
      values[(rows - 1) * cols] = 0.5 * (values[(rows - 2) * cols] + values[(rows - 1) * cols + 1]);
      values[rows * cols - 1] = 0.5 * (values[rows * cols - 2] + values[(rows - 1) * cols - 1]);
    };

    const stir = (s, dt, ease) => {
      const radius = s.spread;
      const reach = radius * 2.2;
      const i0 = Math.max(1, Math.floor((anchor.x - reach) / cell));
      const i1 = Math.min(cols - 2, Math.ceil((anchor.x + reach) / cell));
      const j0 = Math.max(1, Math.floor((anchor.y - reach) / cell));
      const j1 = Math.min(rows - 2, Math.ceil((anchor.y + reach) / cell));
      const inv = 1 / (radius * radius * 0.55);
      const moving = Math.hypot(anchor.moveX, anchor.moveY);
      const grab = (1 - Math.exp(-dt * 20)) * clamp(moving / 240, 0, 1) * presence;
      const whirl = ring.active ? 0 : radius * (0.5 + 4 * (1 - ease)) * (0.35 + 0.65 * s.speed);
      const churn = s.wander * radius * 14 * (0.4 + 0.6 * s.speed);
      const fk = 1.4 / radius;
      const ft = time * 0.75 * (0.4 + 0.6 * s.speed);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = i + j * cols;
          const x = (i + 0.5) * cell;
          const y = (j + 0.5) * cell;
          const rx = x - anchor.x;
          const ry = y - anchor.y;
          const d2 = rx * rx + ry * ry;
          const w = Math.exp(-d2 * inv);
          if (w < 0.003) continue;
          const d = Math.sqrt(d2) + 0.001;
          flowX[k] += (anchor.moveX - flowX[k]) * w * grab;
          flowY[k] += (anchor.moveY - flowY[k]) * w * grab;
          const reachOut = Math.min(1, d / (radius * 0.45));
          flowX[k] += (-ry / d) * whirl * reachOut * w * dt;
          flowY[k] += (rx / d) * whirl * reachOut * w * dt;
          const a1 = x * fk + ft;
          const b1 = y * fk * 1.1 - ft * 0.8;
          const a2 = y * fk * 1.7 + ft * 1.2 + 1.3;
          const b2 = x * fk * 1.3 - 0.7;
          const curlX = -Math.sin(a1) * Math.sin(b1) * 1.1 + 1.02 * Math.cos(a2) * Math.cos(b2);
          const curlY = -(Math.cos(a1) * Math.cos(b1) - 0.78 * Math.sin(a2) * Math.sin(b2));
          flowX[k] += curlX * churn * w * dt;
          flowY[k] += curlY * churn * w * dt;
        }
      }
      if (!ring.active) return;
      const band = Math.max(4, radius * 0.16);
      const margin = band + 24;
      const circulate = 230 * (0.4 + 0.6 * s.speed) * ring.spin;
      const r0 = Math.max(1, Math.floor((ring.x - ring.hx - margin) / cell));
      const r1 = Math.min(cols - 2, Math.ceil((ring.x + ring.hx + margin) / cell));
      const c0 = Math.max(1, Math.floor((ring.y - ring.hy - margin) / cell));
      const c1 = Math.min(rows - 2, Math.ceil((ring.y + ring.hy + margin) / cell));
      const rate = 1 - Math.exp(-dt * 6);
      for (let j = c0; j <= c1; j++) {
        for (let i = r0; i <= r1; i++) {
          const k = i + j * cols;
          swarmRectField((i + 0.5) * cell - ring.x, (j + 0.5) * cell - ring.y, ring.hx, ring.hy, ring.corner, field);
          const off = field[0] - (5 + band * 0.5);
          const w = Math.exp(-(off * off) / (margin * margin * 0.35));
          if (w < 0.01) continue;
          flowX[k] += (-field[2] * circulate - flowX[k]) * w * rate;
          flowY[k] += (field[1] * circulate - flowY[k]) * w * rate;
        }
      }
    };

    const flow = (s, dt) => {
      const total = cols * rows;
      for (let j = 1; j < rows - 1; j++) {
        for (let i = 1; i < cols - 1; i++) {
          const k = i + j * cols;
          curl[k] = (flowY[k + 1] - flowY[k - 1] - flowX[k + cols] + flowX[k - cols]) * (0.5 / cell);
        }
      }
      const confine = s.swirl * cell * 9;
      for (let j = 2; j < rows - 2; j++) {
        for (let i = 2; i < cols - 2; i++) {
          const k = i + j * cols;
          const gx = Math.abs(curl[k + 1]) - Math.abs(curl[k - 1]);
          const gy = Math.abs(curl[k + cols]) - Math.abs(curl[k - cols]);
          const len = Math.hypot(gx, gy) + 1e-5;
          flowX[k] += (gy / len) * curl[k] * confine * dt;
          flowY[k] -= (gx / len) * curl[k] * confine * dt;
        }
      }
      lastX.set(flowX);
      lastY.set(flowY);
      const back = dt / cell;
      const fade = Math.exp(-dt / (0.35 + 1.5 * s.swirl));
      for (let j = 1; j < rows - 1; j++) {
        for (let i = 1; i < cols - 1; i++) {
          const k = i + j * cols;
          let x = i - back * lastX[k];
          let y = j - back * lastY[k];
          if (x < 0.5) x = 0.5;
          else if (x > cols - 1.5) x = cols - 1.5;
          if (y < 0.5) y = 0.5;
          else if (y > rows - 1.5) y = rows - 1.5;
          const i0 = x | 0;
          const j0 = y | 0;
          const fx = x - i0;
          const fy = y - j0;
          const a = i0 + j0 * cols;
          flowX[k] =
            ((lastX[a] * (1 - fx) + lastX[a + 1] * fx) * (1 - fy) +
              (lastX[a + cols] * (1 - fx) + lastX[a + cols + 1] * fx) * fy) *
            fade;
          flowY[k] =
            ((lastY[a] * (1 - fx) + lastY[a + 1] * fx) * (1 - fy) +
              (lastY[a + cols] * (1 - fx) + lastY[a + cols + 1] * fx) * fy) *
            fade;
        }
      }
      walls(flowX, 1);
      walls(flowY, 2);
      const h2 = cell * cell;
      for (let j = 1; j < rows - 1; j++) {
        for (let i = 1; i < cols - 1; i++) {
          const k = i + j * cols;
          divergence[k] = (flowX[k + 1] - flowX[k - 1] + flowY[k + cols] - flowY[k - cols]) * (0.5 / cell);
        }
      }
      pressure.fill(0, 0, total);
      walls(divergence, 0);
      for (let step = 0; step < SWARM_PRESSURE_STEPS; step++) {
        for (let j = 1; j < rows - 1; j++) {
          for (let i = 1; i < cols - 1; i++) {
            const k = i + j * cols;
            pressure[k] =
              (pressure[k - 1] + pressure[k + 1] + pressure[k - cols] + pressure[k + cols] - h2 * divergence[k]) * 0.25;
          }
        }
        walls(pressure, 0);
      }
      for (let j = 1; j < rows - 1; j++) {
        for (let i = 1; i < cols - 1; i++) {
          const k = i + j * cols;
          flowX[k] -= (pressure[k + 1] - pressure[k - 1]) * (0.5 / cell);
          flowY[k] -= (pressure[k + cols] - pressure[k - cols]) * (0.5 / cell);
        }
      }
      walls(flowX, 1);
      walls(flowY, 2);
    };

    const crowd = new Int32Array(SWARM_MAX_PARTICLES);
    let crowdHeads = new Int32Array(1);
    let crowdRows = 1;
    const push = (n, h) => {
      const gc = Math.max(1, Math.ceil(view.width / h) + 2);
      const gr = Math.max(1, Math.ceil(view.height / h) + 2);
      if (crowdHeads.length < gc * gr) crowdHeads = new Int32Array(gc * gr);
      crowdHeads.fill(-1, 0, gc * gr);
      crowdRows = gr;
      for (let i = 0; i < n; i++) {
        const cx = clamp(Math.floor(px[i] / h) + 1, 0, gc - 1);
        const cy = clamp(Math.floor(py[i] / h) + 1, 0, gr - 1);
        const key = cy * gc + cx;
        crowd[i] = crowdHeads[key];
        crowdHeads[key] = i;
      }
      return gc;
    };

    const move = (s, dt, ease) => {
      const n = s.count;
      const radius = s.spread;
      const loose = 1 - 0.6 * s.tail;
      const gather = 12 * loose * (0.2 + 0.8 * ease);
      const pull = 30 * loose * (0.2 + 0.8 * ease);
      const band = Math.max(4, radius * 0.16);
      const w = view.width;
      const h = view.height;
      const gap = radius * Math.sqrt(Math.PI / Math.max(n, 1)) * 1.6;
      const repel = 4000;
      const gc = push(n, gap);
      for (let i = 0; i < n; i++) {
        const x = px[i];
        const y = py[i];
        const k = 10 * (1 - 0.6 * s.tail * heft[i]);
        let ax = (sample(flowX, x, y) - vx[i]) * k;
        let ay = (sample(flowY, x, y) - vy[i]) * k;
        const cx = clamp(Math.floor(x / gap) + 1, 0, gc - 1);
        const cy = clamp(Math.floor(y / gap) + 1, 0, crowdRows - 1);
        for (let oy = -1; oy <= 1; oy++) {
          const row = cy + oy;
          if (row < 0 || row >= crowdRows) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const col = cx + ox;
            if (col < 0 || col >= gc) continue;
            for (let j = crowdHeads[row * gc + col]; j !== -1; j = crowd[j]) {
              if (j === i) continue;
              const dx = x - px[j];
              const dy = y - py[j];
              const d2 = dx * dx + dy * dy;
              if (d2 >= gap * gap || d2 < 1e-6) continue;
              const d = Math.sqrt(d2);
              const q = 1 - d / gap;
              ax += (dx / d) * q * q * repel;
              ay += (dy / d) * q * q * repel;
            }
          }
        }
        if (ring.active) {
          swarmRectField(x - ring.x, y - ring.y, ring.hx, ring.hy, ring.corner, field);
          const e = field[0] - (5 + band * home[i] * home[i]);
          const hold = e > 0 ? 70 : 140;
          ax -= field[1] * e * hold;
          ay -= field[2] * e * hold;
        } else {
          const dx = anchor.x - x;
          const dy = anchor.y - y;
          const d = Math.hypot(dx, dy) + 0.001;
          const over = Math.max(0, d - radius);
          ax += (dx / d) * (d * gather + over * pull);
          ay += (dy / d) * (d * gather + over * pull);
        }
        if (introClock >= 1) {
          if (x < 8) ax += (8 - x) * 30;
          else if (x > w - 8) ax -= (x - w + 8) * 30;
          if (y < 8) ay += (8 - y) * 30;
          else if (y > h - 8) ay -= (y - h + 8) * 30;
        }
        const lift = Math.sin(time * bobRate[i] + bob[i]) * radius * (ring.active ? 0.15 : 0.55);
        const az = (lift - pz[i]) * 36 - vz[i] * 9;
        vx[i] += ax * dt;
        vy[i] += ay * dt;
        vz[i] += az * dt;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
        pz[i] += vz[i] * dt;
      }
    };

    const seed = () => {
      const rand = swarmRandom(7);
      for (let i = 0; i < SWARM_MAX_PARTICLES; i++) {
        home[i] = 0.08 + 0.92 * Math.sqrt(rand());
        heft[i] = rand() * rand();
        bob[i] = rand() * Math.PI * 2;
        bobRate[i] = 0.5 + rand() * 1.1;
        grain[i] = 0.55 + rand() * 0.9;
        glint[i] = rand() * 100;
      }
      seeded = true;
    };

    const place = (gathered) => {
      const s = settingsRef.current;
      const rand = swarmRandom(11);
      const reachOut = Math.hypot(view.width, view.height) * 0.5;
      for (let i = 0; i < SWARM_MAX_PARTICLES; i++) {
        const a = rand() * Math.PI * 2;
        const r = gathered ? home[i] * s.spread : (0.35 + 0.65 * Math.sqrt(rand())) * reachOut;
        px[i] = anchor.x + Math.cos(a) * r;
        py[i] = anchor.y + Math.sin(a) * r;
        pz[i] = Math.sin(bob[i]) * s.spread * 0.55;
        vx[i] = 0;
        vy[i] = 0;
        vz[i] = 0;
      }
    };

    const findTarget = () => {
      const s = settingsRef.current;
      if (!s.targets || !pointer.inside) return null;
      const rect = container.getBoundingClientRect();
      const element = document.elementFromPoint(rect.left + pointer.x, rect.top + pointer.y);
      if (!element || !container.contains(element)) return null;
      let match = null;
      try {
        match = element.closest(s.targets);
      } catch {
        match = null;
      }
      return match && container.contains(match) ? match : null;
    };

    const updateAnchor = (s, dt) => {
      const w = view.width;
      const h = view.height;
      if (hovered && hovered.isConnected) {
        const box = hovered.getBoundingClientRect();
        const frame = container.getBoundingClientRect();
        const radius = parseFloat(getComputedStyle(hovered).borderTopLeftRadius) || 0;
        ring.x = box.left - frame.left + box.width / 2;
        ring.y = box.top - frame.top + box.height / 2;
        ring.hx = box.width / 2;
        ring.hy = box.height / 2;
        ring.corner = Math.min(radius, ring.hx, ring.hy);
        if (!ring.active) {
          let turning = 0;
          for (let i = 0; i < s.count; i++) turning += (px[i] - ring.x) * vy[i] - (py[i] - ring.y) * vx[i];
          ring.spin = turning < 0 ? -1 : 1;
        }
        ring.active = true;
      } else {
        ring.active = false;
      }
      let goal = 1;
      if (pointer.inside) {
        anchor.x = pointer.x;
        anchor.y = pointer.y;
      } else if (s.idle === 'gather') {
        anchor.x = w * 0.5;
        anchor.y = h * 0.5;
      } else if (s.idle === 'hide') {
        goal = 0;
      } else {
        anchor.x = w * (0.5 + 0.3 * Math.sin(time * 0.21) + 0.06 * Math.sin(time * 0.53 + 1.7));
        anchor.y = h * (0.5 + 0.24 * Math.sin(time * 0.29 + 0.8) + 0.05 * Math.sin(time * 0.71));
      }
      if (dt > 0) {
        const moveX = clamp((anchor.x - anchor.lastX) / dt, -4000, 4000);
        const moveY = clamp((anchor.y - anchor.lastY) / dt, -4000, 4000);
        const blend = 1 - Math.exp(-dt * 30);
        anchor.moveX += (moveX - anchor.moveX) * blend;
        anchor.moveY += (moveY - anchor.moveY) * blend;
      }
      anchor.lastX = anchor.x;
      anchor.lastY = anchor.y;
      presence += (goal - presence) * (1 - Math.exp(-dt / 0.25));
    };

    const draw = () => {
      const s = settingsRef.current;
      const n = s.count;
      const fade = introClock * introClock * (3 - 2 * introClock) * presence;
      const zr = Math.max(s.spread * 0.55, 10);
      if (sorted !== n) {
        for (let a = 0; a < n; a++) order[a] = a;
        sorted = n;
      }
      for (let a = 1; a < n; a++) {
        const value = order[a];
        const key = pz[value];
        let b = a - 1;
        while (b >= 0 && pz[order[b]] > key) {
          order[b + 1] = order[b];
          b--;
        }
        order[b + 1] = value;
      }
      const flash = burst.age < 1.2 ? Math.exp(-burst.age / 0.3) : 0;
      const front = ping.age * 520;
      let written = 0;
      for (let a = 0; a < n; a++) {
        const i = order[a];
        const near = clamp(pz[i] / zr, -1, 1);
        const scale = 1 + s.depth * 0.6 * near;
        const body = s.size * grain[i] * scale;
        const soft = s.depth * s.size * (s.lightMode ? 0.35 : 1.4) * Math.pow(Math.abs(near), 1.6);
        const flat = Math.hypot(vx[i], vy[i]);
        const dx = flat > 0.001 ? vx[i] / flat : 1;
        const dy = flat > 0.001 ? vy[i] / flat : 0;
        let wave = 0;
        if (ping.age < 1.6) {
          const offset = (Math.hypot(px[i] - ping.x, py[i] - ping.y) - front) / 40;
          wave = Math.exp(-offset * offset) * (1 - ping.age / 1.6);
        }
        const tint = Math.max(clamp((flat - 380) / 900, 0, 1), flash, wave);
        const width = body * (1 + wave * 0.8);
        let length = width + Math.min(flat * s.trail * 0.02, body * 14);
        if (s.shape === 2) length = width * 2.6 + Math.min(flat * s.trail * 0.03, body * 18);
        const twinkle = 0.86 + 0.14 * Math.sin(time * 3.1 + glint[i]);
        const dim = 1 - s.depth * 0.45 * Math.max(0, -near);
        const o = written * 4;
        agentData[o] = px[i];
        agentData[o + 1] = py[i];
        agentData[o + 2] = dx;
        agentData[o + 3] = dy;
        lookData[o] = length;
        lookData[o + 1] = width;
        lookData[o + 2] = clamp(0.95 * dim * (body / (body + soft)) * twinkle * (1 + wave * 0.4), 0, 1) * fade;
        lookData[o + 3] = tint;
        extraData[written * 2] = soft;
        extraData[written * 2 + 1] = s.shape;
        written++;
      }
      if (s.hideCursor && pointer.inside) {
        const o = written * 4;
        agentData[o] = pointer.x;
        agentData[o + 1] = pointer.y;
        agentData[o + 2] = 1;
        agentData[o + 3] = 0;
        lookData[o] = 6;
        lookData[o + 1] = 6;
        lookData[o + 2] = 1;
        lookData[o + 3] = 0;
        extraData[written * 2] = 0;
        extraData[written * 2 + 1] = 0;
        written++;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!s.enabled || !written) return;
      gl.useProgram(shader.program);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, agentBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, agentData, 0, written * 4);
      gl.bindBuffer(gl.ARRAY_BUFFER, lookBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, lookData, 0, written * 4);
      gl.bindBuffer(gl.ARRAY_BUFFER, extraBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, extraData, 0, written * 2);
      gl.uniform2f(u.uView, view.width, view.height);
      gl.uniform3fv(u.uColor, parse(s.color));
      gl.uniform3fv(u.uAccent, parse(s.accentColor));
      gl.uniform1f(u.uRatio, view.ratio);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, written);
      gl.bindVertexArray(null);
    };

    const resize = () => {
      const s = settingsRef.current;
      view.width = Math.max(1, container.clientWidth);
      view.height = Math.max(1, container.clientHeight);
      view.ratio = Math.min(s.dpr || window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(view.width * view.ratio));
      canvas.height = Math.max(1, Math.round(view.height * view.ratio));
      allocate();
      if (!seeded) {
        seed();
        updateAnchor(s, 0);
        if (reduce) {
          anchor.x = view.width / 2;
          anchor.y = view.height / 2;
        }
        anchor.lastX = anchor.x;
        anchor.lastY = anchor.y;
        place(introClock >= 1);
      }
      draw();
      wake();
    };

    const frame = (now) => {
      raf = 0;
      if (!visible || document.hidden) return;
      const s = settingsRef.current;
      const dt = last ? clamp((now - last) / 1000, 0.001, 1 / 30) : 1 / 60;
      last = now;
      if (!s.enabled || reduce) {
        setHidden(false);
        draw();
        return;
      }
      time += dt;
      burst.age += dt;
      ping.age += dt;
      if (introClock < 1) introClock = Math.min(1, introClock + dt / SWARM_INTRO_SECONDS);
      const ease = introClock * introClock * (3 - 2 * introClock);
      hovered = findTarget();
      updateAnchor(s, dt);
      setHidden(s.hideCursor && pointer.inside);
      stir(s, dt, ease);
      flow(s, dt);
      move(s, dt / 2, ease);
      move(s, dt / 2, ease);
      draw();
      raf = requestAnimationFrame(frame);
    };

    function wake() {
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
    }

    const locate = (event) => {
      const rect = container.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      return { x, y, inside: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height };
    };

    const onPointerMove = (event) => {
      const { x, y, inside } = locate(event);
      pointer.x = x;
      pointer.y = y;
      pointer.inside = inside;
    };

    const onPointerDown = (event) => {
      const s = settingsRef.current;
      const { x, y, inside } = locate(event);
      if (!inside || !s.enabled || reduce || s.clickEffect === 'none') return;
      const reachOut = s.spread * 2.2;
      if (s.clickEffect === 'pulse') {
        ping.x = x;
        ping.y = y;
        ping.age = 0;
      } else {
        burst.age = 0;
      }
      const kick = s.clickEffect === 'pulse' ? 160 : 780;
      for (let i = 0; i < s.count; i++) {
        const dx = px[i] - x;
        const dy = py[i] - y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > reachOut) continue;
        const k = (1 - d / reachOut) * kick * (0.6 + 0.4 * grain[i]);
        vx[i] += (dx / d) * k;
        vy[i] += (dy / d) * k;
      }
      if (s.clickEffect === 'pulse') return;
      const twist = 520 * (time % 2 < 1 ? 1 : -1);
      const inv = 1 / (s.spread * s.spread);
      for (let j = 1; j < rows - 1; j++) {
        for (let i = 1; i < cols - 1; i++) {
          const k = i + j * cols;
          const rx = (i + 0.5) * cell - x;
          const ry = (j + 0.5) * cell - y;
          const d2 = rx * rx + ry * ry;
          const w = (Math.sqrt(d2) / s.spread) * Math.exp(-d2 * inv);
          if (w < 0.003) continue;
          const d = Math.sqrt(d2) + 0.001;
          flowX[k] += (-ry / d) * twist * w;
          flowY[k] += (rx / d) * twist * w;
        }
      }
    };

    const onPointerUp = (event) => {
      if (event.pointerType !== 'mouse') pointer.inside = false;
    };

    const onPointerLeave = () => {
      pointer.inside = false;
    };

    const onVisibility = () => {
      last = 0;
      wake();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const intersection = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
      if (visible) {
        last = 0;
        wake();
      }
    });
    intersection.observe(container);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', onVisibility);
    resize();
    wakeRef.current = wake;

    return () => {
      cancelAnimationFrame(raf);
      wakeRef.current = null;
      setHidden(false);
      resizeObserver.disconnect();
      intersection.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      gl.deleteBuffer(cornerBuffer);
      gl.deleteBuffer(agentBuffer);
      gl.deleteBuffer(lookBuffer);
      gl.deleteBuffer(extraBuffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(shader.program);
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  useEffect(() => {
    wakeRef.current?.();
  });

  return (
    <div
      ref={containerRef}
      className={`swarm-cursor${className ? ` ${className}` : ''}`}
      style={style}
      {...rest}
    >
      <canvas ref={canvasRef} className="swarm-cursor-canvas" aria-hidden="true" />
      {children ? <div className="swarm-cursor-content">{children}</div> : null}
    </div>
  );
}

// Physics-simulated Pull Cord Lamp Switch for Night Mode Toggle
const PC_WIDTH = 148;
const PC_HEIGHT = 236;
const PC_ANCHOR = { x: PC_WIDTH / 2 + 22, y: 74 };
const PC_LINKS = 11;
const PC_LINK = 7.6;
const PC_STEP = 1 / 120;
const PC_GRAVITY = 1400;
const PC_DAMPING = 0.992;
const PC_MAX_SPEED = 4;
const PC_BEND_MIN = PC_LINK * 1.9;
const PC_BEND_STIFFNESS = 0.8;
const PC_ITERATIONS = 14;
const PC_CLICK_PULL = 20;
const PC_MAX_STRETCH = 32;
const PC_REST_EPSILON = 0.015;
const PC_REST_STEPS = 24;

function pcDamp(distance, max) {
  return max * (1 - Math.exp(-distance / max));
}

function pcHaptic() {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(8);
  }
}

function pcRelax(chain, a, b, length, bend) {
  const { xs, ys, held } = chain;
  const aFixed = a === 0 || a === held;
  const bFixed = b === held;
  if (aFixed && bFixed) return;
  const dx = xs[b] - xs[a];
  const dy = ys[b] - ys[a];
  const dist = Math.hypot(dx, dy) || 0.0001;
  if (bend && dist >= length) return;
  const diff = ((dist - length) / dist) * (bend ? PC_BEND_STIFFNESS : 1);
  let wa = 0.5;
  if (aFixed) wa = 0;
  else if (bFixed) wa = 1;
  xs[a] += dx * diff * wa;
  ys[a] += dy * diff * wa;
  xs[b] -= dx * diff * (1 - wa);
  ys[b] -= dy * diff * (1 - wa);
}

function pcCordPath(xs, ys) {
  let d = `M${xs[0].toFixed(2)} ${ys[0].toFixed(2)}`;
  for (let i = 1; i < xs.length - 1; i++) {
    const mx = (xs[i] + xs[i + 1]) / 2;
    const my = (ys[i] + ys[i + 1]) / 2;
    d += ` Q${xs[i].toFixed(2)} ${ys[i].toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`;
  }
  const n = xs.length - 1;
  d += ` L${xs[n].toFixed(2)} ${ys[n].toFixed(2)}`;
  return d;
}

function pcRestingChain() {
  const xs = new Float64Array(PC_LINKS + 1);
  const ys = new Float64Array(PC_LINKS + 1);
  for (let i = 0; i <= PC_LINKS; i++) {
    xs[i] = PC_ANCHOR.x;
    ys[i] = PC_ANCHOR.y + i * PC_LINK;
  }
  return { xs, ys };
}

const PC_REST = pcRestingChain();
const PC_REST_PATH = pcCordPath(PC_REST.xs, PC_REST.ys);

function PullCordSwitch({ nightMode, onToggleNightMode }) {
  const [focused, setFocused] = useState(false);
  const [grabbing, setGrabbing] = useState(false);

  const svgRef = useRef(null);
  const cordRef = useRef(null);
  const hitRef = useRef(null);
  const beadRef = useRef(null);

  const sim = useRef({
    xs: Float64Array.from(PC_REST.xs),
    ys: Float64Array.from(PC_REST.ys),
    pxs: Float64Array.from(PC_REST.xs),
    pys: Float64Array.from(PC_REST.ys),
    raf: 0,
    last: 0,
    carry: 0,
    still: 0,
    held: -1,
    targetX: 0,
    targetY: 0,
    armed: true,
    reduceMotion: false,
  });

  const latest = useRef({ nightMode, toggle: onToggleNightMode });
  latest.current = { nightMode, toggle: onToggleNightMode };

  const draw = () => {
    const { xs, ys } = sim.current;
    const d = pcCordPath(xs, ys);
    cordRef.current?.setAttribute('d', d);
    hitRef.current?.setAttribute('d', d);
    const n = PC_LINKS;
    const angle = (Math.atan2(xs[n] - xs[n - 1], ys[n] - ys[n - 1]) * 180) / Math.PI;
    beadRef.current?.setAttribute(
      'transform',
      `translate(${xs[n].toFixed(2)} ${ys[n].toFixed(2)}) rotate(${(-angle).toFixed(2)})`
    );
  };

  const integrate = () => {
    const s = sim.current;
    const { xs, ys, pxs, pys } = s;
    let moved = 0;
    for (let i = 1; i <= PC_LINKS; i++) {
      if (i === s.held) continue;
      let vx = (xs[i] - pxs[i]) * PC_DAMPING;
      let vy = (ys[i] - pys[i]) * PC_DAMPING;
      const speed = Math.hypot(vx, vy);
      if (speed > PC_MAX_SPEED) {
        vx *= PC_MAX_SPEED / speed;
        vy *= PC_MAX_SPEED / speed;
      }
      pxs[i] = xs[i];
      pys[i] = ys[i];
      xs[i] += vx;
      ys[i] += vy + PC_GRAVITY * PC_STEP * PC_STEP;
      moved = Math.max(moved, Math.abs(vx) + Math.abs(vy));
    }
    if (s.held > 0) {
      const i = s.held;
      moved = Math.max(moved, Math.abs(s.targetX - xs[i]) + Math.abs(s.targetY - ys[i]));
      pxs[i] = xs[i];
      pys[i] = ys[i];
      xs[i] = s.targetX;
      ys[i] = s.targetY;
    }
    return moved;
  };

  const constrain = () => {
    const s = sim.current;
    for (let k = 0; k < PC_ITERATIONS; k++) {
      for (let i = 0; i < PC_LINKS; i++) {
        pcRelax(s, i, i + 1, PC_LINK, false);
      }
      for (let i = 0; i + 2 <= PC_LINKS; i++) {
        pcRelax(s, i, i + 2, PC_BEND_MIN, true);
      }
    }
  };

  const tick = (now) => {
    const s = sim.current;
    s.raf = 0;
    const elapsed = s.last ? Math.min((now - s.last) / 1000, 0.05) : PC_STEP;
    s.last = now;
    s.carry += elapsed;
    let moved = 0;
    while (s.carry >= PC_STEP) {
      const m = integrate();
      constrain();
      moved = Math.max(moved, m);
      s.carry -= PC_STEP;
    }
    draw();
    s.still = moved < PC_REST_EPSILON ? s.still + 1 : 0;
    if (s.held > 0 || s.still < PC_REST_STEPS) {
      s.raf = requestAnimationFrame(tick);
    } else {
      s.last = 0;
    }
  };

  const wake = () => {
    const s = sim.current;
    s.still = 0;
    if (!s.raf) {
      s.raf = requestAnimationFrame(tick);
    }
  };

  useEffect(() => {
    const s = sim.current;
    s.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return () => cancelAnimationFrame(s.raf);
  }, []);

  const localPoint = (event) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * PC_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * PC_HEIGHT,
    };
  };

  const reach = (index, x, y) => {
    const dx = x - PC_ANCHOR.x;
    const dy = y - PC_ANCHOR.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    const length = index * PC_LINK;
    if (dist <= length) {
      return { x, y, pull: 0 };
    }
    const allowed = length + pcDamp(dist - length, PC_MAX_STRETCH);
    return {
      x: PC_ANCHOR.x + (dx / dist) * allowed,
      y: PC_ANCHOR.y + (dy / dist) * allowed,
      pull: dy > 0 ? (allowed - length) * (dy / dist) : 0,
    };
  };

  const handlePointerDown = (event) => {
    const s = sim.current;
    if (s.held > 0) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    const point = localPoint(event);
    let nearest = PC_LINKS;
    let best = Number.POSITIVE_INFINITY;
    for (let i = 1; i <= PC_LINKS; i++) {
      const d = Math.hypot(s.xs[i] - point.x, s.ys[i] - point.y);
      if (d < best) {
        best = d;
        nearest = i;
      }
    }
    svgRef.current?.setPointerCapture(event.pointerId);
    s.held = nearest;
    s.targetX = s.xs[nearest];
    s.targetY = s.ys[nearest];
    s.armed = true;
    setGrabbing(true);
    wake();
  };

  const handlePointerMove = (event) => {
    const s = sim.current;
    if (s.held < 0) return;
    const point = localPoint(event);
    const target = reach(s.held, point.x, point.y);
    s.targetX = target.x;
    s.targetY = target.y;
    if (s.armed && target.pull > PC_CLICK_PULL) {
      s.armed = false;
      pcHaptic();
      latest.current.toggle(!latest.current.nightMode);
    } else if (!s.armed && target.pull < PC_CLICK_PULL * 0.4) {
      s.armed = true;
    }
    wake();
  };

  const handlePointerUp = () => {
    const s = sim.current;
    if (s.held < 0) return;
    s.held = -1;
    setGrabbing(false);
    if (s.reduceMotion) {
      s.xs.set(PC_REST.xs);
      s.ys.set(PC_REST.ys);
      s.pxs.set(PC_REST.xs);
      s.pys.set(PC_REST.ys);
      draw();
      return;
    }
    wake();
  };

  const handleKeyToggle = () => {
    onToggleNightMode(!nightMode);
    const s = sim.current;
    if (!s.reduceMotion) {
      s.pys[PC_LINKS] = s.ys[PC_LINKS] - 5;
      wake();
    }
  };

  const lampLit = !nightMode;

  return (
    <div className="pull-cord-dock" aria-label="Theme Pull Cord">
      <svg
        aria-hidden="true"
        className={`pull-cord-svg${grabbing ? ' is-grabbing' : ''}`}
        height={PC_HEIGHT}
        onLostPointerCapture={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        ref={svgRef}
        viewBox={`0 0 ${PC_WIDTH} ${PC_HEIGHT}`}
        width={PC_WIDTH}
      >
        {/* Soft warm glow halo when lamp is on */}
        {lampLit && (
          <circle
            cx={PC_WIDTH / 2}
            cy="78"
            r="34"
            fill="#FDC836"
            fillOpacity="0.28"
          />
        )}

        {/* Ceiling wire and lamp shade */}
        <line
          stroke={nightMode ? '#94a3b8' : '#1a1a1a'}
          strokeWidth="2.5"
          x1={PC_WIDTH / 2}
          x2={PC_WIDTH / 2}
          y1="0"
          y2="38"
        />
        <path
          fill={nightMode ? '#334155' : '#1a1a1a'}
          d={`M${PC_WIDTH / 2 - 10} 38 h20 l26 34 q2 3 -2 3 h-68 q-4 0 -2 -3 Z`}
        />
        {/* Bulb */}
        <path
          fill={lampLit ? '#FDC836' : '#475569'}
          d={`M${PC_WIDTH / 2 - 11} 75 a11 10 0 0 0 22 0 Z`}
        />

        {/* Visible cord */}
        <path
          d={PC_REST_PATH}
          fill="none"
          ref={cordRef}
          stroke={nightMode ? '#e2e8f0' : '#4a354f'}
          strokeLinecap="round"
          strokeWidth="2.2"
        />

        {/* Wider hit stroke for easy grabbing */}
        <path
          className="pull-cord-grab"
          d={PC_REST_PATH}
          fill="none"
          onPointerDown={handlePointerDown}
          pointerEvents="stroke"
          ref={hitRef}
          stroke="transparent"
          strokeWidth="26"
        />

        {/* Tactile wooden/glowing bead handle */}
        <g
          className="pull-cord-grab"
          onPointerDown={handlePointerDown}
          ref={beadRef}
          transform={`translate(${PC_ANCHOR.x} ${PC_ANCHOR.y + PC_LINKS * PC_LINK})`}
        >
          <circle fill="transparent" r="22" />
          {focused && (
            <rect
              fill="none"
              height="32"
              rx="10"
              stroke={nightMode ? '#FDC836' : '#1a1a1a'}
              strokeWidth="2"
              width="22"
              x="-11"
              y="-5"
            />
          )}
          <rect
            fill={nightMode ? '#FDC836' : '#FF8A4C'}
            stroke="#1a1a1a"
            strokeWidth="2"
            height="20"
            rx="6"
            width="12"
            x="-6"
            y="0"
          />
          <circle cx="0" cy="6" r="2" fill="#ffffff" fillOpacity="0.7" />
        </g>
      </svg>

      <button
        aria-checked={nightMode}
        aria-label={nightMode ? 'Switch to Day Mode' : 'Pull cord for Night Mode'}
        className="pull-cord-badge"
        onBlur={() => setFocused(false)}
        onClick={handleKeyToggle}
        onFocus={(event) => setFocused(event.currentTarget.matches(':focus-visible'))}
        role="switch"
        type="button"
      >
        <span>{nightMode ? '🌙 Night' : '☀️ Pull'}</span>
      </button>
    </div>
  );
}

// Illustrated Starry Night Sky Background Layer
const NIGHT_STARS = [
  { x: 6, y: 12, r: 2.2, delay: 0.1, dur: 2.6, fourPoint: true },
  { x: 14, y: 24, r: 1.5, delay: 0.8, dur: 3.1, fourPoint: false },
  { x: 22, y: 9, r: 2.6, delay: 1.4, dur: 2.8, fourPoint: true },
  { x: 31, y: 19, r: 1.4, delay: 0.4, dur: 3.5, fourPoint: false },
  { x: 39, y: 8, r: 1.9, delay: 1.9, dur: 2.4, fourPoint: false },
  { x: 47, y: 22, r: 2.8, delay: 0.6, dur: 3.2, fourPoint: true },
  { x: 55, y: 11, r: 1.6, delay: 1.1, dur: 2.9, fourPoint: false },
  { x: 63, y: 27, r: 2.3, delay: 0.2, dur: 3.4, fourPoint: true },
  { x: 71, y: 14, r: 1.5, delay: 1.7, dur: 2.5, fourPoint: false },
  { x: 79, y: 21, r: 2.7, delay: 0.9, dur: 3.0, fourPoint: true },
  { x: 88, y: 10, r: 1.8, delay: 1.3, dur: 2.7, fourPoint: false },
  { x: 94, y: 26, r: 2.4, delay: 0.5, dur: 3.3, fourPoint: true },
  { x: 9, y: 42, r: 1.7, delay: 1.6, dur: 2.8, fourPoint: false },
  { x: 19, y: 54, r: 2.5, delay: 0.3, dur: 3.1, fourPoint: true },
  { x: 28, y: 38, r: 1.4, delay: 1.2, dur: 2.6, fourPoint: false },
  { x: 43, y: 44, r: 2.1, delay: 0.7, dur: 3.5, fourPoint: false },
  { x: 58, y: 39, r: 2.6, delay: 1.5, dur: 2.9, fourPoint: true },
  { x: 68, y: 49, r: 1.6, delay: 0.4, dur: 3.2, fourPoint: false },
  { x: 82, y: 41, r: 2.5, delay: 1.8, dur: 2.7, fourPoint: true },
  { x: 92, y: 48, r: 1.5, delay: 1.0, dur: 3.0, fourPoint: false },
  { x: 12, y: 72, r: 2.2, delay: 0.6, dur: 2.8, fourPoint: true },
  { x: 25, y: 81, r: 1.6, delay: 1.4, dur: 3.4, fourPoint: false },
  { x: 49, y: 74, r: 2.4, delay: 0.2, dur: 2.6, fourPoint: true },
  { x: 74, y: 78, r: 1.8, delay: 1.1, dur: 3.1, fourPoint: false },
  { x: 89, y: 71, r: 2.5, delay: 0.8, dur: 2.9, fourPoint: true },
];

function NightSkyIllustration({ active }) {
  return (
    <div className={`night-sky-layer${active ? ' is-active' : ''}`} aria-hidden="true">
      <svg
        viewBox="0 0 1000 650"
        preserveAspectRatio="xMidYMid slice"
        width="100%"
        height="100%"
      >
        <defs>
          <radialGradient id="moonGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFF5B8" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#FDC836" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#FDC836" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Soft nebula clouds */}
        <ellipse cx="220" cy="150" rx="220" ry="90" fill="#7c3aed" fillOpacity="0.16" />
        <ellipse cx="760" cy="210" rx="260" ry="110" fill="#3b82f6" fillOpacity="0.15" />

        {/* Illustrated glowing crescent moon */}
        <g transform="translate(815, 118)">
          <circle cx="0" cy="0" r="88" fill="url(#moonGlow)" />
          <path
            d="M -12 -34 A 36 36 0 1 0 32 18 A 28 28 0 1 1 -12 -34 Z"
            fill="#FFF3B0"
          />
          <circle cx="-18" cy="-4" r="3" fill="#FDE047" fillOpacity="0.55" />
          <circle cx="-8" cy="14" r="4.5" fill="#FDE047" fillOpacity="0.45" />
        </g>

        {/* Twinkling stars */}
        {NIGHT_STARS.map((star, idx) => {
          const cx = star.x * 10;
          const cy = star.y * 6.5;
          const s = star.r * 2.4;
          return (
            <g
              key={idx}
              className="night-star"
              style={{
                animationDelay: `${star.delay}s`,
                animationDuration: `${star.dur}s`,
              }}
            >
              {star.fourPoint ? (
                <path
                  d={`M ${cx} ${cy - s * 2.2} Q ${cx} ${cy} ${cx + s * 2.2} ${cy} Q ${cx} ${cy} ${cx} ${cy + s * 2.2} Q ${cx} ${cy} ${cx - s * 2.2} ${cy} Q ${cx} ${cy} ${cx} ${cy - s * 2.2} Z`}
                  fill="#FFF8D6"
                />
              ) : (
                <circle cx={cx} cy={cy} r={star.r * 1.3} fill="#FFFFFF" />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// WebGL2 CircularGallery Component
function CircularGallery({
  items,
  bend = 3,
  textColor = '#ffffff',
  borderRadius = 0.05,
  font = CG_DEFAULT_FONT,
  fontUrl,
  scrollSpeed = 2,
  scrollEase = 0.05,
  itemSize = 1,
  itemAspect = 0.78,
  gap = 0.26,
  wave = 1,
  fadeEdges = 0.12,
  shadow = 0.25,
  grayscale = false,
  showTitles = true,
  snap = true,
  autoScroll = 0,
  openOnClick = true,
  intro = true,
  onItemClick,
  onActiveChange,
  dpr,
  className = '',
  style,
  ...rest
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const labelsRef = useRef(null);
  const captionRef = useRef(null);
  const buttonsRef = useRef([]);
  const engineRef = useRef(null);
  const fontRef = useRef(font);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const list = Array.isArray(items) && items.length ? items : ALPHABET_GALLERY_ITEMS;
  const settings = {
    items: list,
    bend,
    textColor,
    borderRadius: clamp(borderRadius, 0, 0.5),
    scrollSpeed: Math.max(0, scrollSpeed),
    scrollEase: clamp(scrollEase, 0.001, 1),
    itemSize: clamp(itemSize, 0.2, 2),
    itemAspect: clamp(itemAspect, 0.2, 5),
    gap: Math.max(0, gap),
    wave: Math.max(0, wave),
    fadeEdges: clamp(fadeEdges, 0, 0.5),
    shadow: clamp(shadow, 0, 1),
    grayscale,
    showTitles,
    snap,
    autoScroll,
    openOnClick,
    intro,
    onItemClick,
    onActiveChange,
    dpr,
  };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    let alive = true;
    fontRef.current = font;
    cgResolveFont(font, fontUrl).then((resolved) => {
      if (!alive) return;
      fontRef.current = resolved;
      engineRef.current?.wake();
    });
    return () => {
      alive = false;
    };
  }, [font, fontUrl]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const labelLayer = labelsRef.current;
    const caption = captionRef.current;
    const gl = canvas?.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!container || !canvas || !labelLayer || !caption || !gl) return undefined;

    const program = cgLink(gl);
    if (!program) return undefined;
    const u = program.uniforms;

    const vertices = [];
    for (let y = 0; y <= CG_SEGMENTS_Y; y++) {
      for (let x = 0; x <= CG_SEGMENTS_X; x++) vertices.push(x / CG_SEGMENTS_X - 0.5, y / CG_SEGMENTS_Y - 0.5);
    }
    const indices = [];
    for (let y = 0; y < CG_SEGMENTS_Y; y++) {
      for (let x = 0; x < CG_SEGMENTS_X; x++) {
        const a = y * (CG_SEGMENTS_X + 1) + x;
        const b = a + 1;
        const c = a + CG_SEGMENTS_X + 1;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    const blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));

    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const colorCache = new Map();
    const parse = (value) => {
      const key = String(value);
      if (colorCache.has(key)) return colorCache.get(key);
      let rgb = [1, 1, 1];
      if (probe) {
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = '#ffffff';
        probe.fillStyle = key;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
        rgb = [r / 255, g / 255, b / 255];
      }
      colorCache.set(key, rgb);
      return rgb;
    };

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const textures = new Map();
    const view = { width: 1, height: 1, ratio: 1 };
    const state = {
      scroll: 0,
      target: 0,
      velocity: 0,
      open: 0,
      openTarget: 0,
      intro: settingsRef.current.intro && !reduce ? 0 : 1,
      waveTime: 0,
      ring: 0,
      keyboard: false,
      hovered: null,
      hover: new Map(),
      focus: new Map(),
      drag: null,
      lastInput: 0,
      active: 0,
      spacing: 1,
    };
    let cards = [];
    let pool = [];
    let raf = 0;
    let last = 0;
    let visible = true;
    let snapTimer = 0;
    let lastItems = null;
    let typing = false;

    const textureFor = (url) => {
      const existing = textures.get(url);
      if (existing) return existing;
      const entry = { texture: null, aspect: 1, ready: 0, loaded: false };
      textures.set(url, entry);
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.decoding = 'async';
      image.onload = () => {
        if (!textures.has(url)) return;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (anisotropy) {
          const max = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
          gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
        }
        entry.texture = texture;
        entry.aspect = image.naturalWidth / Math.max(1, image.naturalHeight);
        entry.loaded = true;
        wake();
      };
      image.src = url;
      return entry;
    };

    const prune = (itemList) => {
      const keep = new Set(itemList.map((item) => item.image));
      textures.forEach((entry, url) => {
        if (keep.has(url)) return;
        if (entry.texture) gl.deleteTexture(entry.texture);
        textures.delete(url);
      });
    };

    const measure = () => {
      const s = settingsRef.current;
      const height = 0.6 * view.height * s.itemSize;
      const width = height * s.itemAspect;
      const scale = Math.min(1, (view.width * 0.82) / width);
      return { w: width * scale, h: height * scale, spacing: width * scale * (1 + s.gap) };
    };

    const arcOf = (x) => {
      const s = settingsRef.current;
      if (!s.bend) return { y: 0, angle: 0 };
      const depth = (Math.abs(s.bend) * view.height) / CG_WORLD_HEIGHT;
      const half = Math.max(view.width, view.height * 1.9) / 2;
      const radius = (half * half + depth * depth) / (2 * depth);
      const reach = Math.min(Math.abs(x), half, radius * 0.999);
      const arc = radius - Math.sqrt(radius * radius - reach * reach);
      const angle = Math.sign(x) * Math.asin(reach / radius);
      return s.bend > 0 ? { y: -arc, angle: -angle } : { y: arc, angle };
    };

    const captionSize = () => clamp(view.height * 0.045, 15, 22);

    const ensurePool = (spacing) => {
      const size = Math.ceil(view.width / Math.max(spacing, 1)) + 8;
      if (pool.length === size) return;
      labelLayer.replaceChildren();
      pool = Array.from({ length: size }, () => {
        const el = document.createElement('span');
        el.className = CG_CLASSES.label;
        el.style.opacity = '0';
        labelLayer.appendChild(el);
        return { el, slot: null, font: '', text: '' };
      });
    };

    const layout = () => {
      const s = settingsRef.current;
      const itemList = s.items;
      const count = itemList.length;
      const { w, h, spacing } = measure();
      state.spacing = spacing;
      const introEase = 1 - Math.pow(1 - state.intro, 3);
      const scroll = state.scroll + (1 - introEase) * spacing * 1.6;
      const margin = Math.max(20, Math.min(view.width, view.height) * 0.06);
      const baseLabel = h * 0.072 * cgFontScale(fontRef.current);
      const openFrame = (item) => {
        const aspect = textureFor(item.image).aspect || w / h;
        const titleSpace = item.text && s.showTitles ? captionSize() * 2.4 : 0;
        const captionSpace = titleSpace + (item.description ? 52 : 0);
        const width = Math.min(view.width - margin * 2, (view.height - margin * 2 - captionSpace) * aspect);
        return { width, height: width / aspect, y: captionSpace / 2, titleSpace };
      };
      const activeFrame = openFrame(itemList[cgWrap(state.active, count)]);
      const spread = Math.max(0, activeFrame.width / 2 - w / 2);
      const activeX = state.active * spacing - scroll;
      const first = Math.floor((scroll - view.width / 2 - spacing * 2) / spacing);
      const lastSlot = Math.ceil((scroll + view.width / 2 + spacing * 2) / spacing);
      const next = [];
      let lead = null;
      for (let slot = first; slot <= lastSlot; slot++) {
        const index = cgWrap(slot, count);
        const item = itemList[index];
        const entry = textureFor(item.image);
        const focus = cgEase(state.focus.get(slot) || 0);
        let x = slot * spacing - scroll;
        x += Math.sign(x - activeX) * state.open * (1 - focus) * spread;
        const arc = arcOf(x);
        const frame = focus > 0 ? openFrame(item) : activeFrame;
        const order = Math.abs(slot * spacing - state.scroll) / spacing;
        const shown = cgEase(clamp(state.intro * 2.2 - order * 0.22, 0, 1));
        const hover = state.hover.get(slot) || 0;
        const lift = 1 + hover * 0.04 * (1 - focus);
        const card = {
          slot,
          index,
          item,
          entry,
          x: cgMix(x, 0, focus),
          y: cgMix(arc.y, frame.y, focus) - (1 - shown) * h * 0.18,
          angle: arc.angle * (1 - focus),
          w: cgMix(w, frame.width, focus) * lift,
          h: cgMix(h, frame.height, focus) * lift,
          radius: s.borderRadius * Math.min(w, h),
          alpha: shown * cgMix(1, 0.12, state.open * (1 - focus)),
          dim: state.open * (1 - focus) * 0.4,
          gray: s.grayscale ? 1 - Math.max(hover, focus, slot === state.active ? state.ring : 0) : 0,
          focus,
          labelAlpha: cgMix(1 - state.open, 1, focus),
          labelSize: cgMix(baseLabel, captionSize(), focus),
          frame,
        };
        if (!lead || focus > lead.focus) lead = card;
        next.push(card);
      }
      next.sort((a, b) => a.focus - b.focus || Math.abs(b.x) - Math.abs(a.x));
      cards = next;
      const frame = lead && lead.focus > 0 ? lead.frame : activeFrame;
      return { w, h, spacing, openH: frame.height, openY: frame.y, titleSpace: frame.titleSpace };
    };

    const draw = (metrics) => {
      const s = settingsRef.current;
      const ratio = view.ratio;
      const speed = Math.min(Math.abs(state.velocity) / Math.max(metrics.spacing * 4, 1), 1);
      const wavePx = reduce ? 0 : s.wave * speed * view.height * 0.08 * ratio;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(program.program);
      gl.bindVertexArray(vao);
      gl.uniform2f(u.uResolution, canvas.width, canvas.height);
      gl.uniform1f(u.uFocal, view.height * 1.207 * ratio);
      gl.uniform1f(u.uWaveTime, state.waveTime);
      gl.uniform1f(u.uFade, s.fadeEdges);
      gl.uniform3fv(u.uPlaceholder, parse(s.textColor));
      gl.uniform3fv(u.uRingColor, parse(s.textColor));
      gl.uniform1f(u.uRingWidth, 2 * ratio);
      gl.uniform1f(u.uRingGap, 5 * ratio);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(u.uTexture, 0);
      const count = CG_SEGMENTS_X * CG_SEGMENTS_Y * 6;
      const blur = Math.max(10, metrics.h * 0.09) * ratio;
      const place = (card) => {
        gl.uniform2f(u.uCenter, card.x * ratio, card.y * ratio);
        gl.uniform2f(u.uSize, card.w * ratio, card.h * ratio);
        gl.uniform1f(u.uAngle, card.angle);
        gl.uniform1f(u.uRadius, Math.min(card.radius, card.w / 2, card.h / 2) * ratio);
        gl.uniform1f(u.uWave, wavePx * (1 - card.focus));
        gl.uniform1f(u.uAlpha, card.alpha);
      };
      if (s.shadow > 0) {
        gl.uniform1f(u.uShadow, s.shadow);
        gl.uniform1f(u.uBlur, blur);
        gl.uniform2f(u.uShadowOffset, 0, -blur * 0.45);
        gl.uniform1f(u.uPad, blur * 1.6);
        gl.bindTexture(gl.TEXTURE_2D, blank);
        cards.forEach((card) => {
          place(card);
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
        });
      }
      gl.uniform1f(u.uShadow, 0);
      gl.uniform1f(u.uPad, 10 * ratio);
      cards.forEach((card) => {
        place(card);
        const entry = card.entry;
        gl.bindTexture(gl.TEXTURE_2D, entry.texture || blank);
        gl.uniform1f(u.uImageAspect, entry.aspect);
        gl.uniform1f(u.uReady, entry.ready);
        gl.uniform1f(u.uGray, card.gray);
        gl.uniform1f(u.uDim, card.dim);
        gl.uniform1f(u.uRing, card.slot === state.active ? state.ring * (1 - card.focus) : 0);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      });
    };

    const placeLabels = (metrics) => {
      const s = settingsRef.current;
      ensurePool(metrics.spacing);
      const used = new Set();
      const font = fontRef.current;
      const fade = (value) => {
        if (s.fadeEdges <= 0) return 1;
        const t = clamp(value / s.fadeEdges, 0, 1);
        return t * t * t * (t * (t * 6 - 15) + 10);
      };
      if (s.showTitles) {
        cards.forEach((card) => {
          if (!card.item.text) return;
          const entry = pool[cgWrap(card.slot, pool.length)];
          used.add(entry);
          if (entry.slot !== card.slot || entry.text !== card.item.text) {
            entry.slot = card.slot;
            entry.text = card.item.text;
            entry.el.textContent = card.item.text;
          }
          if (entry.font !== font) {
            entry.font = font;
            entry.el.style.font = font;
          }
          const size = card.labelSize;
          const offset = card.h / 2 + size * 1.1;
          const x = card.x + Math.sin(card.angle) * offset;
          const y = card.y - Math.cos(card.angle) * offset;
          const cssX = view.width / 2 + x;
          const cssY = view.height / 2 - y;
          const edge = fade(cssX / view.width) * fade(1 - cssX / view.width);
          entry.el.style.fontSize = `${size}px`;
          entry.el.style.color = s.textColor;
          entry.el.style.transform = `translate(${cssX}px, ${cssY}px) translate(-50%, -50%) rotate(${-card.angle}rad)`;
          entry.el.style.opacity = String(card.alpha * card.labelAlpha * cgMix(edge, 1, card.focus));
        });
      }
      pool.forEach((entry) => {
        if (used.has(entry)) return;
        if (entry.el.style.opacity !== '0') entry.el.style.opacity = '0';
      });
      const top = view.height / 2 - (metrics.openY - metrics.openH / 2) + metrics.titleSpace + 4;
      caption.style.transform = `translate(-50%, ${top}px)`;
      caption.style.opacity = String(cgEase(clamp((state.open - 0.5) / 0.5, 0, 1)));
      caption.style.color = s.textColor;
      if (caption.dataset.font !== font) {
        caption.dataset.font = font;
        caption.style.font = font;
        caption.style.fontWeight = '400';
      }
      caption.style.fontSize = `${captionSize() * 0.8}px`;
    };

    const nearest = () => Math.round(state.target / Math.max(state.spacing, 1));

    const setSlot = (slot, announce = true) => {
      const s = settingsRef.current;
      state.target = slot * state.spacing;
      if (slot !== state.active) {
        state.active = slot;
        const index = cgWrap(slot, s.items.length);
        if (announce) setActive(index);
        s.onActiveChange?.(index);
      }
      wake();
    };

    const openSlot = (slot) => {
      setSlot(slot);
      state.openTarget = 1;
      setOpen(true);
      wake();
    };

    const close = () => {
      state.openTarget = 0;
      setOpen(false);
      wake();
    };

    const frame = (now) => {
      raf = 0;
      if (resizePending) {
        resizePending = false;
        applyResize();
      }
      if (!visible || document.hidden) return;
      const s = settingsRef.current;
      const dt = last ? clamp((now - last) / 1000, 0.0005, 0.05) : 1 / 60;
      last = now;
      if (s.items !== lastItems) {
        lastItems = s.items;
        prune(s.items);
        s.items.forEach((item) => textureFor(item.image));
      }
      const idle = now - state.lastInput > 1800;
      const auto =
        s.autoScroll &&
        !reduce &&
        !state.drag &&
        state.open < 0.01 &&
        state.hovered === null &&
        !state.keyboard &&
        idle;
      if (auto) state.target += s.autoScroll * state.spacing * 0.25 * dt;
      const follow = reduce ? 1 : 1 - Math.pow(1 - s.scrollEase, dt * 60);
      const before = state.scroll;
      state.scroll += (state.target - state.scroll) * follow;
      if (Math.abs(state.target - state.scroll) < 0.05) state.scroll = state.target;
      const velocity = (state.scroll - before) / dt;
      state.velocity += (velocity - state.velocity) * (1 - Math.exp(-dt / 0.08));
      if (Math.abs(state.velocity) < 0.5) state.velocity = 0;
      state.waveTime += dt * 2.4;
      const openFollow = reduce ? 1 : 1 - Math.exp(-dt / 0.14);
      state.open += (state.openTarget - state.open) * openFollow;
      if (Math.abs(state.openTarget - state.open) < 0.001) state.open = state.openTarget;
      state.ring += ((state.keyboard ? 1 : 0) - state.ring) * (1 - Math.exp(-dt / 0.1));
      if (Math.abs((state.keyboard ? 1 : 0) - state.ring) < 0.002) state.ring = state.keyboard ? 1 : 0;
      if (state.intro < 1) state.intro = Math.min(1, state.intro + dt / CG_INTRO_SECONDS);
      let settling = false;
      state.hover.forEach((value, slot) => {
        const goal = slot === state.hovered ? 1 : 0;
        const next = value + (goal - value) * (1 - Math.exp(-dt / 0.12));
        if (Math.abs(goal - next) < 0.002) {
          if (goal === 0) state.hover.delete(slot);
          else state.hover.set(slot, 1);
        } else {
          state.hover.set(slot, next);
          settling = true;
        }
      });
      if (state.openTarget > 0 && !state.focus.has(state.active)) state.focus.set(state.active, 0);
      state.focus.forEach((value, slot) => {
        const goal = state.openTarget > 0 && slot === state.active ? 1 : 0;
        const next = reduce ? goal : value + (goal - value) * (1 - Math.exp(-dt / 0.16));
        if (Math.abs(goal - next) < 0.001) {
          if (goal === 0) state.focus.delete(slot);
          else state.focus.set(slot, 1);
        } else {
          state.focus.set(slot, next);
          settling = true;
        }
      });
      textures.forEach((entry) => {
        if (!entry.loaded || entry.ready >= 1) return;
        entry.ready = reduce ? 1 : Math.min(1, entry.ready + dt / 0.45);
        settling = true;
      });
      const slot = auto ? Math.round(state.scroll / Math.max(state.spacing, 1)) : nearest();
      if (slot !== state.active && !state.drag) {
        state.active = slot;
        const index = cgWrap(slot, s.items.length);
        setActive(index);
        s.onActiveChange?.(index);
      }
      const metrics = layout();
      draw(metrics);
      placeLabels(metrics);
      const moving =
        (s.autoScroll && !reduce) ||
        state.scroll !== state.target ||
        state.velocity !== 0 ||
        state.open !== state.openTarget ||
        state.intro < 1 ||
        (state.ring !== 0 && state.ring !== 1) ||
        settling;
      if (moving) raf = requestAnimationFrame(frame);
      else last = 0;
    };

    function wake() {
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
    }

    let resizePending = false;
    const applyResize = () => {
      const s = settingsRef.current;
      view.width = Math.max(1, container.clientWidth);
      view.height = Math.max(1, container.clientHeight);
      view.ratio = Math.min(s.dpr || window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(view.width * view.ratio));
      canvas.height = Math.max(1, Math.round(view.height * view.ratio));
      const before = state.spacing;
      const { spacing } = measure();
      if (before > 1 && spacing !== before) {
        state.scroll = (state.scroll / before) * spacing;
        state.target = (state.target / before) * spacing;
      }
      state.spacing = spacing;
    };

    const resize = () => {
      resizePending = true;
      wake();
    };

    const point = (event) => {
      const rect = container.getBoundingClientRect();
      return { x: event.clientX - rect.left - rect.width / 2, y: rect.height / 2 - (event.clientY - rect.top) };
    };

    const hit = ({ x, y }) => {
      for (let i = cards.length - 1; i >= 0; i--) {
        const card = cards[i];
        if (card.alpha < 0.05) continue;
        const dx = x - card.x;
        const dy = y - card.y;
        const c = Math.cos(-card.angle);
        const s = Math.sin(-card.angle);
        const lx = c * dx - s * dy;
        const ly = s * dx + c * dy;
        if (Math.abs(lx) <= card.w / 2 && Math.abs(ly) <= card.h / 2) return card;
      }
      return null;
    };

    const setPointer = (card) => {
      const slot = card ? card.slot : null;
      if (slot !== state.hovered) {
        state.hovered = slot;
        if (slot !== null && !state.hover.has(slot)) state.hover.set(slot, 0);
        wake();
      }
      if (card) container.setAttribute('data-pointer', '');
      else container.removeAttribute('data-pointer');
    };

    const snapNow = () => {
      const s = settingsRef.current;
      if (!s.snap && state.open < 0.5) return;
      setSlot(nearest());
    };

    const onPointerDown = (event) => {
      if (event.button !== 0 || event.target.closest('[data-gallery-close]')) return;
      const p = point(event);
      state.drag = {
        id: event.pointerId,
        x0: event.clientX,
        y0: event.clientY,
        start: state.target,
        moved: false,
        samples: [],
        p,
      };
      state.lastInput = performance.now();
      wake();
    };

    const onPointerMove = (event) => {
      const drag = state.drag;
      if (drag && drag.id === event.pointerId) {
        const dx = event.clientX - drag.x0;
        const dy = event.clientY - drag.y0;
        if (!drag.moved && Math.hypot(dx, dy) > 6) {
          if (Math.abs(dy) > Math.abs(dx) && event.pointerType !== 'mouse') {
            state.drag = null;
            return;
          }
          drag.moved = true;
          container.setPointerCapture?.(event.pointerId);
          container.setAttribute('data-dragging', '');
          setPointer(null);
        }
        if (drag.moved) {
          state.target = drag.start - dx * (settingsRef.current.scrollSpeed / 2);
          drag.samples.push({ x: event.clientX, t: performance.now() });
          if (drag.samples.length > 6) drag.samples.shift();
          state.lastInput = performance.now();
          wake();
        }
        return;
      }
      if (event.pointerType === 'mouse') setPointer(hit(point(event)));
    };

    const onPointerUp = (event) => {
      const drag = state.drag;
      if (!drag || drag.id !== event.pointerId) return;
      state.drag = null;
      container.removeAttribute('data-dragging');
      if (container.hasPointerCapture?.(event.pointerId)) container.releasePointerCapture(event.pointerId);
      if (drag.moved) {
        const samples = drag.samples;
        if (samples.length > 1) {
          const a = samples[0];
          const b = samples[samples.length - 1];
          const span = Math.max(b.t - a.t, 16);
          const speed = ((b.x - a.x) / span) * 1000;
          state.target -= speed * 0.18 * (settingsRef.current.scrollSpeed / 2);
        }
        snapNow();
        return;
      }
      const card = hit(drag.p);
      const s = settingsRef.current;
      if (!card) {
        if (state.open > 0.5) close();
        return;
      }
      s.onItemClick?.(card.item, card.index);
      if (!s.openOnClick) {
        setSlot(card.slot);
        return;
      }
      if (state.open > 0.5 && card.slot === state.active) close();
      else openSlot(card.slot);
    };

    const onPointerCancel = (event) => {
      if (state.drag && state.drag.id === event.pointerId) {
        state.drag = null;
        container.removeAttribute('data-dragging');
        snapNow();
      }
    };

    const onPointerLeave = () => {
      setPointer(null);
    };

    const onWheel = (event) => {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.height : 1;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      state.target += delta * unit * (settingsRef.current.scrollSpeed / 2);
      state.lastInput = performance.now();
      clearTimeout(snapTimer);
      snapTimer = setTimeout(snapNow, 140);
      wake();
    };

    const onKeyDown = (event) => {
      const s = settingsRef.current;
      const step = CG_STEPS[event.key];
      state.lastInput = performance.now();
      if (step) {
        event.preventDefault();
        if (container.contains(document.activeElement) && document.activeElement !== container) state.keyboard = true;
        setSlot(nearest() + step);
        const index = cgWrap(state.active, s.items.length);
        if (container.contains(document.activeElement)) buttonsRef.current[index]?.focus({ preventScroll: true });
        return;
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        const base = nearest() - cgWrap(nearest(), s.items.length);
        setSlot(event.key === 'Home' ? base : base + s.items.length - 1);
        return;
      }
      if (event.key === 'Escape' && state.openTarget > 0) {
        event.preventDefault();
        close();
      }
    };

    const onFocusIn = (event) => {
      if (!event.target.closest('[data-gallery-list]')) return;
      state.keyboard = typing || event.target.matches(':focus-visible');
      wake();
    };

    const onAnyKey = (event) => {
      if (event.key === 'Tab' || event.key.startsWith('Arrow')) typing = true;
    };

    const onAnyPointer = () => {
      typing = false;
    };

    const onFocusOut = (event) => {
      if (container.contains(event.relatedTarget)) return;
      state.keyboard = false;
      wake();
    };

    const onVisibility = () => {
      last = 0;
      wake();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const intersection = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
      if (visible) {
        last = 0;
        wake();
      }
    });
    intersection.observe(container);
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', onPointerUp);
    container.addEventListener('pointercancel', onPointerCancel);
    container.addEventListener('pointerleave', onPointerLeave);
    container.addEventListener('wheel', onWheel, { passive: false });
    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('focusin', onFocusIn);
    container.addEventListener('focusout', onFocusOut);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('keydown', onAnyKey, true);
    document.addEventListener('pointerdown', onAnyPointer, true);
    lastItems = settingsRef.current.items;
    lastItems.forEach((item) => textureFor(item.image));
    resize();

    const slotFor = (index) => {
      const count = settingsRef.current.items.length;
      const slot = nearest();
      const base = slot - cgWrap(slot, count) + index;
      return [base - count, base, base + count].reduce((best, value) =>
        Math.abs(value - slot) < Math.abs(best - slot) ? value : best
      );
    };

    engineRef.current = {
      wake,
      open: (index) => openSlot(slotFor(index)),
      focus: (index) => setSlot(slotFor(index), false),
      close,
    };

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(snapTimer);
      engineRef.current = null;
      resizeObserver.disconnect();
      intersection.disconnect();
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('pointercancel', onPointerCancel);
      container.removeEventListener('pointerleave', onPointerLeave);
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('focusin', onFocusIn);
      container.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('keydown', onAnyKey, true);
      document.removeEventListener('pointerdown', onAnyPointer, true);
      labelLayer.replaceChildren();
      textures.forEach((entry) => entry.texture && gl.deleteTexture(entry.texture));
      gl.deleteTexture(blank);
      gl.deleteProgram(program.program);
      gl.deleteBuffer(vertexBuffer);
      gl.deleteBuffer(indexBuffer);
      gl.deleteVertexArray(vao);
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  useEffect(() => {
    engineRef.current?.wake();
  });

  const count = list.length;
  const current = list[active % count] || list[0];

  return (
    <div
      ref={containerRef}
      className={`${CG_CLASSES.root}${className ? ` ${className}` : ''}`}
      style={{ color: textColor, ...style }}
      role="region"
      aria-roledescription="carousel"
      aria-label="Alphabet gallery"
      {...rest}
    >
      <canvas ref={canvasRef} className={CG_CLASSES.canvas} aria-hidden="true" />
      <div ref={labelsRef} className={CG_CLASSES.labels} aria-hidden="true" />
      <div ref={captionRef} className={CG_CLASSES.caption} aria-hidden={!open}>
        {current?.description && <p className={CG_CLASSES.captionText}>{current.description}</p>}
      </div>
      <button
        type="button"
        className={CG_CLASSES.close}
        data-gallery-close=""
        data-visible={open ? '' : undefined}
        tabIndex={open ? 0 : -1}
        aria-label="Close"
        onClick={() => engineRef.current?.close()}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      <ul className={CG_CLASSES.hidden} data-gallery-list="">
        {list.map((item, index) => (
          <li key={`${item.text}-${index}`}>
            <button
              type="button"
              ref={(el) => {
                buttonsRef.current[index] = el;
              }}
              tabIndex={index === active ? 0 : -1}
              aria-label={`${item.text || item.alt || 'Letter'}, ${index + 1} of ${count}`}
              aria-current={index === active ? 'true' : undefined}
              onFocus={() => engineRef.current?.focus(index)}
              onClick={() => engineRef.current?.open(index)}
            >
              {item.text || item.alt || `Letter ${index + 1}`}
            </button>
          </li>
        ))}
      </ul>
      <div className={CG_CLASSES.hidden} aria-live="polite">
        {open && current ? `${current.text || current.alt || 'Letter'} opened` : ''}
      </div>
    </div>
  );
}

// Helper to ensure Matter.js is loaded globally in the preview environment
function useMatterLibrary() {
  const [matterLib, setMatterLib] = useState(() => (typeof window !== 'undefined' ? window.Matter : null));

  useEffect(() => {
    if (window.Matter) {
      setMatterLib(window.Matter);
      return;
    }

    const scriptId = 'matter-js-cdn';
    let script = document.getElementById(scriptId);

    const handleLoad = () => {
      if (window.Matter) {
        setMatterLib(window.Matter);
      }
    };

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/matter-js/0.19.0/matter.min.js';
      script.async = true;
      script.addEventListener('load', handleLoad);
      document.head.appendChild(script);
    } else {
      script.addEventListener('load', handleLoad);
    }

    return () => {
      if (script) {
        script.removeEventListener('load', handleLoad);
      }
    };
  }, []);

  return matterLib;
}

// Flat, soft shapes: no outline
const paint = (fill) => ({ fillStyle: fill, strokeStyle: 'transparent', lineWidth: 0 });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Four overlapping circles = a flower
const flower = (Matter, x, y, r, fill, kawaii = false) => {
  const { Bodies, Body } = Matter;
  const d = r * 0.6;
  const parts = [
    [-d, -d],
    [d, -d],
    [-d, d],
    [d, d],
  ].map(([dx, dy]) => Bodies.circle(x + dx, y + dy, r, { render: paint(fill) }));
  const body = Body.create({ parts, restitution: 0.45, friction: 0.1 });
  body.plugin = { kawaii, faceScale: r * 0.85 };
  return body;
};

// 5-pointed star built from 5 overlapping triangles
const starShape = (Matter, x, y, r, fill, kawaii = false) => {
  const { Bodies, Body } = Matter;
  const innerR = r * 0.48;
  const parts = [];
  for (let i = 0; i < 5; i++) {
    const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const a1 = a0 - Math.PI / 5;
    const a2 = a0 + Math.PI / 5;
    const verts = [
      { x: Math.cos(a0) * r, y: Math.sin(a0) * r },
      { x: Math.cos(a1) * innerR, y: Math.sin(a1) * innerR },
      { x: Math.cos(a2) * innerR, y: Math.sin(a2) * innerR },
    ];
    parts.push(Bodies.fromVertices(x, y, [verts], { render: paint(fill) }, true));
  }
  const body = Body.create({ parts, restitution: 0.48, friction: 0.1 });
  Body.setPosition(body, { x, y });
  body.plugin = { kawaii, faceScale: r * 0.46 };
  return body;
};

// Crescent / half-moon built from curved arc segments
const crescentShape = (Matter, x, y, r, fill, kawaii = false) => {
  const { Bodies, Body } = Matter;
  const segments = 7;
  const parts = [];
  for (let i = 0; i < segments; i++) {
    const t = i / (segments - 1);
    const angle = -Math.PI * 0.62 + t * Math.PI * 1.24;
    const thickness = Math.sin(t * Math.PI) * (r * 0.34) + r * 0.14;
    const px = x + Math.cos(angle) * (r * 0.65);
    const py = y + Math.sin(angle) * (r * 0.65);
    parts.push(Bodies.circle(px, py, thickness, { render: paint(fill) }));
  }
  const body = Body.create({ parts, restitution: 0.5, friction: 0.1 });
  Body.setPosition(body, { x, y });
  body.plugin = { kawaii, faceScale: r * 0.42, faceOffset: { x: r * 0.25, y: 0 } };
  return body;
};

// Richer assortment of toy shapes with kawaii face metadata
function makeShapes(Matter, w, h) {
  const { Bodies, Body } = Matter;
  const u = clamp(Math.min(w / 9.2, h / 3.5), 40, 96);
  const o = { restitution: 0.48, friction: 0.1 };
  const spec = [
    (x, y) => {
      const b = Bodies.circle(x, y, u * 0.8, { ...o, render: paint(COLORS.blue) });
      b.plugin = { kawaii: true, faceScale: u * 0.55 };
      return b;
    },
    (x, y) => {
      const b = Bodies.polygon(x, y, 5, u * 0.92, {
        ...o,
        chamfer: { radius: u * 0.24 },
        render: paint(COLORS.orange),
      });
      b.plugin = { kawaii: true, faceScale: u * 0.52 };
      return b;
    },
    (x, y) => flower(Matter, x, y, u * 0.52, COLORS.yellow, true),
    (x, y) => {
      const b = Bodies.polygon(x, y, 3, u * 0.98, {
        ...o,
        chamfer: { radius: u * 0.24 },
        render: paint(COLORS.coral),
      });
      b.plugin = { kawaii: true, faceScale: u * 0.44 };
      return b;
    },
    (x, y) => starShape(Matter, x, y, u * 1.05, COLORS.yellow, false),
    (x, y) => {
      const b = Bodies.polygon(x, y, 6, u * 0.86, {
        ...o,
        chamfer: { radius: u * 0.24 },
        render: paint(COLORS.green),
      });
      b.plugin = { kawaii: false };
      return b;
    },
    (x, y) => {
      const b = Bodies.rectangle(x, y, u * 1.56, u * 1.56, {
        ...o,
        chamfer: { radius: u * 0.38 },
        render: paint(COLORS.pink),
      });
      b.plugin = { kawaii: true, faceScale: u * 0.55 };
      return b;
    },
    (x, y) => crescentShape(Matter, x, y, u * 0.92, COLORS.purple, false),
    (x, y) => {
      const b = Bodies.circle(x, y, u * 0.62, { ...o, render: paint(COLORS.cyan) });
      b.plugin = { kawaii: true, faceScale: u * 0.45 };
      return b;
    },
    (x, y) => {
      const b = Bodies.rectangle(x, y, u * 1.4, u * 1.4, {
        ...o,
        chamfer: { radius: u * 0.36 },
        render: paint(COLORS.green),
      });
      b.plugin = { kawaii: false };
      return b;
    },
  ];
  const xs = [0.16, 0.31, 0.46, 0.6, 0.74, 0.87, 0.23, 0.53, 0.81, 0.39];
  return spec.map((make, i) => {
    const body = make(w * xs[i], 30 - i * 68);
    Body.setAngle(body, Math.random() * Math.PI);
    return body;
  });
}

// Helper to draw a tiny 4- or 5-point sparkle confetti particle
function drawConfettiStar(ctx, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? r : r * 0.42;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

// Matter.js Physics Playground Component with Kawaii Faces & Color-Pop Confetti
function BallPit() {
  const hostRef = useRef(null);
  const Matter = useMatterLibrary();

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !Matter) return;

    const { Engine, Render, Runner, Bodies, Composite, Events, Mouse, MouseConstraint } = Matter;
    let engine, render, runner, timer;
    let particles = [];
    let lastBurstTime = 0;

    const spawnConfetti = (x, y, count = 12) => {
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const speed = 2.4 + Math.random() * 4.8;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2.2,
          size: 4.5 + Math.random() * 4.5,
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          alpha: 1,
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.25,
          isStar: Math.random() > 0.38,
        });
      }
      if (particles.length > 140) {
        particles = particles.slice(particles.length - 140);
      }
    };

    const teardown = () => {
      if (!render) return;
      Render.stop(render);
      Runner.stop(runner);
      if (render.canvas && render.canvas.parentNode) {
        render.canvas.remove();
      }
      Composite.clear(engine.world);
      Engine.clear(engine);
      particles = [];
      render = engine = runner = undefined;
    };

    const build = () => {
      teardown();
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;

      engine = Engine.create();
      render = Render.create({
        element: host,
        engine,
        options: {
          width: w,
          height: h,
          wireframes: false,
          background: 'transparent',
          pixelRatio: window.devicePixelRatio || 1,
        },
      });

      const t = 60;
      const wall = { isStatic: true, render: { visible: false } };
      const walls = [
        Bodies.rectangle(w / 2, h + t / 2, w, t, wall),
        Bodies.rectangle(w / 2, -t / 2 - 600, w, t, wall),
        Bodies.rectangle(-t / 2, h / 2, t, h * 3, wall),
        Bodies.rectangle(w + t / 2, h / 2, t, h * 3, wall),
      ];

      const mouse = Mouse.create(render.canvas);
      mouse.element.removeEventListener('mousewheel', mouse.mousewheel);
      mouse.element.removeEventListener('DOMMouseScroll', mouse.mousewheel);
      const drag = MouseConstraint.create(engine, {
        mouse,
        constraint: { stiffness: 0.2, render: { visible: false } },
      });
      render.mouse = mouse;

      // Confetti burst when user clicks or grabs a shape
      Events.on(drag, 'mousedown', (event) => {
        const pos = event.mouse.position;
        spawnConfetti(pos.x, pos.y, 14);
      });

      // Confetti burst on high-velocity collisions between shapes
      Events.on(engine, 'collisionStart', (event) => {
        const now = performance.now();
        if (now - lastBurstTime < 140) return;

        for (let i = 0; i < event.pairs.length; i++) {
          const { bodyA, bodyB, collision } = event.pairs[i];
          const pA = bodyA.parent || bodyA;
          const pB = bodyB.parent || bodyB;
          if (pA.isStatic || pB.isStatic) continue;

          const relVx = pA.velocity.x - pB.velocity.x;
          const relVy = pA.velocity.y - pB.velocity.y;
          const impactSpeed = Math.hypot(relVx, relVy);

          if (impactSpeed > 4.2) {
            const support = collision.supports?.[0];
            const bx = support ? support.x : (pA.position.x + pB.position.x) / 2;
            const by = support ? support.y : (pA.position.y + pB.position.y) / 2;
            spawnConfetti(bx, by, 10);
            lastBurstTime = now;
            break;
          }
        }
      });

      // Custom canvas pass: draw kawaii faces on shapes + animate confetti bursts
      Events.on(render, 'afterRender', () => {
        const ctx = render.context;
        const bodies = Composite.allBodies(engine.world);

        // 1. Kawaii faces rotated with each parent body
        for (let i = 0; i < bodies.length; i++) {
          const body = bodies[i];
          if (body.isStatic || !body.plugin?.kawaii) continue;

          const s = body.plugin.faceScale || 24;
          const offX = body.plugin.faceOffset?.x || 0;
          const offY = body.plugin.faceOffset?.y || 0;

          ctx.save();
          ctx.translate(body.position.x, body.position.y);
          ctx.rotate(body.angle);
          ctx.translate(offX, offY);

          const eyeX = s * 0.34;
          const eyeY = -s * 0.06;
          const eyeR = Math.max(2.4, s * 0.1);

          // Dot eyes
          ctx.fillStyle = '#1a1a1a';
          ctx.beginPath();
          ctx.arc(-eyeX, eyeY, eyeR, 0, Math.PI * 2);
          ctx.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
          ctx.fill();

          // Tiny white eye sparkle
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(-eyeX - eyeR * 0.28, eyeY - eyeR * 0.28, eyeR * 0.36, 0, Math.PI * 2);
          ctx.arc(eyeX - eyeR * 0.28, eyeY - eyeR * 0.28, eyeR * 0.36, 0, Math.PI * 2);
          ctx.fill();

          // Rosy cheeks
          ctx.fillStyle = 'rgba(255, 92, 141, 0.45)';
          ctx.beginPath();
          ctx.ellipse(-eyeX * 1.28, eyeY + s * 0.22, eyeR * 1.35, eyeR * 0.85, 0, 0, Math.PI * 2);
          ctx.ellipse(eyeX * 1.28, eyeY + s * 0.22, eyeR * 1.35, eyeR * 0.85, 0, 0, Math.PI * 2);
          ctx.fill();

          // Curved happy smile
          ctx.strokeStyle = '#1a1a1a';
          ctx.lineWidth = Math.max(2, s * 0.085);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, eyeY + s * 0.12, s * 0.2, 0.15 * Math.PI, 0.85 * Math.PI);
          ctx.stroke();

          ctx.restore();
        }

        // 2. Color-pop confetti particles
        if (particles.length > 0) {
          for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.18;
            p.vx *= 0.98;
            p.rotation += p.vRot;
            p.alpha -= 0.024;

            if (p.alpha <= 0) {
              particles.splice(i, 1);
              continue;
            }

            ctx.save();
            ctx.globalAlpha = Math.max(0, p.alpha);
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            ctx.fillStyle = p.color;

            if (p.isStar) {
              drawConfettiStar(ctx, p.size);
            } else {
              ctx.beginPath();
              ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
        }
      });

      Composite.add(engine.world, [...walls, ...makeShapes(Matter, w, h), drag]);
      Render.run(render);
      runner = Runner.create();
      Runner.run(runner, engine);
    };

    build();
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(build, 250);
    });
    ro.observe(host);

    return () => {
      clearTimeout(timer);
      ro.disconnect();
      teardown();
    };
  }, [Matter]);

  return (
    <div className="pit" ref={hostRef} aria-label="Playground">
      {/* Chunky rainbow wooden building-block floor strip */}
      <div className="pit-floor" aria-hidden="true">
        <span style={{ background: '#FDC836' }} />
        <span style={{ background: '#5E9BFF' }} />
        <span style={{ background: '#FF8A4C' }} />
        <span style={{ background: '#47F08D' }} />
        <span style={{ background: '#FF6FB5' }} />
        <span style={{ background: '#B07CE8' }} />
        <span style={{ background: '#4CE0E8' }} />
      </div>
    </div>
  );
}

// Low-opacity pastel clouds, polka dots, and squiggles floating behind BallPit
function StageDoodles() {
  return (
    <svg
      className="stage-doodles"
      viewBox="0 0 800 500"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {/* Soft pastel cloud top-right */}
      <g fill="#ffffff" fillOpacity="0.34" transform="translate(545, 36)">
        <circle cx="34" cy="40" r="24" />
        <circle cx="64" cy="30" r="30" />
        <circle cx="98" cy="38" r="24" />
        <rect x="30" y="38" width="72" height="26" rx="13" />
      </g>

      {/* Soft pastel cloud mid-left */}
      <g fill="#ffffff" fillOpacity="0.26" transform="translate(260, 120) scale(0.82)">
        <circle cx="34" cy="40" r="24" />
        <circle cx="64" cy="30" r="30" />
        <circle cx="98" cy="38" r="24" />
        <rect x="30" y="38" width="72" height="26" rx="13" />
      </g>

      {/* Playful pastel squiggles */}
      <path
        d="M 415 58 Q 430 38, 445 58 T 475 58 T 505 58"
        fill="none"
        stroke="#FDC836"
        strokeOpacity="0.45"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 675 185 Q 692 168, 708 185 T 740 185"
        fill="none"
        stroke="#FF6FB5"
        strokeOpacity="0.38"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 335 255 Q 350 238, 365 255 T 395 255"
        fill="none"
        stroke="#5E9BFF"
        strokeOpacity="0.36"
        strokeWidth="6"
        strokeLinecap="round"
      />

      {/* Soft polka dots */}
      <circle cx="375" cy="95" r="10" fill="#FF8A4C" fillOpacity="0.3" />
      <circle cx="495" cy="148" r="13" fill="#47F08D" fillOpacity="0.32" />
      <circle cx="725" cy="112" r="11" fill="#B07CE8" fillOpacity="0.3" />
      <circle cx="615" cy="215" r="9" fill="#FDC836" fillOpacity="0.36" />
      <circle cx="275" cy="315" r="12" fill="#FF6FB5" fillOpacity="0.28" />
      <circle cx="455" cy="220" r="8" fill="#ffffff" fillOpacity="0.45" />
    </svg>
  );
}

// Inline SVG matching az-card.svg artwork cleanly
function AzCardArtwork({ altText }) {
  return (
    <svg
      viewBox="0 0 210 250"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={altText}
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id="azCardBgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#5cc3d2" />
          <stop offset="50%" stopColor="#6c8cc2" />
          <stop offset="100%" stopColor="#7a4ba6" />
        </linearGradient>
      </defs>

      {/* Cyan-to-purple gradient base */}
      <rect width="210" height="250" fill="url(#azCardBgGrad)" />

      {/* Translucent background circles (top-right and bottom-left) */}
      <circle cx="180" cy="34" r="26" fill="#ffffff" fillOpacity="0.16" />
      <circle cx="19" cy="144" r="16" fill="#ffffff" fillOpacity="0.16" />

      {/* Tilted Yellow rounded square (top-left) */}
      <rect
        x="23"
        y="33"
        width="58"
        height="58"
        rx="14"
        fill="#FDC836"
        transform="rotate(-10 52 62)"
      />

      {/* Tilted Pink rounded square (top-right) */}
      <rect
        x="110"
        y="19"
        width="58"
        height="58"
        rx="14"
        fill="#FFBDF9"
        transform="rotate(9 139 48)"
      />

      {/* Slightly tilted Orange rounded square (center) */}
      <rect
        x="81"
        y="91"
        width="58"
        height="58"
        rx="14"
        fill="#FF8A4C"
        transform="rotate(-4 110 120)"
      />

      {/* Green 5-point star (left) */}
      <polygon
        points="33,130 36,136 43,137 38,142 39,149 33,145 27,149 28,142 23,137 30,136"
        fill="#47F08D"
      />

      {/* Yellow 5-point star (right) */}
      <polygon
        points="177,111 181,120 191,121 184,128 186,138 177,133 168,138 170,128 163,121 173,120"
        fill="#FDC836"
      />
    </svg>
  );
}

// Parallax Z-depth layer inside TiltedCard
function TiltedCardLayer({ depth = 0, className = '', style = {}, children }) {
  return (
    <div
      className={`tilted-card__layer ${className}`}
      style={{
        position: 'absolute',
        inset: 0,
        transform: `translateZ(${depth}px)`,
        transformStyle: 'preserve-3d',
        pointerEvents: 'none',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

// 3D Interactive Perspective TiltedCard
function TiltedCard({
  className = '',
  altText = '',
  captionText = '',
  containerWidth = 230,
  containerHeight = 270,
  imageWidth = 210,
  imageHeight = 250,
  radius = 26,
  rotateAmplitude = 14,
  scaleOnHover = 1.06,
  glare = 0.4,
  shadow = 0.35,
  onClick,
  children,
}) {
  const cardRef = useRef(null);
  const [tilt, setTilt] = useState({
    rotateX: 0,
    rotateY: 0,
    scale: 1,
    glareX: 50,
    glareY: 50,
    hovered: false,
  });

  const handlePointerMove = (e) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const py = clamp((e.clientY - rect.top) / rect.height, 0, 1);

    const rotateY = (px - 0.5) * 2 * rotateAmplitude;
    const rotateX = (0.5 - py) * 2 * rotateAmplitude;

    setTilt({
      rotateX,
      rotateY,
      scale: scaleOnHover,
      glareX: px * 100,
      glareY: py * 100,
      hovered: true,
    });
  };

  const handlePointerLeave = () => {
    setTilt({
      rotateX: 0,
      rotateY: 0,
      scale: 1,
      glareX: 50,
      glareY: 50,
      hovered: false,
    });
  };

  return (
    <figure
      className={`tilted-card ${className}`}
      style={{
        width: `${containerWidth}px`,
        height: `${containerHeight}px`,
        display: 'grid',
        placeItems: 'center',
        perspective: '900px',
        cursor: 'pointer',
        userSelect: 'none',
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label={captionText || altText}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
    >
      <div
        ref={cardRef}
        className="tilted-card__inner"
        style={{
          position: 'relative',
          width: `${imageWidth}px`,
          height: `${imageHeight}px`,
          borderRadius: `${radius}px`,
          transformStyle: 'preserve-3d',
          transform: `rotateX(${tilt.rotateX.toFixed(2)}deg) rotateY(${tilt.rotateY.toFixed(2)}deg) scale(${tilt.scale})`,
          transition: tilt.hovered
            ? 'transform 0.08s ease-out, box-shadow 0.2s ease'
            : 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.35s ease',
          boxShadow: tilt.hovered
            ? `0 22px 38px rgba(40, 10, 60, ${shadow + 0.12}), 0 8px 16px rgba(0, 0, 0, 0.18)`
            : `0 14px 28px rgba(40, 10, 60, ${shadow}), 0 4px 10px rgba(0, 0, 0, 0.12)`,
        }}
      >
        {/* Clipped card artwork & scrim surface */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: `${radius}px`,
            overflow: 'hidden',
          }}
        >
          <AzCardArtwork altText={altText} />

          {/* Specular glare overlay */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              opacity: tilt.hovered ? glare : 0,
              transition: 'opacity 0.25s ease',
              background: `radial-gradient(circle at ${tilt.glareX}% ${tilt.glareY}%, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.18) 42%, transparent 72%)`,
              mixBlendMode: 'overlay',
            }}
          />
        </div>

        {/* Depth layers (scrim + 3D floating typography) */}
        {children}
      </div>

      {/* Subtle hover caption tooltip */}
      {captionText && (
        <figcaption
          style={{
            position: 'absolute',
            bottom: '-18px',
            left: '50%',
            transform: `translateX(-50%) translateY(${tilt.hovered ? '0px' : '4px'})`,
            opacity: tilt.hovered ? 1 : 0,
            transition: 'opacity 0.2s ease, transform 0.2s ease',
            background: '#1a1a1a',
            color: '#fff',
            fontFamily: '"Nunito", sans-serif',
            fontWeight: 700,
            fontSize: '0.78rem',
            padding: '4px 12px',
            borderRadius: '999px',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            boxShadow: '0 4px 10px rgba(0,0,0,0.2)',
          }}
        >
          {captionText}
        </figcaption>
      )}
    </figure>
  );
}

// Lesson configurations with matched active pill colors, 3D shadows, text contrast, and page mood gradients
const LESSONS = [
  {
    name: 'Alphabets',
    badge: 'Aa',
    color: '#FDC836',
    shadowColor: '#C89614',
    activeInk: '#1a1a1a',
    moodGradient: 'linear-gradient(135deg, #ffe07d 0%, #ffb685 52%, #fff3d6 100%)',
  },
  {
    name: 'Numbers',
    badge: '123',
    color: '#5E9BFF',
    shadowColor: '#2E63C4',
    activeInk: '#ffffff',
    moodGradient: 'linear-gradient(135deg, #7cb4ff 0%, #8ce8d5 52%, #e8f8ff 100%)',
  },
  {
    name: 'Shapes',
    badge: '▲',
    color: '#FF8A4C',
    shadowColor: '#C7531A',
    activeInk: '#ffffff',
    moodGradient: 'linear-gradient(135deg, #ff9d6c 0%, #ffd08a 52%, #fff0e3 100%)',
  },
  {
    name: 'Colors',
    badge: '●',
    color: '#FF6FB5',
    shadowColor: '#C4377D',
    activeInk: '#ffffff',
    moodGradient: 'linear-gradient(135deg, #d874d6 0%, #a7c9e3 50%, #f6e8e8 100%)',
  },
  {
    name: 'Animals',
    badge: 'Zz',
    color: '#47D98A',
    shadowColor: '#1E9E59',
    activeInk: '#1a1a1a',
    moodGradient: 'linear-gradient(135deg, #6ee6a5 0%, #bce887 52%, #eefbe8 100%)',
  },
  {
    name: 'Fruits',
    badge: 'Ap',
    color: '#B07CE8',
    shadowColor: '#7643B0',
    activeInk: '#ffffff',
    moodGradient: 'linear-gradient(135deg, #b882eb 0%, #eba4d0 52%, #f9ebf7 100%)',
  },
];

const LOGO_LETTERS = [
  { char: 'S', color: '#FDC836' },
  { char: 'O', color: '#5E9BFF' },
  { char: 'L', color: '#FF8A4C' },
  { char: 'O', color: '#47D98A' },
];

export default function App() {
  const [active, setActive] = useState('Alphabets');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState('lessons');
  const [activeGalleryIndex, setActiveGalleryIndex] = useState(0);
  const [nightMode, setNightMode] = useState(false);
  const [navToast, setNavToast] = useState('');

  // Load Google Fonts "Fredoka" (600, 700) and "Nunito" (600, 700)
  useEffect(() => {
    const id = 'solo-google-fonts';
    if (!document.getElementById(id)) {
      const link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Fredoka:wght@600;700&family=Nunito:wght@600;700&display=swap';
      document.head.appendChild(link);
    }
  }, []);

  const handleNavClick = (e, label) => {
    e.preventDefault();
    setNavToast(`Navigated to ${label}`);
    setTimeout(() => setNavToast(''), 2200);
  };

  const q = query.trim().toLowerCase();
  const visible = LESSONS.filter((l) => l.name.toLowerCase().includes(q));
  const currentLesson = LESSONS.find((l) => l.name === active) || LESSONS[0];
  const currentGalleryItem = ALPHABET_GALLERY_ITEMS[activeGalleryIndex] || ALPHABET_GALLERY_ITEMS[0];

  return (
    <>
      <style>{`
        /* Layout: sidebar left; search on top of the stage; shapes fall freely over the whole stage */
        html, body, #root {
          margin: 0;
          padding: 0;
          min-height: 100%;
        }
        .lessons-page {
          --purple: #9a3fa3;
          --purple-dark: #6e2a7a;
          --ink: #1a1a1a;
          --cream: #f6e8e8;

          position: relative;
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          font-family: "Nunito", sans-serif;
          color: var(--ink);
          background: linear-gradient(135deg, #b46bc0 0%, #a7c9e3 50%, var(--cream) 100%);
        }
        /* Cross-faded mood gradient layers for smooth background transitions */
        .mood-bg-layer {
          position: fixed;
          inset: 0;
          z-index: 0;
          pointer-events: none;
          opacity: 0;
          transition: opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .mood-bg-layer.is-active {
          opacity: 1;
        }
        .night-sky-layer {
          position: fixed;
          inset: 0;
          z-index: 0;
          pointer-events: none;
          opacity: 0;
          background: radial-gradient(circle at 75% 18%, #26235c 0%, #141336 48%, #09081c 100%);
          transition: opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .night-sky-layer.is-active {
          opacity: 1;
        }
        .night-star {
          animation: starTwinkle 2.8s ease-in-out infinite alternate;
        }
        @keyframes starTwinkle {
          0% { opacity: 0.3; }
          100% { opacity: 1; }
        }
        .lessons-page > :not(.mood-bg-layer):not(.night-sky-layer) {
          position: relative;
          z-index: 1;
        }
        .lessons-page *, .lessons-page *::before, .lessons-page *::after { box-sizing: border-box; }
        .lessons-page :where(h2, p, ul, li, figure) { margin: 0; padding: 0; }

        /* ---------- Navbar ---------- */
        .lessons-page .nav {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 18px max(48px, env(safe-area-inset-right, 0px)) 18px max(48px, env(safe-area-inset-left, 0px));
        }
        .logo {
          display: inline-flex;
          align-items: center;
          gap: 2px;
          font-family: "Fredoka", sans-serif;
          font-weight: 700;
          font-size: 1.65rem;
          text-decoration: none;
          background: linear-gradient(#fff, #fff) padding-box,
                      linear-gradient(90deg, #FDC836, #5E9BFF, #FF8A4C, #47D98A) border-box;
          border: 3px solid transparent;
          padding: 4px 18px;
          border-radius: 999px;
          box-shadow: 0 4px 0 rgba(110, 42, 122, 0.2);
          transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .logo:hover {
          transform: scale(1.05) rotate(-1.5deg);
        }
        .logo__char {
          display: inline-block;
          -webkit-text-stroke: 1.5px #1a1a1a;
          paint-order: stroke fill;
          text-shadow: 0 2px 0 rgba(26, 26, 26, 0.2);
        }
        .nav-links { display: flex; gap: 56px; }
        .nav-links a {
          font-family: "Fredoka", sans-serif;
          font-weight: 600;
          font-size: 1.1rem;
          color: #fff;
          text-decoration: none;
          text-shadow: 0 1px 4px rgba(0,0,0,.35);
        }
        .nav-links a:hover { text-decoration: underline; }

        /* ---------- Pull Cord Lamp Switch (Docked Under Search Bar) ---------- */
        .content-top-bar {
          position: relative;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
          z-index: 6;
        }
        .search-cord-anchor {
          position: relative;
          flex: 1;
          min-width: 0;
          max-width: 440px;
        }
        .search-cord-anchor .search {
          position: relative;
          z-index: 2;
          width: 100%;
        }
        .pull-cord-dock {
          position: absolute;
          top: calc(100% - 10px);
          right: 14px;
          z-index: 1;
          width: 136px;
          height: 214px;
          display: flex;
          flex-direction: column;
          align-items: center;
          pointer-events: none;
        }
        .pull-cord-svg {
          display: block;
          overflow: visible;
          touch-action: none;
          pointer-events: none;
        }
        .pull-cord-grab {
          pointer-events: auto;
          cursor: grab;
        }
        .pull-cord-svg.is-grabbing .pull-cord-grab {
          cursor: grabbing;
        }
        .pull-cord-badge {
          pointer-events: auto;
          margin-top: -38px;
          border: 2px solid #1a1a1a;
          border-radius: 999px;
          padding: 4px 12px;
          background: rgba(255, 255, 255, 0.96);
          color: #1a1a1a;
          font-family: "Fredoka", sans-serif;
          font-weight: 700;
          font-size: 0.82rem;
          cursor: pointer;
          box-shadow: 0 3px 0 rgba(26, 26, 26, 0.25);
          transition: transform 0.15s ease, background 0.2s ease, color 0.2s ease;
        }
        .pull-cord-badge:hover {
          transform: scale(1.06);
        }
        .lessons-page.is-night .pull-cord-badge {
          background: #1e1b4b;
          color: #fef08a;
          border-color: #fef08a;
        }

        /* ---------- WebGL2 SwarmCursor ---------- */
        .swarm-cursor {
          position: relative;
          width: 100%;
          height: 100%;
          overflow: hidden;
        }
        .swarm-cursor-hidden,
        .swarm-cursor-hidden * {
          cursor: none !important;
        }
        .swarm-cursor-canvas {
          position: absolute;
          inset: 0;
          display: block;
          width: 100%;
          height: 100%;
          pointer-events: none;
          z-index: 30;
        }
        .swarm-cursor-content {
          position: relative;
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
        }

        /* ---------- Layout ---------- */
        .lessons-page .layout {
          flex: 1;
          display: grid;
          grid-template-columns: 280px minmax(0, 1fr);
          gap: 32px;
          padding: 8px max(48px, env(safe-area-inset-right, 0px)) 40px max(48px, env(safe-area-inset-left, 0px));
        }

        /* ---------- Sidebar ---------- */
        .sidebar {
          align-self: start;
          background: rgba(255, 255, 255, 0.96);
          border-radius: 36px;
          padding: 26px 20px 28px;
          box-shadow: 0 10px 0 rgba(110, 42, 122, .22), 0 18px 30px rgba(0,0,0,.12);
          transition: background 0.4s ease, box-shadow 0.4s ease;
        }
        .lessons-page.is-night .sidebar {
          background: rgba(24, 22, 58, 0.92);
          box-shadow: 0 10px 0 rgba(8, 7, 26, 0.65), 0 18px 32px rgba(0, 0, 0, 0.45);
        }
        .sidebar h2 {
          font-family: "Fredoka", sans-serif;
          font-weight: 700;
          font-size: 1.8rem;
          color: var(--purple-dark);
          margin: 0 0 16px 8px;
          transition: color 0.4s ease;
        }
        .lessons-page.is-night .sidebar h2 {
          color: #fde047;
        }
        .sidebar ul { list-style: none; display: flex; flex-direction: column; gap: 10px; }

        .lesson {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 8px 14px 8px 8px;
          border: none;
          border-radius: 22px;
          background: #f6efff;
          color: var(--ink);
          font-family: "Fredoka", sans-serif;
          font-weight: 600;
          font-size: 1.2rem;
          text-align: left;
          cursor: pointer;
          transition: transform .15s, background .2s, box-shadow .2s, color .2s;
        }
        .lessons-page.is-night .lesson:not(.active) {
          background: rgba(255, 255, 255, 0.1);
          color: #f8fafc;
        }
        .lessons-page.is-night .lesson:not(.active):hover {
          background: rgba(255, 255, 255, 0.18);
        }
        .lesson:hover { transform: translateX(6px); background: #ecdcff; }
        .lesson:focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; }
        .lesson.active {
          background: var(--lesson-bg, var(--purple));
          color: var(--lesson-ink, #fff);
          box-shadow: 0 5px 0 var(--lesson-shadow, var(--purple-dark));
          transform: translateX(6px);
        }
        .lesson__badge {
          flex: none;
          display: grid;
          place-items: center;
          width: 48px;
          height: 48px;
          border-radius: 16px;
          font-weight: 700;
          font-size: 1.1rem;
          color: var(--ink);
          transition: background 0.2s ease, box-shadow 0.2s ease;
        }
        .lesson.active .lesson__badge {
          background: rgba(255, 255, 255, 0.88) !important;
          box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.08);
        }
        .empty { margin: 12px 10px; color: #666; font-weight: 600; }

        /* ---------- Content ---------- */
        .content { display: flex; flex-direction: column; gap: 20px; min-width: 0; }

        .search {
          display: flex;
          align-items: center;
          gap: 12px;
          width: min(440px, 100%);
          background: linear-gradient(#fff, #fff) padding-box,
                      transparent border-box;
          border: 3px solid transparent;
          border-radius: 999px;
          padding: 10px 16px 10px 20px;
          box-shadow: 0 6px 0 rgba(110, 42, 122, .22);
          color: var(--purple-dark);
          transition: box-shadow 0.25s ease, transform 0.2s ease, background 0.25s ease;
        }
        .search:focus-within {
          background: linear-gradient(#fff, #fff) padding-box,
                      linear-gradient(90deg, #FDC836, #FF6FB5, #5E9BFF, #47D98A) border-box;
          box-shadow: 0 6px 0 rgba(110, 42, 122, 0.28), 0 0 0 5px rgba(255, 255, 255, 0.55);
          transform: translateY(-1px);
        }
        .search input {
          flex: 1;
          min-width: 0;
          border: none;
          outline: none;
          background: transparent;
          color: var(--ink);
          font: 700 1.05rem "Nunito", sans-serif;
        }
        .search input::-webkit-search-cancel-button {
          -webkit-appearance: none;
          appearance: none;
        }
        .search__clear {
          flex: none;
          width: 28px;
          height: 28px;
          border: none;
          border-radius: 999px;
          background: linear-gradient(135deg, #FF8A4C, #FF6FB5);
          color: #fff;
          font-family: "Fredoka", sans-serif;
          font-weight: 700;
          font-size: 1.1rem;
          line-height: 1;
          display: grid;
          place-items: center;
          cursor: pointer;
          box-shadow: 0 2px 0 rgba(196, 55, 125, 0.45);
          transition: transform 0.15s ease, filter 0.15s ease;
        }
        .search__clear:hover {
          transform: scale(1.1);
          filter: brightness(1.06);
        }

        /* ---------- Stage: card + doodles + falling shapes ---------- */
        .stage {
          position: relative;
          flex: 1;
          display: flex;
          min-height: 480px;
        }
        .stage-doodles {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
          z-index: 0;
        }
        .lessons-page .az-card {
          position: absolute;
          top: 0;
          left: 0;
          z-index: 2;
        }
        .az-card__scrim {
          border-radius: 26px;
          background: linear-gradient(to top, rgba(40, 10, 60, .75) 0%, rgba(40, 10, 60, 0) 55%);
        }
        .az-card__text {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          justify-content: flex-end;
          gap: 2px;
          padding: 18px 20px;
          color: #fff;
          text-align: left;
        }
        .az-card__text strong {
          font-family: "Fredoka", sans-serif;
          font-weight: 700;
          font-size: 2rem;
          line-height: 1;
          text-shadow: 0 2px 0 rgba(0,0,0,.25);
        }
        .az-card__text span { font-weight: 700; font-size: .9rem; opacity: .95; }

        /* Shapes fall onto a chunky rainbow wooden-block floor strip */
        .pit {
          flex: 1;
          min-width: 0;
          position: relative;
          z-index: 1;
          cursor: grab;
        }
        .pit:active { cursor: grabbing; }
        .pit canvas { display: block; }
        .pit-floor {
          position: absolute;
          left: 0;
          right: 0;
          bottom: -6px;
          height: 12px;
          display: grid;
          grid-template-columns: repeat(7, 1fr);
          gap: 4px;
          padding: 2px;
          background: #1a1a1a;
          border-radius: 999px;
          box-shadow: 0 4px 10px rgba(0, 0, 0, 0.16);
          pointer-events: none;
        }
        .pit-floor span {
          display: block;
          height: 100%;
          border-radius: 999px;
        }

        /* ---------- Toast & Alphabet Overlay ---------- */
        .solo-toast {
          position: fixed;
          bottom: 20px;
          right: 24px;
          z-index: 50;
          background: #1a1a1a;
          color: #fff;
          font-family: "Fredoka", sans-serif;
          font-weight: 600;
          font-size: 0.95rem;
          padding: 10px 18px;
          border-radius: 999px;
          box-shadow: 0 8px 20px rgba(0,0,0,0.22);
        }

        /* ---------- CircularGallery & Alphabet View (Screen 3) ---------- */
        .alphabet-view {
          flex: 1;
          display: flex;
          flex-direction: column;
          padding: 4px max(48px, env(safe-area-inset-right, 0px)) 28px max(48px, env(safe-area-inset-left, 0px));
          animation: popIn 0.35s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .alphabet-topbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          margin-bottom: 6px;
        }
        .back-pill-btn {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          border: none;
          border-radius: 999px;
          padding: 12px 24px;
          background: #ffffff;
          color: #1a1a1a;
          font-family: "Fredoka", sans-serif;
          font-weight: 700;
          font-size: 1.15rem;
          cursor: pointer;
          box-shadow: 0 6px 0 rgba(110, 42, 122, 0.25), 0 12px 24px rgba(0, 0, 0, 0.12);
          transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
        }
        .back-pill-btn:hover {
          transform: translateX(-4px) translateY(-1px);
          background: #fff9e8;
          box-shadow: 0 7px 0 rgba(110, 42, 122, 0.28), 0 14px 28px rgba(0, 0, 0, 0.15);
        }
        .back-pill-btn:active {
          transform: translateY(2px);
          box-shadow: 0 3px 0 rgba(110, 42, 122, 0.25);
        }
        .alphabet-status-pill {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          background: rgba(255, 255, 255, 0.92);
          padding: 10px 22px;
          border-radius: 999px;
          font-family: "Fredoka", sans-serif;
          font-weight: 700;
          font-size: 1.1rem;
          color: #6e2a7a;
          box-shadow: 0 5px 0 rgba(110, 42, 122, 0.18);
        }
        .alphabet-gallery-wrap {
          position: relative;
          width: 100%;
          height: clamp(460px, 68vh, 620px);
          margin: auto 0;
        }

        .circular-gallery {
          position: relative;
          width: 100%;
          height: 100%;
          overflow: hidden;
          touch-action: pan-y;
          user-select: none;
          -webkit-user-select: none;
          cursor: grab;
        }
        .circular-gallery[data-pointer] {
          cursor: pointer;
        }
        .circular-gallery[data-dragging] {
          cursor: grabbing;
        }
        .circular-gallery-canvas {
          position: absolute;
          inset: 0;
          display: block;
          width: 100%;
          height: 100%;
        }
        .circular-gallery-labels {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .circular-gallery-label {
          position: absolute;
          top: 0;
          left: 0;
          line-height: 1.2;
          white-space: nowrap;
          will-change: transform, opacity;
          text-shadow: 0 2px 8px rgba(40, 10, 60, 0.35);
        }
        .circular-gallery-caption {
          position: absolute;
          top: 0;
          left: 50%;
          width: min(90%, 36rem);
          text-align: center;
          opacity: 0;
          pointer-events: none;
        }
        .circular-gallery-caption-text {
          margin: 0;
          line-height: 1.5;
          opacity: 0.9;
          text-shadow: 0 2px 8px rgba(40, 10, 60, 0.35);
        }
        .circular-gallery-close {
          position: absolute;
          top: 12px;
          right: 12px;
          display: grid;
          place-items: center;
          width: 44px;
          height: 44px;
          padding: 0;
          border: 0;
          border-radius: 50%;
          background: rgba(26, 26, 26, 0.65);
          color: #ffffff;
          cursor: pointer;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.2s ease, transform 0.15s ease;
        }
        .circular-gallery-close[data-visible] {
          opacity: 0.9;
          pointer-events: auto;
        }
        .circular-gallery-close:hover {
          opacity: 1;
          transform: scale(1.06);
        }
        .circular-gallery-hidden {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }
        .lessons-page.is-night .search {
          background: linear-gradient(#1e1b4b, #1e1b4b) padding-box,
                      rgba(255, 255, 255, 0.2) border-box;
          color: #fde047;
        }
        .lessons-page.is-night .search input {
          color: #ffffff;
        }
        .lessons-page.is-night .search input::placeholder {
          color: rgba(255, 255, 255, 0.65);
        }
        .lessons-page.is-night .back-pill-btn {
          background: #1e1b4b;
          color: #ffffff;
          border: 2px solid rgba(253, 224, 71, 0.45);
        }
        .lessons-page.is-night .alphabet-status-pill {
          background: rgba(30, 27, 75, 0.92);
          color: #fde047;
        }

        /* ---------- SpiderCursor Web Scroll & Mask Styles ---------- */
        .spider-cursor-root {
          position: relative;
          width: 100%;
          height: 100vh;
          overflow: hidden;
          cursor: none;
        }
        .spider-cursor-root * {
          cursor: none !important;
        }
        .spider-cursor-root.is-disabled,
        .spider-cursor-root.is-disabled * {
          cursor: auto !important;
        }
        .spider-cursor-root.is-disabled button,
        .spider-cursor-root.is-disabled a,
        .spider-cursor-root.is-disabled [role="button"] {
          cursor: pointer !important;
        }
        .spider-cursor-root.is-disabled .circular-gallery {
          cursor: grab !important;
        }
        .spider-cursor-root.is-disabled .circular-gallery[data-pointer] {
          cursor: pointer !important;
        }
        .spider-cursor-root.is-disabled .circular-gallery[data-dragging] {
          cursor: grabbing !important;
        }
        .spider-cursor-scroll {
          position: relative;
          isolation: isolate;
          height: 100%;
          overflow-y: auto;
          scrollbar-width: none;
        }
        .spider-cursor-scroll::-webkit-scrollbar {
          display: none;
        }
        .spider-cursor-webs-svg {
          pointer-events: none;
          position: absolute;
          top: 0;
          left: 0;
          width: 1px;
          height: 1px;
          overflow: visible;
          z-index: 35;
        }
        .spider-cursor-strand-svg {
          pointer-events: none;
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          z-index: 45;
        }
        .spider-cursor-pointer {
          pointer-events: none;
          position: absolute;
          top: 0;
          left: 0;
          width: 0;
          height: 0;
          z-index: 60;
          transition: opacity 0.15s ease;
        }
        .spider-cursor-mask-box {
          position: absolute;
          transition: transform 0.15s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .spider-cursor-dot {
          position: absolute;
          top: 0;
          left: 0;
          width: 9px;
          height: 9px;
          border-radius: 999px;
          background: #dc2626;
          transition: width 0.15s ease, height 0.15s ease, transform 0.15s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .spider-cursor-dot.is-dot {
          box-shadow: 0 0 0 2px #ffffff;
        }
        .spider-cursor-dot.is-text {
          width: 2.5px;
          height: 22px;
        }
        @keyframes spiderSilkDraw {
          to { stroke-dashoffset: 0; }
        }
        @keyframes spiderKnotAppear {
          to { opacity: 1; }
        }
        @keyframes spiderWebFade {
          0%, 75% { opacity: 1; transform: translateY(0); }
          100% { opacity: 0; transform: translateY(12px); }
        }
        .spider-scroll-spacer {
          padding: 20px max(48px, env(safe-area-inset-right, 0px)) 64px max(48px, env(safe-area-inset-left, 0px));
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 14px;
        }
        .spider-tip-card {
          background: rgba(255, 255, 255, 0.88);
          border-radius: 24px;
          padding: 14px 22px;
          font-family: "Fredoka", sans-serif;
          font-weight: 600;
          font-size: 0.98rem;
          color: #6e2a7a;
          box-shadow: 0 6px 0 rgba(110, 42, 122, 0.18);
          display: inline-flex;
          align-items: center;
          gap: 10px;
        }
        .lessons-page.is-night .spider-tip-card {
          background: rgba(30, 27, 75, 0.9);
          color: #fde047;
          box-shadow: 0 6px 0 rgba(8, 7, 26, 0.5);
        }

        /* ---------- Phone ---------- */
        @media (max-width: 800px) {
          .lessons-page .nav { padding: 14px max(16px, env(safe-area-inset-right, 0px)) 14px max(16px, env(safe-area-inset-left, 0px)); }
          .nav-links { gap: 18px; }
          .pull-cord-dock { right: 4px; height: 192px; transform: scale(0.86); transform-origin: top right; }
          .lessons-page .layout,
          .alphabet-view {
            grid-template-columns: minmax(0, 1fr);
            padding: 8px max(16px, env(safe-area-inset-right, 0px)) 32px max(16px, env(safe-area-inset-left, 0px));
          }
          .sidebar ul { flex-direction: row; flex-wrap: wrap; }
          .lesson { width: auto; }
        }
      `}</style>

      <SpiderCursor active={viewMode === 'lessons'}>
        <div className={`lessons-page${nightMode ? ' is-night' : ''}`}>
          {/* Cross-faded mood background layers synced to active lesson */}
          {LESSONS.map((lesson) => (
            <div
              key={lesson.name}
              className={`mood-bg-layer${!nightMode && lesson.name === currentLesson.name ? ' is-active' : ''}`}
              style={{ background: lesson.moodGradient }}
              aria-hidden="true"
            />
          ))}

          {/* Starry Night Sky Background Layer */}
          <NightSkyIllustration active={nightMode} />

          <header className="nav">
            <a
              className="logo"
              href="/"
              onClick={(e) => {
                e.preventDefault();
                setViewMode('lessons');
                handleNavClick(e, 'SOLO Home');
              }}
            >
              {LOGO_LETTERS.map((item, idx) => (
                <span
                  key={idx}
                  className="logo__char"
                  style={{ color: item.color }}
                >
                  {item.char}
                </span>
              ))}
            </a>
            <nav className="nav-links">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  setViewMode('lessons');
                  handleNavClick(e, 'Home');
                }}
              >
                Home
              </a>
              <a href="#product" onClick={(e) => handleNavClick(e, 'Product')}>
                Product
              </a>
              <a href="#contact" onClick={(e) => handleNavClick(e, 'Contact')}>
                Contact
              </a>
              <a href="#about" onClick={(e) => handleNavClick(e, 'About')}>
                About
              </a>
            </nav>
          </header>

        {viewMode === 'lessons' ? (
          <main className="layout">
            <aside className="sidebar" aria-label="Lessons">
              <h2>Lessons</h2>
              <ul>
                {visible.map((l) => {
                  const isActive = l.name === active;
                  return (
                    <li key={l.name}>
                      <button
                        className={`lesson${isActive ? ' active' : ''}`}
                        onClick={() => setActive(l.name)}
                        style={
                          isActive
                            ? {
                                '--lesson-bg': l.color,
                                '--lesson-shadow': l.shadowColor,
                                '--lesson-ink': l.activeInk,
                              }
                            : undefined
                        }
                      >
                        <span
                          className="lesson__badge"
                          style={{ background: l.color }}
                          aria-hidden="true"
                        >
                          {l.badge}
                        </span>
                        <span className="lesson__name">{l.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {visible.length === 0 && <p className="empty">No lessons found</p>}
            </aside>

            <section className="content">
              <div className="content-top-bar">
                <div className="search-cord-anchor">
                  <label className="search">
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                      <circle
                        cx="10"
                        cy="10"
                        r="6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                      />
                      <path
                        d="M15 15l6 6"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                    </svg>
                    <input
                      type="search"
                      placeholder="Search lessons"
                      autoComplete="off"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {query.length > 0 && (
                      <button
                        type="button"
                        className="search__clear"
                        aria-label="Clear search"
                        onClick={() => setQuery('')}
                      >
                        ×
                      </button>
                    )}
                  </label>

                  {/* Physics-driven Pull Cord Lamp Switch hanging beneath the search bar */}
                  <PullCordSwitch nightMode={nightMode} onToggleNightMode={setNightMode} />
                </div>
              </div>

              <div className="stage">
                <StageDoodles />

                <TiltedCard
                  className="az-card"
                  altText="Colorful letter blocks A, B and C"
                  captionText="Open the alphabet"
                  containerWidth={230}
                  containerHeight={270}
                  imageWidth={210}
                  imageHeight={250}
                  radius={26}
                  rotateAmplitude={14}
                  scaleOnHover={1.06}
                  glare={0.4}
                  shadow={0.35}
                  onClick={() => {
                    setActiveGalleryIndex(0);
                    setViewMode('alphabet');
                  }}
                >
                  <TiltedCardLayer depth={0} className="az-card__scrim" />
                  <TiltedCardLayer depth={34} className="az-card__text">
                    <strong>
                      {active === 'Alphabets' ? 'A to Z' : active}
                    </strong>
                    <span>
                      {active === 'Alphabets'
                        ? 'Tap to learn your letters'
                        : `Tap to explore ${active.toLowerCase()}`}
                    </span>
                  </TiltedCardLayer>
                </TiltedCard>

                <BallPit />
              </div>
            </section>
          </main>
        ) : (
          <SwarmCursor
            count={800}
            size={2.6}
            spread={90}
            swirl={0.6}
            clickEffect="burst"
            lightMode={!nightMode}
            color={nightMode ? '#FFF8D6' : '#6e2a7a'}
            accentColor={nightMode ? '#FDC836' : '#FF6FB5'}
          >
            <main className="alphabet-view" aria-label="Alphabet Circular Gallery">
              <div className="alphabet-topbar">
                <button
                  type="button"
                  className="back-pill-btn"
                  onClick={() => setViewMode('lessons')}
                >
                  <span aria-hidden="true">←</span>
                  <span>Back</span>
                </button>

                <div className="alphabet-status-pill">
                  <span>
                    Letter {currentGalleryItem.letter} of Z ({activeGalleryIndex + 1} / 26)
                  </span>
                </div>
              </div>

              <div className="alphabet-gallery-wrap">
                <CircularGallery
                  items={ALPHABET_GALLERY_ITEMS}
                  bend={3}
                  textColor={nightMode ? '#ffffff' : '#1a1a1a'}
                  borderRadius={0.08}
                  scrollEase={0.05}
                  onItemClick={(item, index) => {
                    setActiveGalleryIndex(index);
                  }}
                  onActiveChange={(index) => {
                    setActiveGalleryIndex(index);
                  }}
                  itemSize={1}
                  itemAspect={0.78}
                  gap={0.26}
                  wave={1}
                  fadeEdges={0.12}
                  shadow={0.25}
                  scrollSpeed={2}
                  autoScroll={0}
                  snap
                  grayscale={false}
                  showTitles
                  openOnClick
                  intro
                />
              </div>
            </main>
          </SwarmCursor>
        )}

          {/* Extra scrollable playground deck so SpiderCursor shoots webs smoothly on scroll */}
          <div className="spider-scroll-spacer">
            <div className="spider-tip-card">
              <span>🕸️</span>
              <span>Scroll the mouse wheel to shoot spider webs & pull the page smoothly!</span>
            </div>
            <div className="spider-tip-card">
              <span>🎯</span>
              <span>Click anywhere to cast a web or wrap buttons in silk</span>
            </div>
          </div>

          {navToast && <div className="solo-toast">{navToast}</div>}
        </div>
      </SpiderCursor>
    </>
  );
}