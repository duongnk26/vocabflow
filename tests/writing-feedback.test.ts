import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildWritingPromptAndSchema,
  callGeminiWritingFeedback,
  MAX_WRITING_CHARS,
  normalizeWritingFeedbackResponse,
  validateWritingFeedbackRequest,
  WRITING_MAX_OUTPUT_TOKENS
} from '../server/writingFeedback';
import { GeminiFeedbackError } from '../server/speakingFeedback';
import {
  clearWritingFeedbackCache,
  formatTask1VisualSummary,
  requestWritingFeedback,
  WritingFeedbackError
} from '../src/domain/writingFeedback';

const SAMPLE_PARAGRAPH =
  'First, high schools should teach practical skills because academic theory alone does not prepare teenagers for daily life. For example, learning basic budgeting helps graduates avoid unnecessary debt after finishing school.';

describe('server/writingFeedback', () => {
  it('validates valid Task 2 and Task 1 requests', () => {
    const t2 = validateWritingFeedbackRequest({
      taskType: 'task2_peel',
      promptEn: 'Explain why practical skills should be taught in high schools.',
      text: SAMPLE_PARAGRAPH,
      targetBand: '5.5',
      targetWords: ['practical skills', 'daily life']
    });
    expect(t2.ok).toBe(true);
    if (t2.ok) {
      expect(t2.data.taskType).toBe('task2_peel');
      expect(t2.data.targetBand).toBe('5.5');
      expect(t2.data.targetWords).toEqual(['practical skills', 'daily life']);
    }

    const t1 = validateWritingFeedbackRequest({
      taskType: 'task1_overview',
      promptEn: 'Summarize the solar power line chart.',
      text: SAMPLE_PARAGRAPH,
      visualSummary: 'Solar Share: 2010=8%, 2025=48%'
    });
    expect(t1.ok).toBe(true);
    if (t1.ok) {
      expect(t1.data.targetBand).toBe('6.0');
      expect(t1.data.visualSummary).toBe('Solar Share: 2010=8%, 2025=48%');
    }
  });

  it('rejects invalid taskType, empty prompt, too few words, and oversized text', () => {
    expect(
      validateWritingFeedbackRequest({
        taskType: 'essay',
        promptEn: 'Prompt',
        text: SAMPLE_PARAGRAPH
      })
    ).toMatchObject({ ok: false, status: 400 });

    expect(
      validateWritingFeedbackRequest({
        taskType: 'task2_peel',
        promptEn: '   ',
        text: SAMPLE_PARAGRAPH
      })
    ).toMatchObject({ ok: false, status: 400 });

    expect(
      validateWritingFeedbackRequest({
        taskType: 'task2_peel',
        promptEn: 'Prompt',
        text: 'Too short to evaluate properly.'
      })
    ).toMatchObject({ ok: false, status: 400 });

    const oversized = 'word '.repeat(MAX_WRITING_CHARS);
    expect(
      validateWritingFeedbackRequest({
        taskType: 'task2_peel',
        promptEn: 'Prompt',
        text: oversized
      })
    ).toMatchObject({ ok: false, status: 413 });
  });

  it('normalizes rubric scores to half-band increments and clamps range', () => {
    const res = normalizeWritingFeedbackResponse(
      {
        scores: {
          taskResponse: 6.2,
          coherence: 5.7,
          lexical: 9.5,
          grammar: 2.0
        },
        strengthsVi: ['Ý chính rõ ràng', 'Ví dụ sát thực tế'],
        improvementsVi: ['Thêm từ nối đa dạng'],
        sentenceUpgrades: [
          {
            original: 'Old sentence.',
            upgraded: 'Improved sentence.',
            reasonVi: 'Diễn đạt tự nhiên hơn.'
          },
          { original: '', upgraded: 'Should skip' }
        ],
        upgradedParagraphEn: 'Clean rewritten paragraph.'
      },
      SAMPLE_PARAGRAPH,
      'gemini-flash-latest'
    );

    expect(res.scores).toEqual({
      taskResponse: 6.0,
      coherence: 5.5,
      lexical: 8.5,
      grammar: 3.5
    });
    // (6.0 + 5.5 + 8.5 + 3.5) / 4 = 5.875 -> 6.0
    expect(res.estimatedBand).toBe(6.0);
    expect(res.sentenceUpgrades).toHaveLength(1);
    expect(res.wordCount).toBeGreaterThanOrEqual(20);
    expect(res.modelUsed).toBe('gemini-flash-latest');
  });

  it('calls Gemini API, falls back on 404 model error, maps 429, and redacts API key on error', async () => {
    const req = {
      taskType: 'task2_peel' as const,
      promptEn: 'Explain why practical skills matter.',
      text: SAMPLE_PARAGRAPH,
      targetBand: '6.0' as const,
      targetWords: ['practical skills'],
      visualSummary: ''
    };

    const geminiPayload = {
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  scores: { taskResponse: 6, coherence: 6, lexical: 5.5, grammar: 6 },
                  strengthsVi: ['Cấu trúc rõ ràng'],
                  improvementsVi: ['Đa dạng hóa từ nối'],
                  sentenceUpgrades: [],
                  upgradedParagraphEn: SAMPLE_PARAGRAPH
                })
              }
            ]
          }
        }
      ]
    };

    const fallbackFetch = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
        expect(body.generationConfig.maxOutputTokens).toBe(WRITING_MAX_OUTPUT_TOKENS);
        return new Response('not found', { status: 404 });
      })
      .mockResolvedValueOnce(
        new Response(JSON.stringify(geminiPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    const okRes = await callGeminiWritingFeedback({
      req,
      apiKey: 'secret-test-key',
      model: 'gemini-3.1-flash-lite',
      allowFallbackModels: true,
      fetchFn: fallbackFetch
    });
    expect(fallbackFetch).toHaveBeenCalledTimes(2);
    expect(okRes.estimatedBand).toBe(6.0);
    expect(okRes.modelUsed).toBe('gemini-3.5-flash-lite');

    const serviceUnavailableFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('high demand', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(geminiPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    const fallback503Res = await callGeminiWritingFeedback({
      req,
      apiKey: 'secret-test-key',
      model: 'gemini-3.1-flash-lite',
      allowFallbackModels: true,
      fetchFn: serviceUnavailableFetch
    });
    expect(serviceUnavailableFetch).toHaveBeenCalledTimes(2);
    expect(fallback503Res.modelUsed).toBe('gemini-3.5-flash-lite');

    const rateLimitFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('quota exceeded', { status: 429 }));

    await expect(
      callGeminiWritingFeedback({
        req,
        apiKey: 'secret-test-key',
        allowFallbackModels: false,
        fetchFn: rateLimitFetch
      })
    ).rejects.toMatchObject({ name: 'GeminiFeedbackError', status: 429 });

    const errorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('failed calling secret-test-key endpoint'));

    try {
      await callGeminiWritingFeedback({
        req,
        apiKey: 'secret-test-key',
        allowFallbackModels: false,
        fetchFn: errorFetch
      });
      throw new Error('Expected error to be thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(GeminiFeedbackError);
      expect((err as Error).message).not.toContain('secret-test-key');
      expect((err as Error).message).toContain('[REDACTED]');
    }
  });
});

describe('domain/writingFeedback', () => {
  beforeEach(() => {
    clearWritingFeedbackCache();
  });

  it('caches successful responses by normalized request key and skips caching errors', async () => {
    const okPayload = {
      estimatedBand: 6.0,
      scores: { taskResponse: 6.0, coherence: 6.0, lexical: 6.0, grammar: 6.0 },
      wordCount: 30,
      strengthsVi: ['Ý rõ ràng'],
      improvementsVi: ['Đa dạng từ nối'],
      sentenceUpgrades: [],
      upgradedParagraphEn: SAMPLE_PARAGRAPH,
      modelUsed: 'gemini-3.1-flash-lite'
    };

    const okFetch = vi.fn<typeof fetch>().mockImplementation(
      async () =>
        new Response(JSON.stringify(okPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    );

    const first = await requestWritingFeedback(
      {
        taskType: 'task2_peel',
        promptEn: 'Explain why practical skills matter.',
        text: `  ${SAMPLE_PARAGRAPH}  `
      },
      okFetch
    );
    const second = await requestWritingFeedback(
      {
        taskType: 'task2_peel',
        promptEn: 'Explain why practical skills matter.',
        text: SAMPLE_PARAGRAPH.replace(' ', '  ')
      },
      okFetch
    );
    expect(okFetch).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);

    // Editing one word invalidates cache hit
    await requestWritingFeedback(
      {
        taskType: 'task2_peel',
        promptEn: 'Explain why practical skills matter.',
        text: `${SAMPLE_PARAGRAPH} Extra sentence.`
      },
      okFetch
    );
    expect(okFetch).toHaveBeenCalledTimes(2);

    // bypassCache forces a fresh fetch
    await requestWritingFeedback(
      {
        taskType: 'task2_peel',
        promptEn: 'Explain why practical skills matter.',
        text: SAMPLE_PARAGRAPH,
        bypassCache: true
      },
      okFetch
    );
    expect(okFetch).toHaveBeenCalledTimes(3);

    // Errors are never cached
    clearWritingFeedbackCache();
    const flakyFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'rate_limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(okPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    await expect(
      requestWritingFeedback(
        {
          taskType: 'task2_peel',
          promptEn: 'Explain why practical skills matter.',
          text: SAMPLE_PARAGRAPH
        },
        flakyFetch
      )
    ).rejects.toMatchObject({ code: 'rate_limited' });

    const retry = await requestWritingFeedback(
      {
        taskType: 'task2_peel',
        promptEn: 'Explain why practical skills matter.',
        text: SAMPLE_PARAGRAPH
      },
      flakyFetch
    );
    expect(flakyFetch).toHaveBeenCalledTimes(2);
    expect(retry.estimatedBand).toBe(6.0);
  });

  it('formats Task 1 visual summary for single- and dual-series data', () => {
    expect(
      formatTask1VisualSummary({
        type: 'bar',
        title: 'Commuting Mode',
        unit: '%',
        seriesLabels: ['City A', 'City B'],
        points: [
          { label: 'Bus', value: 45, secondaryValue: 20 },
          { label: 'Car', value: 25, secondaryValue: 55 }
        ]
      })
    ).toBe('Commuting Mode (bar) — Bus: City A=45%, City B=20%; Car: City A=25%, City B=55%');
  });

  it('maps API errors cleanly on client requests', async () => {
    const html404Fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('<html>SPA</html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html' }
        })
      );

    await expect(
      requestWritingFeedback(
        {
          taskType: 'task2_peel',
          promptEn: 'Prompt',
          text: SAMPLE_PARAGRAPH
        },
        html404Fetch
      )
    ).rejects.toMatchObject({ code: 'not_configured' });

    const json503Fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'not_configured' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    await expect(
      requestWritingFeedback(
        {
          taskType: 'task2_peel',
          promptEn: 'Prompt',
          text: SAMPLE_PARAGRAPH
        },
        json503Fetch
      )
    ).rejects.toBeInstanceOf(WritingFeedbackError);

    const json429Fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'rate_limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    await expect(
      requestWritingFeedback(
        {
          taskType: 'task2_peel',
          promptEn: 'Prompt',
          text: SAMPLE_PARAGRAPH
        },
        json429Fetch
      )
    ).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('sanitizes errorTags, calibrates Band 5.0-6.0 rubric prompt, and formats 00s units cleanly', () => {
    const normalized = normalizeWritingFeedbackResponse(
      {
        scores: { taskResponse: 5.5, coherence: 5.5, lexical: 5.5, grammar: 5.0 },
        strengthsVi: ['Ý rõ'],
        improvementsVi: ['Chú ý từ loại'],
        sentenceUpgrades: [],
        upgradedParagraphEn: 'Clean rewrite.',
        errorTags: ['word_form', 'cohesion', 'word_form', 'invalid_tag', 123]
      },
      SAMPLE_PARAGRAPH,
      'gemini-3.1-flash-lite'
    );
    expect(normalized.errorTags).toEqual(['word_form', 'cohesion']);

    const emptyTags = normalizeWritingFeedbackResponse(
      { scores: { taskResponse: 6, coherence: 6, lexical: 6, grammar: 6 } },
      SAMPLE_PARAGRAPH,
      'gemini-3.1-flash-lite'
    );
    expect(emptyTags.errorTags).toEqual([]);

    const { prompt, responseSchema } = buildWritingPromptAndSchema({
      taskType: 'task2_peel',
      promptEn: 'Explain why parks matter.',
      text: SAMPLE_PARAGRAPH,
      targetBand: '5.5',
      targetWords: [],
      visualSummary: ''
    });
    expect(prompt).toContain('never push plethora, ubiquitous, or myriad');
    expect(prompt).toContain('Do NOT reward mechanical overuse');
    expect(prompt).toContain('Band 5.5–6.0');
    expect((responseSchema as { required: string[] }).required).toContain('errorTags');

    const summary = formatTask1VisualSummary({
      type: 'line',
      title: 'Printed Book Borrowings (hundreds)',
      unit: '00s',
      points: [
        { label: '2019', value: 75 },
        { label: '2020', value: 50 }
      ]
    });
    expect(summary).toContain('2019: 7,500');
    expect(summary).toContain('2020: 5,000');
    expect(summary).not.toContain('7500s');
  });
});
