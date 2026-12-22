const axios = require('axios');
const { StringDecoder } = require('string_decoder');
const aiConfig = require('../config/ai');

function parseSSEStream(stream, onChunk, signal = null) {
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    let fullText = '';
    let malformedEvents = 0;
    let settled = false;

    const cleanup = () => {
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onError);
    };

    const finishResolve = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ content: fullText, malformedEvents });
    };

    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const processLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line || line.startsWith(':')) return; // Ignore empty lines & SSE comments
      if (!line.startsWith('data:')) return;

      const payload = line.slice(5).trim();
      if (!payload) return;
      if (payload === '[DONE]') {
        return;
      }

      try {
        const parsed = JSON.parse(payload);
        if (parsed.error) {
          throw new Error(parsed.error.message || 'Upstream streaming provider error');
        }
        const delta = parsed.choices?.[0]?.delta?.content || '';
        if (delta) {
          fullText += delta;
          if (onChunk) onChunk(delta);
        }
      } catch (err) {
        if (err.message === 'Upstream streaming provider error' || err.message?.includes('Upstream')) {
          finishReject(err);
          return;
        }
        malformedEvents += 1;
      }
    };

    const onData = (chunk) => {
      if (settled) return;
      buffer += decoder.write(chunk).replace(/\r\n/g, '\n');

      let newlineIndex;
      while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        processLine(line);
        if (settled) return;
      }
    };

    const onEnd = () => {
      if (settled) return;
      buffer += decoder.end();
      if (buffer.trim()) {
        for (const line of buffer.split('\n')) {
          processLine(line);
          if (settled) return;
        }
      }
      finishResolve();
    };

    const onError = (err) => {
      finishReject(err);
    };

    const onAbort = () => {
      if (typeof stream.destroy === 'function') {
        stream.destroy();
      }
      const abortErr = new Error('Client disconnected during stream');
      abortErr.name = 'AbortError';
      finishReject(abortErr);
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onError);
  });
}

class OpenRouterProvider {
  constructor() {
    this.apiKey = aiConfig.openRouter.apiKey;
    this.baseURL = aiConfig.openRouter.baseURL;
    this.defaultModel = aiConfig.openRouter.defaultModel;
  }

  isAvailable() {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async generateAnswer(systemPrompt, userPrompt, options = {}) {
    if (!this.isAvailable()) {
      throw new Error('OpenRouter API key is not configured');
    }

    const model = options.model || this.defaultModel;
    const response = await axios.post(
      `${this.baseURL}/chat/completions`,
      {
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens || 1000,
      },
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://campusiq.edu',
          'X-Title': 'CampusIQ College Chatbot',
        },
        timeout: options.timeoutMs || 15000,
        signal: options.signal,
      }
    );

    const content = response.data?.choices?.[0]?.message?.content || '';
    const tokensUsed = response.data?.usage?.total_tokens || 0;

    return {
      content,
      provider: 'openrouter',
      model,
      tokensUsed,
    };
  }

  async generateStream(systemPrompt, userPrompt, onChunk, options = {}) {
    if (!this.isAvailable()) {
      throw new Error('OpenRouter API key is not configured');
    }

    const model = options.model || this.defaultModel;
    const response = await axios.post(
      `${this.baseURL}/chat/completions`,
      {
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens || 1000,
        stream: true,
      },
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://campusiq.edu',
          'X-Title': 'CampusIQ College Chatbot',
        },
        responseType: 'stream',
        timeout: options.timeoutMs || 20000,
        signal: options.signal,
      }
    );

    const result = await parseSSEStream(response.data, onChunk, options.signal);

    return {
      content: result.content,
      malformedEvents: result.malformedEvents,
      provider: 'openrouter',
      model,
    };
  }
}

module.exports = new OpenRouterProvider();
module.exports.OpenRouterProvider = OpenRouterProvider;
module.exports.parseSSEStream = parseSSEStream;
