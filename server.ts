import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import net from 'net';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '35mb' }));

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 0) return true;
  }
  if (net.isIPv6(lower)) {
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
  }
  return false;
}

function validateSafeExternalUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isPrivateOrBlockedHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function cleanErrorText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Upstream service error.';
  if (trimmed.startsWith('<') || /<html[\s>]/i.test(trimmed)) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    return titleMatch ? `Upstream HTML error: ${titleMatch[1].trim()}` : 'Upstream returned an HTML error page instead of JSON.';
  }
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: string; status?: string; code?: number }; message?: string };
    if (parsed?.error?.message) return parsed.error.message;
    if (parsed?.message) return parsed.message;
  } catch {
    // not JSON, return raw trimmed snippet
  }
  return trimmed.slice(0, 400);
}

function extractGeminiError(err: unknown): { errorType: 'quota_exhausted' | 'auth_error' | 'rate_limited' | 'connection_error' | 'server_error'; status: number; message: string; retryable: boolean } {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini API call failed');
  const message = cleanErrorText(raw);
  const lower = (raw + ' ' + message).toLowerCase();

  if (lower.includes('401') || lower.includes('403') || lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('api key')) {
    return { errorType: 'auth_error', status: 401, message, retryable: false };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return { errorType: 'quota_exhausted', status: 429, message, retryable: false };
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('500') || lower.includes('internal')) {
    return { errorType: 'connection_error', status: 503, message, retryable: true };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return { errorType: 'server_error', status: 404, message, retryable: false };
  }
  return { errorType: 'server_error', status: 502, message, retryable: false };
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const info = extractGeminiError(err);
      if (!info.retryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, attempt * 600));
    }
  }
  throw lastErr;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
  });
});

app.post('/api/bg-remove/test', async (req, res) => {
  const { provider, apiKey, apiEndpoint } = req.body ?? {};
  try {
    if (provider === 'removebg') {
      if (!apiKey) {
        res.status(400).json({ ok: false, errorType: 'auth_error', message: 'API key is required.' });
        return;
      }
      const response = await fetch('https://api.remove.bg/v1.0/account', {
        method: 'GET',
        headers: { 'X-Api-Key': String(apiKey) },
      });
      if (response.status === 401 || response.status === 403) {
        res.status(response.status).json({ ok: false, errorType: 'auth_error', message: 'Invalid remove.bg API key.' });
        return;
      }
      if (!response.ok) {
        const errTxt = cleanErrorText(await response.text());
        res.status(response.status).json({ ok: false, errorType: 'connection_error', message: `HTTP ${response.status}: ${errTxt}` });
        return;
      }
      const json = (await response.json()) as {
        data?: { attributes?: { credits?: { total?: number } } };
      };
      const totalCredits = json?.data?.attributes?.credits?.total ?? null;
      res.json({
        ok: true,
        reportedRemainingCredits: typeof totalCredits === 'number' ? totalCredits : null,
        message: 'Connected to remove.bg account endpoint.',
      });
      return;
    }

    if (provider === 'gemini') {
      const key = typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : process.env.GEMINI_API_KEY;
      if (!key) {
        res.status(400).json({ ok: false, errorType: 'auth_error', message: 'No Gemini API key configured. Set GEMINI_API_KEY in Secrets or enter a key here.' });
        return;
      }
      const ai = new GoogleGenAI({
        apiKey: key,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const pingModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      let lastErr: unknown;
      let verifiedModel: string | null = null;
      for (const m of pingModels) {
        try {
          await withTransientRetry(
            () =>
              ai.models.generateContent({
                model: m,
                contents: 'Respond with OK.',
              }),
            2
          );
          verifiedModel = m;
          break;
        } catch (err) {
          lastErr = err;
          const info = extractGeminiError(err);
          if (!info.retryable) throw err;
        }
      }
      if (!verifiedModel) throw lastErr;
      res.json({
        ok: true,
        reportedRemainingCredits: null,
        message: `Gemini API connection verified (${verifiedModel}).`,
      });
      return;
    }

    if (provider === 'custom') {
      const parsed = validateSafeExternalUrl(String(apiEndpoint || ''));
      if (!parsed) {
        res.status(400).json({ ok: false, errorType: 'connection_error', message: 'Valid public HTTP/HTTPS endpoint required.' });
        return;
      }
      if (!apiKey || String(apiKey).trim().length < 6) {
        res.status(400).json({ ok: false, errorType: 'auth_error', message: 'API key is required.' });
        return;
      }
      res.json({
        ok: true,
        reportedRemainingCredits: null,
        message: 'Custom endpoint URL validated and credentials formatted.',
      });
      return;
    }

    if (!apiKey || String(apiKey).trim().length < 8) {
      res.status(400).json({ ok: false, errorType: 'auth_error', message: 'Valid API key is required.' });
      return;
    }
    res.json({
      ok: true,
      reportedRemainingCredits: null,
      message: 'API key format validated. Usage credits will update from provider responses during processing.',
    });
  } catch (err: unknown) {
    const info = extractGeminiError(err);
    res.status(info.status).json({ ok: false, errorType: info.errorType, message: info.message });
  }
});

app.post('/api/bg-remove/proxy', async (req, res) => {
  const { provider, apiKey, apiEndpoint, imageDataUrl, simulateQuotaError } = req.body ?? {};

  if (simulateQuotaError) {
    res.status(429).json({
      ok: false,
      errorType: 'quota_exhausted',
      message: 'Simulated 429 Quota Exhausted response for failover verification.',
    });
    return;
  }

  const parsedImg = parseDataUrl(String(imageDataUrl || ''));
  if (!parsedImg) {
    res.status(400).json({ ok: false, errorType: 'server_error', message: 'Invalid image payload.' });
    return;
  }

  const key = String(apiKey || '').trim();
  if (!key && provider !== 'gemini') {
    res.status(400).json({ ok: false, errorType: 'auth_error', message: 'Missing API key for provider.' });
    return;
  }

  try {
    const buffer = Buffer.from(parsedImg.base64, 'base64');
    const blob = new Blob([buffer], { type: parsedImg.mimeType });

    if (provider === 'photoroom') {
      const form = new FormData();
      form.append('image_file', blob, 'photo.png');
      const upstream = await fetch('https://sdk.photoroom.com/v1/segment', {
        method: 'POST',
        headers: { 'x-api-key': key },
        body: form,
      });
      if (!upstream.ok) {
        const txt = cleanErrorText(await upstream.text());
        const errorType =
          upstream.status === 401 || upstream.status === 403
            ? 'auth_error'
            : upstream.status === 402 || upstream.status === 429
            ? 'quota_exhausted'
            : 'server_error';
        res.status(upstream.status).json({ ok: false, errorType, message: txt || `Photoroom HTTP ${upstream.status}` });
        return;
      }
      const arrBuf = await upstream.arrayBuffer();
      const b64 = Buffer.from(arrBuf).toString('base64');
      res.json({ ok: true, imageDataUrl: `data:image/png;base64,${b64}` });
      return;
    }

    if (provider === 'removebg') {
      const form = new FormData();
      form.append('image_file', blob, 'photo.png');
      form.append('size', 'auto');
      form.append('format', 'png');
      const upstream = await fetch('https://api.remove.bg/v1.0/removebg', {
        method: 'POST',
        headers: { 'X-Api-Key': key },
        body: form,
      });
      if (!upstream.ok) {
        const txt = cleanErrorText(await upstream.text());
        const errorType =
          upstream.status === 401 || upstream.status === 403
            ? 'auth_error'
            : upstream.status === 402 || upstream.status === 429
            ? 'quota_exhausted'
            : 'server_error';
        res.status(upstream.status).json({ ok: false, errorType, message: txt || `remove.bg HTTP ${upstream.status}` });
        return;
      }
      const arrBuf = await upstream.arrayBuffer();
      const b64 = Buffer.from(arrBuf).toString('base64');
      res.json({ ok: true, imageDataUrl: `data:image/png;base64,${b64}` });
      return;
    }

    if (provider === 'clipdrop') {
      const form = new FormData();
      form.append('image_file', blob, 'photo.png');
      const upstream = await fetch('https://clipdrop-api.co/remove-background/v1', {
        method: 'POST',
        headers: { 'x-api-key': key },
        body: form,
      });
      if (!upstream.ok) {
        const txt = cleanErrorText(await upstream.text());
        const errorType =
          upstream.status === 401 || upstream.status === 403
            ? 'auth_error'
            : upstream.status === 402 || upstream.status === 429
            ? 'quota_exhausted'
            : 'server_error';
        res.status(upstream.status).json({ ok: false, errorType, message: txt || `Clipdrop HTTP ${upstream.status}` });
        return;
      }
      const remainingStr = upstream.headers.get('x-remaining-credits');
      const reportedRemainingCredits = remainingStr ? Number(remainingStr) : null;
      const arrBuf = await upstream.arrayBuffer();
      const b64 = Buffer.from(arrBuf).toString('base64');
      res.json({
        ok: true,
        imageDataUrl: `data:image/png;base64,${b64}`,
        reportedRemainingCredits: Number.isFinite(reportedRemainingCredits) ? reportedRemainingCredits : null,
      });
      return;
    }

    if (provider === 'custom') {
      const parsed = validateSafeExternalUrl(String(apiEndpoint || ''));
      if (!parsed) {
        res.status(400).json({ ok: false, errorType: 'connection_error', message: 'Invalid or restricted custom API endpoint.' });
        return;
      }
      const form = new FormData();
      form.append('image_file', blob, 'photo.png');
      const upstream = await fetch(parsed.toString(), {
        method: 'POST',
        headers: { 'x-api-key': key, Authorization: `Bearer ${key}` },
        body: form,
      });
      if (!upstream.ok) {
        const txt = cleanErrorText(await upstream.text());
        const errorType =
          upstream.status === 401 || upstream.status === 403
            ? 'auth_error'
            : upstream.status === 402 || upstream.status === 429
            ? 'quota_exhausted'
            : 'server_error';
        res.status(upstream.status).json({ ok: false, errorType, message: txt || `Custom API HTTP ${upstream.status}` });
        return;
      }
      const contentType = upstream.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const j = (await upstream.json()) as { imageDataUrl?: string; image?: string };
        const out = j.imageDataUrl || j.image;
        if (!out) {
          res.status(502).json({ ok: false, errorType: 'server_error', message: 'Custom API JSON missing image field.' });
          return;
        }
        res.json({ ok: true, imageDataUrl: out.startsWith('data:') ? out : `data:image/png;base64,${out}` });
        return;
      }
      const arrBuf = await upstream.arrayBuffer();
      const b64 = Buffer.from(arrBuf).toString('base64');
      res.json({ ok: true, imageDataUrl: `data:image/png;base64,${b64}` });
      return;
    }

    res.status(400).json({
      ok: false,
      errorType: 'server_error',
      message: 'Selected provider does not support alpha PNG cutout removal directly. Use Photoroom, remove.bg, or Clipdrop.',
    });
  } catch (err: unknown) {
    const msg = cleanErrorText(err instanceof Error ? err.message : 'Upstream network error');
    res.status(502).json({ ok: false, errorType: 'connection_error', message: msg });
  }
});

app.post('/api/ai/clothing-replace', async (req, res) => {
  const { imageDataUrl, clothingCategory, customInstructions, model, apiKey } = req.body ?? {};

  const parsedImg = parseDataUrl(String(imageDataUrl || ''));
  if (!parsedImg) {
    res.status(400).json({ ok: false, errorType: 'server_error', message: 'Valid image data URL is required.' });
    return;
  }

  const resolvedKey =
    typeof apiKey === 'string' && apiKey.trim().length > 0 ? apiKey.trim() : process.env.GEMINI_API_KEY;
  if (!resolvedKey) {
    res.status(401).json({
      ok: false,
      errorType: 'auth_error',
      message:
        'Gemini API key is not configured. Configure GEMINI_API_KEY in AI Studio Settings > Secrets or add an authorized AI Image Editing account in Studio Settings.',
    });
    return;
  }

  const allowedModels = ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-2.1', 'gemini-3-pro-image'];
  const requestedModel = allowedModels.includes(String(model)) ? String(model) : 'gemini-3.1-flash-lite-image';
  const fallbackChain = Array.from(new Set([requestedModel, 'gemini-3.1-flash-lite-image', 'gemini-nano-banana-2.1']));

  const clothingPrompt =
    clothingCategory === 'custom' && customInstructions
      ? String(customInstructions).slice(0, 400)
      : `Replace ONLY the person's clothing with neat, realistic studio ${String(clothingCategory || 'Formal Shirt')}.`;

  const strictPrompt = [
    clothingPrompt,
    'CRITICAL STUDIO REQUIREMENTS:',
    '- Preserve the exact facial identity, facial features, eyes, nose, mouth, ears, hairstyle, skin tone, head pose, and body proportions of the person.',
    '- Do NOT alter the face or background.',
    '- Keep natural collar alignment around the neck and shoulders with realistic fabric lighting.',
  ].join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey: resolvedKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let modelUsed = requestedModel;
    let lastErr: unknown;

    for (const candidateModel of fallbackChain) {
      try {
        response = await withTransientRetry(
          () =>
            ai.models.generateContent({
              model: candidateModel,
              contents: {
                parts: [
                  {
                    inlineData: {
                      data: parsedImg.base64,
                      mimeType: parsedImg.mimeType,
                    },
                  },
                  {
                    text: strictPrompt,
                  },
                ],
              },
            }),
          2
        );
        modelUsed = candidateModel;
        break;
      } catch (err) {
        lastErr = err;
        const info = extractGeminiError(err);
        if (!info.retryable && info.status !== 404) {
          throw err;
        }
      }
    }

    if (!response) {
      throw lastErr;
    }

    let outputDataUrl: string | null = null;
    let outputText = '';
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType ?? 'image/png';
        outputDataUrl = `data:${mime};base64,${part.inlineData.data}`;
        break;
      } else if (part.text) {
        outputText += part.text;
      }
    }

    if (!outputDataUrl) {
      res.status(502).json({
        ok: false,
        errorType: 'server_error',
        message: outputText || 'Gemini did not return an edited image part.',
      });
      return;
    }

    res.json({
      ok: true,
      imageDataUrl: outputDataUrl,
      modelUsed,
    });
  } catch (err: unknown) {
    const info = extractGeminiError(err);
    res.status(info.status).json({ ok: false, errorType: info.errorType, message: info.message });
  }
});

// Ensure /api/* errors NEVER emit HTML error pages
app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const anyErr = err as { status?: number; type?: string; message?: string };
  const status = anyErr?.status || (anyErr?.type === 'entity.too.large' ? 413 : 500);
  const message =
    anyErr?.type === 'entity.too.large'
      ? 'Uploaded image exceeds server payload limit. Try a smaller photo.'
      : cleanErrorText(anyErr?.message || 'API server error');
  res.status(status).json({ ok: false, errorType: 'server_error', message });
});

app.use('/api/*', (_req, res) => {
  res.status(404).json({ ok: false, errorType: 'server_error', message: 'API endpoint not found.' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Photo Studio server listening on http://localhost:${PORT}`);
  });
}

startServer();
