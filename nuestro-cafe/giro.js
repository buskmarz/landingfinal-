import {
  BufferGeometry, Float32BufferAttribute, Mesh, PerspectiveCamera, Scene,
  ShaderMaterial, TextureLoader, WebGLRenderer,
} from './three/three.module.min.js';

// Stand-up pouch: the top is heat-sealed, the filled base has a gusset.
function pouchGeometry() {
  const positions = [], panels = [], indices = [];
  const { abs, sin, cos, sqrt, min, max, exp } = Math;
  function smooth(x, a, b) {
    const s = min(1, max(0, (x - a) / (b - a)));
    return s * s * (3 - 2 * s);
  }
  function shape(x, t, side) {
    const w = abs(x);
    const end = min(.075, min(t, 1 - t) * 2.38);
    const corner = .075 - sqrt(.075 ** 2 - (.075 - end) ** 2);
    const breadth = .867 + .133 * smooth(t, .04, .8) - .022 * smooth(t, .9, 1);
    const full = smooth(t, .048, .39);
    const base = smooth(t, .895, .995);
    const rim = smooth(w, .685, .994);
    const ripple = .012 * sin(23*x + 8*t) + .007 * cos(47*x - 15*t) + .005 * sin(19*t - 8*x);
    const crush = (1 - smooth(t,.11,.28) + base + rim) * ripple;
    const seal = .009 + .004 * cos(t*238) * (1 - smooth(t,0,.066));
    const thickness = .35 - .025*x*x - .037*base + crush;
    const gusset = 1 - rim * (.88 - .15 * base);
    const fold = side < 0 ? .013 * exp(-((x * 30) ** 2)) : 0;
    const z = seal + full * thickness * gusset + fold;
    return [
      x * (breadth - corner + .004 * sin(32 * t + x) * rim),
      1.19 - 2.38 * t + .003 * sin(x * 7) * (1 - full) + .015 * w * base,
      side * z,
    ];
  }

  // Duplicate only the boundaries so the seals have crisp normals.
  function panel(cols, rows, face, point) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = i / cols, v = j / rows;
        const n = positions.length / 3;
        positions.push(...point(u, v));
        panels.push(u, v, face);
        if (i && j) {
          const a = n - cols - 2;
          indices.push(a, n - 1, a + 1, a + 1, n - 1, n);
        }
      }
    }
  }
  const cols = 112, rows = 112;
  for (const side of [1, -1]) {
    panel(cols, rows, side, (u, v) => shape(side * (2 * u - 1), v, side));
    panel(1, rows, 0, (u, v) => shape(side, v, side * (1 - 2 * u)));
    panel(cols, 1, 0, (u, v) => shape(2 * u - 1, (1 - side) / 2, side * (2 * v - 1)));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('panel', new Float32BufferAttribute(panels, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Use the real 200 g front for the film and the original print for the label.
// The back has an unprinted seam; it never mirrors the front artwork.
const vertexShader = `
  attribute vec3 panel;
  varying vec3 n, part;
  varying vec2 printUV;
  void main() {
    n = normalMatrix * normal;
    part = panel;
    printUV = vec2(.5 + position.x * .353, .50 - position.y * .354);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;
const fragmentShader = `
  varying vec3 n, part;
  varying vec2 printUV;
  uniform sampler2D pouch, sticker;
  void main() {
    vec3 N = normalize(n);
    float front = max(0., N.z);
    float edge = pow(1. - front, 3.);
    float key = max(0., dot(N, normalize(vec3(-.6,.74,1.))));
    float stripe = pow(max(0., dot(N,normalize(vec3(.68,.2,1.)))), 18.);
    vec2 uv = (printUV - vec2(.249,.245)) / vec2(.502,.514);
    vec2 extent = abs(uv - .5);
    vec3 film = texture2D(pouch, printUV).rgb;
    vec3 ink = texture2D(sticker, uv, -.32).rgb;
    float shade = film.r > film.b + .12 ? .10 : min(.39, film.b);
    if (part.z < -.5) {
      vec2 backUV = vec2(.5 + (part.x-.5)*.57, .09 + part.y*.133);
      float crease = max(1.-smoothstep(.02,.26,part.y),smoothstep(.72,1.,part.y));
      float seam = smoothstep(.014,.019,abs(part.x - .5));
      float matte = .076 + .33*texture2D(pouch, backUV).b;
      shade = mix(.071, mix(matte,shade,crease*.78), seam);
    }
    if (abs(part.z) < .5) shade = .057;
    float seal = smoothstep(.003,.007,abs(part.y-.051)) * smoothstep(.002,.006,abs(part.y-.964));
    float light = shade * (.72 + .41*key) + .12*stripe + .08*edge;
    vec3 color = vec3(1.,.99,.98) * light * mix(.56,1.,seal);
    if (part.z > .5 && max(extent.x,extent.y) <= .5) {
      color = ink * (.855 + .095*key + .082*front) + .029*stripe + .025*edge;
    }
    gl_FragColor = vec4(color, 1.);
  }
`;

export async function createBag() {
  // One offscreen renderer, regardless of quantity. Draw only on interaction.
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', {alpha:true, antialias:true, powerPreference:'low-power'});
  if (!context) throw new Error('WebGL2 no disponible');
  const loader = new TextureLoader();
  const [pouch, sticker] = await Promise.all(['finca-200g', 'etiqueta-200g'].map(
    name => loader.loadAsync('/assets/home/' + name + '.webp')
  ));
  const renderer = new WebGLRenderer({canvas, context, alpha:true, antialias:true});
  renderer.setClearColor(0, 0);
  for (const texture of [pouch, sticker]) {
    texture.flipY = false;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  }
  const camera = new PerspectiveCamera(19.7, 1, 1, 16);
  camera.position.z = 8.15;
  const scene = new Scene();
  const material = new ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { pouch: {value: pouch}, sticker: {value: sticker} },
  });
  const mesh = new Mesh(pouchGeometry(), material);
  scene.add(mesh);
  function render(degrees, size) {
    if (context.isContextLost()) throw new Error('Vista 3D interrumpida');
    if (canvas.width !== size) renderer.setSize(size, size, false);
    mesh.rotation.y = degrees * Math.PI / 180;
    renderer.render(scene, camera);
    return canvas;
  }
  render.dispose = () => {
    mesh.geometry.dispose();
    material.dispose();
    pouch.dispose();
    sticker.dispose();
    renderer.dispose();
  };
  return render;
}
