import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { initDatabase } from './db.js';

// Import routes
import adminRoutes from './routes/admin.js';
import chatRoutes from './routes/chat.js';
import generateRoutes from './routes/generate.js';
import imageRoutes from './routes/image.js';

// ─── Initialize ───────────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 3001;

let isDbInitialized = false;

// Middleware to ensure DB is initialized (needed for Vercel)
app.use(async (req, res, next) => {
  if (!isDbInitialized) {
    try {
      await initDatabase();
      isDbInitialized = true;
    } catch (error) {
      console.error('DB Init Error:', error);
    }
  }
  next();
});

// ─── Middleware ────────────────────────────────────────────────

// Security headers
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// CORS — allow your frontend
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-API-Key', 'Authorization'],
  credentials: true,
}));

// Body parsing (50MB limit for image uploads)
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Global rate limiting (100 requests per 15 minutes per IP)
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests',
    message: 'Rate limit exceeded. Please wait before making more requests.',
  },
});
app.use('/api/', globalLimiter);

// Request logging
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.path}`);
  next();
});

// ─── Routes ───────────────────────────────────────────────────

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Chat24/7 API',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    models: {
      chat: process.env.DEFAULT_CHAT_MODEL || 'llama-3.3-70b-versatile',
      code: process.env.DEFAULT_CODE_MODEL || 'llama-3.3-70b-versatile',
      image: process.env.DEFAULT_IMAGE_MODEL || 'black-forest-labs/FLUX.1-schnell-Free',
    },
  });
});

// Mount route modules
app.use('/api/admin', adminRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/generate', generateRoutes);
app.use('/api/image', imageRoutes);

// ─── Error handling ───────────────────────────────────────────

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Endpoint ${req.method} ${req.path} does not exist.`,
    availableEndpoints: [
      'GET  /api/health',
      'POST /api/admin/keys',
      'GET  /api/admin/keys',
      'GET  /api/admin/usage',
      'POST /api/chat',
      'POST /api/chat/simple',
      'POST /api/generate/text',
      'POST /api/generate/text-stream',
      'POST /api/image/generate',
      'POST /api/image/edit',
    ],
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'production' ? 'Something went wrong.' : err.message,
  });
});

// ─── Start ────────────────────────────────────────────────────

app.listen(PORT, '0.0.0.0', async () => {
  if (!isDbInitialized) {
    try {
      await initDatabase();
      isDbInitialized = true;
    } catch (error) {
      console.error('CRITICAL: Failed to initialize database:', error);
    }
  }
  console.log('');
  console.log('╔═══════════════════════════════════════════════╗');
  console.log('║         Chat24/7 API Server v1.0.0            ║');
  console.log('╠═══════════════════════════════════════════════╣');
  console.log(`║  🚀 Running on http://localhost:${PORT}          ║`);
  console.log(`║  📦 Models: Llama 3.3 70B + FLUX              ║`);
  console.log('║  📊 Database: SQLite (chat247.db)             ║');
  console.log('╚═══════════════════════════════════════════════╝');
  console.log('');
  console.log('Endpoints:');
  console.log('  GET  /api/health          — Health check');
  console.log('  POST /api/admin/keys      — Create API key (master key required)');
  console.log('  GET  /api/admin/keys      — List API keys');
  console.log('  GET  /api/admin/usage     — Usage stats');
  console.log('  POST /api/chat            — Streaming chat (SSE)');
  console.log('  POST /api/chat/simple     — Non-streaming chat');
  console.log('  POST /api/generate/text   — Text generation');
  console.log('  POST /api/generate/text-stream — Streaming text gen');
  console.log('  POST /api/image/generate  — Image generation');
  console.log('  POST /api/image/edit      — Image editing');
  console.log('');
});

export default app;
