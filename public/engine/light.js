// Living light WebGL2 fullscreen glow pass
window.LivingLight = (() => {
  const VERT = `#version 300 es
precision highp float;

in vec2 aPos;
out vec2 vUv;

void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

  const FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uGyro;
uniform float uWarmth;

vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453123) * 2.0 - 1.0;
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = dot(hash22(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0));
  float b = dot(hash22(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(hash22(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(hash22(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);

  for (int i = 0; i < 5; i++) {
    sum += noise(p) * amp;
    p = rot * p * 2.03 + 17.13;
    amp *= 0.52;
  }

  return sum;
}

void main() {
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  vec2 uv = (vUv - 0.5) * aspect;
  float t = uTime * 0.001;

  vec2 drift = vec2(
    fbm(vec2(t * 0.12, 1.7)),
    fbm(vec2(4.2, t * 0.10))
  ) * 0.13;

  vec2 center = (uGyro * vec2(0.18, -0.14)) * aspect + drift;
  vec2 p = uv - center;

  float warp = fbm(p * 2.2 + vec2(t * 0.09, -t * 0.06));
  float radius = length(p + 0.055 * vec2(
    fbm(p * 3.6 + t * 0.08),
    fbm(p * 3.6 - t * 0.07)
  ));

  float core = smoothstep(0.62, 0.02, radius);
  float halo = smoothstep(1.18, 0.08, radius);
  float breath = 0.86 + 0.14 * sin(t * 1.3 + warp * 2.6);
  float alpha = (core * 0.34 + halo * 0.18) * breath;
  alpha *= 0.82 + 0.18 * smoothstep(-0.35, 0.45, warp);

  vec3 cool = vec3(0.18, 0.58, 1.0);
  vec3 warm = vec3(0.82, 0.92, 1.0);
  vec3 color = mix(cool, warm, clamp(uWarmth, 0.0, 1.0));
  color += vec3(0.02, 0.08, 0.14) * core;

  fragColor = vec4(color, alpha);
}`;

  let program = null;
  let vao = null;
  let buffer = null;
  let uniforms = null;

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error("LivingLight shader compile failed: " + log);
    }
    return shader;
  }

  function link(gl, vs, fs) {
    const linked = gl.createProgram();
    gl.attachShader(linked, vs);
    gl.attachShader(linked, fs);
    gl.linkProgram(linked);
    if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(linked);
      gl.deleteProgram(linked);
      throw new Error("LivingLight program link failed: " + log);
    }
    return linked;
  }

  function init(gl) {
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);

    program = link(gl, vs, fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    vao = gl.createVertexArray();
    buffer = gl.createBuffer();

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
       1,  1,
    ]), gl.STATIC_DRAW);

    const pos = gl.getAttribLocation(program, "aPos");
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    uniforms = {
      time: gl.getUniformLocation(program, "uTime"),
      resolution: gl.getUniformLocation(program, "uResolution"),
      gyro: gl.getUniformLocation(program, "uGyro"),
      warmth: gl.getUniformLocation(program, "uWarmth"),
    };
  }

  function render(gl, time, w, h, gyro, warmth) {
    if (!program) init(gl);

    gyro = gyro || { x: 0, y: 0 };
    warmth = warmth == null ? 0 : warmth;

    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    gl.uniform1f(uniforms.time, time || 0);
    gl.uniform2f(uniforms.resolution, w || 1, h || 1);
    gl.uniform2f(uniforms.gyro, gyro.x || 0, gyro.y || 0);
    gl.uniform1f(uniforms.warmth, Math.max(0, Math.min(1, warmth)));

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  return { init, render };
})();
