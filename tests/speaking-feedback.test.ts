import { describe, expect, it, vi } from 'vitest';
import {
  callGeminiAudioFeedback,
  computeWordCount,
  computeWpm,
  DEFAULT_GEMINI_MODEL,
  detectUsedCollocations,
  FALLBACK_GEMINI_MODELS,
  GeminiFeedbackError,
  getGeminiModel,
  isGeminiConfigured,
  MAX_AUDIO_BYTES,
  normalizeAudioMimeType,
  normalizeShadowingResponse,
  normalizeSpeakingResponse,
  roundToHalfBand,
  validateSpeakingFeedbackRequest,
  type ValidatedShadowingRequest,
  type ValidatedSpeakingRequest
} from '../server/speakingFeedback';

function makeBase64Audio(byteLen = 400): string {
  return Buffer.alloc(byteLen, 0x11).toString('base64');
}

describe('server/speakingFeedback validation & helpers', () => {
  it('uses gemini-flash-latest as default active model (never gemini-2.5-flash)', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-flash-latest');
    expect(DEFAULT_GEMINI_MODEL).not.toContain('2.5-flash');
    expect(FALLBACK_GEMINI_MODELS.join(',')).not.toContain('2.5-flash');
    expect(getGeminiModel({})).toBe('gemini-flash-latest');
    expect(getGeminiModel({ GEMINI_MODEL: 'gemini-3.8-flash' })).toBe('gemini-3.8-flash');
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

  it('sends inlineData + responseSchema to gemini-flash-latest and parses response', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toContain('/models/gemini-flash-latest:generateContent');
      const body = JSON.parse(String(init?.body ?? '{}'));
      expect(body.contents[0].parts[1].inlineData.mimeType).toBe('audio/webm');
      expect(body.generationConfig.responseMimeType).toBe('application/json');
      expect(body.generationConfig.responseSchema).toBeDefined();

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
    expect(out.modelUsed).toBe('gemini-flash-latest');
    if (out.mode === 'shadowing') {
      expect(out.overallScore).toBe(86);
    }
  });

  it('falls back to gemini-3.8-flash when primary model returns HTTP 404', async () => {
    const calledModels: string[] = [];
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('gemini-flash-latest')) {
        calledModels.push('gemini-flash-latest');
        return new Response('model not found', { status: 404 });
      }
      calledModels.push('gemini-3.8-flash');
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
    expect(calledModels).toEqual(['gemini-flash-latest', 'gemini-3.8-flash']);
    expect(out.modelUsed).toBe('gemini-3.8-flash');
  });

  it('redacts GEMINI_API_KEY on HTTP error responses', async () => {
    const secret = 'AIza_SUPER_SECRET_999';
    const fetchMock = vi.fn(
      async () => new Response(`bad key ${secret}`, { status: 403 })
    );

    await expect(
      callGeminiAudioFeedback({
        req: sampleReq,
        apiKey: secret,
        fetchFn: fetchMock as unknown as typeof fetch,
        allowFallbackModels: false
      })
    ).rejects.toThrow(GeminiFeedbackError);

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
});
