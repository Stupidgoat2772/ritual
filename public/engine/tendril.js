(function () {
  "use strict";

  var MAX_TENDRILS = 42;
  var STEPS = 36;
  var FLOATS_PER_VERTEX = 6;
  var VERTICES_PER_SEGMENT = 6;

  var TendrilSystem = {
    gl: null,
    program: null,
    vao: null,
    buffer: null,
    loc: null,
    specs: null,
    capacity: MAX_TENDRILS * STEPS * VERTICES_PER_SEGMENT * FLOATS_PER_VERTEX,

    init: function (gl) {
      if (this.program && this.gl === gl) return;

      var vs = "#version 300 es\n" +
        "precision highp float;\n" +
        "layout(location=0) in vec2 aPos;\n" +
        "layout(location=1) in vec2 aNormal;\n" +
        "layout(location=2) in float aSide;\n" +
        "layout(location=3) in float aFlow;\n" +
        "uniform vec2 uResolution;\n" +
        "uniform float uWidth;\n" +
        "out float vSide;\n" +
        "out float vFlow;\n" +
        "void main(){\n" +
        "  vec2 px = vec2(2.0 / max(uResolution.x, 1.0), 2.0 / max(uResolution.y, 1.0));\n" +
        "  gl_Position = vec4(aPos + aNormal * aSide * uWidth * px, 0.0, 1.0);\n" +
        "  vSide = aSide;\n" +
        "  vFlow = aFlow;\n" +
        "}\n";

      var fs = "#version 300 es\n" +
        "precision highp float;\n" +
        "in float vSide;\n" +
        "in float vFlow;\n" +
        "uniform vec3 uColor;\n" +
        "uniform float uAlpha;\n" +
        "uniform float uTime;\n" +
        "uniform float uCore;\n" +
        "out vec4 outColor;\n" +
        "void main(){\n" +
        "  float center = 1.0 - smoothstep(0.08, 1.0, abs(vSide));\n" +
        "  float body = mix(center, pow(center, 2.8), uCore);\n" +
        "  float pulse = 0.80 + 0.20 * sin(uTime * 2.4 - vFlow * 8.0);\n" +
        "  float taper = smoothstep(0.0, 0.14, vFlow) * (1.0 - smoothstep(0.82, 1.0, vFlow));\n" +
        "  outColor = vec4(uColor, uAlpha * body * pulse * (0.35 + 0.65 * taper));\n" +
        "}\n";

      this.gl = gl;
      this.program = link(gl, vs, fs);
      this.loc = {
        resolution: gl.getUniformLocation(this.program, "uResolution"),
        width: gl.getUniformLocation(this.program, "uWidth"),
        color: gl.getUniformLocation(this.program, "uColor"),
        alpha: gl.getUniformLocation(this.program, "uAlpha"),
        time: gl.getUniformLocation(this.program, "uTime"),
        core: gl.getUniformLocation(this.program, "uCore")
      };
      this.specs = makeSpecs();
      this.vao = gl.createVertexArray();
      this.buffer = gl.createBuffer();

      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 4, gl.DYNAMIC_DRAW);

      var stride = FLOATS_PER_VERTEX * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 2 * 4);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 4 * 4);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 5 * 4);

      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    },

    render: function (gl, time, w, h, gyro, gardenState) {
      if (!this.program || this.gl !== gl) this.init(gl);

      time = (Number(time) || 0) * 0.001;

      var count = clamp(Math.floor(Number(gardenState && gardenState.tendrils) || 0), 0, MAX_TENDRILS);
      if (count < 1 || w <= 0 || h <= 0) return;

      var warmth = clamp(Number(gardenState && gardenState.warmth) || 0, 0, 1);
      var geometry = buildGeometry(this.specs, count, time, w, h, gyro, warmth);
      if (!geometry.vertices) return;

      var brightness = lerp(0.45, 1.0, warmth);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, geometry.data);
      gl.uniform2f(this.loc.resolution, Math.max(1, w), Math.max(1, h));
      gl.uniform3f(this.loc.color, 0.12 * brightness, 0.82 * brightness, 1.0 * brightness);
      gl.uniform1f(this.loc.time, time);

      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);

      drawPass(gl, this.loc, geometry.vertices, lerp(9, 18, warmth), 0.09 + warmth * 0.12, 0.0);
      drawPass(gl, this.loc, geometry.vertices, lerp(1.2, 2.4, warmth), 0.22 + warmth * 0.34, 1.0);

      gl.depthMask(true);
      gl.bindVertexArray(null);
    }
  };

  function buildGeometry(specs, count, time, w, h, gyro, warmth) {
    var g = normalizedGyro(gyro);
    var aspect = w / Math.max(1, h);
    var data = new Float32Array(count * STEPS * VERTICES_PER_SEGMENT * FLOATS_PER_VERTEX);
    var offset = 0;

    for (var i = 0; i < count; i++) {
      var spec = specs[i];
      var dir = [Math.cos(spec.angle), Math.sin(spec.angle)];
      var side = [-dir[1] / aspect, dir[0]];
      var sway = Math.sin(time * spec.speed + spec.phase) * 0.055;
      var gyroPush = (g.x * side[0] - g.y * side[1] + g.z * 0.25) * 0.12;
      var rawGrowth = fract(time * 0.075 + spec.delay);
      var growth = clamp(smoothstep(0.0, 0.82, rawGrowth), 0.08, 1.0);
      var length = spec.length * lerp(0.88, 1.08, warmth);
      var p0 = [0, 0];
      var p3 = [dir[0] * length / aspect, dir[1] * length];
      var bend1 = spec.bend + sway + gyroPush;
      var bend2 = spec.curl - sway * 0.7 + gyroPush * 0.5;
      var p1 = [
        dir[0] * length * 0.28 / aspect + side[0] * bend1,
        dir[1] * length * 0.28 + side[1] * bend1
      ];
      var p2 = [
        dir[0] * length * 0.68 / aspect + side[0] * bend2,
        dir[1] * length * 0.68 + side[1] * bend2
      ];
      var visible = Math.max(1, Math.floor(STEPS * growth));
      var last = bezier(p0, p1, p2, p3, 0);

      for (var s = 1; s <= visible; s++) {
        var t = s / STEPS;
        var cur = bezier(p0, p1, p2, p3, t);
        offset = pushSegment(data, offset, last, cur, (s - 1) / STEPS, t, w, h);
        last = cur;
      }
    }

    return { data: data.subarray(0, offset), vertices: offset / FLOATS_PER_VERTEX };
  }

  function pushSegment(data, offset, a, b, flowA, flowB, w, h) {
    var dx = (b[0] - a[0]) * w;
    var dy = (b[1] - a[1]) * h;
    var len = Math.max(0.00001, Math.sqrt(dx * dx + dy * dy));
    var normal = [-dy / len, dx / len];

    offset = pushVertex(data, offset, a, normal, -1, flowA);
    offset = pushVertex(data, offset, a, normal, 1, flowA);
    offset = pushVertex(data, offset, b, normal, -1, flowB);
    offset = pushVertex(data, offset, b, normal, -1, flowB);
    offset = pushVertex(data, offset, a, normal, 1, flowA);
    offset = pushVertex(data, offset, b, normal, 1, flowB);
    return offset;
  }

  function pushVertex(data, offset, point, normal, side, flow) {
    data[offset++] = point[0];
    data[offset++] = point[1];
    data[offset++] = normal[0];
    data[offset++] = normal[1];
    data[offset++] = side;
    data[offset++] = flow;
    return offset;
  }

  function drawPass(gl, loc, vertices, width, alpha, core) {
    gl.uniform1f(loc.width, width);
    gl.uniform1f(loc.alpha, alpha);
    gl.uniform1f(loc.core, core);
    gl.drawArrays(gl.TRIANGLES, 0, vertices);
  }

  function makeSpecs() {
    var specs = [];
    var golden = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < MAX_TENDRILS; i++) {
      specs.push({
        angle: i * golden + (hash(i + 1) - 0.5) * 0.42,
        length: lerp(0.34, 0.92, hash(i + 9)),
        bend: lerp(-0.42, 0.42, hash(i + 17)),
        curl: lerp(-0.32, 0.32, hash(i + 29)),
        phase: hash(i + 41) * Math.PI * 2,
        speed: lerp(0.65, 1.45, hash(i + 53)),
        delay: hash(i + 67) * 0.9
      });
    }
    return specs;
  }

  function bezier(a, b, c, d, t) {
    var mt = 1 - t;
    var aa = mt * mt * mt;
    var bb = 3 * mt * mt * t;
    var cc = 3 * mt * t * t;
    var dd = t * t * t;
    return [
      a[0] * aa + b[0] * bb + c[0] * cc + d[0] * dd,
      a[1] * aa + b[1] * bb + c[1] * cc + d[1] * dd
    ];
  }

  function normalizedGyro(gyro) {
    gyro = gyro || {};
    return {
      x: clamp(Number(gyro.x) || 0, -1, 1),
      y: clamp(Number(gyro.y) || 0, -1, 1),
      z: clamp(Number(gyro.z) || 0, -1, 1)
    };
  }

  function compile(gl, type, src) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(shader) || "unknown shader compile error";
      gl.deleteShader(shader);
      throw new Error("TendrilSystem shader compile failed: " + log);
    }
    return shader;
  }

  function link(gl, vs, fs) {
    var vertex = compile(gl, gl.VERTEX_SHADER, vs);
    var fragment = compile(gl, gl.FRAGMENT_SHADER, fs);
    var program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      var log = gl.getProgramInfoLog(program) || "unknown program link error";
      gl.deleteProgram(program);
      throw new Error("TendrilSystem program link failed: " + log);
    }
    return program;
  }

  function hash(n) {
    return fract(Math.sin(n * 127.1 + 311.7) * 43758.5453123);
  }

  function fract(n) {
    return n - Math.floor(n);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  window.TendrilSystem = TendrilSystem;
})();
