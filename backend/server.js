const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { randomUUID } = require('node:crypto');

// Load environment variables
dotenv.config();

// HELD IN DEBUG ONLY: local proxy/VPN TLS inspection workaround.
// Disabled by default; enable with ALLOW_INSECURE_TLS=true for local development only.
if (process.env.ALLOW_INSECURE_TLS === 'true') {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  console.warn('[security] ALLOW_INSECURE_TLS=true: outbound TLS certificate validation is DISABLED. Do not use in production.');
}

const researchRoutes = require('./routes/researchRoutes');

const app = express();
const port = Number(process.env.PORT) || 5000;
const host = process.env.HOST || '0.0.0.0';

// --- CORS -------------------------------------------------------------------
// Allowed browser origins come from CORS_ORIGIN (comma separated), e.g.
//   CORS_ORIGIN=https://my-app.vercel.app,https://my-app-git-main.vercel.app
// Local dev origins are always allowed so `npm run dev` / `npm run preview` work.
const devOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  // Vite picks the next free port when 3000 is taken.
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173'
];

const configuredOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const allowedOrigins = [...new Set([...configuredOrigins, ...devOrigins])];

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Request identifier and concise access log. The query string is never logged
// (search input stays private) and health checks are skipped to keep logs small.
app.use((req, res, next) => {
  req.id = randomUUID();
  res.setHeader('X-Request-Id', req.id);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    if (path === '/health') return;
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(`[req] ${req.id} ${req.method} ${path} ${res.statusCode} ${ms.toFixed(0)}ms`);
  });
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      // No Origin header: curl, server-to-server, same-origin navigations.
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalized)) return callback(null, true);
      // Reject by omitting CORS headers instead of throwing a 500.
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
    maxAge: 86400
  })
);

app.use(express.json({ limit: '100kb' }));

// Routes
app.use('/api', researchRoutes);

// Health check endpoint (used by Render health checks and the frontend)
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    message: 'Server is running',
    uptime: Math.round(process.uptime())
  });
});

// 404 for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Centralized error handler: never leak stack traces to clients.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.type === 'entity.parse.failed' ? 400 : err.status || 500;
  if (status >= 500) {
    // Exception messages may contain provider URLs or credentials.
    console.error(`[error] ${req.id || '-'} status=${status}`);
  } else {
    console.warn(`Bad request (${status}) on ${req.method} ${req.path}`);
  }
  let message = 'Internal server error';
  if (status === 400) message = 'Invalid request body';
  if (err.type === 'entity.too.large') message = 'Request body too large (max 100kb)';
  res.status(status).json({ error: message });
});

// Warn (do not crash) about missing configuration at boot.
const requiredEnvVars = ['NVIDIA_API_KEY', 'FINNHUB_API_KEY', 'ALPHA_VANTAGE_API_KEY', 'NEWS_API_KEY'];
const missingEnvVars = requiredEnvVars.filter((name) => !process.env[name]);
if (missingEnvVars.length > 0) {
  console.warn(`[config] Missing environment variables: ${missingEnvVars.join(', ')}. Related endpoints will degrade gracefully.`);
}

// Render (and any host) requires listening on process.env.PORT on 0.0.0.0.
// Tests import this module and start their own listener on an ephemeral port.
if (require.main === module) {
  const server = app.listen(port, host, () => {
    console.log(`Server is running on http://${host}:${port}`);
    console.log(`CORS allowed origins: ${allowedOrigins.join(', ')}`);
  });

  // Graceful shutdown so Render restarts/deploys don't leave sockets hanging.
  const shutdown = (signal) => {
    console.log(`${signal} received, closing server...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

// Export for tests / serverless reuse
module.exports = app;
