import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase } from './services/db.js';
import { resumePendingAndroidBuilds } from './services/androidBuildService.js';
import convertRoutes from './routes/convert.js';
import verificationRoutes from './routes/verification.js';
import notificationRoutes from './routes/notifications.js';
import androidRoutes from './routes/android.js';
import previewRoutes from './routes/preview.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT || 4000);

const allowedOrigins = new Set(
  [
    process.env.FRONTEND_URL,
    'http://localhost:4000',
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5180',
    'http://localhost:5190',
    'http://127.0.0.1:4000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://127.0.0.1:5180',
    'http://127.0.0.1:5190',
    'http://192.168.1.13:5173'
  ].filter(Boolean)
);

const allowedFrontendPorts = new Set(['5173', '5174', '5180', '5190']);

function isAllowedLanOrigin(origin) {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (!allowedFrontendPorts.has(parsed.port)) return false;

    const host = parsed.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;

    const match172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (match172) {
      const secondOctet = Number(match172[1]);
      return secondOctet >= 16 && secondOctet <= 31;
    }

    return false;
  } catch {
    return false;
  }
}

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin) || isAllowedLanOrigin(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true
}));
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));

app.use('/downloads', express.static(path.resolve(__dirname, '..', 'output')));
app.use('/api', convertRoutes);
app.use('/api', androidRoutes);
app.use('/api', previewRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api', notificationRoutes);

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'ai-website-to-app-backend' });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({
    error: err.message || 'Unexpected server error',
    details: err.details || undefined
  });
});

await connectDatabase();
await resumePendingAndroidBuilds();

app.listen(port, '0.0.0.0', () => {
  console.log(`Backend listening on http://0.0.0.0:${port}`);
});
