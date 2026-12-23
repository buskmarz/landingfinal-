// Dimensiones, pinzas y pliegues del modelo de empaque de 200 g.
const { abs, cos, exp, max, min, sin, sqrt } = Math;

function smooth(value, begin, end) {
  const u = min(1, max(0, (value - begin) / (end - begin)));
  return u * u * (3 - 2 * u);
}

function widthAt(t) {
  const a = min(t, 1 - t) * 2.28;
  return a < .075 ? .925 + sqrt(.075 ** 2 - (.075 - a) ** 2) : 1;
}

function shape(x, t, side) {
  const w = abs(x);
  const edge = smooth(w, .72, 1);
  const bend = .0025 * sin(t * 28 + x * 2.6) + .001 * cos(t * 67);
  const round = smooth(t, 0, .025) * (1 - smooth(t, .96, 1));
  const z = .011 + smooth(t, .055, .38) * (.36 - .035 * x * x - .027 * (1 - t))
    * (1 - smooth(w, .91, .999)) - .008 * exp(-(((t - .052) * 90) ** 2));
  const ripple = .009 * sin(18 * x + sin(10 * t)) + .009 * sin(32 * x + 2.8 * t)
    + .004 * sin(59 * x + 23 * t) + .014 * sin(27 * t + 4 * x);
  const fold = ripple * (1 - smooth(t, .08, .29) + smooth(t, .75, 1) + edge * .55)
    + .002 * sin(t * 21 + x * 6);
  return [
    x * (widthAt(t) + bend * edge),
    1.14 - 2.28 * t + .003 * sin(x * 5) * (1 - round),
    side * max(.005, z + fold * round * (1 - smooth(w, .91, 1))),
  ];
}

// Frente, dorso y cuatro sellos. Una sola malla y una llamada de dibujo por giro.
function bagMesh() {
  const cols = 128, rows = 114, stride = 9;
  const faces = 2 * (cols + 1) * (rows + 1);
  const vertices = new Float32Array((faces + 4 * (cols + rows + 2)) * stride);
  const triangles = new Uint16Array(12 * (cols * rows + cols + rows));
  let count = 0, index = 0;

  function grid(width, height, point) {
    const start = count;
    for (let y = 0; y <= height; y++) {
      for (let x = 0; x <= width; x++) {
        const vertex = count++;
        const offset = vertex * stride;
        const [position, u, v, side] = point(x / width, y / height);
        vertices.set(position, offset);
        vertices[offset + 6] = u;
        vertices[offset + 7] = v;
        vertices[offset + 8] = side;
        if (x && y) {
          const a = vertex - width - 2;
          triangles[index++] = a;
          triangles[index++] = vertex - 1;
          triangles[index++] = a + 1;
          triangles[index++] = a + 1;
          triangles[index++] = vertex - 1;
          triangles[index++] = vertex;
        }
      }
    }
    // Normal de cada panel, con discontinuidad intencional en los sellos.
    for (let i = start; i < count; i++) {
      const k = i * stride;
      const x = (i - start) % (width + 1);
      const left = x === 0 ? k : k - stride;
      const right = x === width ? k : k + stride;
      const delta = stride * (width + 1);
      const above = i - start < width + 1 ? k : k - delta;
      const below = count - i <= width + 1 ? k : k + delta;
      const dx = vertices[right] - vertices[left];
      const dy = vertices[right + 1] - vertices[left + 1];
      const dz = vertices[right + 2] - vertices[left + 2];
      const ex = vertices[below] - vertices[above];
      const ey = vertices[below + 1] - vertices[above + 1];
      const ez = vertices[below + 2] - vertices[above + 2];
      vertices[k + 3] = ey * dz - ez * dy;
      vertices[k + 4] = ez * dx - ex * dz;
      vertices[k + 5] = ex * dy - ey * dx;
    }
  }

  grid(cols, rows, (u, v) => [shape(2 * u - 1, v, 1), u, v, 1]);
  grid(cols, rows, (u, v) => [shape(1 - 2 * u, v, -1), u, v, -1]);
  for (const side of [-1, 1]) {
    grid(1, rows, (u, v) => [shape(side, v, side * (1 - 2 * u)), u, v, 0]);
    grid(cols, 1, (u, v) => [shape(2 * u - 1, (1 - side) / 2, side * (2 * v - 1)), u, v, 0]);
  }
  return { vertices, triangles, stride };
}

const vertexShader = `
  attribute vec3 position;
  attribute vec3 normal;
  attribute vec3 panel;
  uniform vec2 turn;
  varying vec3 n;
  varying vec3 surface;
  varying vec2 matteUV;

  void main() {
    float c = turn.x, s = turn.y;
    mat3 yaw = mat3(c,0.,-s, 0.,1.,0., s,0.,c);
    vec3 p = yaw * position;
    n = normalize(yaw * normal);
    surface = panel;
    float u = panel.x, v = panel.y;
    float a = min(min(v, 1.-v) * 2.28, .075);
    float inset = .075 - sqrt(max(0., .075*.075 - (.075-a)*(.075-a)));
    matteUV = panel.z > 0.
      ? vec2(123. + u*1006. + inset*(.5-u)*1020., 95. + v*1075.) / 1254.
      : vec2(.109 + .677*u, .081 + min(v,.115)*.86 + max(v-.115,0.)*.11);
    gl_Position = vec4(p.xy * .779, -.5 * p.z, 1.);
  }
`;

const fragmentShader = `
  precision highp float;
  varying vec3 n;
  varying vec3 surface;
  varying vec2 matteUV;
  uniform sampler2D pouch;
  uniform sampler2D sticker;

  void main() {
    vec3 normal = normalize(n);
    vec3 key = normalize(vec3(-.7, .85, 1.));
    vec3 rim = normalize(vec3(.88, .35, -.16));
    float diffuse = max(0., dot(key, normal));
    float edge = max(0., dot(rim, normal));
    float shine = pow(max(0., dot(normal, normalize(key + vec3(0.,0.,1.)))), 30.);
    float grazing = pow(1. - clamp(normal.z, 0., 1.), 3.);
    vec3 light = vec3(1., .973, .936);

    // El adhesivo sigue la malla original. El material oscuro se muestrea
    // fuera del rectángulo impreso, incluso junto al borde de la etiqueta.
    vec2 uv = (surface.xy - vec2(.16, .205)) / vec2(.68, .59);
    vec2 outside = abs(uv - .5) - .5;
    bool front = surface.z > .5;
    bool label = front && max(outside.x, outside.y) <= 0.;
    vec2 base = matteUV;
    if (front && surface.x > .04 && surface.x < .96) {
      base.y = uv.y < .5 ? min(base.y, .294) : max(base.y, .742);
    }
    vec3 film = texture2D(pouch, base).rgb;
    vec3 ink = texture2D(sticker, uv, -.5).rgb;
    if (front) film = mix(film, vec3(dot(film, vec3(.3,.6,.1))), .78);
    if (surface.z < -.5) film = mix(vec3(.093), film, .54 - .23*smoothstep(.1,.35,surface.y));
    if (abs(surface.z) < .5) film = vec3(.072);
    vec3 color = film * (.72 + .40*diffuse + .22*edge)
      + light * (.11*shine + .045*edge + .074*grazing);
    if (label) {
      color = ink * (.79 + .09*diffuse + .15*max(0.,normal.z))
        + light * (.024*shine + .035*grazing);
    }
    gl_FragColor = vec4(color, 1.);
  }
`;

async function loadImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

export async function createBag(canvas) {
  const options = { alpha: true, antialias: true, powerPreference: 'low-power' };
  const gl = canvas.getContext('webgl2', options) || canvas.getContext('webgl', options);
  if (!gl) throw new Error('WebGL no disponible');
  const images = await Promise.all([
    loadImage('/assets/home/bolsa-mate.webp'),
    loadImage('/assets/home/etiqueta-200g.webp'),
  ]);
  const mesh = bagMesh();
  let program, buffer, indices, textures, turn;
  let angle = 0;

  function initialize() {
    program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'Error en el visor de café');
    }
    gl.useProgram(program);
    turn = gl.getUniformLocation(program, 'turn');
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    ['position', 'normal', 'panel'].forEach((name, i) => {
      const attribute = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, 3, gl.FLOAT, false, mesh.stride * 4, i * 12);
    });
    indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.triangles, gl.STATIC_DRAW);
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    textures = images.map((image, i) => {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      const mip = i === 1 && typeof gl.texStorage2D === 'function';
      if (mip) {
        gl.generateMipmap(gl.TEXTURE_2D);
        if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.uniform1i(gl.getUniformLocation(program, i ? 'sticker' : 'pouch'), i);
      return texture;
    });
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0);
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('Error al cargar la bolsa');
  }

  function render(degrees) {
    angle = degrees;
    const radians = angle * Math.PI / 180;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(turn, cos(radians), sin(radians));
    gl.drawElements(gl.TRIANGLES, mesh.triangles.length, gl.UNSIGNED_SHORT, 0);
  }

  function lost(event) { event.preventDefault(); }
  function restored() { initialize(); render(angle); }
  render.dispose = () => {
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    gl.deleteBuffer(buffer);
    gl.deleteBuffer(indices);
    textures?.forEach(texture => gl.deleteTexture(texture));
    gl.deleteProgram(program);
  };
  try {
    initialize();
  } catch (error) {
    render.dispose();
    throw error;
  }
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  render(0);
  return render;
}
