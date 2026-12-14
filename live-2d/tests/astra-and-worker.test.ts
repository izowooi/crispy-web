import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ASTRA_CHOREOGRAPHIES,
  evaluateChoreography,
  sanitizeChoreographyClip,
  sanitizeRigParamPatch,
} from '../src/engine/choreography.js';
import { DEFAULT_RIG_PARAMS } from '../src/engine/presets.js';
import { extractJsonBlock, extractTextFromResponsesApi } from '../server/astra.js';
import { sanitizeBones } from '../server/boneRigger.js';
import { buildEnhancedLive2DPrompt } from '../server/promptEnhancer.js';
import { planDecomposeSteps } from '../server/nanoBanana.js';
import {
  handleApiRequest,
  resolveAstraConfig,
  resolveGeminiConfig,
  resolveVisionProvider,
} from '../worker/index.js';

describe('Astra 6.3 choreography evaluator & sanitizer', () => {
  it('clamps out-of-range RigParams safely', () => {
    const patch = sanitizeRigParamPatch({
      angleX: 120,
      angleY: -999,
      eyeLOpen: 5,
      mouthOpenY: -0.4,
      wind: 4.5,
      invalidKey: 99,
    });
    assert.equal(patch.angleX, 30);
    assert.equal(patch.angleY, -30);
    assert.equal(patch.eyeLOpen, 1.25);
    assert.equal(patch.mouthOpenY, 0);
    assert.equal(patch.wind, 2);
    assert.equal('invalidKey' in patch, false);
  });

  it('normalizes keyframes, sorts timestamps, and evaluates smooth interpolation', () => {
    const clip = sanitizeChoreographyClip({
      id: 'test clip!',
      title: '테스트 모션',
      durationMs: 3000,
      keyframes: [
        { t: 0.8, params: { angleX: 20, mouthOpenY: 0.8 } },
        { t: 0.2, params: { angleX: -10, mouthOpenY: 0.2 } },
      ],
    });
    assert.ok(clip);
    assert.equal(clip.id, 'test_clip_');
    assert.equal(clip.keyframes[0].t, 0);
    assert.equal(clip.keyframes[clip.keyframes.length - 1].t, 1);

    const mid = evaluateChoreography(clip, 0.5, DEFAULT_RIG_PARAMS);
    assert.ok(typeof mid.angleX === 'number');
    assert.ok(Math.abs(mid.angleX - 5) < 0.01);
    assert.ok(Math.abs((mid.mouthOpenY ?? 0) - 0.5) < 0.01);
  });

  it('ships valid default Astra 6.3 choreographies', () => {
    assert.ok(DEFAULT_ASTRA_CHOREOGRAPHIES.length >= 3);
    for (const clip of DEFAULT_ASTRA_CHOREOGRAPHIES) {
      const evaluated = evaluateChoreography(clip, 0.4, DEFAULT_RIG_PARAMS);
      assert.equal(typeof evaluated, 'object');
    }
  });
});

describe('Astra 6.3 Responses API parsers', () => {
  it('extracts text from OpenAI Responses API output array', () => {
    const text = extractTextFromResponsesApi({
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: '{"ok":true}' }],
        },
      ],
    });
    assert.equal(text, '{"ok":true}');
  });

  it('extracts JSON block from markdown fenced text', () => {
    const parsed = extractJsonBlock<{ nameKo: string }>('```json\n{"nameKo":"아스트라"}\n```');
    assert.deepEqual(parsed, { nameKo: '아스트라' });
  });
});

describe('Skeleton bone sanitizer & Live2D planner', () => {
  it('topologically sorts bones and resolves missing parents to root', () => {
    const bones = sanitizeBones(
      [
        { id: 'hand', name: 'hand', parentId: 'arm', x: 0.8, y: 0.6, radius: 0.1, group: 'arm_l' },
        { id: 'arm', name: 'arm', parentId: 'root', x: 0.7, y: 0.5, radius: 0.1, group: 'arm_l' },
        { id: 'orphan', name: 'orphan', parentId: 'missing', x: 0.3, y: 0.3, radius: 0.1, group: 'head' },
        { id: 'root', name: 'root', parentId: null, x: 0.5, y: 0.5, radius: 0.2, group: 'root' },
      ],
      'character-fullbody'
    );
    assert.equal(bones[0].id, 'root');
    const armIdx = bones.findIndex((b) => b.id === 'arm');
    const handIdx = bones.findIndex((b) => b.id === 'hand');
    assert.ok(armIdx < handIdx);
    const orphan = bones.find((b) => b.id === 'orphan');
    assert.equal(orphan?.parentId, 'root');
  });

  it('plans fast-layered vs precision-face Live2D decomposition steps', () => {
    const fast = planDecomposeSteps('fast-layered', {
      hasTwinTails: true,
      hasAhoge: true,
      hasLongBackHair: false,
    });
    const precision = planDecomposeSteps('precision-face', {
      hasTwinTails: true,
      hasAhoge: true,
      hasLongBackHair: false,
    });
    assert.equal(fast.tryNative4Layer, true);
    assert.equal(precision.tryNative4Layer, false);
    assert.ok(precision.specs.length > fast.specs.length);
  });

  it('enhances prompts with Live2D transparency rules', () => {
    const res = buildEnhancedLive2DPrompt({
      userPrompt: '은발 트윈테일 소녀',
      artStyle: 'anime-live2d',
      rigType: 'live2d-bust',
    });
    assert.equal(res.aspectRatio, '3:4');
    assert.match(res.engineeredPrompt, /transparent background/i);
  });
});

describe('Cloudflare Worker API handler & BYOK resolution', () => {
  it('resolves BYOK headers over env fallback for both Gemini and Astra', () => {
    const req = new Request('https://live2d.zowoo.uk/api/test-key', {
      method: 'POST',
      headers: {
        'x-gemini-api-key': 'gem-byok',
        'x-openai-api-key': 'oai-byok',
        'x-vision-provider': 'astra',
      },
    });
    const gem = resolveGeminiConfig(req, {}, { GEMINI_API_KEY: 'gem-env' });
    const astra = resolveAstraConfig(req, {}, { OPEN_AI_API_KEY: 'oai-env' });
    assert.equal(gem.apiKey, 'gem-byok');
    assert.equal(astra.apiKey, 'oai-byok');
    assert.equal(resolveVisionProvider(req, {}), 'astra');
  });

  it('serves /api/health and /api/preview-prompt without requiring API keys', async () => {
    const healthRes = await handleApiRequest(new Request('https://live2d.zowoo.uk/api/health'), {});
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.ok, true);
    assert.equal(health.defaultAstraModel, 'gpt-6.3-astra');
    assert.equal(health.defaultImageModel, 'gemini-nano-banana-3');

    const previewRes = await handleApiRequest(
      new Request('https://live2d.zowoo.uk/api/preview-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: '별빛 소녀', artStyle: 'anime-live2d', rigType: 'live2d-bust' }),
      }),
      {}
    );
    assert.equal(previewRes.status, 200);
    const preview = (await previewRes.json()) as { aspectRatio: string };
    assert.equal(preview.aspectRatio, '3:4');
  });

  it('returns 401 when Astra choreography is called without an OpenAI key', async () => {
    const res = await handleApiRequest(
      new Request('https://live2d.zowoo.uk/api/astra-choreograph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: '윙크하기' }),
      }),
      {}
    );
    assert.equal(res.status, 401);
  });
});
