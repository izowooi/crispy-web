import React, { useState } from 'react';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
  Sparkles,
  Cpu,
} from 'lucide-react';
import type { VisionProvider } from '../types/rig';
import {
  getSavedApiKey,
  getSavedOpenAiKey,
  getSavedVisionProvider,
  saveApiKey,
  saveOpenAiKey,
  saveVisionProvider,
  testAstraKey,
  testGeminiKey,
} from '../services/api';

interface ApiKeyModalProps {
  open: boolean;
  hasGeminiServerKey: boolean;
  hasAstraServerKey: boolean;
  onClose: () => void;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  open,
  hasGeminiServerKey,
  hasAstraServerKey,
  onClose,
}) => {
  const [geminiKey, setGeminiKey] = useState(getSavedApiKey());
  const [openaiKey, setOpenaiKey] = useState(getSavedOpenAiKey());
  const [visionProvider, setVisionProvider] = useState<VisionProvider>(getSavedVisionProvider());

  const [testingGemini, setTestingGemini] = useState(false);
  const [testingAstra, setTestingAstra] = useState(false);
  const [geminiResult, setGeminiResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [astraResult, setAstraResult] = useState<{ ok: boolean; text: string } | null>(null);

  if (!open) return null;

  const handleSaveAll = () => {
    saveApiKey(geminiKey);
    saveOpenAiKey(openaiKey);
    saveVisionProvider(visionProvider);
  };

  const handleTestGemini = async () => {
    setTestingGemini(true);
    setGeminiResult(null);
    try {
      saveApiKey(geminiKey);
      const res = await testGeminiKey(geminiKey.trim() || undefined);
      setGeminiResult({
        ok: true,
        text: `연결 성공 (${res.latencyMs}ms) · 이미지: ${res.imageModel}`,
      });
    } catch (err) {
      setGeminiResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Gemini 연결 테스트 실패',
      });
    } finally {
      setTestingGemini(false);
    }
  };

  const handleTestAstra = async () => {
    setTestingAstra(true);
    setAstraResult(null);
    try {
      saveOpenAiKey(openaiKey);
      const res = await testAstraKey(openaiKey.trim() || undefined);
      setAstraResult({
        ok: true,
        text: `연결 성공 (${res.latencyMs}ms) · 모델: ${res.model}`,
      });
    } catch (err) {
      setAstraResult({
        ok: false,
        text: err instanceof Error ? err.message : 'GPT-6.3 Astra 연결 테스트 실패',
      });
    } finally {
      setTestingAstra(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-lime-500/15 text-lime-600 dark:text-lime-300 flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                AI 모델 API 설정 (Nano Banana 3 × GPT-6.3 Astra)
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                브라우저 로컬 저장(BYOK) · 데모 체험은 키 없이 바로 가능합니다
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* OpenAI GPT-6.3 Astra Section */}
          <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-violet-500 dark:text-violet-300" />
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  OpenAI API 키 — GPT-6.3 Astra
                </span>
              </div>
              {hasAstraServerKey && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold">
                  서버 키 활성
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Live2D 아트 디렉팅, 초정밀 얼굴 랜드마크·본 배치, 스튜디오 실시간 자연어 AI 모션 연출에 사용됩니다.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={openaiKey}
                onChange={(e) => setOpenaiKey(e.target.value)}
                placeholder={hasAstraServerKey ? 'sk-... (비워두면 서버 키 사용)' : 'sk-...'}
                className="flex-1 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-white/10 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-violet-400"
              />
              <button
                type="button"
                onClick={handleTestAstra}
                disabled={testingAstra}
                className="px-3 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {testingAstra && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                테스트
              </button>
            </div>
            {astraResult && (
              <div
                className={`rounded-lg px-3 py-2 text-[11px] flex items-start gap-2 border ${
                  astraResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-200'
                }`}
              >
                {astraResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>{astraResult.text}</span>
              </div>
            )}
          </div>

          {/* Google Gemini Nano Banana 3 Section */}
          <div className="rounded-xl border border-lime-500/25 bg-lime-500/5 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-lime-600 dark:text-lime-300" />
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  Google Gemini API 키 — Nano Banana 3
                </span>
              </div>
              {hasGeminiServerKey && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold">
                  서버 키 활성
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
              순수 투명(RGBA) 캐릭터 일러스트 생성, 배경 제거, 30+ Live2D 파츠 픽셀 정렬 분해에 사용됩니다.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder={hasGeminiServerKey ? 'AIzaSy... (비워두면 서버 키 사용)' : 'AIzaSy...'}
                className="flex-1 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-300 dark:border-white/10 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-lime-500"
              />
              <button
                type="button"
                onClick={handleTestGemini}
                disabled={testingGemini}
                className="px-3 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {testingGemini && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                테스트
              </button>
            </div>
            {geminiResult && (
              <div
                className={`rounded-lg px-3 py-2 text-[11px] flex items-start gap-2 border ${
                  geminiResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-200'
                }`}
              >
                {geminiResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>{geminiResult.text}</span>
              </div>
            )}
          </div>

          {/* Vision Provider Switch */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              <Cpu className="w-3.5 h-3.5 text-lime-600 dark:text-lime-400" />
              랜드마크 & 본 비전 분석 엔진
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'auto', label: '자동 (Astra 우선)' },
                  { id: 'astra', label: 'GPT-6.3 Astra' },
                  { id: 'gemini', label: 'Gemini Vision' },
                ] as { id: VisionProvider; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setVisionProvider(opt.id)}
                  className={`py-2 px-2 rounded-xl text-[11px] font-semibold border transition ${
                    visionProvider === opt.id
                      ? 'bg-lime-500/15 border-lime-500/60 text-lime-700 dark:text-lime-200'
                      : 'bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-white/25'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition"
            >
              닫기
            </button>
            <button
              type="button"
              onClick={() => {
                handleSaveAll();
                onClose();
              }}
              className="px-4 py-2 rounded-xl bg-lime-400 hover:bg-lime-300 text-zinc-950 text-xs font-bold transition"
            >
              저장 후 닫기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
