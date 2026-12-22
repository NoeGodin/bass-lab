// Rendu 3D des leviers : lancer de rayons sur champs de distance.
// Un seul contexte WebGL sert à tous les leviers, chaque image est recopiée dans leur canvas.
// Repère : panneau en z = 0, x à droite, y en haut, z vers l'utilisateur.

const VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";

const FRAGMENT = `
precision highp float;
uniform vec2 uRes;
uniform vec2 uFrame;   // centre y, demi-hauteur visible
uniform float uLever;  // -1 bas, +1 haut
uniform float uCover;  // 0 fermé, 1 ouvert
uniform float uGuarded;

const float LEVER_ANGLE = 0.5;
const float COVER_ANGLE = 1.78;
const float HINGE_Y = 1.22;
const float HINGE_Z = 0.16;
const vec3 LIGHT = normalize(vec3(-0.45, 0.95, 1.0));

float cylinderZ(vec3 p, float r, float z0, float z1) {
  vec2 d = vec2(length(p.xy) - r, abs(p.z - 0.5 * (z0 + z1)) - 0.5 * (z1 - z0));
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

float hexZ(vec3 p, float r, float z0, float z1) {
  vec2 q = abs(p.xy);
  float side = max(q.x * 0.866025 + q.y * 0.5, q.y) - r;
  float chamfer = length(p.xy) + (p.z - z1) * 0.9 - r * 1.1;
  return max(max(side, chamfer), abs(p.z - 0.5 * (z0 + z1)) - 0.5 * (z1 - z0));
}

float roundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

float bat(vec3 p) {
  float a = uLever * LEVER_ANGLE;
  vec3 dir = vec3(0.0, sin(a), cos(a));
  vec3 q = p - vec3(0.0, 0.0, 0.34);
  float h = clamp(dot(q, dir) / 1.12, 0.0, 1.0);
  float r = mix(0.085, 0.185, smoothstep(0.0, 1.0, h));
  return (length(q - dir * h * 1.12) - r) * 0.92;
}

// x : distance, y : matière (1 chrome, 2 laiton du fût, 3 platine noire, 4 trou)
vec2 near(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

vec2 scene(vec3 p) {
  float base = uGuarded * 0.08;
  vec3 q = p - vec3(0.0, 0.0, base);
  vec2 d = vec2(cylinderZ(q, 0.56, 0.0, 0.035), 1.0);
  d = near(d, vec2(hexZ(q, 0.43, 0.03, 0.2), 1.0));
  float thread = 0.012 * sin(q.z * 95.0);
  d = near(d, vec2(max(cylinderZ(q, 0.27 + thread, 0.0, 0.42), -(length(q - vec3(0.0, 0.0, 0.47)) - 0.17)) * 0.85, 2.0));
  d = near(d, vec2(bat(q), 1.0));
  if (uGuarded > 0.5) {
    d = near(d, vec2(roundBox(p - vec3(0.0, 0.0, 0.03), vec3(0.8, 1.36, 0.05), 0.04), 3.0));
    vec3 k = p - vec3(0.0, HINGE_Y, HINGE_Z);
    vec2 c = vec2(length(k.yz) - 0.075, abs(k.x) - 0.74);
    d = near(d, vec2(min(max(c.x, c.y), 0.0) + length(max(c, 0.0)), 1.0));
  }
  return d;
}

float guard(vec3 p) {
  float a = uCover * COVER_ANGLE;
  vec3 k = p - vec3(0.0, HINGE_Y, HINGE_Z);
  float c = cos(a), s = sin(a);
  vec3 q = vec3(k.x, c * k.y - s * k.z, s * k.y + c * k.z);
  // Capot moulé : face avant inclinée, coque creuse ouverte vers le panneau.
  vec3 m = q - vec3(0.0, -1.2, 0.72);
  float slope = 1.0 - 0.1 * smoothstep(-1.2, 1.2, m.y);
  float shell = abs(roundBox(vec3(m.x, m.y, m.z / slope), vec3(0.6, 1.22, 0.86), 0.2)) - 0.028;
  float ribs = 0.012 * smoothstep(0.35, 0.3, abs(m.x)) * smoothstep(0.5, 0.45, abs(m.y + 0.72)) * step(0.0, m.z) * sin(m.y * 42.0);
  return max(shell - ribs, -q.z + 0.02) * 0.85;
}

vec3 sceneNormal(vec3 p) {
  vec2 e = vec2(0.0015, -0.0015);
  return normalize(e.xyy * scene(p + e.xyy).x + e.yyx * scene(p + e.yyx).x
    + e.yxy * scene(p + e.yxy).x + e.xxx * scene(p + e.xxx).x);
}

vec3 guardNormal(vec3 p) {
  vec2 e = vec2(0.002, -0.002);
  return normalize(e.xyy * guard(p + e.xyy) + e.yyx * guard(p + e.yyx)
    + e.yxy * guard(p + e.yxy) + e.xxx * guard(p + e.xxx));
}

// Studio : sol sombre, horizon net, boîte à lumière au-dessus, deux réglettes latérales.
vec3 studio(vec3 r) {
  float h = r.y;
  vec3 col = mix(vec3(0.012, 0.012, 0.015), vec3(0.07, 0.068, 0.066), smoothstep(-0.9, -0.08, h));
  col = mix(col, mix(vec3(0.16, 0.165, 0.18), vec3(0.72, 0.72, 0.71), smoothstep(0.02, 0.65, h)), smoothstep(-0.05, 0.06, h));
  col += vec3(1.7, 1.62, 1.5) * smoothstep(0.86, 0.95, dot(r, LIGHT));
  col += vec3(0.75, 0.8, 0.9) * smoothstep(0.12, 0.02, abs(r.x - 0.78)) * smoothstep(-0.5, 0.3, h);
  col += vec3(0.5, 0.46, 0.4) * smoothstep(0.1, 0.02, abs(r.x + 0.86));
  return col;
}

float shadow(vec3 ro, vec3 rd) {
  float res = 1.0, t = 0.03;
  for (int i = 0; i < 28; i++) {
    float d = scene(ro + rd * t).x;
    res = min(res, 9.0 * d / t);
    t += clamp(d, 0.02, 0.25);
    if (res < 0.01 || t > 3.5) break;
  }
  return clamp(res, 0.0, 1.0);
}

float guardShadow(vec3 ro, vec3 rd) {
  if (uGuarded < 0.5) return 1.0;
  float res = 1.0, t = 0.05;
  for (int i = 0; i < 26; i++) {
    float d = guard(ro + rd * t);
    res = min(res, 6.0 * abs(d) / t);
    t += clamp(abs(d), 0.04, 0.3);
    if (t > 4.5) break;
  }
  return mix(0.55, 1.0, clamp(res, 0.0, 1.0));
}

float occlusion(vec3 p, vec3 n) {
  float o = 0.0, w = 1.0;
  for (int i = 1; i <= 4; i++) {
    float h = 0.055 * float(i);
    o += (h - scene(p + n * h).x) * w;
    w *= 0.65;
  }
  return clamp(1.0 - 2.4 * o, 0.0, 1.0);
}

vec3 shade(vec3 p, vec3 rd, float mat) {
  vec3 n = sceneNormal(p);
  float lit = shadow(p + n * 0.01, LIGHT) * guardShadow(p + n * 0.01, LIGHT);
  float ao = occlusion(p, n);
  float diff = max(dot(n, LIGHT), 0.0) * lit;
  vec3 r = reflect(rd, n);
  float fres = pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
  if (mat > 2.5) return vec3(0.003) + vec3(0.008) * diff + studio(r) * (0.012 + 0.3 * fres) * ao;
  if (n.z > 0.95 && p.z < 0.45) {
    // Faces planes : métal tourné, le reflet s'étire vers la lumière et glisse avec la position.
    float spin = pow(abs(dot(normalize(p.xy + 1e-4), normalize(LIGHT.xy))), 5.0);
    r = normalize(r + vec3(p.xy * 0.55, 0.0) + vec3(0.0, 0.5 * spin - 0.16, 0.0));
  }
  vec3 tint = mat > 1.5 ? vec3(0.62, 0.6, 0.57) : vec3(0.9, 0.9, 0.92);
  return (studio(r) * tint * mix(0.45, 1.0, lit) + tint * diff * 0.1) * mix(0.25, 1.0, ao);
}

vec4 trace(vec2 frag) {
  vec2 uv = (frag - 0.5 * uRes) / (0.5 * uRes.y);
  vec3 ro = vec3(0.0, uFrame.x * 0.4 + 0.12, 13.0);
  vec3 rd = normalize(vec3(uv.x * uFrame.y, uFrame.x + uv.y * uFrame.y, 0.0) - ro);
  float tFloor = -ro.z / rd.z;
  float tNear = (4.2 - ro.z) / rd.z;

  float t = tNear, mat = 0.0;
  for (int i = 0; i < 90; i++) {
    vec2 d = scene(ro + rd * t);
    if (d.x < 0.0008) { mat = d.y; break; }
    t += d.x;
    if (t > tFloor) break;
  }

  vec4 back;
  if (mat > 0.0) {
    back = vec4(shade(ro + rd * t, rd, mat), 1.0);
  } else {
    t = tFloor;
    vec3 p = ro + rd * t;
    float dark = 1.0 - shadow(p + vec3(0.0, 0.0, 0.01), LIGHT) * guardShadow(p + vec3(0.0, 0.0, 0.01), LIGHT);
    float contact = 1.0 - occlusion(p, vec3(0.0, 0.0, 1.0));
    vec2 edge = smoothstep(vec2(1.0), vec2(0.8), abs(frag / uRes * 2.0 - 1.0));
    back = vec4(0.0, 0.0, 0.0, clamp(max(dark * 0.62, contact * 0.7), 0.0, 1.0) * edge.x * edge.y);
  }
  if (uGuarded < 0.5) return back;

  // Capot translucide : chaque paroi traversée ajoute une couche teintée et un reflet.
  vec4 front = vec4(0.0);
  bool inside = false;
  float s = tNear;
  for (int i = 0; i < 220; i++) {
    if (s > t || front.a > 0.985) break;
    vec3 p = ro + rd * s;
    float d = guard(p);
    if (!inside && d < 0.0015) {
      vec3 n = guardNormal(p);
      n = dot(n, rd) > 0.0 ? -n : n;
      float grazing = 1.0 - max(dot(n, -rd), 0.0);
      float fres = 0.015 + 0.95 * pow(grazing, 5.0);
      float a = mix(0.44, 0.94, pow(grazing, 1.4));
      vec3 body = vec3(0.5, 0.004, 0.002) * (0.3 + 0.75 * max(dot(n, LIGHT), 0.0));
      vec3 layer = body * a + studio(reflect(rd, n)) * fres * 0.45;
      float la = clamp(a + fres * 0.5, 0.0, 1.0);
      front.rgb += (1.0 - front.a) * layer;
      front.a += (1.0 - front.a) * la;
      inside = true;
      s += 0.012;
      continue;
    }
    if (inside && d > 0.002) inside = false;
    s += max(abs(d), inside ? 0.022 : 0.008);
  }
  return vec4(front.rgb + (1.0 - front.a) * back.rgb, front.a + (1.0 - front.a) * back.a);
}

void main() {
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 2; y++)
    for (int x = 0; x < 2; x++) {
      vec4 c = trace(gl_FragCoord.xy + vec2(float(x), float(y)) * 0.5 - 0.25);
      vec3 straight = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
      straight = pow(straight / (straight + 0.75) * 1.45, vec3(0.4545));
      sum += vec4(min(straight, 1.0) * c.a, c.a);
    }
  gl_FragColor = sum * 0.25;
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

function createRenderer() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  const loc = { res: at("uRes"), frame: at("uFrame"), lever: at("uLever"), cover: at("uCover"), guarded: at("uGuarded") };

  return (target, { frame, lever, cover, guarded }) => {
    const { width, height } = target;
    if (canvas.width < width || canvas.height < height) {
      canvas.width = Math.max(canvas.width, width);
      canvas.height = Math.max(canvas.height, height);
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.res, width, height);
    gl.uniform2f(loc.frame, frame.centerY, frame.halfHeight);
    gl.uniform1f(loc.lever, lever);
    gl.uniform1f(loc.cover, cover);
    gl.uniform1f(loc.guarded, guarded ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = target.getContext("2d");
    out.clearRect(0, 0, width, height);
    out.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height);
  };
}

let shared;

/** Fonction de dessin partagée, ou null si WebGL est absent (l'appelant affiche alors un levier plat). */
export function leverRenderer() {
  if (shared === undefined) {
    try { shared = createRenderer(); } catch (e) { console.error("Leviers 3D indisponibles", e); shared = null; }
  }
  return shared;
}
