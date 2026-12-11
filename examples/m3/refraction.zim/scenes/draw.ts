import {
  blade,
  cross,
  ground,
  revolve,
  ribbon,
  ribbonSegments,
  subtract,
  trim,
  unit,
} from "./geometry.js";
import type { MeshData, Vec } from "./geometry.js";
import { glass, sky, surface, vertex } from "./light.js";
import { fragments, take } from "./motion.js";

type Material = Readonly<{ color: Vec; metal: number; roughness: number }>;
const iron: Material = {
  color: [0.14, 0.24, 0.28],
  metal: 0.96,
  roughness: 0.24,
};
const champagne: Material = {
  color: [0.83, 0.5, 0.21],
  metal: 1,
  roughness: 0.24,
};
const detail: Material = {
  color: [0.29, 0.17, 0.083],
  metal: 0.94,
  roughness: 0.17,
};
const anodized: Material = {
  color: [0.015, 0.1, 0.108],
  metal: 0.82,
  roughness: 0.38,
};
const iris: Material = {
  color: [0.3, 0.34, 0.37],
  metal: 0.81,
  roughness: 0.29,
};

const triangle = `#version 300 es
void main() {
  vec2 point=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  gl_Position=vec4(point*2.-1.,1.,1.);
}`;

function program(gl: WebGL2RenderingContext, v: string, f: string) {
  function compile(type: number, code: string) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error("Refraction shader: " + gl.getShaderInfoLog(s));
    return s;
  }
  const vert = compile(gl.VERTEX_SHADER, v),
    frag = compile(gl.FRAGMENT_SHADER, f);
  const p = gl.createProgram()!;
  gl.attachShader(p, vert);
  gl.attachShader(p, frag);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error("Refraction link: " + gl.getProgramInfoLog(p));
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  const cache = new Map<string, WebGLUniformLocation | null>();
  function location(name: string) {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
    return cache.get(name) ?? null;
  }
  return {
    use: () => gl.useProgram(p),
    number: (name: string, value: number) =>
      gl.uniform1f(location(name), value),
    integer: (name: string, value: number) =>
      gl.uniform1i(location(name), value),
    pair: (name: string, x: number, y: number) =>
      gl.uniform2f(location(name), x, y),
    vector: (name: string, v: Vec) => gl.uniform3f(location(name), ...v),
  };
}
type Program = ReturnType<typeof program>;

function mesh(gl: WebGL2RenderingContext, data?: MeshData, dynamic = false) {
  const vao = gl.createVertexArray()!;
  const verts = gl.createBuffer()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, verts);
  const usage = dynamic || !data ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW;
  if (data) gl.bufferData(gl.ARRAY_BUFFER, data.vertices, usage);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  if (data) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  return {
    replace(v: Float32Array) {
      gl.bindBuffer(gl.ARRAY_BUFFER, verts);
      gl.bufferData(gl.ARRAY_BUFFER, v, usage);
    },
    draw(elements = data?.indices.length ?? 0) {
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, elements, gl.UNSIGNED_SHORT, 0);
    },
    points(elements: number) {
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.POINTS, 0, elements);
    },
  };
}
type Mesh = ReturnType<typeof mesh>;

export function createStudio(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!context)
    throw new Error("Refraction requires WebGL 2 in the Chromium renderer");
  const gl = context;
  const background = program(gl, triangle, sky);
  const solid = program(gl, vertex, surface);
  const lens = program(gl, vertex, glass);

  const pieces: [Mesh, Material][] = [
    [
      mesh(
        gl,
        revolve(
          [
            [1.12, 0.17],
            [1.26, 0.32],
            [1.52, 0.32],
            [1.59, 0.27],
            [1.65, 0.11],
            [1.645, -0.21],
            [1.6, -0.3],
            [1.46, -0.55],
            [1.34, -0.58],
            [0.85, -0.58],
            [0.85, 0.17],
          ],
          192,
          96,
        ),
      ),
      iron,
    ],
    [
      mesh(
        gl,
        revolve([
          [1.1, 0.42],
          [1.16, 0.49],
          [1.24, 0.51],
          [1.41, 0.5],
          [1.51, 0.45],
          [1.57, 0.38],
          [1.57, 0.32],
          [1.51, 0.29],
          [1.43, 0.31],
          [1.37, 0.37],
          [1.23, 0.39],
          [1.12, 0.38],
        ]),
      ),
      champagne,
    ],
    [
      mesh(
        gl,
        revolve([
          [1.09, 0.25],
          [1.14, 0.33],
          [1.21, 0.36],
          [1.3, 0.36],
          [1.32, 0.32],
          [1.24, 0.25],
          [1.14, 0.24],
        ]),
      ),
      anodized,
    ],
    [
      mesh(
        gl,
        revolve([
          [0.0, -0.015],
          [0.76, -0.027],
          [1.1, 0.025],
          [1.15, 0.075],
          [1.17, 0.17],
        ]),
      ),
      anodized,
    ],
    [
      mesh(
        gl,
        revolve([
          [0.33, 0.034],
          [0.37, 0.06],
          [0.49, 0.069],
          [0.55, 0.049],
          [0.54, 0.03],
        ]),
      ),
      detail,
    ],
    [mesh(gl, trim(1.522, 0.411, 0.018)), champagne],
    [mesh(gl, trim(1.3, 0.496, 0.013)), detail],
    [mesh(gl, trim(1.182, 0.372, 0.012)), champagne],
    [mesh(gl, trim(1.62, -0.119, 0.018)), detail],
    [mesh(gl, trim(1.571, -0.288, 0.026)), champagne],
    [mesh(gl, trim(1.443, -0.524, 0.013)), detail],
    ...Array.from({ length: 11 }, (_, i): [Mesh, Material] => [
      mesh(gl, blade(i)),
      iris,
    ]),
  ];
  const optical = mesh(
    gl,
    revolve(
      Array.from({ length: 33 }, (_, i) => {
        const r = (1.123 * i) / 32;
        return [r, 0.275 + 0.23 * Math.sqrt(1 - (r / 1.147) ** 2)] as const;
      }),
    ),
  );
  const floor = mesh(gl, ground());
  const band = mesh(gl, ribbon(0), true);
  const sparks = mesh(gl);
  const fullscreen = gl.createVertexArray();
  const fbo = gl.createFramebuffer();
  const color = gl.createTexture(),
    depth = gl.createTexture();
  let allocatedWidth = 0,
    allocatedHeight = 0;
  function allocate(w: number, h: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.bindTexture(gl.TEXTURE_2D, color);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      color,
      0,
    );
    gl.bindTexture(gl.TEXTURE_2D, depth);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.DEPTH_COMPONENT24,
      w,
      h,
      0,
      gl.DEPTH_COMPONENT,
      gl.UNSIGNED_INT,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      depth,
      0,
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error("Refraction framebuffer is incomplete");
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    allocatedWidth = w;
    allocatedHeight = h;
  }

  function render(frame: number) {
    const w = canvas.width,
      h = canvas.height;
    const shot = take(frame, w / h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    if (w !== allocatedWidth || h !== allocatedHeight) allocate(w, h);
    const forward = unit(subtract(shot.target, shot.eye)),
      right = unit(cross(forward, [0, 1, 0])),
      up = cross(right, forward);
    const configure = (p: Program) => {
      p.use();
      p.vector("uEye", shot.eye);
      p.vector("uForward", forward);
      p.vector("uRight", right);
      p.vector("uUp", up);
      p.pair("uShift", ...shot.shift);
      p.number("uAspect", w / h);
      p.number("uFocal", shot.focal);
    };
    const material = (m: Material) => {
      solid.vector("uBase", m.color);
      solid.number("uMetal", m.metal);
      solid.number("uRough", m.roughness);
    };

    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    background.use();
    background.pair("uSize", w, h);
    background.pair("uShift", ...shot.shift);
    background.number("uLightAngle", shot.lightAngle);
    gl.bindVertexArray(fullscreen);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    configure(solid);
    gl.enable(gl.DEPTH_TEST);
    solid.number("uLightAngle", shot.lightAngle);
    solid.number("uMode", 2);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    floor.draw();
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    solid.number("uMode", 0);
    for (const [part, m] of pieces) {
      material(m);
      part.draw();
    }
    if (shot.ribbonReveal) {
      material(champagne);
      band.replace(ribbon(shot.ribbonPhase).vertices);
      band.draw(Math.min(ribbonSegments, shot.ribbonReveal) * 8 * 6);
    }
    const dust = fragments(frame);
    if (dust?.length) {
      solid.number("uMode", 1);
      solid.vector("uBase", [1, 0.56, 0.21]);
      solid.number("uPointSize", 18);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      sparks.replace(dust);
      sparks.points(dust.length / 6);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    configure(lens);
    lens.pair("uSize", w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, color);
    lens.integer("uColor", 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, depth);
    lens.integer("uDepth", 1);
    optical.draw();
    gl.finish();
    const error = gl.getError();
    if (error !== gl.NO_ERROR)
      throw new Error("Refraction WebGL error " + error);
    return shot;
  }

  return { render };
}
