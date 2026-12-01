(function () {
  "use strict";

  var ParticleSystem = {
    program: null,
    vao: null,
    buffer: null,
    loc: null,
    max: 160,
    data: null,
    verts: null,

    init: function (gl) {
      if (this.program) return;
      var vs = "#version 300 es\n" +
        "precision highp float;\n" +
        "layout(location=0) in vec2 aPos;\n" +
        "layout(location=1) in float aSize;\n" +
        "layout(location=2) in float aAlpha;\n" +
        "uniform vec2 uScale;\n" +
        "out float vAlpha;\n" +
        "void main(){\n" +
        "  vAlpha = aAlpha;\n" +
        "  gl_Position = vec4(aPos * uScale, 0.0, 1.0);\n" +
        "  gl_PointSize = aSize;\n" +
        "}\n";
      var fs = "#version 300 es\n" +
        "precision highp float;\n" +
        "in float vAlpha;\n" +
        "out vec4 outColor;\n" +
        "void main(){\n" +
        "  vec2 p = gl_PointCoord - 0.5;\n" +
        "  float d = dot(p, p) * 4.0;\n" +
        "  float a = smoothstep(1.0, 0.0, d) * vAlpha;\n" +
        "  outColor = vec4(vec3(0.55, 0.82, 1.0) * a, a);\n" +
        "}\n";
      this.program = link(gl, vs, fs);
      this.loc = { scale: gl.getUniformLocation(this.program, "uScale") };
      this.data = [];
      this.verts = new Float32Array(this.max * 4);
      for (var i = 0; i < this.max; i++) {
        this.data.push({
          r: Math.random() * 0.9,
          a: Math.random() * Math.PI * 2,
          s: 0.00008 + Math.random() * 0.0002,
          z: Math.random(),
          size: 8 + Math.random() * 22
        });
      }
      this.vao = gl.createVertexArray();
      this.buffer = gl.createBuffer();
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.verts.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 16, 12);
      gl.bindVertexArray(null);
    },

    render: function (gl, t, w, h, gs) {
      if (!this.program) this.init(gl);
      var count = clamp(Math.round(gs && gs.particles || 0), 0, this.max);
      if (count < 1) return;
      for (var i = 0, k = 0; i < count; i++) {
        var p = this.data[i];
        var drift = p.a + t * p.s;
        var breathe = 0.7 + Math.sin(t * 0.001 + i) * 0.08;
        this.verts[k++] = Math.cos(drift) * p.r * breathe;
        this.verts[k++] = Math.sin(drift * 0.83) * p.r * breathe;
        this.verts[k++] = p.size * (0.55 + p.z * 0.7);
        this.verts[k++] = 0.08 + p.z * 0.22;
      }
      gl.useProgram(this.program);
      gl.uniform2f(this.loc.scale, h / Math.max(1, w), 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts.subarray(0, count * 4));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.bindVertexArray(null);
    }
  };

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function shader(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  }

  function link(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    return p;
  }

  window.ParticleSystem = ParticleSystem;
})();
