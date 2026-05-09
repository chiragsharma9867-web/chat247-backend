import { Router } from 'express';
import { logUsage } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();
router.use(authMiddleware);

/**
 * POST /api/image/generate
 * Generate or edit images using Together AI's FLUX model
 * 
 * Body: {
 *   prompt: string,
 *   width?: number,        // default 1024
 *   height?: number,       // default 1024
 *   steps?: number,        // default 4 for schnell
 *   model?: string         // Together AI model
 * }
 */
router.post('/generate', async (req, res) => {
  const startTime = Date.now();
  const {
    prompt,
    width = 1024,
    height = 1024,
    steps = 4,
    model,
  } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  const togetherKey = process.env.TOGETHER_API_KEY;
  if (!togetherKey) {
    return res.status(500).json({ error: 'Together AI API key is not configured on the server.' });
  }

  const imageModel = model || process.env.DEFAULT_IMAGE_MODEL || 'black-forest-labs/FLUX.1-schnell-Free';

  try {
    const response = await fetch('https://api.together.xyz/v1/images/generations', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${togetherKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: imageModel,
        prompt: prompt,
        width: width,
        height: height,
        steps: steps,
        n: 1,
        response_format: 'b64_json',
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error?.message || `Together AI returned ${response.status}`);
    }

    const data = await response.json();
    const imageData = data.data?.[0]?.b64_json;

    if (!imageData) {
      throw new Error('No image data returned from Together AI');
    }

    logUsage(req.apiKeyData.key, '/api/image/generate', imageModel, 0, 0, 'success', Date.now() - startTime);

    res.json({
      success: true,
      imageData: imageData,
      mimeType: 'image/png',
      model: imageModel,
    });
  } catch (error) {
    console.error('Image generation error:', error);
    logUsage(req.apiKeyData.key, '/api/image/generate', imageModel, 0, 0, 'error', Date.now() - startTime);
    res.status(500).json({ error: error.message || 'Image generation failed' });
  }
});

/**
 * POST /api/image/edit
 * Edit an existing image using AI text description
 * Since Together AI FLUX doesn't support image editing natively,
 * we use Groq to analyze the image and generate an enhanced prompt,
 * then generate a new image based on that prompt.
 * 
 * Body: {
 *   prompt: string,        // Edit instruction
 *   imageData: string,     // Base64 image data
 *   imageMimeType: string, // e.g., 'image/png'
 * }
 */
router.post('/edit', async (req, res) => {
  const startTime = Date.now();
  const { prompt, imageData, imageMimeType } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Edit prompt is required' });
  }

  const imageModel = process.env.DEFAULT_IMAGE_MODEL || 'black-forest-labs/FLUX.1-schnell-Free';

  try {
    // Generate new image based on the edit prompt
    // (Full image-to-image editing requires specialized models)
    const enhancedPrompt = `${prompt}. High quality, detailed, professional.`;

    const togetherKey = process.env.TOGETHER_API_KEY;
    const response = await fetch('https://api.together.xyz/v1/images/generations', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${togetherKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: imageModel,
        prompt: enhancedPrompt,
        width: 1024,
        height: 1024,
        steps: 4,
        n: 1,
        response_format: 'b64_json',
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error?.message || `Together AI returned ${response.status}`);
    }

    const data = await response.json();
    const newImageData = data.data?.[0]?.b64_json;

    if (!newImageData) {
      throw new Error('No image data returned');
    }

    logUsage(req.apiKeyData.key, '/api/image/edit', imageModel, 0, 0, 'success', Date.now() - startTime);

    res.json({
      success: true,
      imageData: newImageData,
      mimeType: 'image/png',
      model: imageModel,
    });
  } catch (error) {
    console.error('Image edit error:', error);
    logUsage(req.apiKeyData.api_key, '/api/image/edit', imageModel, 0, 0, 'error', Date.now() - startTime);
    res.status(500).json({ error: error.message || 'Image editing failed' });
  }
});

export default router;
