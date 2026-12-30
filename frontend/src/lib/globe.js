// Natural Earth land (1:50m, via world-atlas). Each row stores start/end
// column pairs on a latitude ring, with fewer samples near the poles.
import land from '../assets/land.json';

export const RAD = Math.PI / 180;
export const RADIUS = 215;
export const TILT = 0.15;

export function spherePoint(lat, lon) {
  const ring = Math.cos(lat * RAD);
  return [ring * Math.sin(lon * RAD), Math.sin(lat * RAD), ring * Math.cos(lon * RAD)];
}

function sampleLand() {
  const dots = [];
  land.forEach((ranges, row) => {
    const latitude = 90 - (row + 0.5) * 180 / land.length;
    const columns = Math.round(2 * land.length * Math.cos(latitude * RAD));
    for (let i = 0; i < ranges.length; i += 2) {
      for (let col = ranges[i]; col < ranges[i + 1]; col++) {
        dots.push(spherePoint(latitude, (col + 0.5) * 360 / columns - 180));
      }
    }
  });
  return dots;
}

export const dots = sampleLand();
export const grid = [];
for (let lon = 0; lon < 360; lon += 15) {
  grid.push(Array.from({ length: 91 }, (_, i) => spherePoint(i * 2 - 90, lon)));
}
for (let lat = -75; lat <= 75; lat += 15) {
  grid.push(Array.from({ length: 181 }, (_, i) => spherePoint(lat, i * 2)));
}

// Lift the middle of the connection above the great circle.
function arc(start, end) {
  const distance = Math.hypot(...start.map((axis, i) => axis - end[i]));
  return Array.from({ length: 81 }, (_, index) => {
    const t = index / 80;
    const point = start.map((axis, i) => axis * (1 - t) + end[i] * t);
    const scale = (1 + distance * 0.195 * Math.sin(t * Math.PI)) / Math.hypot(...point);
    return point.map((axis) => axis * scale);
  });
}

export function projection({ lon, lat }) {
  const sinLon = Math.sin(lon * RAD);
  const cosLon = Math.cos(lon * RAD);
  const sinLat = Math.sin(lat * RAD);
  const cosLat = Math.cos(lat * RAD);
  return ([x, y, z]) => {
    const depth = x * sinLon + z * cosLon;
    return [
      RADIUS * (x * cosLon - z * sinLon),
      RADIUS * (depth * sinLat - y * cosLat),
      depth * cosLat + y * sinLat,
    ];
  };
}

function trace(ctx, points, project) {
  ctx.beginPath();
  let drawing = false;
  for (const point of points) {
    const [x, y, z] = project(point);
    if (z < 0 && x * x + y * y < RADIUS * RADIUS) {
      drawing = false;
      continue;
    }
    if (drawing) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    drawing = true;
  }
  ctx.stroke();
}

function beacon(ctx, x, y, size) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 24 * size);
  glow.addColorStop(0, '#d4fff9');
  glow.addColorStop(0.12, '#53ffd8');
  glow.addColorStop(0.4, '#13ffcb55');
  glow.addColorStop(1, '#00efb000');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 24 * size, y - 24 * size, size * 48, size * 48);
  ctx.beginPath();
  ctx.arc(x, y, size * 3.2, 0, 2 * Math.PI);
  ctx.fillStyle = 'white';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, size * 7, 0, 2 * Math.PI);
  ctx.strokeStyle = '#b0ffef99';
  ctx.stroke();
}

export function network(markets) {
  const cities = [
    ...markets.map(({ lat, lon }) => spherePoint(lat, lon)),
    spherePoint(-23.55, -46.63), // São Paulo
    spherePoint(-26.2, 28.05), // Johannesburg
    spherePoint(1.35, 103.82), // Singapore
    spherePoint(25.2, 55.27), // Dubai
    spherePoint(37.77, -122.42), // San Francisco
    spherePoint(-33.87, 151.21), // Sydney
    spherePoint(6.52, 3.38), // Lagos
  ];
  const routes = [
    [0, 1], [1, 7], [7, 2], [1, 2], [2, 6], [6, 3], [3, 8],
    [0, 8], [0, 4], [4, 10], [10, 1], [5, 7], [5, 4], [6, 9], [9, 3],
  ].map(([a, b]) => arc(cities[a], cities[b]));

  return { cities, routes };
}

// 2D projection for low-data devices and browsers without WebGL.
export function globeRenderer(canvas, markets) {
  const ctx = canvas.getContext('2d');
  const { cities, routes } = network(markets);
  return (view, selected) => {
    const scale = canvas.width / 720;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    ctx.clearRect(-360, -320, 720, 640);
    ctx.rotate(-TILT);
    const project = projection(view);

    const sea = ctx.createRadialGradient(-115, -140, 20, 0, 0, RADIUS);
    sea.addColorStop(0, '#0b4945');
    sea.addColorStop(0.55, '#073031');
    sea.addColorStop(0.92, '#041a21');
    sea.addColorStop(1, '#093b3f');
    ctx.beginPath();
    ctx.arc(0, 0, RADIUS, 0, 2 * Math.PI);
    ctx.fillStyle = sea;
    ctx.fill();

    ctx.strokeStyle = 'rgba(104, 226, 213, .18)';
    ctx.lineWidth = 0.75;
    for (const line of grid) trace(ctx, line, project);

    const colors = ctx.createLinearGradient(-130, -210, 80, 222);
    colors.addColorStop(0, '#a5fff0');
    colors.addColorStop(0.42, '#38dcbc');
    colors.addColorStop(0.8, '#118c81');
    colors.addColorStop(1, '#08706d');
    ctx.fillStyle = colors;
    ctx.beginPath();
    for (const dot of dots) {
      const [x, y, z] = project(dot);
      if (z <= 0) continue;
      const radius = 0.54 + 0.69 * Math.sqrt(z);
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
    }
    ctx.fill();

    const rim = ctx.createRadialGradient(0, 0, RADIUS * 0.82, 0, 0, RADIUS);
    rim.addColorStop(0, '#1fffd600');
    rim.addColorStop(0.82, '#1fffd615');
    rim.addColorStop(1, '#8effef77');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(0, 0, RADIUS, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#94fff5bb';
    ctx.lineWidth = 1;
    ctx.stroke();

    for (const path of routes) {
      ctx.strokeStyle = '#7fffd4a8';
      trace(ctx, path, project);
    }
    cities.forEach((city, i) => {
      const [x, y, z] = project(city);
      if (z > 0) beacon(ctx, x, y, markets[i] === selected ? 1.65 : i < markets.length ? 1 : 0.75);
    });
  };
}
