import {
  BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh,
  LineBasicMaterial, LineSegments, Mesh, Object3D, OrthographicCamera, Points, Scene, ShaderMaterial,
  SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { dots, grid, network, RAD, RADIUS, TILT } from './globe';

const TAU = 2 * Math.PI;
const vector = ([x,y,z]) => new Vector3(x,y,z).multiplyScalar(RADIUS);

function segments(paths, opacity, color = 0x71ffdb) {
  const vertices = [];
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) vertices.push(path[i - 1], path[i]);
  }
  return new LineSegments(new BufferGeometry().setFromPoints(vertices),
    new LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
}

function ocean() {
  // Light the sphere in view space so the continents turn under a fixed key light.
  return new Mesh(new SphereGeometry(RADIUS, 128, 80), new ShaderMaterial({
    vertexShader: `
      varying vec3 n;
      void main() {
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 n;
      void main() {
        vec3 p = normalize(n);
        float light = max(0., dot(p, normalize(vec3(-.48,.79,.37))));
        float rim = 1. - max(0., p.z);
        float reflection = pow(max(0., dot(p,normalize(vec3(-.4,.83,.4)))), 16.);
        vec3 c = mix(vec3(.012,.064,.089), vec3(.035,.285,.265), light);
        c += vec3(.038,.135,.135)*reflection;
        c += vec3(.033,.31,.28)*pow(rim,3.) + vec3(.55,1.,.90)*pow(rim,18.);
        gl_FragColor = vec4(c,1.);
      }`,
  }));
}

function continents(uniforms) {
  const geometry = new BufferGeometry().setFromPoints(dots.map(point => vector(point).multiplyScalar(1.002)));
  return new Points(geometry, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      uniform float pixelScale;
      varying vec3 color;
      void main() {
        vec4 pos = modelViewMatrix * vec4(position,1.);
        vec3 n = normalize(mat3(modelViewMatrix) * position);
        float light = smoothstep(-.84,.95,dot(n,vec3(-.4,.78,.42)));
        color = mix(vec3(.02,.31,.31), vec3(.34,1.,.84),light);
        color += vec3(.32,.04,.12) * pow(light, 4.);
        gl_PointSize = (1.2 + 1.27 * sqrt(max(n.z,0.))) * pixelScale;
        gl_Position = projectionMatrix * pos;
      }`,
    fragmentShader: `
      varying vec3 color;
      void main() {
        float d = length(gl_PointCoord - .5);
        gl_FragColor = vec4(color, 1. - smoothstep(.32,.50,d));
      }`,
  }));
}

// A single batch for the light points moving along each raised great circle.
function signals(cities, routes, uniforms) {
  const vertices = [];
  const phases = [];
  const sizes = [];
  const ids = [];
  function add(point, phase, size, id) {
    vertices.push(vector(point));
    phases.push(phase);
    sizes.push(size);
    ids.push(id);
  }
  cities.forEach((city,i) => add(city.map(v => v * 1.006), i * 0.31, i < 4 ? 44 : 26, i));
  routes.forEach((path,i) => path.forEach((point,j) => add(point, j / (path.length - 1) + i * 0.37, 16, -1)));
  const geometry = new BufferGeometry().setFromPoints(vertices);
  geometry.setAttribute('phase', new Float32BufferAttribute(phases,1));
  geometry.setAttribute('size', new Float32BufferAttribute(sizes,1));
  geometry.setAttribute('station', new Float32BufferAttribute(ids,1));
  const lights = new Points(geometry, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      uniform float time, pixelScale, focus;
      attribute float phase, size, station;
      varying float intensity, city;
      void main() {
        city = step(0.,station);
        float packet = fract(time * .22 - phase);
        intensity = mix(1. - smoothstep(.0,.13,packet),.86 + .14*sin(time*2.8 + phase), city);
        float selected = 1. - step(.1,abs(focus-station));
        gl_PointSize = pixelScale * size * (1. + selected*.5) * (.55+.45*intensity);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying float intensity, city;
      void main() {
        float d = length(gl_PointCoord - .5);
        float glow = pow(max(1. - d * 2., 0.), 3.);
        float core = 1. - smoothstep(.066,.094,d);
        float ring = (1. - smoothstep(.003,.025,abs(d-.18))) * city;
        vec3 color = mix(vec3(.09,1.,.78), vec3(.95,1.,1.), max(core, ring*.53));
        float alpha = min(1.,glow*.86 + core + ring*.44) * intensity;
        gl_FragColor = vec4(color,alpha);
      }`,
  }));
  lights.renderOrder = 4;
  return lights;
}

// An ornamental, continuous ring of cut glass. No market data or price scale.
function candleRing() {
  const group = new Group();
  const count = 80;
  const radius = 298;
  const body = new BoxGeometry(1,1,1);
  const mint = [];
  const wicks = [];
  const transform = new Object3D();
  const bars = new InstancedMesh(body, new ShaderMaterial({
    vertexShader: `
      attribute float bright;
      varying vec3 n;
      varying vec2 face;
      varying float tone,depth;
      void main() {
        vec4 pos = instanceMatrix * vec4(position,1.);
        n = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        tone = bright;
        face = uv;
        depth = (mat3(modelViewMatrix) * pos.xyz).z / 300.;
        gl_Position = projectionMatrix * modelViewMatrix * pos;
      }`,
    fragmentShader: `
      varying vec3 n;
      varying vec2 face;
      varying float tone,depth;
      void main() {
        vec2 edge = min(face,1.-face);
        float bevel = 1. - smoothstep(0.,.075,min(edge.x,edge.y));
        vec3 dark = mix(vec3(.015,.19,.22),vec3(.0,.47,.36),tone);
        vec3 light = mix(vec3(.08,.72,.65),vec3(.51,1.,.80),tone);
        float shine = max(0., dot(n,normalize(vec3(-.45,.76,.57))));
        float edgeLight = pow(1. - face.x,3.);
        vec3 c = mix(dark, light, .10+shine*.72+face.y*.36+edgeLight*.35);
        c += vec3(.38,.55,.46) * bevel + vec3(.14,.12,.13) * pow(shine,6.);
        c *= .81 + .26*depth;
        gl_FragColor = vec4(c,1.);
      }`,
  }), count);
  for (let i = 0; i < count; i++) {
    const a = i * TAU/count;
    const x = radius * Math.sin(a);
    const z = radius * Math.cos(a);
    const h = 10 + 21 * (.5 + .5 * Math.sin(13*a + 1.3*Math.cos(3*a))) + 10*Math.cos(7*a)**2;
    const y = 12 * Math.sin(5*a) + 7*Math.cos(10*a) - 9*Math.sin(2*a);
    transform.position.set(x,y,z);
    transform.rotation.y = a + 0.34;
    transform.scale.set(10, h, 7);
    transform.updateMatrix();
    bars.setMatrixAt(i, transform.matrix);
    mint.push(Math.sin(9*a + .9) > -.22 ? 1 : 0);
    wicks.push([new Vector3(x, y-h*.5-10, z), new Vector3(x,y+h*.5+12,z)]);
  }
  body.setAttribute('bright', new InstancedBufferAttribute(new Float32Array(mint), 1));
  group.add(bars, segments(wicks,.87,0xafffe6));
  const orbit = (r, height) => Array.from({ length: 257 }, (_,i) => {
    const a = i * TAU/256;
    return new Vector3(Math.sin(a)*r,height,Math.cos(a)*r);
  });
  group.add(segments([orbit(299,-51)],.78), segments([orbit(308,-54),orbit(299,52)],.25));
  const ticks = Array.from({length: 240}, (_,i) => {
    const a = i * TAU/240;
    const point = new Vector3(299*Math.sin(a),-51,299*Math.cos(a));
    return [point, point.clone().add(new Vector3(0,i%5 === 0 ? 8 : 3,0))];
  });
  group.add(segments(ticks,.59));
  return group;
}

export function createScene(canvas, markets) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  const scene = new Scene();
  const camera = new OrthographicCamera(-360,360,320,-320,1,2000);
  camera.position.z = 900;
  const uniforms = { time: { value: 0 }, pixelScale: { value: 1 }, focus: { value: -2 } };
  const earth = new Group();
  const { cities, routes } = network(markets);
  const meridians = grid.map(path => path.map(point => vector(point).multiplyScalar(1.001)));
  earth.add(ocean(), segments(meridians,.19), continents(uniforms),
    segments(routes.map(path => path.map(vector)),.53), signals(cities,routes,uniforms));
  const band = candleRing();
  scene.add(earth, band);

  return {
    draw(view, selected, time, tilt) {
      uniforms.pixelScale.value = canvas.width / 720;
      uniforms.time.value = time;
      uniforms.focus.value = selected ? markets.indexOf(selected) : -2;
      earth.rotation.set(view.lat * RAD,-view.lon * RAD,TILT,'ZXY');
      band.rotation.set(.42 + tilt.y*.1, time*.047 + tilt.x*.14, .38 + tilt.x*.085, 'ZXY');
      renderer.setViewport(0,0,canvas.width,canvas.height);
      renderer.render(scene,camera);
    },
    dispose() {
      scene.traverse(object => {
        object.geometry?.dispose();
        object.material?.dispose();
        if (object.isInstancedMesh) object.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
