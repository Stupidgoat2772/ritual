window.Ambient = (() => {
  let gl = null;
  let program = null;
  let vao = null;
  let canvas = null;
  const layers = [];

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function link(vertexSource, fragmentSource) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vertexSource));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p));
    }
    return p;
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function init(targetCanvas) {
    canvas = targetCanvas;
    gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      depth: true,
      premultipliedAlpha: false,
    });
    if (!gl) return null;

    const vertex = `#version 300 es
      in vec2 aPosition;
      out vec2 vUv;
      void main() {
        vUv = aPosition * 0.5 + 0.5;
        gl_Position = vec4(aPosition, 0.0, 1.0);
      }`;

    const fragment = `#version 300 es
      precision highp float;
      in vec2 vUv;
      out vec4 fragColor;
      uniform float uTime;
      uniform vec2 uResolution;
      uniform vec2 uGyro;
      uniform vec4 uParams[4];
      uniform vec3 uColors[4];

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += noise(p) * a;
          p = mat2(1.62, 1.12, -1.12, 1.62) * p;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
        vec2 p = (vUv - 0.5) * aspect;
        vec3 color = mix(vec3(0.015, 0.016, 0.030), vec3(0.030, 0.038, 0.070), vUv.y);
        color += vec3(0.008, 0.012, 0.024) * smoothstep(0.9, 0.0, length(p));

        for (int i = 0; i < 4; i++) {
          vec4 prm = uParams[i];
          vec2 flow = vec2(cos(uTime * prm.z + prm.w), sin(uTime * prm.z * 0.73 + prm.w));
          vec2 q = p * prm.y + flow * 0.42 + uGyro * vec2(0.22, -0.14);
          float n = fbm(q + vec2(fbm(q * 0.9 + vec2(uTime * 0.035))));
          float veil = smoothstep(0.22, 0.92, n) * smoothstep(1.15, 0.05, length(p + flow * 0.12));
          color += uColors[i] * veil * prm.x;
        }

        float vignette = smoothstep(1.15, 0.25, length(p));
        color *= 0.58 + vignette * 0.55;
        fragColor = vec4(color, 1.0);
      }`;

    program = link(vertex, fragment);
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,  1, -1, -1,  1,
      -1,  1,  1, -1,  1,  1,
    ]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const palette = [
      [0.055, 0.100, 0.230],
      [0.020, 0.145, 0.210],
      [0.120, 0.075, 0.180],
      [0.030, 0.180, 0.165],
    ];
    layers.length = 0;
    for (let i = 0; i < 4; i++) {
      layers.push({
        opacity: 0.15 + Math.random() * 0.5,
        scale: 1.4 + Math.random() * 3.2,
        speed: 0.04 + Math.random() * 0.08,
        phase: Math.random() * Math.PI * 2,
        color: palette[i],
      });
    }

    gl.clearColor(0.005, 0.006, 0.012, 1);
    return gl;
  }

  function render(time, gyro) {
    if (!gl || !program) return;
    resize();
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform1f(gl.getUniformLocation(program, "uTime"), time * 0.001);
    gl.uniform2f(gl.getUniformLocation(program, "uResolution"), canvas.width, canvas.height);
    gl.uniform2f(gl.getUniformLocation(program, "uGyro"), gyro ? gyro.x || 0 : 0, gyro ? gyro.y || 0 : 0);
    layers.forEach((layer, i) => {
      gl.uniform4f(gl.getUniformLocation(program, "uParams[" + i + "]"), layer.opacity, layer.scale, layer.speed, layer.phase);
      gl.uniform3f(gl.getUniformLocation(program, "uColors[" + i + "]"), layer.color[0], layer.color[1], layer.color[2]);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  return { init, render, getGL: () => gl };
})();
