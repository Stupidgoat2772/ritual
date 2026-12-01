(function (global) {
  "use strict";

  const VERTEX_SHADER = `#version 300 es
precision highp float;

in vec3 a_position;
in vec3 a_normal;

uniform mat4 u_matrix;
uniform mat4 u_model;

out vec3 v_normal;
out vec3 v_world;

void main() {
  vec4 world = u_model * vec4(a_position, 1.0);
  v_world = world.xyz;
  v_normal = normalize(mat3(u_model) * a_normal);
  gl_Position = u_matrix * vec4(a_position, 1.0);
}`;

  const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 v_normal;
in vec3 v_world;

uniform float u_time;
uniform float u_warmth;

out vec4 outColor;

void main() {
  vec3 normal = normalize(v_normal);
  vec3 viewDir = normalize(vec3(0.0, 0.0, 0.0) - v_world);
  vec3 lightDir = normalize(vec3(-0.24, 0.48, 0.84));

  float lit = max(dot(normal, lightDir), 0.0) * 0.28 + 0.42;
  float rim = pow(1.0 - abs(dot(normal, viewDir)), 2.0);
  float pulse = 0.92 + sin(u_time * 0.7) * 0.035;
  float glow = rim * (0.22 + clamp(u_warmth, 0.0, 1.0) * 0.58);

  vec3 blueWhite = vec3(0.68, 0.84, 1.0);
  vec3 softWhite = vec3(0.92, 0.97, 1.0);
  vec3 color = mix(blueWhite, softWhite, 0.38) * (lit + glow) * pulse;
  float alpha = clamp(0.055 + clamp(u_warmth, 0.0, 1.0) * 0.025 + rim * 0.025, 0.035, 0.105);

  outColor = vec4(color, alpha);
}`;

  const state = {
    gl: null,
    program: null,
    vao: null,
    buffer: null,
    count: 0,
    attribs: null,
    uniforms: null,
  };

  function init(gl) {
    if (!gl || typeof gl.createVertexArray !== "function") return false;
    if (state.gl === gl && state.program) return true;

    const program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    const data = [];
    addBox(data, -0.11, -0.82, -0.07, 0.11, 0.92, 0.07);
    addBox(data, -0.50, 0.18, -0.065, 0.50, 0.40, 0.065);

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    const position = gl.getAttribLocation(program, "a_position");
    const normal = gl.getAttribLocation(program, "a_normal");

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(normal);
    gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    state.gl = gl;
    state.program = program;
    state.vao = vao;
    state.buffer = buffer;
    state.count = data.length / 6;
    state.attribs = { position, normal };
    state.uniforms = {
      matrix: gl.getUniformLocation(program, "u_matrix"),
      model: gl.getUniformLocation(program, "u_model"),
      time: gl.getUniformLocation(program, "u_time"),
      warmth: gl.getUniformLocation(program, "u_warmth"),
    };
    return true;
  }

  function render(gl, time, w, h, gyro, gardenState) {
    if (!state.program || state.gl !== gl) {
      if (!init(gl)) return;
    }

    const width = Math.max(1, w || gl.canvas.width || 1);
    const height = Math.max(1, h || gl.canvas.height || 1);
    const warmth = clamp(gardenState && gardenState.warmth || 0, 0, 1);
    const gx = clamp(gyro && gyro.x || 0, -1, 1);
    const gy = clamp(gyro && gyro.y || 0, -1, 1);
    const gz = clamp(gyro && gyro.z || 0, -1, 1);
    const seconds = (Number(time) || 0) * 0.001;

    let model = identity();
    model = multiply(model, translate(0, -0.16, -3.55));
    model = multiply(model, rotateY(gx * 0.34 + Math.sin(seconds * 0.18) * 0.04));
    model = multiply(model, rotateX(-gy * 0.26 + Math.cos(seconds * 0.14) * 0.025));
    model = multiply(model, rotateZ(gz * 0.14 + Math.sin(seconds * 0.11) * 0.018));
    model = multiply(model, scale(0.72));

    const projection = perspective(Math.PI / 4.4, width / height, 0.1, 18);
    const matrix = multiply(projection, model);

    const blendWasEnabled = gl.isEnabled(gl.BLEND);
    const depthWasEnabled = gl.isEnabled(gl.DEPTH_TEST);
    const cullWasEnabled = gl.isEnabled(gl.CULL_FACE);
    const previousDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK);
    const previousBlendSrcRgb = gl.getParameter(gl.BLEND_SRC_RGB);
    const previousBlendDstRgb = gl.getParameter(gl.BLEND_DST_RGB);
    const previousBlendSrcAlpha = gl.getParameter(gl.BLEND_SRC_ALPHA);
    const previousBlendDstAlpha = gl.getParameter(gl.BLEND_DST_ALPHA);
    const previousProgram = gl.getParameter(gl.CURRENT_PROGRAM);
    const previousVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);

    gl.useProgram(state.program);
    gl.bindVertexArray(state.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);

    gl.uniformMatrix4fv(state.uniforms.matrix, false, matrix);
    gl.uniformMatrix4fv(state.uniforms.model, false, model);
    gl.uniform1f(state.uniforms.time, seconds);
    gl.uniform1f(state.uniforms.warmth, warmth);
    gl.drawArrays(gl.TRIANGLES, 0, state.count);

    gl.bindVertexArray(previousVao);
    gl.useProgram(previousProgram);
    gl.depthMask(previousDepthMask);
    gl.blendFuncSeparate(previousBlendSrcRgb, previousBlendDstRgb, previousBlendSrcAlpha, previousBlendDstAlpha);
    if (cullWasEnabled) gl.enable(gl.CULL_FACE);
    if (!depthWasEnabled) gl.disable(gl.DEPTH_TEST);
    if (!blendWasEnabled) gl.disable(gl.BLEND);
  }

  function addBox(out, x0, y0, z0, x1, y1, z1) {
    const faces = [
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]],
      [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
      [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]],
      [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]],
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]],
    ];

    for (let f = 0; f < faces.length; f++) {
      const face = faces[f];
      const normal = face[4];
      const order = [0, 1, 2, 0, 2, 3];
      for (let i = 0; i < order.length; i++) {
        const point = face[order[i]];
        out.push(point[0], point[1], point[2], normal[0], normal[1], normal[2]);
      }
    }
  }

  function createProgram(gl, vertexSource, fragmentSource) {
    const vertex = createShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) || "CrossRenderer shader link failed.";
      gl.deleteProgram(program);
      throw new Error(message);
    }
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return program;
  }

  function createShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || "CrossRenderer shader compile failed.";
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }

  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function identity() {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
  }

  function translate(x, y, z) {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      x, y, z, 1,
    ]);
  }

  function scale(value) {
    return new Float32Array([
      value, 0, 0, 0,
      0, value, 0, 0,
      0, 0, value, 0,
      0, 0, 0, 1,
    ]);
  }

  function rotateX(rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return new Float32Array([
      1, 0, 0, 0,
      0, c, s, 0,
      0, -s, c, 0,
      0, 0, 0, 1,
    ]);
  }

  function rotateY(rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return new Float32Array([
      c, 0, -s, 0,
      0, 1, 0, 0,
      s, 0, c, 0,
      0, 0, 0, 1,
    ]);
  }

  function rotateZ(rad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return new Float32Array([
      c, s, 0, 0,
      -s, c, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
  }

  function multiply(a, b) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        out[col * 4 + row] =
          a[0 * 4 + row] * b[col * 4 + 0] +
          a[1 * 4 + row] * b[col * 4 + 1] +
          a[2 * 4 + row] * b[col * 4 + 2] +
          a[3 * 4 + row] * b[col * 4 + 3];
      }
    }
    return out;
  }

  function clamp(value, min, max) {
    value = Number(value) || 0;
    return Math.max(min, Math.min(max, value));
  }

  global.CrossRenderer = { init, render };
})(typeof window !== "undefined" ? window : globalThis);
