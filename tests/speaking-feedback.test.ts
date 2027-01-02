import { describe, expect, it, vi } from 'vitest';
import {
  buildShadowingPromptAndSchema,
  buildSpeakingPromptAndSchema,
  callGeminiAudioFeedback,
  computeWordCount,
  computeWpm,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  detectUsedCollocations,
  FALLBACK_GEMINI_MODELS,
  GeminiFeedbackError,
  getGeminiModel,
  getGeminiThinkingLevel,
  isGeminiConfigured,
  MAX_AUDIO_BYTES,
  normalizeAudioMimeType,
  normalizeShadowingResponse,
  normalizeSpeakingResponse,
  roundToHalfBand,
  SHADOWING_MAX_OUTPUT_TOKENS,
  SPEAKING_MAX_OUTPUT_TOKENS,
  validateSpeakingFeedbackRequest,
  type ValidatedShadowingRequest,
  type ValidatedSpeakingRequest
} from '../server/speakingFeedback';

function makeBase64Audio(byteLen = 400): string {
  return Buffer.alloc(byteLen, 0x11).toString('base64');
}

describe('server/speakingFeedback validation & helpers', () => {
  it('uses gemini-3.1-flash-lite with low thinking level as default (never gemini-2.5-flash)', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.1-flash-lite');
    expect(DEFAULT_GEMINI_MODEL).not.toContain('2.5-flash');
    expect(FALLBACK_GEMINI_MODELS).toEqual(['gemini-3.5-flash-lite', 'gemini-3-flash-preview']);
    expect(FALLBACK_GEMINI_MODELS.join(',')).not.toContain('2.5-flash');
    expect(getGeminiModel({}, 'speaking')).toBe('gemini-3.1-flash-lite');
    expect(getGeminiModel({ GEMINI_MODEL: 'gemini-3.8-flash' })).toBe('gemini-3.8-flash');
    expect(
      getGeminiModel(
        {
          GEMINI_SPEAKING_MODEL: 'gemini-3-flash-preview',
          GEMINI_MODEL: 'gemini-3.5-flash-lite'
        },
        'speaking'
      )
    ).toBe('gemini-3-flash-preview');
    expect(DEFAULT_GEMINI_THINKING_LEVEL).toBe('low');
    expect(getGeminiThinkingLevel({})).toBe('low');
    expect(getGeminiThinkingLevel({ GEMINI_THINKING_LEVEL: 'minimal' })).toBe('minimal');
    expect(getGeminiThinkingLevel({ GEMINI_THINKING_LEVEL: 'invalid' })).toBe('low');
    expect(isGeminiConfigured({})).toBe(false);
    expect(isGeminiConfigured({ GEMINI_API_KEY: 'abc' })).toBe(true);
  });

  it('normalizes audio MIME types and strips codec suffixes', () => {
    expect(normalizeAudioMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMimeType('audio/x-m4a')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('AUDIO/OGG; codecs=opus')).toBe('audio/ogg');
    expect(normalizeAudioMimeType('text/plain')).toBeNull();
    expect(normalizeAudioMimeType('')).toBeNull();
  });

  it('validates shadowing and speaking requests and rejects invalid payloads', () => {
    const validShadowing = validateSpeakingFeedbackRequest({
      mode: 'shadowing',
      audioBase64: makeBase64Audio(500),
      mimeType: 'audio/webm;codecs=opus',
      durationMs: 2500,
      accent: 'en-GB',
      targetText: 'mitigate climate change',
      targetType: 'sentence'
    });
    expect(validShadowing.ok).toBe(true);
    if (validShadowing.ok) {
      expect(validShadowing.data.mimeType).toBe('audio/webm');
    }

    const validSpeaking = validateSpeakingFeedbackRequest({
      mode: 'speaking',
      audioBase64: `data:audio/mp4;base64,${makeBase64Audio(600)}`,
      mimeType: 'audio/x-m4a',
      durationMs: 60_000,
      accent: 'en-US',
      part: 'part2',
      prompt: 'Describe a teacher who inspired you.',
      bullets: ['who this teacher is'],
      targetCollocations: ['build my confidence']
    });
    expect(validSpeaking.ok).toBe(true);
    if (validSpeaking.ok) {
      expect(validSpeaking.data.mimeType).toBe('audio/mp4');
    }

    // Too small
    expect(
      validateSpeakingFeedbackRequest({
        mode: 'shadowing',
        audioBase64: makeBase64Audio(50),
        mimeType: 'audio/webm',
        durationMs: 2000,
        targetText: 'test'
      }).ok
    ).toBe(false);

    // Oversized > 3 MB -> 413
    const oversized = validateSpeakingFeedbackRequest({
      mode: 'speaking',
      audioBase64: makeBase64Audio(MAX_AUDIO_BYTES + 1024),
      mimeType: 'audio/webm',
      durationMs: 60_000,
      prompt: 'Describe a place.'
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.status).toBe(413);
    }

    // Too short duration -> 400
    expect(
      validateSpeakingFeedbackRequest({
        mode: 'shadowing',
        audioBase64: makeBase64Audio(400),
        mimeType: 'audio/webm',
        durationMs: 100,
        targetText: 'hello'
      }).ok
    ).toBe(false);

    // Missing targetText -> 400
    expect(
      validateSpeakingFeedbackRequest({
        mode: 'shadowing',
        audioBase64: makeBase64Audio(400),
        mimeType: 'audio/webm',
        durationMs: 2000,
        targetText: '   '
      }).ok
    ).toBe(false);
  });

  it('computes word count, WPM, half-band rounding, and collocation detection accurately', () => {
    expect(computeWordCount('I want to build my confidence, every day!')).toBe(8);
    expect(computeWpm(120, 60_000)).toBe(120);
    expect(computeWpm(0, 60_000)).toBe(0);

    expect(roundToHalfBand(6.2)).toBe(6.0);
    expect(roundToHalfBand(6.3)).toBe(6.5);
    expect(roundToHalfBand(2.0)).toBe(4.0);
    expect(roundToHalfBand(9.5)).toBe(8.5);

    const detected = detectUsedCollocations(
      'My teacher helped me build my confidence and speak clearly.',
      ['build my confidence', 'give constructive feedback', 'motivate students'],
      ['motivate students', 'invented phrase']
    );
    expect(detected).toEqual(['build my confidence', 'motivate students']);
  });

  it('normalizes shadowing and speaking responses deterministically', () => {
    const sReq: ValidatedShadowingRequest = {
      mode: 'shadowing',
      audioBase64: makeBase64Audio(400),
      mimeType: 'audio/webm',
      durationMs: 3000,
      accent: 'en-GB',
      targetText: 'Trees mitigate heat.',
      targetType: 'sentence'
    };
    const sNorm = normalizeShadowingResponse(
      {
        overallScore: 120,
        verdictLabel: 'Rất tốt',
        transcript: 'Trees mitigate heat.',
        words: [
          { word: 'Trees', status: 'correct', noteVi: 'should be stripped' },
          { word: 'mitigate', status: 'warning', noteVi: 'Nhấn âm đầu' }
        ],
        pronunciationTipsVi: ['Giữ âm /s/ cuối từ Trees'],
        encouragementVi: 'Làm tốt lắm!'
      },
      sReq,
      'gemini-flash-latest'
    );
    expect(sNorm.overallScore).toBe(100);
    expect(sNorm.words[0].noteVi).toBeUndefined();
    expect(sNorm.words[1].noteVi).toBe('Nhấn âm đầu');
    expect(sNorm.wpm).toBe(60);

    const spReq: ValidatedSpeakingRequest = {
      mode: 'speaking',
      audioBase64: makeBase64Audio(400),
      mimeType: 'audio/webm',
      durationMs: 60_000,
      accent: 'en-GB',
      part: 'part2',
      prompt: 'Describe a teacher.',
      bullets: [],
      targetCollocations: ['build my confidence']
    };
    const spNorm = normalizeSpeakingResponse(
      {
        transcript: 'She really helped build my confidence in class.',
        scores: { fluency: 6.0, lexical: 6.5, grammar: 5.5, pronunciation: 6.0 },
        detectedCollocations: [],
        strengthsVi: ['Nói tự nhiên'],
        improvementsVi: ['Thêm ví dụ cụ thể'],
        upgradedSentences: [
          {
            original: 'She helped me a lot.',
            upgraded: 'She had a profound impact on my confidence.',
            reasonVi: 'Dùng collocation học thuật hơn'
          }
        ]
      },
      spReq,
      'gemini-flash-latest'
    );
    expect(spNorm.estimatedBand).toBe(6.0);
    expect(spNorm.wordCount).toBe(8);
    expect(spNorm.wpm).toBe(8);
    expect(spNorm.detectedCollocations).toEqual(['build my confidence']);
  });
});

describe('server/speakingFeedback callGeminiAudioFeedback', () => {
  const sampleReq: ValidatedShadowingRequest = {
    mode: 'shadowing',
    audioBase64: makeBase64Audio(400),
    mimeType: 'audio/webm',
    durationMs: 2500,
    accent: 'en-GB',
    targetText: 'sustainable energy',
    targetType: 'sentence'
  };

  it('sends inlineData + responseSchema + thinkingConfig to gemini-3.1-flash-lite and parses response', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toContain('/models/gemini-3.1-flash-lite:generateContent');
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.contents[0].parts[1].inlineData.mimeType).toBe('audio/webm');
      expect(body.generationConfig.responseMimeType).toBe('application/json');
      expect(body.generationConfig.responseSchema).toBeDefined();
      expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
      expect(body.generationConfig.maxOutputTokens).toBe(SHADOWING_MAX_OUTPUT_TOKENS);

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      overallScore: 86,
                      verdictLabel: 'Rất rõ ràng',
                      transcript: 'sustainable energy',
                      words: [
                        { word: 'sustainable', status: 'correct' },
                        { word: 'energy', status: 'correct' }
                      ],
                      pronunciationTipsVi: ['Giữ trọng âm rõ hơn ở âm tiết thứ hai.'],
                      encouragementVi: 'Phát âm rất tự nhiên!'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const out = await callGeminiAudioFeedback({
      req: sampleReq,
      apiKey: 'AIza_TEST_KEY',
      fetchFn: fetchMock as unknown as typeof fetch,
      allowFallbackModels: true
    });
    expect(out.mode).toBe('shadowing');
    expect(out.modelUsed).toBe('gemini-3.1-flash-lite');
    if (out.mode === 'shadowing') {
      expect(out.overallScore).toBe(86);
    }
  });

  it('omits noteVi for correct words in shadowing prompt and sets speaking maxOutputTokens', async () => {
    const { prompt } = buildShadowingPromptAndSchema(sampleReq);
    expect(prompt).toContain('Omit noteVi for "correct" words');
    expect(prompt).not.toContain('empty string for "correct"');

    const speakingReq: ValidatedSpeakingRequest = {
      mode: 'speaking',
      audioBase64: makeBase64Audio(400),
      mimeType: 'audio/webm',
      durationMs: 45_000,
      accent: 'en-GB',
      part: 'part2',
      prompt: 'Describe a useful skill you learned.',
      bullets: ['what it is'],
      targetCollocations: ['practical skills']
    };

    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.generationConfig.maxOutputTokens).toBe(SPEAKING_MAX_OUTPUT_TOKENS);
      expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      transcript: 'I learned practical skills at school.',
                      scores: { fluency: 6, lexical: 6, grammar: 6, pronunciation: 6 },
                      detectedCollocations: ['practical skills'],
                      strengthsVi: ['Phát âm rõ ràng'],
                      improvementsVi: ['Kéo dài câu trả lời hơn'],
                      upgradedSentences: []
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const out = await callGeminiAudioFeedback({
      req: speakingReq,
      apiKey: 'AIza_TEST_KEY',
      fetchFn: fetchMock as unknown as typeof fetch,
      allowFallbackModels: true
    });
    expect(out.mode).toBe('speaking');
    expect(out.modelUsed).toBe('gemini-3.1-flash-lite');
  });

  it('falls back to gemini-3.5-flash-lite when primary model returns HTTP 404', async () => {
    const calledModels: string[] = [];
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('gemini-3.1-flash-lite')) {
        calledModels.push('gemini-3.1-flash-lite');
        return new Response('model not found', { status: 404 });
      }
      calledModels.push('gemini-3.5-flash-lite');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      overallScore: 78,
                      verdictLabel: 'Khá tốt',
                      transcript: 'sustainable energy',
                      words: [{ word: 'sustainable', status: 'correct' }],
                      pronunciationTipsVi: [],
                      encouragementVi: 'Tiếp tục phát huy!'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const out = await callGeminiAudioFeedback({
      req: sampleReq,
      apiKey: 'AIza_TEST_KEY',
      fetchFn: fetchMock as unknown as typeof fetch,
      allowFallbackModels: true
    });
    expect(calledModels).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']);
    expect(out.modelUsed).toBe('gemini-3.5-flash-lite');
  });

  it('falls back to gemini-3.5-flash-lite on HTTP 503 and skips thought parts', async () => {
    const calledModels: string[] = [];
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('gemini-3.1-flash-lite')) {
        calledModels.push('gemini-3.1-flash-lite');
        return new Response('high demand', { status: 503 });
      }
      calledModels.push('gemini-3.5-flash-lite');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'internal reasoning not json' },
                  {
                    text: JSON.stringify({
                      overallScore: 81,
                      verdictLabel: 'Khá tốt',
                      transcript: 'sustainable energy',
                      words: [{ word: 'sustainable', status: 'correct' }],
                      pronunciationTipsVi: [],
                      encouragementVi: 'Làm tốt lắm!'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const out = await callGeminiAudioFeedback({
      req: sampleReq,
      apiKey: 'AIza_TEST_KEY',
      fetchFn: fetchMock as unknown as typeof fetch,
      allowFallbackModels: true
    });
    expect(calledModels).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']);
    expect(out.modelUsed).toBe('gemini-3.5-flash-lite');
    if (out.mode === 'shadowing') {
      expect(out.overallScore).toBe(81);
    }
  });

  it('falls back to gemini-3.5-flash-lite when primary attempt times out', async () => {
    const calledModels: string[] = [];
    const fetchMock = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
      const s = String(url);
      if (s.includes('gemini-3.1-flash-lite')) {
        calledModels.push('gemini-3.1-flash-lite');
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }
      calledModels.push('gemini-3.5-flash-lite');
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        overallScore: 84,
                        verdictLabel: 'Rất rõ ràng',
                        transcript: 'sustainable energy',
                        words: [{ word: 'sustainable', status: 'correct' }],
                        pronunciationTipsVi: [],
                        encouragementVi: 'Rất tốt!'
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    const out = await callGeminiAudioFeedback({
      req: sampleReq,
      apiKey: 'AIza_TEST_KEY',
      fetchFn: fetchMock as unknown as typeof fetch,
      allowFallbackModels: true,
      attemptTimeoutMs: 30,
      timeoutMs: 5_000
    });
    expect(calledModels).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']);
    expect(out.modelUsed).toBe('gemini-3.5-flash-lite');
  });

  it('does not fallback on HTTP 429 or 403 and redacts GEMINI_API_KEY', async () => {
    const rateLimitMock = vi.fn(
      async () => new Response('quota exceeded', { status: 429 })
    );

    await expect(
      callGeminiAudioFeedback({
        req: sampleReq,
        apiKey: 'AIza_TEST_KEY',
        fetchFn: rateLimitMock as unknown as typeof fetch,
        allowFallbackModels: true
      })
    ).rejects.toMatchObject({ name: 'GeminiFeedbackError', status: 429 });
    expect(rateLimitMock).toHaveBeenCalledTimes(1);

    const secret = 'AIza_SUPER_SECRET_999';
    const fetchMock = vi.fn(
      async () => new Response(`bad key ${secret}`, { status: 403 })
    );

    await expect(
      callGeminiAudioFeedback({
        req: sampleReq,
        apiKey: secret,
        fetchFn: fetchMock as unknown as typeof fetch,
        allowFallbackModels: true
      })
    ).rejects.toThrow(GeminiFeedbackError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    try {
      await callGeminiAudioFeedback({
        req: sampleReq,
        apiKey: secret,
        fetchFn: fetchMock as unknown as typeof fetch,
        allowFallbackModels: false
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      expect(msg).not.toContain(secret);
      expect(msg).toContain('[REDACTED]');
    }
  });

  it('calibrates speaking prompt dynamically by targetBand and prioritizes fluency over essay prose', () => {
    const validatedDefault = validateSpeakingFeedbackRequest({
      mode: 'speaking',
      audioBase64: makeBase64Audio(600),
      mimeType: 'audio/mp4',
      durationMs: 60_000,
      accent: 'en-GB',
      part: 'part2',
      prompt: 'Describe a teacher who inspired you.'
    });
    expect(validatedDefault.ok).toBe(true);
    if (validatedDefault.ok && validatedDefault.data.mode === 'speaking') {
      expect(validatedDefault.data.targetBand).toBe('5.5');
    }

    const validated50 = validateSpeakingFeedbackRequest({
      mode: 'speaking',
      audioBase64: makeBase64Audio(600),
      mimeType: 'audio/mp4',
      durationMs: 60_000,
      accent: 'en-GB',
      part: 'part2',
      prompt: 'Describe a teacher who inspired you.',
      targetBand: '5.0'
    });
    expect(validated50.ok).toBe(true);
    if (validated50.ok && validated50.data.mode === 'speaking') {
      expect(validated50.data.targetBand).toBe('5.0');
      const { prompt } = buildSpeakingPromptAndSchema(validated50.data);
      expect(prompt).toContain('aiming for Band 5.0');
      expect(prompt).toContain('natural Band 5.5');
      expect(prompt).not.toContain('Band 6.5+');
      expect(prompt).toContain('1-minute outline');
      expect(prompt).toContain('first of all');
    }
  });
});
