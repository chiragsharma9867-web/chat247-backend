import { Router } from 'express';
import Groq from 'groq-sdk';
import { logUsage } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();
router.use(authMiddleware);

// Use Together AI as fallback if Groq API key is missing or default
const useTogether = !process.env.GROQ_API_KEY || process.env.GROQ_API_KEY.includes('your_');
const groq = new Groq({ 
  apiKey: useTogether ? process.env.TOGETHER_API_KEY : process.env.GROQ_API_KEY,
  baseURL: useTogether ? 'https://api.together.xyz/v1' : undefined
});

/**
 * POST /api/generate/text
 * Non-streaming text generation (for JSON responses, structured output, etc.)
 */
router.post('/text', async (req, res) => {
  const startTime = Date.now();
  const {
    prompt,
    model,
    systemInstruction,
    temperature = 0.7,
    maxTokens = 4096,
    jsonMode = false,
  } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  let genModel = model || process.env.DEFAULT_CHAT_MODEL;
  if (useTogether) {
    if (!genModel || genModel.includes('versatile') || genModel.includes('gemini')) genModel = 'meta-llama/Llama-3.3-70B-Instruct-Turbo';
  } else {
    if (!genModel || genModel.includes('meta-llama') || genModel.includes('gemini')) genModel = 'llama-3.3-70b-versatile';
  }

  const messages = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }

  // If JSON mode, add instruction to system prompt
  if (jsonMode) {
    const jsonInstruction = 'You must respond with valid JSON only. No markdown, no extra text, just pure JSON.';
    if (messages.length > 0 && messages[0].role === 'system') {
      messages[0].content += '\n\n' + jsonInstruction;
    } else {
      messages.unshift({ role: 'system', content: jsonInstruction });
    }
  }

  messages.push({ role: 'user', content: prompt });

  try {
    const completion = await groq.chat.completions.create({
      model: genModel,
      messages,
      max_tokens: maxTokens,
      temperature,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
    });

    const text = completion.choices?.[0]?.message?.content || '';
    const totalTokens = completion.usage?.total_tokens || 0;

    logUsage(req.apiKeyData.key, '/api/generate/text', genModel, 0, totalTokens, 'success', Date.now() - startTime);

    res.json({ success: true, text, model: genModel });
  } catch (error) {
    console.error('Text generation error:', error);
    logUsage(req.apiKeyData.key, '/api/generate/text', genModel, 0, 0, 'error', Date.now() - startTime);
    res.status(500).json({ error: error.message || 'Text generation failed' });
  }
});

/**
 * POST /api/generate/text-stream
 * Streaming text generation via SSE (for code assistant, etc.)
 */
router.post('/text-stream', async (req, res) => {
  const startTime = Date.now();
  const {
    prompt,
    model,
    systemInstruction,
    temperature = 0.7,
    maxTokens = 4096,
  } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  let genModel = model || process.env.DEFAULT_CHAT_MODEL;
  if (useTogether) {
    if (!genModel || genModel.includes('versatile') || genModel.includes('gemini')) genModel = 'meta-llama/Llama-3.3-70B-Instruct-Turbo';
  } else {
    if (!genModel || genModel.includes('meta-llama') || genModel.includes('gemini')) genModel = 'llama-3.3-70b-versatile';
  }

  const messages = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }
  messages.push({ role: 'user', content: prompt });

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  try {
    let fullResponse = '';
    let totalTokens = 0;

    if (useTogether) {
      const response = await fetch('https://api.together.xyz/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.TOGETHER_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: genModel,
          messages,
          stream: true,
          max_tokens: maxTokens,
          temperature
        })
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error?.message || response.statusText);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n');
        for (const line of lines) {
          if (line.startsWith('data: ') && line !== 'data: [DONE]') {
            try {
              const data = JSON.parse(line.slice(6));
              const content = data.choices?.[0]?.delta?.content;
              if (content) {
                fullResponse += content;
                res.write(`data: ${JSON.stringify({ text: content })}\n\n`);
              }
            } catch (e) {
              // ignore parse errors for partial chunks
            }
          }
        }
      }
    } else {
      const stream = await groq.chat.completions.create({
        model: genModel,
        messages,
        stream: true,
        max_tokens: maxTokens,
        temperature,
      });

      for await (const chunk of stream) {
        const content = chunk.choices?.[0]?.delta?.content;
        if (content) {
          fullResponse += content;
          res.write(`data: ${JSON.stringify({ text: content })}\n\n`);
        }
        if (chunk.usage) {
          totalTokens = chunk.usage.total_tokens || 0;
        }
      }
    }

    res.write(`data: ${JSON.stringify({ done: true, fullText: fullResponse })}\n\n`);
    res.end();

    logUsage(req.apiKeyData.key, '/api/generate/text-stream', genModel, 0, totalTokens, 'success', Date.now() - startTime);
  } catch (error) {
    console.error('Text stream error:', error);
    res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
    res.end();
    logUsage(req.apiKeyData.key, '/api/generate/text-stream', genModel, 0, 0, 'error', Date.now() - startTime);
  }
});

export default router;
