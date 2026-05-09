import { Router } from 'express';
import Groq from 'groq-sdk';
import { logUsage } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();
router.use(authMiddleware);

const useTogether = !process.env.GROQ_API_KEY || process.env.GROQ_API_KEY.includes('your_');
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

router.post('/', async (req, res) => {
  const startTime = Date.now();
  const { message, history = [], systemInstruction, model } = req.body;

  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }

  let chatModel = model || process.env.DEFAULT_CHAT_MODEL;
  
  // Handle model mapping between Groq and Together AI
  if (useTogether) {
    if (!chatModel || chatModel.includes('versatile') || chatModel.includes('gemini')) {
      chatModel = 'meta-llama/Llama-3.3-70B-Instruct-Turbo';
    }
  } else {
    if (!chatModel || chatModel.includes('meta-llama') || chatModel.includes('gemini')) {
      chatModel = 'llama-3.3-70b-versatile';
    }
  }

  // TEST MODEL FOR VERIFICATION (works even without credits)
  if (chatModel === 'test-model') {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    const mockText = "I am currently running in **Verification Mode**. Your backend is correctly configured and communicating with the frontend. \n\n### System Capabilities:\n- **Streaming**: Active\n- **Markdown**: Supported\n- **Database**: Connected\n\n```python\ndef test_backend():\n    return \"Chat24/7 is fully operational!\"\n```\n\nTo use live AI models, please ensure your API keys have sufficient credits.";
    const chunks = mockText.split(' ');
    for (const word of chunks) {
      res.write(`data: ${JSON.stringify({ text: word + ' ' })}\n\n`);
      await new Promise(r => setTimeout(r, 30));
    }
    res.write(`data: ${JSON.stringify({ done: true, fullText: mockText })}\n\n`);
    res.end();
    return;
  }

  const messages = [];
  if (systemInstruction) messages.push({ role: 'system', content: systemInstruction });
  for (const msg of history) {
    messages.push({ role: msg.role === 'user' ? 'user' : 'assistant', content: msg.content || msg.text || '' });
  }
  
  if (typeof message === 'string') messages.push({ role: 'user', content: message });
  else if (Array.isArray(message)) messages.push({ role: 'user', content: message });
  else messages.push({ role: 'user', content: String(message) });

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
          model: chatModel,
          messages,
          stream: true,
          max_tokens: 4096,
          temperature: 0.7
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
            } catch (e) {}
          }
        }
      }
    } else {
      const stream = await groq.chat.completions.create({
        model: chatModel,
        messages,
        stream: true,
        max_tokens: 4096,
        temperature: 0.7,
      });

      for await (const chunk of stream) {
        const content = chunk.choices?.[0]?.delta?.content;
        if (content) {
          fullResponse += content;
          res.write(`data: ${JSON.stringify({ text: content })}\n\n`);
        }
        if (chunk.x_groq?.usage) totalTokens = chunk.x_groq.usage.total_tokens || 0;
        if (chunk.usage) totalTokens = chunk.usage.total_tokens || 0;
      }
    }

    res.write(`data: ${JSON.stringify({ done: true, fullText: fullResponse })}\n\n`);
    res.end();
    logUsage(req.apiKeyData.key, '/api/chat', chatModel, 0, totalTokens, 'success', Date.now() - startTime);
  } catch (error) {
    console.error('Chat error:', error);
    res.write(`data: ${JSON.stringify({ error: error.message || 'Chat generation failed' })}\n\n`);
    res.end();
    logUsage(req.apiKeyData.key, '/api/chat', chatModel, 0, 0, 'error', Date.now() - startTime);
  }
});

router.post('/simple', async (req, res) => {
  const startTime = Date.now();
  const { message, history = [], systemInstruction, model } = req.body;

  if (!message) return res.status(400).json({ error: 'Message is required' });

  let chatModel = model || process.env.DEFAULT_CHAT_MODEL;
  if (useTogether) {
    if (!chatModel || chatModel.includes('versatile') || chatModel.includes('gemini')) chatModel = 'meta-llama/Llama-3.3-70B-Instruct-Turbo';
  } else {
    if (!chatModel || chatModel.includes('meta-llama') || chatModel.includes('gemini')) chatModel = 'llama-3.3-70b-versatile';
  }

  const messages = [];
  if (systemInstruction) messages.push({ role: 'system', content: systemInstruction });
  for (const msg of history) messages.push({ role: msg.role === 'user' ? 'user' : 'assistant', content: msg.content || msg.text || '' });
  messages.push({ role: 'user', content: typeof message === 'string' ? message : JSON.stringify(message) });

  try {
    let text = '';
    let totalTokens = 0;

    if (useTogether) {
      const response = await fetch('https://api.together.xyz/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.TOGETHER_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: chatModel,
          messages,
          max_tokens: 4096,
          temperature: 0.7
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || response.statusText);
      text = data.choices?.[0]?.message?.content || '';
      totalTokens = data.usage?.total_tokens || 0;
    } else {
      const completion = await groq.chat.completions.create({
        model: chatModel,
        messages,
        max_tokens: 4096,
        temperature: 0.7,
      });
      text = completion.choices?.[0]?.message?.content || '';
      totalTokens = completion.usage?.total_tokens || 0;
    }

    logUsage(req.apiKeyData.key, '/api/chat/simple', chatModel, 0, totalTokens, 'success', Date.now() - startTime);
    res.json({ success: true, text, model: chatModel });
  } catch (error) {
    console.error('Simple chat error:', error);
    logUsage(req.apiKeyData.key, '/api/chat/simple', chatModel, 0, 0, 'error', Date.now() - startTime);
    res.status(500).json({ error: error.message || 'Chat generation failed' });
  }
});

export default router;
