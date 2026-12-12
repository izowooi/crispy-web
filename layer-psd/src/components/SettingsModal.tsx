import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, X, AlertCircle } from 'lucide-react';
import type { ApiSettings, HealthResponse } from '../types/layer';
import { testConnection } from '../services/api';

interface SettingsModalProps {
  open: boolean;
  settings: ApiSettings;
  health: HealthResponse | null;
  onSave: (next: ApiSettings) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  health,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<ApiSettings>(settings);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testConnection(draft);
      setTestResult({
        ok: true,
        msg: `연결 성공 (${res.visionModel} / ${res.imageModel})`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        msg: err instanceof Error ? err.message : '연결 테스트 실패',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/12 bg-[#141612] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-[#d4ff3b]" />
            <h2 className="text-lg font-semibold text-[#f0efe9]">Gemini API 설정</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9c9e95] hover:bg-white/8 hover:text-[#f0efe9] transition-colors"
            aria-label="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[#f0efe9] font-medium">Gemini API Key</label>
              {health?.hasServerKey && !draft.apiKey && (
                <span className="text-xs text-[#d4ff3b]">서버 시크릿 키 자동 사용 중</span>
              )}
            </div>
            <input
              type="password"
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
              placeholder={health?.hasServerKey ? '비워두면 서버에 등록된 키를 사용합니다' : 'AIza...'}
              className="w-full rounded-xl border border-white/12 bg-[#0b0c0a] px-3.5 py-2.5 text-[#f0efe9] placeholder:text-[#666960] focus:border-[#d4ff3b] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#f0efe9] font-medium mb-1.5">이미지 모델</label>
              <input
                type="text"
                value={draft.imageModel}
                onChange={(e) => setDraft({ ...draft, imageModel: e.target.value })}
                className="w-full rounded-xl border border-white/12 bg-[#0b0c0a] px-3 py-2 text-xs text-[#f0efe9] focus:border-[#d4ff3b] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[#f0efe9] font-medium mb-1.5">장면 분석 모델</label>
              <input
                type="text"
                value={draft.visionModel}
                onChange={(e) => setDraft({ ...draft, visionModel: e.target.value })}
                className="w-full rounded-xl border border-white/12 bg-[#0b0c0a] px-3 py-2 text-xs text-[#f0efe9] focus:border-[#d4ff3b] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[#f0efe9] font-medium mb-1.5">추출 해상도</label>
              <div className="grid grid-cols-2 rounded-xl border border-white/12 bg-[#0b0c0a] p-1">
                {(['1K', '2K'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setDraft({ ...draft, imageSize: sz })}
                    className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                      draft.imageSize === sz
                        ? 'bg-[#d4ff3b] text-[#0b0c0a]'
                        : 'text-[#9c9e95] hover:text-[#f0efe9]'
                    }`}
                  >
                    {sz} {sz === '1K' ? '(빠름)' : '(고화질)'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[#f0efe9] font-medium mb-1.5">
                동시 추출 수 ({draft.concurrency})
              </label>
              <input
                type="range"
                min={1}
                max={4}
                step={1}
                value={draft.concurrency}
                onChange={(e) => setDraft({ ...draft, concurrency: Number(e.target.value) })}
                className="studio-slider w-full mt-2.5"
              />
            </div>
          </div>

          {health?.quota && (
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0b0c0a] px-3.5 py-2.5 text-xs">
              <span className="text-[#9c9e95]">월간 IP 호출 한도 ({health.quota.month})</span>
              <span className="font-semibold text-[#f0efe9] tabular-nums">
                {health.quota.used} / {health.quota.limit}회
              </span>
            </div>
          )}

          {testResult && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                testResult.ok
                  ? 'border-[#d4ff3b]/30 bg-[#d4ff3b]/10 text-[#d4ff3b]'
                  : 'border-red-400/30 bg-red-500/10 text-red-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{testResult.msg}</span>
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex items-center gap-2 rounded-xl border border-white/14 bg-white/5 px-3.5 py-2 text-xs font-medium text-[#f0efe9] hover:bg-white/10 transition-colors disabled:opacity-50"
          >
            {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            연결 테스트
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-[#9c9e95] hover:text-[#f0efe9] transition-colors"
            >
              취소
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="rounded-xl bg-[#d4ff3b] px-4 py-2 text-xs font-semibold text-[#0b0c0a] hover:bg-[#e1ff70] transition-colors"
            >
              저장
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
