// brain-viz.js — the Levi brain, rendered.
//
// The scripture graph (31,102 verses / 1,189 chapters / 241,371 verse-level
// cross-reference relata) is encoded in 3D by levi_engine/vdb/graph3d.py:
// a normalized-Laplacian spectral embedding of the chapter graph, force-
// relaxed and PCA-aligned. Chapters are anchors; verses are reconstructed
// here as golden-angle rings around their chapter centroid; every verse-level
// cross-reference is drawn as a synapse line between two verses.
//
// Edit CONFIG below to restyle the whole thing (colors, sizes, glow, fog,
// synapse strength, tone curve, camera, performance guards).
(function () {
  "use strict";

  var CONFIG = {
    // ── theme ──────────────────────────────────────────────────────────────
    theme: {
      ot:   [0.62, 0.78, 1.00],  // OT verse/anchor color (cold blue)
      nt:   [0.88, 0.94, 1.00],  // NT verse/anchor color (ice white)
      edge: [0.55, 0.72, 0.98],  // synapse line color (blue-white)
      clear: [0.006, 0.010, 0.028], // HDR background
      vdb:  [0.42, 0.60, 0.85],  // full-VDB layer (word/phrase nodes) color
    },
    // ── full-VDB overlay (activates when the export ships a vdb_* layer) ───
    vdb: {
      nodeSize: 0.8,            // faint dust channel under the main graph
      edgeAlphaBase: 0.005,
      edgeAlphaCurve: 0.025,
      edgeCap: 200000,          // hard cap on extra edges per frame budget
      enabled: true,            // set false to ignore a shipped vdb layer
    },
    // ── particles ──────────────────────────────────────────────────────────
    points: {
      anchor: { base: 1.8, hub: 2.6, bright: 0.8, hubBright: 0.35 },
      verse:  { base: 0.62, hub: 1.0, bright: 0.5 },
      pointScale: 0.55,
      glow: 0.006,         // halo strength: essentially gone (density prep)
      core: 0.07,          // center strength: faint crisp dots
      twinkle: 0.04,       // 0..0.3 amplitude
      fog: { front: 3.7, slope: 0.6, floor: 0.02 },
    },
    // ── layout (view only — the encoded positions are never rewritten) ─────
    layout: {
      explode: 2.0,     // master explosion multiplier (?explode= URL param or
                        // __BRAINVIZ.explode(n) at runtime; 0.5..3.5)
      spread: 1.55,     // base radial blow-up of the whole graph
      ringScale: 2.2,   // base breathing room inside each chapter cluster
    },
    // ── live relata pulses (Levi's tool pulls light up the synapses) ────────
    events: {
      enabled: true,
      url: "https://relay.ritual-levi.com", // SSE /events on the relay
      ttlMs: 1500,      // pulse lifetime — short, so cascades read as a chain of bursts
      // semantic (vector-space) hits glow warm against the cold field
      semanticColor: [1.0, 0.86, 0.55], // gold: semantic search hits
      thoughtColor: [0.88, 0.16, 0.24], // crimson: watcher thought pulses
      defaultColor: [0.45, 0.70, 1.00], // blue: normal retrieval calls
    },
    // ── synapse lines ──────────────────────────────────────────────────────
    edges: {
      // chapter skeleton: aggregated relata between chapters — thick but dim
      chapter: { width: 1.3, alphaBase: 0.04, alphaCurve: 0.12, weightPower: 1.0 },
      // verse-level relata: every single cross-reference — faint hairlines
      verse:   { alphaBase: 0.008, alphaCurve: 0.05, weightPower: 0.5 },
      pulseBase: 0.88, pulseAmp: 0.12,
      fog: { front: 3.9, slope: 0.62, floor: 0.02 },
    },
    // ── tone mapping ───────────────────────────────────────────────────────
    tone: { k: 0.45, gamma: 0.95 },  // Reinhard t = c/(c+k), then gamma
    // ── camera ─────────────────────────────────────────────────────────────
    // The view auto-orbits on its own; mouse position does NOT steer it.
    // Click-drag on dead air grabs the view (auto-orbit freezes, hand takes
    // over) and the slow rotation resumes from the new angle on release.
    camera: {
      radius: 4.3, yawBase: -0.55, yawSpeed: 0.05,
      pitchBase: -0.05, pitchWobble: 0.18, pitchSpeed: 0.055,
      parallaxX: 0, parallaxY: 0,       // hover parallax disabled
      dragSpeed: 0.005, dragPitch: 0.004, pitchClamp: 0.9,
    },
    // ── performance ────────────────────────────────────────────────────────
    perf: {
      dprCap: 1.75, liteFps: 22, liteAfterMs: 3500,
      dragScale: 0.75,           // render resolution while dragging
      hideVerseWhileDrag: true,  // skip the 241k-line web during drags
    },
  };

  var query = new URLSearchParams(location.search);
  if (!window.GRAPH_DATA && (query.get("viz") === "shader" || query.get("video") != null)) return; // explicit opt-outs (app only)

  var canvas = document.getElementById("brain-viz");
  if (!canvas) return;

  var STATS = { ok: false, mode: "full", points: 0, edges: 0, fps: 0, degraded: false };
  window.__BRAINVIZ = STATS;

  var gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) { canvas.remove(); return; }

  // ── GL helpers ──────────────────────────────────────────────────────────
  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  var T = CONFIG.theme, PP = CONFIG.points, PE = CONFIG.edges, TN = CONFIG.tone;

  var POINT_VS = [
    "attribute vec3 aPos;",
    "attribute float aSize;",
    "attribute vec3 aCol;",
    "attribute float aPhase;",
    "uniform mat4 uMVP;",
    "uniform float uPointScale;",
    "uniform float uPixelRatio;",
    "varying vec3 vCol;",
    "varying float vPhase;",
    "varying float vDepth;",
    "void main(){",
    "  vec4 mv = uMVP * vec4(aPos,1.0);",
    "  if (mv.w <= 0.05) {",
    "    gl_PointSize = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;",
    "  }",
    "  float d = max(0.05, -mv.z);",
    "  gl_PointSize = aSize * uPointScale * uPixelRatio / d;",
    "  gl_Position = mv;",
    "  vCol = aCol; vPhase = aPhase; vDepth = d;",
    "}"
  ].join("\n");

  var POINT_FS = [
    "precision mediump float;",
    "varying vec3 vCol;",
    "varying float vPhase;",
    "varying float vDepth;",
    "uniform float uTime;",
    "uniform float uFogFront;",
    "uniform float uBoost;",
    "void main(){",
    "  float fog = clamp(uFogFront - vDepth * " + PP.fog.slope + ", " + PP.fog.floor + ", 1.0);",
    "  float tw = " + (1 - PP.twinkle).toFixed(3) + " + " + PP.twinkle.toFixed(3) + " * sin(uTime * (0.5 + vPhase * 1.2) + vPhase * 6.28318);",
    "  vec2 q = gl_PointCoord - 0.5;",
    "  float d = length(q) * 2.0;",
    "  float glow = pow(max(0.0, 1.0 - d), 1.9) * " + PP.glow + ";",
    "  float core = pow(max(0.0, 1.0 - d * 2.6), 2.4) * " + PP.core + ";",
    "  float a = (glow + core) * uBoost * tw * fog;",
    "  gl_FragColor = vec4(vCol, a);",
    "}"
  ].join("\n");

  var LINE_VS = [
    "attribute vec3 aPos;",
    "attribute float aAlpha;",
    "attribute float aPhase;",
    "uniform mat4 uMVP;",
    "varying float vAlpha;",
    "varying float vPhase;",
    "varying float vDepth;",
    "void main(){",
    "  vec4 mv = uMVP * vec4(aPos,1.0);",
    "  gl_Position = mv;",
    "  vAlpha = aAlpha; vPhase = aPhase; vDepth = max(0.05, -mv.z);",
    "}"
  ].join("\n");

  var LINE_FS = [
    "precision mediump float;",
    "varying float vAlpha;",
    "varying float vPhase;",
    "varying float vDepth;",
    "uniform vec3 uCol;",
    "uniform float uTime;",
    "uniform float uFogFront;",
    "void main(){",
    "  float fog = clamp(uFogFront - vDepth * " + PE.fog.slope + ", " + PE.fog.floor + ", 1.0);",
    "  float pulse = " + PE.pulseBase.toFixed(3) + " + " + PE.pulseAmp.toFixed(3) + " * sin(uTime * (0.4 + vPhase * 0.9) + vPhase * 6.28318);",
    "  gl_FragColor = vec4(uCol, vAlpha * pulse * fog);",
    "}"
  ].join("\n");

  // Thick chapter lines: screen-space extrusion of GL_LINES into quads, so
  // the skeleton reads as bright synaptic trunks over the faint verse web.
  var THICK_VS = [
    "attribute vec3 aPos;",
    "attribute vec3 aOther;",
    "attribute float aSide;",
    "attribute float aAlpha;",
    "attribute float aPhase;",
    "uniform mat4 uMVP;",
    "uniform float uWidth;",
    "uniform vec2 uViewport;",
    "varying float vAlpha;",
    "varying float vPhase;",
    "varying float vDepth;",
    "void main(){",
    "  vec4 mv = uMVP * vec4(aPos, 1.0);",
    "  vec4 mo = uMVP * vec4(aOther, 1.0);",
    "  vec2 pa = mv.xy / mv.w, qa = mo.xy / mo.w;",
    "  vec2 dp = pa - qa;",
    "  float len = length(dp);",
    "  vec2 n = len > 0.0001 ? vec2(-dp.y, dp.x) / len : vec2(0.0);",
    "  mv.xy += n * (2.0 * uWidth / uViewport.y) * aSide * mv.w;",
    "  gl_Position = mv;",
    "  vAlpha = aAlpha; vPhase = aPhase; vDepth = max(0.05, -mv.z);",
    "}"
  ].join("\n");

  // ── tone-mapping pass: additive HDR -> filmic screen ────────────────────
  var COPY_VS = [
    "attribute vec2 aPos;",
    "varying vec2 vUv;",
    "void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }"
  ].join("\n");
  var COPY_FS = [
    "precision mediump float;",
    "varying vec2 vUv;",
    "uniform sampler2D uTex;",
    "void main(){",
    "  vec3 c = texture2D(uTex, vUv).rgb;",
    "  vec3 t = c / (c + " + TN.k + ");",
    "  t = pow(t, vec3(" + TN.gamma + "));",
    "  gl_FragColor = vec4(t, 1.0);",
    "}"
  ].join("\n");

  var pointProg = program(POINT_VS, POINT_FS);

  // ── pulse sphere: actual 3D shell geometry (spawn->expand->contract) ──
  var SPHERE_VS = [
    "attribute vec3 aPos;",
    "uniform mat4 uMVP;",
    "uniform vec3 uCenter;",
    "uniform float uRadius;",
    "varying vec3 vN;",
    "varying vec3 vW;",
    "void main(){",
    "  vec3 wp = uCenter + aPos * uRadius;",
    "  gl_Position = uMVP * vec4(wp, 1.0);",
    "  vN = aPos; vW = wp;",
    "}"
  ].join("\n");
  var SPHERE_FS = [
    "precision mediump float;",
    "uniform vec3 uCamera;",
    "uniform vec3 uCol;",
    "uniform float uAlpha;",
    "uniform float uBody;",
    "varying vec3 vN;",
    "varying vec3 vW;",
    "void main(){",
    "  vec3 N = normalize(vN);",
    "  vec3 V = normalize(uCamera - vW);",
    "  float rim = pow(1.0 - abs(dot(N, V)), 2.4);",
    "  float fill = pow(max(dot(N, V), 0.0), 4.0);",
    "  float a = mix(rim + fill * 0.30, fill * 1.25 + rim * 0.35, uBody);",
    "  gl_FragColor = vec4(uCol, a * uAlpha);",
    "}"
  ].join("\n");
  var sphereProg = program(SPHERE_VS, SPHERE_FS);
  var SP = { mvp: loc(sphereProg, "uMVP"), center: loc(sphereProg, "uCenter"),
             radius: loc(sphereProg, "uRadius"), cam: loc(sphereProg, "uCamera"),
             col: loc(sphereProg, "uCol"), alpha: loc(sphereProg, "uAlpha"),
             body: loc(sphereProg, "uBody") };
  var SPHERE_A = { aPos: gl.getAttribLocation(sphereProg, "aPos") };
  function buildSphereMesh(bands, slices) {
    var tris = [];
    function v(b, sl) {
      var phi = Math.PI * b / bands;
      var th = 2 * Math.PI * sl / slices;
      return [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
    }
    for (var b = 0; b < bands; b++) {
      for (var sl = 0; sl < slices; sl++) {
        var a = v(b, sl), c = v(b + 1, sl), d = v(b, sl + 1), e = v(b + 1, sl + 1);
        tris.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
        tris.push(d[0], d[1], d[2], c[0], c[1], c[2], e[0], e[1], e[2]);
      }
    }
    return new Float32Array(tris);
  }
  var sphereMesh = buildSphereMesh(10, 14);
  var SPHERE_COUNT = sphereMesh.length / 3;
  var sphereBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, sphereBuf);
  gl.bufferData(gl.ARRAY_BUFFER, sphereMesh, gl.STATIC_DRAW);
  var lineProg = program(LINE_VS, LINE_FS);
  var thickProg = program(THICK_VS, LINE_FS);
  var copyProg = program(COPY_VS, COPY_FS);

  // Attribute locations are driver-assigned — never assume declaration
  // order (the bug that made line draws rasterize nothing on some GLs).
  function attrs(prog, names) {
    var o = {};
    for (var i = 0; i < names.length; i++) o[names[i]] = gl.getAttribLocation(prog, names[i]);
    return o;
  }
  var PA = attrs(pointProg, ["aPos", "aSize", "aCol", "aPhase"]);
  var LA = attrs(lineProg, ["aPos", "aAlpha", "aPhase"]);
  var TA = attrs(thickProg, ["aPos", "aOther", "aSide", "aAlpha", "aPhase"]);
  var CA = attrs(copyProg, ["aPos"]);

  function loc(p, name) { return gl.getUniformLocation(p, name); }
  var P = {
    mvp: loc(pointProg, "uMVP"), pointScale: loc(pointProg, "uPointScale"),
    pixelRatio: loc(pointProg, "uPixelRatio"), time: loc(pointProg, "uTime"),
    fogFront: loc(pointProg, "uFogFront"), boost: loc(pointProg, "uBoost"),
  };
  var L = { mvp: loc(lineProg, "uMVP"), col: loc(lineProg, "uCol"), time: loc(lineProg, "uTime"),
            fogFront: loc(lineProg, "uFogFront") };
  var TK = { mvp: loc(thickProg, "uMVP"), col: loc(thickProg, "uCol"), time: loc(thickProg, "uTime"),
             width: loc(thickProg, "uWidth"), viewport: loc(thickProg, "uViewport"),
             fogFront: loc(thickProg, "uFogFront") };
  var C = { tex: loc(copyProg, "uTex") };

  // fullscreen quad + HDR render target
  var quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  var half = gl.getExtension("OES_texture_half_float");
  var halfLin = gl.getExtension("OES_texture_half_float_linear");
  var halfCb = gl.getExtension("EXT_color_buffer_half_float");
  var HDR = !!(half && halfCb);

  var target = gl.createTexture();
  var fbo = gl.createFramebuffer();
  function makeTarget(w, h) {
    gl.bindTexture(gl.TEXTURE_2D, target);
    if (HDR) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, half.HALF_FLOAT_OES, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    var filt = HDR && !halfLin ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  STATS.hdr = HDR;

  // ── geometry builders ───────────────────────────────────────────────────
  var GOLDEN = Math.PI * (3 - Math.sqrt(5));

  // Explosion level: master multiplier over spread + ring scale. Read from
  // ?explode= at load, adjustable live via __BRAINVIZ.explode(n).
  var EX = parseFloat(query.get("explode") || "") || CONFIG.layout.explode;
  EX = Math.max(0.5, Math.min(3.5, EX));
  var S = CONFIG.layout.spread * EX;      // global blow-up (view only)
  var RS = CONFIG.layout.ringScale * EX;  // intra-cluster breathing room
  STATS.explode = EX;

  function applyExplode(n) {
    EX = Math.max(0.5, Math.min(3.5, n));
    S = CONFIG.layout.spread * EX;
    RS = CONFIG.layout.ringScale * EX;
    STATS.explode = EX;
    if (!DATA) return;
    geo = buildBuffers(DATA, { edges: !isMobile && mode !== "lite", verseStride: mode === "lite" ? 2 : 1 });
    STATS.points = geo.pointCount;
    STATS.edges = geo.edgeCount / 2;
    STATS.chapterEdges = geo.thickCount / 6;
  }
  window.__BRAINVIZ.explode = function (n) {
    if (typeof n !== "number" || !isFinite(n)) return STATS.explode;
    applyExplode(n);
    return STATS.explode;
  };

  function hash(n) { // deterministic 0..1
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  // Verse k of chapter c sits on a golden-angle ring around the chapter
  // centroid. This is THE encoding: positions aren't shipped, only indices.
  // The layout config (spread / ringScale) applies here so points and edges
  // stay on the same geometry.
  function verseOffset(c, k, ci) {
    var ax = c.x * S, ay = c.y * S, az = c.z * S;
    var len = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
    var nx = ax / len, ny = ay / len, nz = az / len;
    var ux, uy, uz;
    if (Math.abs(ny) < 0.9) { ux = -nz; uy = 0; uz = nx; }
    else { ux = 1; uy = 0; uz = 0; }
    var ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    ux /= ul; uy /= ul; uz /= ul;
    var vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    var R = (0.013 + 0.034 * c.hub + 0.0009 * Math.sqrt(c.n)) * RS;
    var th = k * GOLDEN;
    var r = R * (0.92 + 0.16 * hash(ci * 4000 + k));
    var ox = Math.cos(th), oy = Math.sin(th);
    var jy = (hash(ci * 8000 + k * 3) - 0.5) * R * 1.1;
    return [
      ax + r * (ox * ux + oy * vx),
      ay + r * (ox * uy + oy * vy) + jy,
      az + r * (ox * uz + oy * vz),
    ];
  }

  function buildBuffers(data, opts) {
    var chapters = data.chapters;
    var nCh = chapters.length;
    var withEdges = !!opts.edges;
    var verseStride = opts.verseStride || 1;

    var positions = [], sizes = [], colors = [], phases = [];
    var pIdx = 0;

    for (var i = 0; i < nCh; i++) {
      var c = chapters[i];
      var hub = c.hub;
      var col = c.testament === "OT" ? T.ot : T.nt;
      // chapter anchor
      var ab = PP.anchor.bright + PP.anchor.hubBright * hub;
      positions.push(c.x * S, c.y * S, c.z * S);
      sizes.push(PP.anchor.base + PP.anchor.hub * hub);
      colors.push(Math.min(1, col[0] * ab), Math.min(1, col[1] * ab), Math.min(1, col[2] * ab));
      phases.push(hash(i + 1));
      pIdx++;

      // verse ring points
      for (var k = 0; k < c.n; k += verseStride) {
        var o = verseOffset(c, k, i);
        positions.push(o[0], o[1], o[2]);
        var b = PP.verse.bright * (0.5 + 0.5 * hash(i * 9000 + k * 5) * 2);
        sizes.push(PP.verse.base + PP.verse.hub * hub);
        colors.push(col[0] * b, col[1] * b, col[2] * b);
        phases.push(hash(i * 12000 + k * 7));
        pIdx++;
      }
    }

    // ── optional full-VDB overlay (activates when the export ships it) ─────
    // Shipped contract (appended to graph3d.json, or a second fetch):
    //   vdb_nodes: [{x, y, z, w}]    — world-space word/phrase nodes + weight
    //   vdb_edges: [[a, b, w], …]    — index pairs into vdb_nodes
    // Rendered as a faint monochrome dust channel under the main graph.
    if (CONFIG.vdb.enabled && data.vdb_nodes) {
      var vn = data.vdb_nodes;
      for (var vi = 0; vi < vn.length; vi++) {
        var n = vn[vi];
        if (!n || !isFinite(n.x) || !isFinite(n.y) || !isFinite(n.z)) continue;
        positions.push(n.x, n.y, n.z);
        sizes.push(CONFIG.vdb.nodeSize);
        var vb = 0.4 + 0.6 * Math.min(1, Math.abs(n.w || 0));
        colors.push(T.vdb[0] * vb, T.vdb[1] * vb, T.vdb[2] * vb);
        phases.push(hash(vi * 3 + 91));
        pIdx++;
      }
    }

    function buf(arr) {
      var b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      return b;
    }
    var posBuf = buf(positions), sizeBuf = buf(sizes), colBuf = buf(colors), phaseBuf = buf(phases);
    var pointCount = positions.length / 3;

    // Chapter skeleton: aggregated relata — drawn as thick extruded quads.
    var thickBuf = null, thickCount = 0;
    if (withEdges && data.edges && data.edges.length) {
      var tv = []; // 6 verts per edge (2 triangles), stride 9 floats
      var edges = data.edges;
      var E2 = edges.length;
      for (var e2 = 0; e2 < E2; e2++) {
        var ed2 = edges[e2];
        var A = chapters[ed2[0]], B = chapters[ed2[1]];
        if (!A || !B) continue;
        var w = ed2[2]; // already normalized 0..1 by the generator
        var a = PE.chapter.alphaBase + PE.chapter.alphaCurve * Math.pow(w, PE.chapter.weightPower);
        var ph = hash(e2 * 29 + 3);
        var AX = A.x * S, AY = A.y * S, AZ = A.z * S;
        var BX = B.x * S, BY = B.y * S, BZ = B.z * S;
        // quad: A(-1), B(-1), A(+1) | A(+1), B(-1), B(+1)
        tv.push(AX, AY, AZ, BX, BY, BZ, -1, a, ph,
                BX, BY, BZ, AX, AY, AZ, -1, a, ph,
                AX, AY, AZ, BX, BY, BZ,  1, a, ph,
                AX, AY, AZ, BX, BY, BZ,  1, a, ph,
                BX, BY, BZ, AX, AY, AZ, -1, a, ph,
                BX, BY, BZ, AX, AY, AZ,  1, a, ph);
      }
      if (tv.length) {
        thickBuf = buf(tv);
        thickCount = tv.length / 9;
      }
    }

    // Verse-level relata: every single cross-reference as a thin faint line.
    // Packed as [a, b, votes] with a = chapterIndex * 256 + (verse - 1).
    var edgeBuf = null, edgeCount = 0, eAlpha = null, ePhase = null;
    var ep = [], ea = [], eph = [];
    if (withEdges && data.ve && data.ve.length) {
      var wMax = data.meta && data.meta.max_votes ? data.meta.max_votes : 1154;
      var ve = data.ve;
      var E = ve.length;
      for (var e = 0; e < E; e++) {
        var ed = ve[e];
        var ca = chapters[(ed[0] / 256) | 0], va = ed[0] % 256;
        var cb = chapters[(ed[1] / 256) | 0], vb = ed[1] % 256;
        if (!ca || !cb || va >= ca.n || vb >= cb.n) continue;
        var pa = verseOffset(ca, va, (ed[0] / 256) | 0);
        var pb = verseOffset(cb, vb, (ed[1] / 256) | 0);
        ep.push(pa[0], pa[1], pa[2], pb[0], pb[1], pb[2]);
        var t = Math.pow(ed[2] / wMax, PE.verse.weightPower);
        var a = PE.verse.alphaBase + PE.verse.alphaCurve * t;
        var ph = hash(e * 17 + 5);
        ea.push(a, a);
        eph.push(ph, ph);
      }
    }
    // Full-VDB relata overlay edges (optional, capped for frame budget)
    if (withEdges && CONFIG.vdb.enabled && data.vdb_nodes && data.vdb_edges) {
      var vals = data.vdb_nodes;
      var vE = Math.min(data.vdb_edges.length, CONFIG.vdb.edgeCap);
      for (var e3 = 0; e3 < vE; e3++) {
        var ed3 = data.vdb_edges[e3];
        var na = vals[ed3[0]], nb = vals[ed3[1]];
        if (!na || !nb) continue;
        var w3 = isFinite(ed3[2]) ? Math.min(1, Math.abs(ed3[2])) : 0.5;
        ep.push(na.x, na.y, na.z, nb.x, nb.y, nb.z);
        var a3 = CONFIG.vdb.edgeAlphaBase + CONFIG.vdb.edgeAlphaCurve * w3;
        var ph3 = hash(e3 * 13 + 7);
        ea.push(a3, a3);
        eph.push(ph3, ph3);
      }
    }
    if (ep.length) {
      edgeBuf = buf(ep);
      eAlpha = buf(ea);
      ePhase = buf(eph);
      edgeCount = ep.length / 3;
    }
    return { posBuf: posBuf, sizeBuf: sizeBuf, colBuf: colBuf, phaseBuf: phaseBuf,
             pointCount: pointCount,
             thickBuf: thickBuf, thickCount: thickCount,
             edgeBuf: edgeBuf, eAlpha: eAlpha, ePhase: ePhase, edgeCount: edgeCount };
  }

  // ── camera ──────────────────────────────────────────────────────────────
  function perspective(fov, aspect, near, far) {
    var f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  function multiply(a, b) {
    var o = new Array(16);
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function lookAt(eye, tgt, up) {
    var zx = eye[0] - tgt[0], zy = eye[1] - tgt[1], zz = eye[2] - tgt[2];
    var zl = Math.hypot(zx, zy, zz); zx /= zl; zy /= zl; zz /= zl;
    var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    var xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
            -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
            -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
            -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
  }

  // ── state ───────────────────────────────────────────────────────────────
  var CAM = CONFIG.camera;
  var mode = "full";
  var dpr = Math.min(window.devicePixelRatio || 1, CONFIG.perf.dprCap);
  var isMobile = (navigator.maxTouchPoints > 0 || Math.min(screen.width, screen.height) < 800);

  var geo = null;
  var last = 0, frames = 0, fpsEma = 60, t0 = 0, raf = 0, running = false;
  var lastHiddenFrame = 0;
  var simT = 0; // accumulated simulation time — immune to rAF timestamp jumps

  // ── render loop ─────────────────────────────────────────────────────────
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    // Hidden tabs render a throttled but non-zero rate so pulses/tone stay
    // consistent (a full bail also freezes every state probe).
    if (document.hidden) {
      var hNow = performance.now();
      if (hNow - lastHiddenFrame < 250) { last = now; return; }
      lastHiddenFrame = hNow;
    }
    var dt = Math.min(0.1, (now - last) / 1000);
    if (dt <= 0) dt = 1 / 60;
    last = now;
    simT += dt;
    var t = simT;
    if (t0 === 0) t0 = now;
    frames++;
    var inst = dt > 0 ? 1 / dt : 60;
    fpsEma = fpsEma * 0.95 + inst * 0.05;
    STATS.fps = Math.round(fpsEma);

    if (mode === "full" && now - t0 > CONFIG.perf.liteAfterMs && fpsEma < CONFIG.perf.liteFps) {
      degrade();
      return;
    }

    gl.viewport(0, 0, canvas.width, canvas.height);

    // ── motion perf: lower render resolution while dragging ────────────────
    var moving = drag.on;
    var scale = (moving && CONFIG.perf.dragScale < 1) ? CONFIG.perf.dragScale : 1;
    var tw = Math.max(1, Math.floor(canvas.width * scale));
    var th = Math.max(1, Math.floor(canvas.height * scale));
    if (tw !== lastTw || th !== lastTh) { lastTw = tw; lastTh = th; makeTarget(tw, th); }
    gl.viewport(0, 0, tw, th);

    // Pass 1: additive scene into the HDR target
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.clearColor(T.clear[0], T.clear[1], T.clear[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    var aspect = canvas.width / canvas.height;
    var proj = perspective(55 * Math.PI / 180, aspect, 0.1, 12);

    var yaw = CAM.yawBase + t * CAM.yawSpeed + drag.yaw;
    var pitch = pitchAuto(t) + drag.pitch;
    STATS.lastYaw = yaw; STATS.frameT = t;
    var R = CAM.radius * EX;
    var eyex = R * Math.cos(pitch) * Math.sin(yaw);
    var eyey = R * Math.sin(pitch);
    var eyez = R * Math.cos(pitch) * Math.cos(yaw);
    var view = lookAt([eyex, eyey, eyez], [0, 0, 0], [0, 1, 0]);
    var mvp = multiply(proj, view);
    var dragPixelRatio = dpr * ((moving && CONFIG.perf.dragScale < 1) ? CONFIG.perf.dragScale : 1);
    flushFlares(mvp);

    if (geo.thickBuf && geo.thickCount) {
      gl.useProgram(thickProg);
      gl.uniformMatrix4fv(TK.mvp, false, mvp);
      gl.uniform3f(TK.col, T.edge[0], T.edge[1], T.edge[2]);
      gl.uniform1f(TK.time, t);
      gl.uniform1f(TK.fogFront, PE.fog.front * EX);
      gl.uniform1f(TK.width, PE.chapter.width * dragPixelRatio);
      gl.uniform2f(TK.viewport, canvas.width, canvas.height);
      gl.bindBuffer(gl.ARRAY_BUFFER, geo.thickBuf);
      var stride = 36;
      gl.enableVertexAttribArray(TA.aPos);
      gl.vertexAttribPointer(TA.aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(TA.aOther);
      gl.vertexAttribPointer(TA.aOther, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(TA.aSide);
      gl.vertexAttribPointer(TA.aSide, 1, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(TA.aAlpha);
      gl.vertexAttribPointer(TA.aAlpha, 1, gl.FLOAT, false, stride, 28);
      gl.enableVertexAttribArray(TA.aPhase);
      gl.vertexAttribPointer(TA.aPhase, 1, gl.FLOAT, false, stride, 32);
      gl.drawArrays(gl.TRIANGLES, 0, geo.thickCount);
    }

    if (geo.edgeBuf && geo.edgeCount && !(moving && CONFIG.perf.hideVerseWhileDrag)) {
      gl.useProgram(lineProg);
      gl.uniformMatrix4fv(L.mvp, false, mvp);
      gl.uniform3f(L.col, T.edge[0], T.edge[1], T.edge[2]);
      gl.uniform1f(L.time, t);
      gl.uniform1f(L.fogFront, PE.fog.front * EX);
      gl.bindBuffer(gl.ARRAY_BUFFER, geo.edgeBuf);
      gl.enableVertexAttribArray(LA.aPos);
      gl.vertexAttribPointer(LA.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, geo.eAlpha);
      gl.enableVertexAttribArray(LA.aAlpha);
      gl.vertexAttribPointer(LA.aAlpha, 1, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, geo.ePhase);
      gl.enableVertexAttribArray(LA.aPhase);
      gl.vertexAttribPointer(LA.aPhase, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, geo.edgeCount);
    }

    gl.useProgram(pointProg);
    gl.uniformMatrix4fv(P.mvp, false, mvp);
    gl.uniform1f(P.pointScale, PP.pointScale * EX);
    gl.uniform1f(P.pixelRatio, dragPixelRatio);
    gl.uniform1f(P.time, t);
    gl.uniform1f(P.fogFront, PP.fog.front * EX);
    gl.uniform1f(P.boost, 1.0);
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.posBuf);
    gl.enableVertexAttribArray(PA.aPos);
    gl.vertexAttribPointer(PA.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.sizeBuf);
    gl.enableVertexAttribArray(PA.aSize);
    gl.vertexAttribPointer(PA.aSize, 1, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.colBuf);
    gl.enableVertexAttribArray(PA.aCol);
    gl.vertexAttribPointer(PA.aCol, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.phaseBuf);
    gl.enableVertexAttribArray(PA.aPhase);
    gl.vertexAttribPointer(PA.aPhase, 1, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, geo.pointCount);

    // ── live relata pulses: true 3D spheres of light inside the scene ───
    // Each pulse blooms at its verse's exact world position: a soft
    // expanding halo + a hot core, gold for semantic/thought hits, blue
    // for normal retrieval calls, fading over its lifetime. Same additive
    // point pipeline as the verse dust — no DOM overlay.
    var nowMs = performance.now();
    var nAlive = 0, nPts = 0;
    // camera forward (looking at the origin) — pulses behind the eye would
    // mirror-project as junk at the screen edge, so skip them until the
    // slow orbit brings their verse into view.
    var fx = -eyex, fy = -eyey, fz = -eyez;
    var fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    var PB = pulseBufs || (pulseBufs = makePulseArrays(gl, 192)); // 64 pulses x 3 sprites, allocated ONCE
    for (var pi = 0; pi < pulses.length; pi++) {
      var pg = pulses[pi];
      var age = (nowMs - pg.t) / CONFIG.events.ttlMs;
      if (age >= 1) continue;
      var wxyz = verseOffset(DATA.chapters[pg.ci], pg.vi, pg.ci);
      var dxb = wxyz[0] - eyex, dyb = wxyz[1] - eyey, dzb = wxyz[2] - eyez;
      var dl = Math.sqrt(dxb * dxb + dyb * dyb + dzb * dzb) || 1;
      if ((dxb * fx + dyb * fy + dzb * fz) / dl < 0.12) continue;
      nAlive++;
      var col = pulseColor(pg.kind);
      var ph = pg.node * 0.017;
      // Burst anatomy: a white-hot ignition flash pinned to the verse,
      // then a tight shockwave ring in the pulse's color that expands
      // hard and dies quick — each hit reads as a small explosion, and
      // the relay's pacing turns them into a cascade.
      // Burst anatomy v2: a small white-hot center pinned to the exact
      // verse (the discernible core), then a tighter shockwave ring that
      // expands and dies. Depth occlusion by the dust shell hides the
      // back/center bursts so the surface pops stay crisp.
      var flashT = Math.min(age / 0.20, 1);
      var flashW = Math.pow(1 - flashT, 0.5);
      var p3 = nPts * 3; PB.pos[p3] = wxyz[0]; PB.pos[p3+1] = wxyz[1]; PB.pos[p3+2] = wxyz[2];
      PB.size[nPts] = 0.32 + 0.30 * flashT;
      PB.col[p3] = flashW * 1.0; PB.col[p3+1] = flashW * 0.96; PB.col[p3+2] = flashW * 0.86;
      PB.phase[nPts] = ph; nPts++;
      // The shockwave ring is now REAL geometry: the 3D sphere pass below
      // spawns, expands, and contracts it along with the light envelope.
    }
    if (nPts) {
      if (!pulseBufs) {
        pulseBufs = { pos: gl.createBuffer(), size: gl.createBuffer(),
                      col: gl.createBuffer(), phase: gl.createBuffer() };
      }
      gl.useProgram(pointProg);
      gl.uniformMatrix4fv(P.mvp, false, mvp);
      // Pulse points get their own scale+energy: the dust constants render
      // sub-pixel shimmers, but a bloom must rasterize real pixels and
      // carry real energy.
      gl.uniform1f(P.pointScale, 18 * EX);
      gl.uniform1f(P.pixelRatio, dragPixelRatio);
      gl.uniform1f(P.time, t);
      gl.uniform1f(P.fogFront, PP.fog.front * EX);
      gl.uniform1f(P.boost, 10);
      gl.bindBuffer(gl.ARRAY_BUFFER, pulseBufs.pos);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pulseBufs.posBuf.subarray(0, nPts * 3));
      gl.enableVertexAttribArray(PA.aPos);
      gl.vertexAttribPointer(PA.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, pulseBufs.size);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pulseBufs.sizeBuf.subarray(0, nPts));
      gl.enableVertexAttribArray(PA.aSize);
      gl.vertexAttribPointer(PA.aSize, 1, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, pulseBufs.col);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pulseBufs.colBuf.subarray(0, nPts * 3));
      gl.enableVertexAttribArray(PA.aCol);
      gl.vertexAttribPointer(PA.aCol, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, pulseBufs.phase);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pulseBufs.phaseBuf.subarray(0, nPts));
      gl.enableVertexAttribArray(PA.aPhase);
      gl.vertexAttribPointer(PA.aPhase, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, nPts);
    }
    // ── 3D pulse spheres: spawn, expand, contract with the light ──────────
    if (nAlive) {
      gl.useProgram(sphereProg);
      gl.uniformMatrix4fv(SP.mvp, false, mvp);
      gl.uniform3f(SP.cam, eyex, eyey, eyez);
      gl.bindBuffer(gl.ARRAY_BUFFER, sphereBuf);
      gl.enableVertexAttribArray(SPHERE_A.aPos);
      gl.vertexAttribPointer(SPHERE_A.aPos, 3, gl.FLOAT, false, 0, 0);
      for (var si = 0; si < pulses.length; si++) {
        var sp = pulses[si];
        var sage = (performance.now() - sp.t) / CONFIG.events.ttlMs;
        if (sage >= 1) continue;
        var spHue = pulseColor(sp.kind);
        var wxyzS = verseOffset(DATA.chapters[sp.ci], sp.vi, sp.ci);
        var env = Math.pow(1 - sage, 0.85);
        var rad = 0.62 * Math.pow(Math.sin(Math.PI * sage), 0.9);
        gl.uniform3f(SP.center, wxyzS[0], wxyzS[1], wxyzS[2]);
        gl.uniform3f(SP.col, spHue[0], spHue[1], spHue[2]);
        // outer shell — rim-lit, more transparent
        gl.uniform1f(SP.radius, rad);
        gl.uniform1f(SP.body, 0.3);
        gl.uniform1f(SP.alpha, env * 0.85);
        gl.drawArrays(gl.TRIANGLES, 0, SPHERE_COUNT);
        // inner ball — smaller, denser (less transparent) core of the light
        gl.uniform1f(SP.radius, rad * 0.42);
        gl.uniform1f(SP.body, 0.9);
        gl.uniform1f(SP.alpha, env * 1.25);
        gl.drawArrays(gl.TRIANGLES, 0, SPHERE_COUNT);
      }
      gl.disableVertexAttribArray(SPHERE_A.aPos);
    }
    if (pulses.length > nAlive) {
      pulses = pulses.filter(function (q) { return performance.now() - q.t <= CONFIG.events.ttlMs; });
    }
    STATS.pulses = nAlive;

    // Pass 2: tone map to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(copyProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(CA.aPos);
    gl.vertexAttribPointer(CA.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.uniform1i(C.tex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function degrade() {
    mode = "lite";
    STATS.degraded = true;
    STATS.mode = "lite";
    dpr = 1;
    geo = buildBuffers(DATA, { edges: false, verseStride: 2 });
    STATS.points = geo.pointCount;
    STATS.edges = 0;
    STATS.chapterEdges = 0;
    resize();
  }

  // ── resize / input ──────────────────────────────────────────────────────
  function resize() {
    var w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    var h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      makeTarget(w, h);
    }
  }

  // ── grab-to-pan: drag dead air (or the canvas) to steer the view ─────────
  // While the pointer is down, the auto-orbit freezes and the hand controls
  // yaw/pitch. On release, the offsets are re-based so the slow rotation
  // resumes seamlessly from exactly where the hand left it.
  var drag = { on: false, yaw: 0, pitch: 0, startX: 0, startY: 0, grabYaw: 0, grabPitch: 0 };

  function pitchAuto(t) {
    return CAM.pitchBase + CAM.pitchWobble * Math.sin(t * CAM.pitchSpeed);
  }

  function dragDown(e) {
    // Grab-to-pan fires anywhere EXCEPT interactive/tool chrome. The DOM
    // layering means clicks on "dead air" land on the full-viewport shell
    // and its content, never on the background canvas — so the check is
    // inverted: reject controls, accept everything else. Clicking (without
    // dragging) still reaches the app untouched; only held-and-moved drags
    // grab the view. Text selection inside the reader is suppressed while
    // a drag is in progress (user-select none), restored on release.
    var tgt = e.target;
    if (!tgt || !tgt.closest) return;
    if (tgt.closest("button, a, input, textarea, select, label, .left-panel, .levi-chat, .reader-chapter, .reader-grid, .enrich-inner, .study-focus-content, .study-notes-panel")) return;
    if (e.pointerType === "touch" && tgt !== canvas) return; // touch keeps native scroll in the app; canvas drag works on the standalone
    drag.on = true;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.grabYaw = (CAM.yawBase + simT * CAM.yawSpeed) + drag.yaw;
    drag.grabPitch = pitchAuto(simT) + drag.pitch;
    document.body.style.userSelect = "none";
    canvas.style.cursor = "grabbing";
    if (e.pointerType !== "touch") {
      try { e.preventDefault(); } catch (err) {}
    }
  }
  function dragMove(e) {
    if (!drag.on) return;
    drag.yaw = drag.grabYaw + (e.clientX - drag.startX) * CAM.dragSpeed;
    drag.pitch = drag.grabPitch + (e.clientY - drag.startY) * CAM.dragPitch;
    drag.pitch = Math.max(-CAM.pitchClamp, Math.min(CAM.pitchClamp, drag.pitch));
  }
  function dragUp() {
    if (!drag.on) return;
    drag.on = false;
    // Re-base the hand's angle as an offset over the auto-orbit so the
    // rotation continues from here without a jump.
    drag.yaw = drag.yaw - (CAM.yawBase + simT * CAM.yawSpeed);
    drag.pitch = drag.pitch - pitchAuto(simT);
    document.body.style.userSelect = "";
    canvas.style.cursor = "";
    // A drag-induced drop can trip the lite-mode guard; the full web comes
    // back once the pointer lifts.
    if (STATS.degraded && mode === "lite" && DATA) {
      mode = "full";
      STATS.degraded = false;
      STATS.mode = "full";
      dpr = Math.min(window.devicePixelRatio || 1, CONFIG.perf.dprCap);
      geo = buildBuffers(DATA, { edges: true, verseStride: 1 });
      STATS.points = geo.pointCount;
      STATS.edges = geo.edgeCount / 2;
      STATS.chapterEdges = geo.thickCount / 6;
      resize();
      t0 = 0; // restart the degrade clock
    }
  }

  document.addEventListener("pointerdown", dragDown, { passive: false });
  document.addEventListener("pointermove", dragMove, { passive: true });
  document.addEventListener("pointerup", dragUp);
  document.addEventListener("pointercancel", dragUp);

  // ── live relata pulses ──────────────────────────────────────────────────
  // Levi's tool pulls (canonical "Book Ch:V" refs) arrive over the relay's
  // SSE stream; the matching verses light up and their synapses flash.
  var chapterLookup = new Map();   // "Book.Ch" -> chapter index
  var nodeEdgeMap = new Map();     // packed verse id -> [edge indices]
  var pulses = [];                 // { node, ci, vi, t }

  function parseRefToNode(ref) {
    var m = /^(.+?)\s+(\d+):(\d+)$/.exec(String(ref).trim());
    if (!m) return null;
    var ci = chapterLookup.get(m[1] + "." + m[2]);
    if (ci === undefined) return null;
    var c = DATA.chapters[ci];
    var v = parseInt(m[3], 10) - 1;
    if (v < 0 || v >= c.n) return null;
    return { ci: ci, vi: v, node: ci * 256 + v };
  }

  function pulseColor(kind) {
    if (kind === "semantic") return CONFIG.events.semanticColor;
    if (kind === "think" || kind === "think-word" || kind === "think-strongs") return CONFIG.events.thoughtColor;
    return CONFIG.events.defaultColor;
  }

  function pushPulse(n, kind) {
    if (!n) return;
    var now = performance.now();
    for (var i = 0; i < pulses.length; i++) {
      if (pulses[i].node === n.node) {
        pulses[i].t = now;
        pulses[i].kind = kind || "relata";
        return;
      }
    }
    pulses.push({ node: n.node, ci: n.ci, vi: n.vi, t: now, kind: kind || "relata" });
    if (pulses.length > 64) pulses.shift();
    // The pulse renders as a layered 3D light sphere inside the scene
    // (aura, halo, hot core). The DOM flare path stays dormant — the
    // screenspace halos read cheap against the GL bloom.
  }

  // ── DOM flare overlays: pulses bloom as CSS glow bursts ───────────────
  // Projected onto the pulse's screen position each frame — no GL overlay
  // paths, works on every GPU, and the warm/gold semantic flare reads
  // clearly against the cold field.
  var flareHost = null;
  var pendingFlares = [];

  function ensureFlares() {
    if (flareHost || !document.body) return;
    var st = document.createElement("style");
    st.textContent =
      "#brain-flares{position:fixed;inset:0;pointer-events:none;z-index:9999;overflow:hidden;}" +
      ".brain-flare{position:fixed;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;" +
      "background:radial-gradient(circle,rgba(240,246,255,0.95) 0%,rgba(150,190,255,0.45) 35%,rgba(120,150,255,0) 70%);" +
      "animation:brainflare 2.6s ease-out forwards;will-change:transform,opacity;}" +
      ".brain-flare.bf-sem{background:radial-gradient(circle,rgba(255,244,214,0.98) 0%,rgba(255,196,110,0.55) 35%,rgba(255,160,80,0) 70%);" +
      "box-shadow:0 0 80px 24px rgba(255,190,110,0.28);}" +
      ".brain-flare.bf-near{width:26px;height:26px;margin:-13px 0 0 -13px;animation-duration:2.2s;}" +
      "@keyframes brainflare{0%{transform:scale(0.5);opacity:0.9;}12%{opacity:1;transform:scale(1);}100%{transform:scale(3.2);opacity:0;}}";
    document.head.appendChild(st);
    flareHost = document.createElement("div");
    flareHost.id = "brain-flares";
    document.body.appendChild(flareHost);
  }

  function projectClip(m, v) {
    var cx = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12];
    var cy = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13];
    var cz = m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14];
    var cw = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15];
    if (cw <= 0.001) return null;
    return { x: (cx / cw + 1) / 2, y: (1 - cy / cw) / 2, z: cz / cw };
  }

  function spawnFlare(u, v, kind, near) {
    if (!u) return;
    var f = document.createElement("div");
    f.className = "brain-flare" + ((kind === "semantic" || kind === "think" || kind === "think-word" || kind === "think-strongs") ? " bf-sem" : "") + (near ? " bf-near" : "");
    f.style.left = (u.x * canvas.clientWidth) + "px";
    f.style.top = (u.y * canvas.clientHeight) + "px";
    flareHost.appendChild(f);
    setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 2700);
  }

  function flushFlares(m) {
    if (!DATA || !pendingFlares.length) return;
    for (var i = 0; i < pendingFlares.length; i++) {
      var pf = pendingFlares[i];
      var pc = DATA.chapters[pf.ci];
      if (!pc) continue;
      var po = verseOffset(pc, pf.vi, pf.ci);
      var u = projectClip(m, [po[0], po[1], po[2]]);
      if (u && u.z > -1 && u.z < 1) spawnFlare(u, po, pf.kind, false);
      var es = nodeEdgeMap.get(pf.node);
      if (es) {
        var n = Math.min(6, es.length);
        for (var k2 = 0; k2 < n; k2++) {
          var hd = DATA.ve[es[k2]];
          var hca = DATA.chapters[(hd[0] / 256) | 0], hva = hd[0] % 256;
          var hcb = DATA.chapters[(hd[1] / 256) | 0], hvb = hd[1] % 256;
          if (!hca || !hcb || hva >= hca.n || hvb >= hcb.n) continue;
          var nb = (hd[0] % 256 === pf.vi && (hd[0] / 256 | 0) === pf.ci)
            ? verseOffset(hcb, hvb, hd[1] / 256 | 0)
            : verseOffset(hca, hva, hd[0] / 256 | 0);
          var nu = projectClip(m, nb);
          if (nu && nu.z > -1 && nu.z < 1) spawnFlare(nu, nb, pf.kind, true);
        }
      }
    }
    pendingFlares.length = 0;
  }

  function connectPulses() {
    if (!CONFIG.events.enabled) { STATS.events = "off"; return; }
    try {
      var es = new EventSource(CONFIG.events.url + "/events");
      es.onopen = function () { STATS.events = "connected"; };
      es.onmessage = function (msg) {
        try {
          var d = JSON.parse(msg.data);
          var refs = d.refs || [];
          var kind = d.kind || "relata";
          for (var i = 0; i < refs.length; i++) pushPulse(parseRefToNode(refs[i]), kind);
        } catch (e) { /* ignore malformed */ }
      };
      es.onerror = function () { STATS.events = "failed"; };
    } catch (e) {
      STATS.events = "off";
    }
  }

  // debug hook (used by tests): pulse a ref by hand, optionally with a kind
  window.__BRAINVIZ.testPulse = function (ref, kind) {
    if (!DATA) return false;
    var n = parseRefToNode(ref);
    if (!n) return false;
    pushPulse(n, kind);
    return true;
  };
  window.__BRAINVIZ._dbg = function () {
    return { len: pulses.length, ages: pulses.map(function (p) { return Math.round(performance.now() - p.t); }),
             live: STATS.pulses, node0: pulses[0] ? pulses[0].node : null,
             moving: drag.on, degraded: STATS.degraded, mode: mode,
             dYaw: drag.yaw, grabYaw: drag.grabYaw, startX: drag.startX };
  };

  function _activePulseCount() {
    var nowP = performance.now();
    var n = 0;
    for (var i = 0; i < pulses.length; i++) {
      if (nowP - pulses[i].t <= CONFIG.events.ttlMs) n++;
    }
    return n;
  }

  // Pulse overlay: static-style buffers rebuilt on a short timer (never
  // per-frame), drawn through the same pipeline as the verse lines.
  var lastTw = 0, lastTh = 0;
  var pulseBufs = null; // lazily created GL buffers for the 3D pulse sprites
  function makePulseArrays(gl, cap) {
    function newBuf(n) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, n, gl.DYNAMIC_DRAW); return b; }
    var o = {
      pos: new Float32Array(cap * 3), size: new Float32Array(cap),
      col: new Float32Array(cap * 3), phase: new Float32Array(cap),
    };
    o.posBuf = newBuf(o.pos.byteLength);
    o.sizeBuf = newBuf(o.size.byteLength);
    o.colBuf = newBuf(o.col.byteLength);
    o.phaseBuf = newBuf(o.phase.byteLength);
    return o;
  }

    o.posBuf = gl.createBuffer(); o.sizeBuf = gl.createBuffer(); o.colBuf = gl.createBuffer(); o.phaseBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, o.posBuf); gl.bufferData(gl.ARRAY_BUFFER, o.pos.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, o.sizeBuf); gl.bufferData(gl.ARRAY_BUFFER, o.size.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, o.colBuf); gl.bufferData(gl.ARRAY_BUFFER, o.col.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, o.phaseBuf); gl.bufferData(gl.ARRAY_BUFFER, o.phase.byteLength, gl.DYNAMIC_DRAW);

  DATA_SOURCE
    .then(function (d) {
      DATA = d;
      // ref -> node lookup + reverse edge index for pulses
      for (var ci = 0; ci < DATA.chapters.length; ci++) {
        var ch = DATA.chapters[ci];
        chapterLookup.set(ch.id, ci);
      }
      if (DATA.ve) {
        for (var ei = 0; ei < DATA.ve.length; ei++) {
          var e = DATA.ve[ei];
          var a = e[0], b = e[1];
          if (!nodeEdgeMap.has(a)) nodeEdgeMap.set(a, []);
          nodeEdgeMap.get(a).push(ei);
          if (!nodeEdgeMap.has(b)) nodeEdgeMap.set(b, []);
          nodeEdgeMap.get(b).push(ei);
        }
      }
      connectPulses();

      var opts = { edges: !isMobile, verseStride: 1 };
      if (isMobile) { mode = "lite"; STATS.mode = "lite"; }
      geo = buildBuffers(DATA, opts);
      STATS.points = geo.pointCount;
      STATS.edges = geo.edgeCount / 2; // verse-level relata
      STATS.chapterEdges = geo.thickCount / 6;

      document.body.classList.add("brain-bg");
      var amb = document.getElementById("ambient-canvas");
      var viz = document.getElementById("viz-canvas");
      if (amb) amb.style.display = "none";
      if (viz) viz.style.display = "none";

      window.addEventListener("resize", resize);
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) last = 0;
      });

      resize();
      running = true;
      STATS.ok = true;
      raf = requestAnimationFrame(frame);
    })
    .catch(function () {
      canvas.remove();
    });

  canvas.addEventListener("webglcontextlost", function (e) {
    e.preventDefault();
    running = false;
    STATS.ok = false;
    canvas.remove();
  }, false);
})();
