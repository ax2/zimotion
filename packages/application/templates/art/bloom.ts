// Optional editable subject for the artwork starter.
import { clamp, disc, halo, mix, smooth, tau } from "./stage.js";
import type { Painter, Brush } from "./stage.js";

// A spiral flower built from six whorls. Width is the signed coordinate across
// a silk petal, length follows its main vein. Nothing here depends on the last pose.
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec2 uv;
uniform vec4 view; // origin and scale in clip space
uniform vec4 motion; // seconds, opening, turn, tilt
uniform vec2 wind; // kick, seed
uniform bool shadowPass;
uniform vec2 sun;
out vec3 shadePos;
out vec2 tex;
out vec3 normal;
out vec3 world;
out vec4 bud;
const float PI=3.14159265;
const float TAU=6.28318531;
mat2 turn(float a) {
  float c=cos(a),s=sin(a);
  return mat2(c,s,-s,c);
}
float rnd(float i){return fract(sin(i*37.73+wind.y)*417.41);}
vec3 petal(float a,float k,float count,float tag,vec2 p) {
  float u=p.x, v=p.y;
  float seed=tag*6.3;
  float petalTime=motion.x*.72+seed;
  float f=smoothstep(.04+k*.17+tag*.055,.77+k*.16+tag*.055,motion.y);
  float kick=wind.x*(.7+.35*tag);
  float spread=mix(.41+.06*k,1.,f)+kick*.04;
  float len=(1.-.74*k)*(.88+tag*.19);
  float edge=sin(PI*pow(clamp(u,.0001,.9999),1.22));
  float outline=pow(max(edge,.0001),.64);
  float width=(.65+tag*.075)*PI/count*len*outline*(.39+u)*(1.+.34*f);
  float flute=sin(v*4.5+seed+u*3.);
  float radius=.041+len*(u*.998-.083*v*v*outline)*spread;
  float sweep=.16*sin(u*2.8+seed*.11)+(.36+.32*k)*(u*u-1.);
  float angle=a+sweep+(.12+.21*k)*sin(u*PI)*(1.-f);
  float stemBend=sin(PI*u)*(.055+.026*tag);
  float cup=(v*v*.038+v*.047+flute*.007)*outline;
  float curl=pow(u,3.)*(.106+.036*sin(seed+motion.x*.47)+.012*flute);
  float wave=sin(8.*u+seed+petalTime)*.008*u;
  float z=.404*(k-1.) + len*(stemBend+cup+curl+wave-.135*u+(.39-.14*k)*u*(1.-f)+.036*kick*sin(PI*u));
  vec2 xy=turn(angle)*vec2(radius,v*width*(.57+.43*spread));
  vec3 q=vec3(xy,z);
  q.yz=turn(motion.w)*q.yz;
  q.xz=turn(-.128+.11*sin(motion.x*.68))*q.xz;
  q.xy=turn(motion.z)*q.xy;
  return q;
}
void main(){
  int n=gl_InstanceID;
  int ring=n<15 ? 0 : n<28 ? 1 : n<39 ? 2 : n<48 ? 3 : n<55 ? 4 : 5;
  float k=float(ring)*.2;
  float cnt=15.-2.*float(ring);
  float index=float(n-ring*(16-ring));
  float tag=rnd(float(n)+1.);
  float a=TAU*(index+.125*(tag-.5))/cnt+float(ring)*2.39996;
  vec3 q=petal(a,k,cnt,tag,uv);
  vec3 light=vec3((q.xy-sun*q.z)*.69,-q.z*.79);
  if(shadowPass){gl_Position=vec4(light,1.);return;}
  shadePos=light*.5+.5;
  vec3 tangent=petal(a,k,cnt,tag,uv+vec2(.0009,0.))-petal(a,k,cnt,tag,uv-vec2(.0009,0.));
  vec3 across=petal(a,k,cnt,tag,uv+vec2(0.,.001))-petal(a,k,cnt,tag,uv-vec2(0.,.001));
  normal=normalize(cross(tangent,across));
  world=q;
  tex=uv;
  bud=vec4(k,tag,a,float(n));
  float projection=1.-q.z*.38;
  gl_Position=vec4(view.xy*projection+q.xy*view.zw,-q.z*.48,projection);
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 shadePos;
uniform bool shadowPass;
uniform highp sampler2DShadow shadowMap;
in vec2 tex;
in vec3 normal;
in vec3 world;
in vec4 bud;
uniform vec4 motion;
uniform vec2 wind;
uniform vec3 colorOuter, colorMid, colorInner, colorEdge;
uniform float exposure;
out vec4 frag;
float satin(float a,float width){return exp(-a*a/width);}
void main(){
  if(shadowPass){frag=vec4(1.);return;}
  float u=tex.x,v=tex.y,k=bud.x,seed=bud.y*6.283;
  vec3 N=normalize(normal);
  vec3 V=normalize(vec3(-world.xy,2.64-world.z));
  if(dot(N,V)<0.) N=-N;
  // A vein and fine fluting, filtered by the projected width of each period.
  float ride=sin(3.2*u+seed);
  float drape=(v+.14*ride+.063*sin(6.*u+v*4.+seed))*27.;
  float fiber=drape*4.8+.6*sin(drape*1.9+u*8.);
  float ripple=sin(drape)*.045+sin(fiber)*.029*(1.-smoothstep(.5,3.,fwidth(fiber)));
  vec3 across=normalize(vec3(-sin(bud.z+motion.z),cos(bud.z+motion.z),.001));
  N=normalize(N+across*ripple);
  vec3 L=normalize(vec3(cos(motion.x*.66+1.)*.86,.65,.57));
  vec3 R=reflect(-V,N);
  float fres=pow(1.-abs(dot(N,V)),2.45);
  float sweep=.15*sin(motion.x*.81)+.5;
  float box=satin(dot(R,normalize(vec3(.85,.27,.22)))-sweep,.037);
  float key=satin(dot(R,normalize(vec3(-.42,.84,-.32)))-.63,.022);
  float rim=satin(dot(R,normalize(vec3(-.68,.16,.55)))+.07,.005);
  float area=satin(dot(R,normalize(vec3(.33,.88,.47)))+.32,.17);
  float light=clamp(dot(N,L)*.51+.51,0.,1.);
  float shade=smoothstep(.01,.87,u)*.93+.07;
  float sunlit=0.;
  for(int i=0;i<12;i++){
    float a=2.4*float(i);
    vec2 offset=vec2(cos(a),sin(a))*(.00065+float(i)*.00044);
    sunlit+=texture(shadowMap,shadePos+vec3(offset,-.0015-dot(offset,offset)*40.));
  }
  sunlit/=12.;
  float shadow=.085+.915*sunlit;
  float depth=shade*(.57+.43*smoothstep(-.55,.52,world.z+.2));
  float zone=clamp(k-.18*u+.13*sin(seed+1.8*u)+.10*world.y+.18,0.,1.);
  vec3 dye=mix(colorOuter,colorMid,smoothstep(.05,.58,zone));
  dye=mix(dye,colorInner,smoothstep(.56,1.08,zone));
  dye=mix(dye,vec3(.66,.009,.045),smoothstep(.73,1.,k)*smoothstep(.30,1.,u)*.62);
  vec3 gold=vec3(1.,.44,.065);
  vec3 cold=mix(colorEdge,vec3(.8,.66,1.),.27);
  vec3 pigment=dye*(.12+light*.82+box*.28+area*.17);
  pigment*=.39+smoothstep(-1.,1.,v)*.56;
  pigment+=dye*key*.76+colorEdge*box*.22*(1.-k);
  vec3 sheen=(box*box*.18+key*.24+rim*.12)*mix(cold,vec3(1.,.58,.34),k);
  vec3 rgb=(pigment+sheen)*depth;
  rgb+=fres*(cold*.5+dye*.75)*shade;
  rgb+=gold*pow(k,4.)*pow(1.-u,2.)*(.68+.13*wind.x);
  rgb*=shadow;
  float border=min((1.-abs(v))/max(fwidth(v),.0001),(1.-u)/max(fwidth(u),.0001));
  float gilding=1.-smoothstep(.1,1.65,border);
  float lip=1.-smoothstep(0.,.13,1.-abs(v));
  float center=1.-smoothstep(.0,max(fwidth(v),.009),abs(v+.066*ride));
  float threads=pow(.5+.5*cos(fiber),8.)*(1.-smoothstep(.2,2.1,fwidth(fiber)));
  vec3 foil=mix(colorEdge*1.65,gold*1.8,smoothstep(.0,.66,k+.27*sin(seed)));
  rgb+=foil*(.24+1.55*key+1.25*box+.65*fres)*shade*(.078*lip+1.3*gilding+.071*center+.21*threads)*(.47+.53*sunlit);
  rgb+=vec3(1.,.88,.59)*pow(key,10.)*(.37+gilding)*shade*shadow;
  rgb+=vec3(1.,.25,.037)*.36*exp(-11.*length(world.xy))*(1.+wind.x*2.);
  // A vein branches into hairline gold threads. Thin lines fade with distance.
  float branch=abs(v+.066*ride)*1.7+u*14.+sin(7.*u+seed)*.23;
  float etch=1.-smoothstep(.004,.038+fwidth(branch)*.5,abs(fract(branch)-.5));
  float fine=pow(.5+.5*cos(drape*2.64+sin(11.*u+seed)*.68),18.)*(1.-smoothstep(.2,2.5,fwidth(drape*2.64)));
  rgb+=foil*shade*(.21+.75*box+.70*key)*(.075*etch*(1.-smoothstep(.03,.18,fwidth(branch)))+.28*fine)*shadow;
  rgb*=exposure*(.77+.18*sin(seed)+wind.x*.21);
  vec3 encoded=pow(vec3(1.)-exp(-max(rgb,vec3(.0))*1.38),vec3(.52));
  frag=vec4(encoded,1.);
}`;

// Linear pigment, edge light, then the far and near atmospheric colours.
const dyes = {
  amber: [
    [0.017, 0.065, 0.48],
    [0.78, 0.009, 0.104],
    [1, 0.19, 0.023],
    [0.12, 0.78, 1.4],
  ],
  ultraviolet: [
    [0.012, 0.16, 0.6],
    [0.31, 0.018, 0.97],
    [1, 0.055, 0.48],
    [0.09, 1, 1.3],
  ],
  jade: [
    [0.012, 0.13, 0.22],
    [0.018, 0.64, 0.44],
    [0.8, 0.75, 0.17],
    [0.06, 0.98, 0.91],
  ],
} as const;

function petals(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  if (!gl)
    throw new Error(
      "Bloom needs a WebGL 2 context. Enable the Chromium software renderer or choose tide.",
    );
  const program = gl.createProgram()!;
  for (const [type, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error("Bloom shader: " + gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error("Bloom link: " + gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const points: number[] = [],
    indices: number[] = [];
  const rows = 42,
    columns = 24,
    stride = columns + 1;
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= columns; x++) {
      points.push(y / rows, (2 * x) / columns - 1);
      const i = y * stride + x;
      if (x < columns && y < rows)
        indices.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1);
    }
  const buffers = [gl.createBuffer(), gl.createBuffer()] as const;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]);
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint16Array(indices),
    gl.STATIC_DRAW,
  );
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  const location = (name: string) => gl.getUniformLocation(program, name);
  const view = location("view"),
    motion = location("motion"),
    wind = location("wind"),
    exposure = location("exposure");
  const pigments = ["colorOuter", "colorMid", "colorInner", "colorEdge"].map(
    location,
  );
  const shadowPass = location("shadowPass"),
    sun = location("sun");
  const depth = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, depth);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1024, 1024);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
  for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_COMPARE_MODE,
    gl.COMPARE_REF_TO_TEXTURE,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const lightBuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, lightBuffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.DEPTH_ATTACHMENT,
    gl.TEXTURE_2D,
    depth,
    0,
  );
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw new Error("Bloom shadow buffer unavailable");
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  window.addEventListener(
    "pagehide",
    () => {
      gl.deleteTexture(depth);
      gl.deleteFramebuffer(lightBuffer);
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
    { once: true },
  );
  return (
    x: number,
    y: number,
    r: number,
    time: number,
    open: number,
    angle: number,
    tilt: number,
    kick: number,
    salt: number,
    light: number,
    ink: (typeof dyes)[keyof typeof dyes],
  ) => {
    const w = canvas.width,
      h = canvas.height;
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(
      view,
      (x * 2) / w - 1,
      1 - (y * 2) / h,
      (2 * r) / w,
      (2 * r) / h,
    );
    gl.uniform4f(motion, time, open, angle, tilt);
    gl.uniform2f(wind, kick, salt);
    gl.uniform1f(exposure, light);
    ink.forEach(([red, green, blue], i) =>
      gl.uniform3f(pigments[i]!, red, green, blue),
    );
    gl.uniform2f(sun, -0.44 + 0.35 * Math.sin(time * 0.76), 0.67);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, lightBuffer);
    gl.viewport(0, 0, 1024, 1024);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform1i(shadowPass, 1);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      indices.length,
      gl.UNSIGNED_SHORT,
      0,
      60,
    );
    gl.uniform1i(shadowPass, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, depth);
    gl.viewport(0, 0, w, h);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      indices.length,
      gl.UNSIGNED_SHORT,
      0,
      60,
    );
    const error = gl.getError();
    if (error !== gl.NO_ERROR)
      throw new Error("Bloom drawing failed: " + error);
    if (gl.isContextLost()) throw new Error("Bloom WebGL context lost");
  };
}

function glint(c: Brush, x: number, y: number, r: number) {
  halo(c, x, y, r * 1.8, "#ff8e3855");
  c.fillStyle = "#fffbd9";
  c.beginPath();
  for (let j = 0; j < 8; j++) {
    const a = (j * tau) / 8 + 0.23;
    const f = j % 2 === 0 ? 1 : 0.105;
    c.lineTo(x + Math.cos(a) * f * r, y + Math.sin(a) * f * r * 0.72);
  }
  c.closePath();
  c.fill();
}

export const paint: Painter = ({
  w,
  h,
  ground: bg,
  surface,
  air,
  content,
  random,
}) => {
  const render = petals(surface);
  const vertical = w / h < 1.2,
    tall = h > w * 1.2;
  const s = Math.min(w, h);
  const ink = dyes[content.palette];
  const sea = content.palette === "jade";
  return ({ beat: t, seconds: time, camera, label }) => {
    const rise = smooth(0, 1.02, t);
    const bloom = smooth(1.16, 1.73, t);
    const settle = smooth(1.68, 2.1, t);
    const peak = Math.max(0, t - 1.4);
    const kick =
      camera.energy *
      (smooth(1.19, 1.4, t) * Math.exp(-peak * 6.1) * Math.cos(peak * 18));
    const theta =
      0.19 + time * 0.045 + random(66) * 1.2 + rise * 0.41 + bloom * 0.44;
    const tilt =
      -0.81 +
      0.33 * rise +
      0.42 * bloom -
      0.13 * settle +
      0.12 * Math.sin(time * 0.48);
    const opening = 0.19 + rise * 0.032 + bloom * 0.778;
    const detail = 1 - smooth(0.04, 1.13, t);
    const reveal = 1 - smooth(1.66, 2.01, t);
    const cx =
      w * (vertical ? 0.495 : mix(0.701, 0.504, reveal)) + s * 0.41 * detail;
    const cy =
      h * (vertical ? mix(tall ? 0.405 : 0.383, 0.507, reveal) : 0.5) +
      s * 0.33 * detail;
    const r =
      s *
      camera.scale *
      (vertical ? (tall ? 0.533 : 0.328) : w / h > 2.1 ? 0.489 : 0.49) *
      (1 +
        4.23 * detail +
        0.25 * reveal +
        0.18 * kick -
        0.13 * smooth(1.0, 1.19, t) * (1 - bloom));
    const seed = random(370) * 21;
    const sky = bg.createRadialGradient(cx, cy, 0, cx, cy, s * 1.15);
    sky.addColorStop(0, sea ? "#194459" : "#711b50");
    sky.addColorStop(0.38, sea ? "#0a343a" : "#281542");
    sky.addColorStop(0.65, sea ? "#051a21" : "#130c26");
    sky.addColorStop(1, "#050510");
    bg.fillStyle = sky;
    bg.fillRect(0, 0, w, h);
    bg.globalCompositeOperation = "screen";
    halo(
      bg,
      cx - r * 0.77,
      cy - r * 0.6,
      s * 0.78,
      sea ? "#edaa4755" : "#e0444c48",
    );
    halo(
      bg,
      cx + r * 0.67,
      cy + r * 0.49,
      s * 0.94,
      sea ? "#30898783" : "#1546b78e",
    );
    // Diffused dust and out-of-focus gold filaments behind the crown.
    for (let i = 0; i < 170; i++) {
      const a = tau * random(i + 50) + theta * 0.36;
      const reach = r * (0.59 + random(270 + i) * 0.97);
      const x = cx + Math.cos(a) * reach,
        y = cy + Math.sin(a) * reach;
      const width = s * (0.00036 + 0.0015 * random(i + 500));
      if (i % 5 === 0)
        halo(
          bg,
          x,
          y,
          s * (0.008 + random(i + 800) * 0.043),
          i % 2 ? "#ff8f2947" : "#5399ff50",
        );
      bg.beginPath();
      bg.moveTo(cx, cy);
      bg.bezierCurveTo(
        cx + Math.cos(a + 0.67) * r * 0.56,
        cy + Math.sin(a + 0.67) * r * 0.56,
        x - Math.sin(a) * r * 0.16,
        y + Math.cos(a) * r * 0.16,
        x,
        y,
      );
      bg.lineWidth = width * 0.42;
      bg.strokeStyle = i % 4 ? "#ffb86937" : "#84bdff51";
      bg.stroke();
      disc(bg, x, y, width, i % 3 ? "#f5ac58be" : "#c5eaffb0");
    }
    // Narrow arcs of light follow the same turning axis as the petals.
    for (let j = 0; j < 3; j++) {
      const base = theta + 1.73 * j;
      for (let k = 0; k < 7; k++) {
        const arc = new Path2D();
        for (let i = 0; i <= 92; i++) {
          const u = i / 92;
          const a =
            base + u * 1.75 + 0.16 * Math.sin(4 * u + time * 0.63) + k * 0.009;
          const rr =
            r *
            (0.72 + 0.64 * u + 0.04 * Math.sin(6 * u + time * 0.46 + k * 0.24));
          const x = cx + rr * Math.cos(a),
            y = cy + rr * Math.sin(a) * 0.92;
          arc.lineTo(x, y);
          if (k === 0 && i % 4 === 0) {
            const dot = 0.5 + 0.5 * Math.sin(14 * u + time * 2);
            disc(bg, x, y, s * (0.00058 + 0.0016 * dot), "#ffce7bc4");
          }
        }
        bg.strokeStyle =
          k === 0 ? "#fdaa4d9c" : k % 2 ? "#fedd8944" : "#eee7fa22";
        bg.lineWidth = s * (k === 0 ? 0.0012 : 0.00065);
        bg.stroke(arc);
      }
    }
    render(
      cx,
      cy,
      r,
      time,
      opening,
      theta,
      tilt,
      kick,
      seed,
      camera.light,
      ink,
    );
    air.globalCompositeOperation = "screen";
    const core = r * (0.046 + 0.119 * bloom);
    halo(air, cx, cy, core * 2.6, "#ff7a1a88");
    // Separate filaments lift off the flower's centre, ending in anthers.
    for (let i = 0; i < 185; i++) {
      const a = theta + 2.39996 * i;
      const l =
        core * Math.sqrt((i + 0.5) / 185) * (0.84 + 0.29 * random(i + 922));
      const x = cx + Math.cos(a) * l,
        y = cy + Math.sin(a) * l * Math.cos(tilt);
      const radius =
        (0.0014 + 0.0039 * random(1130 + i)) * r * (0.63 + 0.37 * bloom);
      air.beginPath();
      air.moveTo(cx, cy);
      air.quadraticCurveTo(
        cx + Math.cos(a - 0.47) * l * 0.55,
        cy + Math.sin(a - 0.47) * l * 0.5,
        x,
        y,
      );
      air.lineWidth = radius * 0.31;
      air.strokeStyle = "#ffca677d";
      air.stroke();
      halo(air, x, y, radius * 4.5, "#ff790064");
      disc(air, x, y, radius, "#ffba52");
      disc(air, x - radius * 0.23, y - radius * 0.3, radius * 0.59, "#fffdd9");
    }
    const flare = clamp(kick);
    halo(air, cx, cy, r * (0.073 + flare * 0.24), "#fff49bd4");
    halo(air, cx, cy, r * (0.36 + flare * 0.4), "#ff763c58");
    // Analytic drag and gravity give each particle a continuous, seekable path.
    const age = (t - 1.31) * 4.6;
    for (let i = 0; i < 1150; i++) {
      const a = tau * random(i + 3000) + theta * 0.28,
        depth = random(i + 5000);
      const elapsed = age - random(i + 7000) * 0.54;
      const spark = i < 810;
      if (spark && (elapsed <= 0 || elapsed >= 3.45)) continue;
      const v = (0.64 + random(i + 9000) * 2.36) * camera.energy;
      const f = 1 - Math.exp(-Math.max(0, elapsed) * 1.8);
      const distance = spark ? 0.11 + v * f : 0.19 + random(i + 11000) * 1.44;
      const dx = r * Math.cos(a) * distance,
        dy = r * Math.sin(a) * distance;
      const x = cx + dx,
        y =
          cy +
          dy +
          (spark
            ? r * 0.092 * elapsed * elapsed
            : Math.sin(time + 11 * a) * r * 0.036);
      const q = r * (0.00075 + Math.pow(depth, 6) * 0.0075);
      const alpha =
        (spark ? smooth(3.45, 1.5, elapsed) : 0.93) *
        (0.61 + 0.39 * Math.sin(i + time * 2.25));
      air.globalAlpha = alpha;
      if (spark) {
        air.beginPath();
        air.moveTo(x, y);
        air.lineTo(
          x - dx * 0.142 * (1 - f),
          y - dy * 0.142 * (1 - f) - r * 0.001 * elapsed,
        );
        air.strokeStyle = "#ff9a44";
        air.lineWidth = q;
        air.stroke();
      }
      if (depth > 0.8) halo(air, x, y, q * 5, "#fd681750");
      disc(air, x, y, q, depth > 0.51 ? "#fff3b5" : "#ffa459");
      if (i % 61 === 0) glint(air, x, y, q * 4.1);
    }
    air.globalAlpha = 1;
    air.globalCompositeOperation = "source-over";
    const fade = vertical
      ? air.createLinearGradient(0, h * 0.52, 0, h)
      : air.createLinearGradient(w * 0.05, 0, w * 0.58, 0);
    fade.addColorStop(0, vertical ? "#06061800" : "#050515c7");
    fade.addColorStop(0.56, vertical ? "#06051bb8" : "#08051a89");
    fade.addColorStop(1, vertical ? "#060517" : "#05051500");
    air.fillStyle = fade;
    air.fillRect(0, 0, w, h);
    if (label > 0 && reveal > 0) {
      air.globalAlpha = label * reveal;
      const shade = vertical
        ? air.createLinearGradient(0, h * 0.49, 0, h * 0.85)
        : air.createLinearGradient(w * 0.27, 0, w * 0.62, 0);
      shade.addColorStop(0, vertical ? "#05051500" : "#050515c7");
      shade.addColorStop(1, vertical ? "#0505159c" : "#05051500");
      air.fillStyle = shade;
      air.fillRect(0, 0, w, h);
    }
  };
};
