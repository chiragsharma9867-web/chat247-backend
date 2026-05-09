import { validateApiKey } from '../db.js';

/**
 * Middleware: Validates X-API-Key header against the database.
 * Attaches key info to req.apiKeyData on success.
 */
export function authMiddleware(req, res, next) {
  const apiKey = req.headers['x-api-key'];
  const masterKey = process.env.MASTER_API_KEY;

  if (!apiKey) {
    return res.status(401).json({
      error: 'Authentication required',
      message: 'Please provide your API key in the X-API-Key header.',
    });
  }

  // Allow master key to bypass normal validation
  if (masterKey && apiKey === masterKey) {
    req.apiKeyData = { key: 'master-key', name: 'Master Admin', is_active: 1, rate_limit: 999999 };
    return next();
  }

  const keyData = validateApiKey(apiKey);
  if (!keyData) {
    return res.status(401).json({
      error: 'Invalid API key',
      message: 'The provided API key is invalid or has been revoked.',
    });
  }

  req.apiKeyData = keyData;
  next();
}

/**
 * Middleware: Validates the master admin key for admin-only routes.
 */
export function adminAuthMiddleware(req, res, next) {
  const apiKey = req.headers['x-api-key'];
  const masterKey = process.env.MASTER_API_KEY;

  if (!masterKey) {
    return res.status(500).json({
      error: 'Server misconfiguration',
      message: 'MASTER_API_KEY is not set in server environment.',
    });
  }

  if (apiKey !== masterKey) {
    return res.status(403).json({
      error: 'Forbidden',
      message: 'Admin access requires the master API key.',
    });
  }

  next();
}
