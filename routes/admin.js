import { Router } from 'express';
import { createApiKey, listApiKeys, revokeApiKey, deleteApiKey, getUsageStats, getRecentUsage } from '../db.js';
import { adminAuthMiddleware } from '../middleware/auth.js';

const router = Router();

// All admin routes require master key
router.use(adminAuthMiddleware);

/**
 * POST /api/admin/keys
 * Create a new API key
 */
router.post('/keys', (req, res) => {
  try {
    const { name = 'Default', tier = 'free' } = req.body;
    const result = createApiKey(name, tier);
    res.status(201).json({
      success: true,
      data: result,
      message: `API key created successfully. Save this key — it won't be shown again: ${result.apiKey}`,
    });
  } catch (error) {
    console.error('Error creating API key:', error);
    res.status(500).json({ error: 'Failed to create API key' });
  }
});

/**
 * GET /api/admin/keys
 * List all API keys
 */
router.get('/keys', (req, res) => {
  try {
    const keys = listApiKeys();
    res.json({ success: true, data: keys });
  } catch (error) {
    console.error('Error listing API keys:', error);
    res.status(500).json({ error: 'Failed to list API keys' });
  }
});

/**
 * DELETE /api/admin/keys/:id
 * Revoke an API key (soft delete)
 */
router.delete('/keys/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { permanent } = req.query;

    if (permanent === 'true') {
      deleteApiKey(id);
    } else {
      revokeApiKey(id);
    }

    res.json({ success: true, message: 'API key revoked successfully' });
  } catch (error) {
    console.error('Error revoking API key:', error);
    res.status(500).json({ error: 'Failed to revoke API key' });
  }
});

/**
 * GET /api/admin/usage
 * Get usage statistics
 */
router.get('/usage', (req, res) => {
  try {
    const { api_key, days = 30 } = req.query;
    const stats = getUsageStats(api_key || null, parseInt(days));
    res.json({ success: true, data: stats });
  } catch (error) {
    console.error('Error getting usage stats:', error);
    res.status(500).json({ error: 'Failed to get usage stats' });
  }
});

/**
 * GET /api/admin/usage/recent
 * Get recent usage logs
 */
router.get('/usage/recent', (req, res) => {
  try {
    const { limit = 50 } = req.query;
    const logs = getRecentUsage(parseInt(limit));
    res.json({ success: true, data: logs });
  } catch (error) {
    console.error('Error getting recent usage:', error);
    res.status(500).json({ error: 'Failed to get recent usage' });
  }
});

export default router;
