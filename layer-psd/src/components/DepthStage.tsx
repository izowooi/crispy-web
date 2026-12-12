import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Layers,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { LayerItem, ProjectDocument } from '../types/layer';

export type StageViewMode = 'depth' | 'parallax' | 'compare';
type SpreadStyle = 'exploded' | 'zstack';

interface DepthStageProps {
  project: ProjectDocument;
  viewMode: StageViewMode;
  selectedLayerId: string | null;
  soloLayerId: string | null;
  hoveredLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onSoloLayer: (id: string | null) => void;
  onHoverLayer: (id: string | null) => void;
  onExtractAll: () => void;
  isAnalyzing: boolean;
  isExtracting: boolean;
  extractProgress: { done: number; total: number };
}

export const DepthStage: React.FC<DepthStageProps> = ({
  project,
  viewMode,
  selectedLayerId,
  soloLayerId,
  hoveredLayerId,
  onSelectLayer,
  onSoloLayer,
  onHoverLayer,
  onExtractAll,
  isAnalyzing,
  isExtracting,
  extractProgress,
}) => {
  // 0..100 FLAT -> APART (supports optional ?apart=N&spread=zstack|exploded query params)
  const [apart, setApart] = useState<number>(() => {
    const v = Number(new URLSearchParams(window.location.search).get('apart'));
    return Number.isFinite(v) && v >= 0 && v <= 100 ? v : 0;
  });
  const [playing, setPlaying] = useState<boolean>(false);
  const [spreadStyle, setSpreadStyle] = useState<SpreadStyle>(() =>
    new URLSearchParams(window.location.search).get('spread') === 'zstack' ? 'zstack' : 'exploded'
  );
  const [showFrames, setShowFrames] = useState<boolean>(true);

  // Orbit & zoom state
  const [orbit, setOrbit] = useState({ yaw: 0, pitch: 0, zoom: 1 });
  const dragRef = useRef<{ active: boolean; x: number; y: number; yaw: number; pitch: number }>({
    active: false,
    x: 0,
    y: 0,
    yaw: 0,
    pitch: 0,
  });

  // Parallax state
  const [parallaxStrength, setParallaxStrength] = useState<number>(36);
  const [pointerNorm, setPointerNorm] = useState({ x: 0, y: 0 });
  const targetPtrRef = useRef({ x: 0, y: 0 });

  // Compare split wipe (0..100%)
  const [comparePos, setComparePos] = useState<number>(50);
  const compareContainerRef = useRef<HTMLDivElement>(null);

  const stageWrapRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 800, h: 450 });

  // Measure available stage container to compute pixel-accurate aspect-ratio canvas size
  useEffect(() => {
    const el = stageWrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 40 && height > 40) {
          setStageSize({ w: width, h: height });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute fitted display box for the project's aspect ratio
  const fitted = useMemo(() => {
    const padX = 48;
    const padY = 48;
    const availW = Math.max(200, stageSize.w - padX);
    const availH = Math.max(160, stageSize.h - padY);
    const aspect = project.width / Math.max(1, project.height);
    let w = availW;
    let h = w / aspect;
    if (h > availH) {
      h = availH;
      w = h * aspect;
    }
    return { w: Math.round(w), h: Math.round(h) };
  }, [stageSize.w, stageSize.h, project.width, project.height]);

  // Smooth Play / Pause animation for FLAT <-> APART
  useEffect(() => {
    if (!playing || viewMode !== 'depth') return;
    let raf = 0;
    let dir = apart >= 92 ? -1 : 1;
    let current = apart;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      current += dir * dt * 42; // ~2.2s sweep
      if (current >= 92) {
        current = 92;
        dir = -1;
      } else if (current <= 0) {
        current = 0;
        dir = 1;
      }
      setApart(current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, viewMode]);

  // Smooth pointer lerp for 2.5D Parallax mode
  useEffect(() => {
    if (viewMode !== 'parallax') return;
    let raf = 0;
    const cur = { x: 0, y: 0 };
    const tick = () => {
      cur.x += (targetPtrRef.current.x - cur.x) * 0.1;
      cur.y += (targetPtrRef.current.y - cur.y) * 0.1;
      setPointerNorm({ x: cur.x, y: cur.y });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [viewMode]);

  const sortedLayers = useMemo(
    () => [...project.layers].sort((a, b) => a.zIndex - b.zIndex),
    [project.layers]
  );

  const readyLayers = useMemo(
    () => sortedLayers.filter((l) => l.status === 'ready' && Boolean(l.imageUrl)),
    [sortedLayers]
  );

  const hasReadyLayers = readyLayers.length > 0;
  const t = apart / 100; // 0..1
  // Smooth ease-out curve for dramatic, responsive separation
  const easedT = 1 - Math.pow(1 - t, 1.35);

  // Normalized relative depth [0..1] across all ready layers so close tabletop scenes
  // and vast landscape scenes both use the full 3D depth dynamic range.
  const normalizedDepthMap = useMemo(() => {
    const map = new Map<string, number>();
    if (readyLayers.length <= 1) {
      readyLayers.forEach((l) => map.set(l.id, 0));
      return map;
    }
    const depths = readyLayers.map((l) => l.depth);
    const minD = Math.min(...depths);
    const maxD = Math.max(...depths);
    const span = maxD - minD;

    readyLayers.forEach((layer, idx) => {
      const rankNorm = idx / (readyLayers.length - 1);
      const rawNorm = span > 0.001 ? (layer.depth - minD) / span : rankNorm;
      // Blend 65% rank-even spacing + 35% raw depth ratio so layers never clump together
      const blended = layer.role === 'background' ? 0 : 0.14 + (rankNorm * 0.65 + rawNorm * 0.35) * 0.86;
      map.set(layer.id, Math.min(1, Math.max(0, blended)));
    });
    return map;
  }, [readyLayers]);

  // Compute bold, non-overlapping gallery exploded slots inspired by the reference 3D layout:
  // Background sits upper-right deep back; foreground objects fan cleanly across top-left & bottom row.
  const explodedSlots = useMemo(() => {
    const map = new Map<string, { dx: number; dy: number; scale: number }>();
    const bgLayer = readyLayers.find((l) => l.role === 'background');
    const fgLayers = readyLayers.filter((l) => l.role !== 'background');

    if (bgLayer) {
      map.set(bgLayer.id, {
        dx: fitted.w * 0.29,
        dy: -fitted.h * 0.19,
        scale: 0.64,
      });
    }

    const n = fgLayers.length;
    if (n === 0) return map;

    // Place ~30% of farthest foreground layers in the upper-left area beside the background,
    // and the remaining closer layers cleanly along the bottom arc from left to right.
    const topCount = n <= 3 ? 1 : Math.min(3, Math.max(2, Math.floor(n * 0.34)));
    const bottomCount = Math.max(0, n - topCount);

    // Sort foreground layers by original X within each row so movements feel natural & uncrossed
    const topGroup = fgLayers.slice(0, topCount).sort((a, b) => a.bounds.x - b.bounds.x);
    const bottomGroup = fgLayers.slice(topCount).sort((a, b) => a.bounds.x - b.bounds.x);

    const assignSlot = (layer: LayerItem, targetNormX: number, targetNormY: number, scale: number) => {
      const cx = (layer.bounds.x + layer.bounds.w * 0.5) / Math.max(1, project.width);
      const cy = (layer.bounds.y + layer.bounds.h * 0.5) / Math.max(1, project.height);
      map.set(layer.id, {
        dx: (targetNormX - cx) * fitted.w,
        dy: (targetNormY - cy) * fitted.h,
        scale,
      });
    };

    topGroup.forEach((layer, i) => {
      const xStart = 0.04;
      const xEnd = 0.30;
      const nx = topCount === 1 ? 0.16 : xStart + (i / (topCount - 1)) * (xEnd - xStart);
      const ny = 0.22 + (i % 2) * 0.04;
      assignSlot(layer, nx, ny, 0.82);
    });

    bottomGroup.forEach((layer, i) => {
      const xStart = 0.06;
      const xEnd = 0.88;
      const nx = bottomCount === 1 ? 0.45 : xStart + (i / (bottomCount - 1)) * (xEnd - xStart);
      const arch = Math.sin((i / Math.max(1, bottomCount - 1)) * Math.PI) * 0.05;
      const ny = 0.86 - arch;
      assignSlot(layer, nx, ny, 0.84);
    });

    return map;
  }, [readyLayers, fitted.w, fitted.h, project.width, project.height]);

  // Pointer orbit handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode !== 'depth') return;
    dragRef.current = {
      active: true,
      x: e.clientX,
      y: e.clientY,
      yaw: orbit.yaw,
      pitch: orbit.pitch,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode === 'parallax') {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      targetPtrRef.current = {
        x: Math.max(-1, Math.min(1, nx)),
        y: Math.max(-1, Math.min(1, ny)),
      };
      return;
    }

    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setOrbit((prev) => ({
      ...prev,
      yaw: Math.max(-65, Math.min(65, dragRef.current.yaw + dx * 0.28)),
      pitch: Math.max(-40, Math.min(40, dragRef.current.pitch - dy * 0.22)),
    }));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (viewMode !== 'depth') return;
    e.preventDefault();
    setOrbit((prev) => ({
      ...prev,
      zoom: Math.max(0.55, Math.min(1.65, prev.zoom - e.deltaY * 0.0008)),
    }));
  };

  const resetCamera = () => {
    setOrbit({ yaw: 0, pitch: 0, zoom: 1 });
  };

  const renderLayerNode = (layer: LayerItem, idx: number, total: number) => {
    const isSoloed = soloLayerId !== null;
    const isThisSolo = soloLayerId === layer.id;
    const isSelected = selectedLayerId === layer.id;
    const isHovered = hoveredLayerId === layer.id;
    const dimmed = isSoloed && !isThisSolo;

    if (!layer.visible && !isThisSolo) return null;

    const leftPct = ((layer.bounds.x + layer.offsetX) / Math.max(1, project.width)) * 100;
    const topPct = ((layer.bounds.y + layer.offsetY) / Math.max(1, project.height)) * 100;
    const widthPct = (layer.bounds.w / Math.max(1, project.width)) * 100;
    const heightPct = (layer.bounds.h / Math.max(1, project.height)) * 100;

    let transform = '';
    const relDepth = normalizedDepthMap.get(layer.id) ?? layer.depth;
    if (viewMode === 'depth') {
      if (spreadStyle === 'exploded') {
        const zRange = 540;
        const zOffset = (relDepth - 0.45) * zRange * easedT;
        const slot = explodedSlots.get(layer.id);
        const tx = slot ? slot.dx * easedT : 0;
        const ty = slot ? slot.dy * easedT : 0;
        const sc = slot ? 1 + (slot.scale - 1) * easedT : 1;
        transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, ${zOffset.toFixed(1)}px) scale(${sc.toFixed(3)})`;
      } else {
        // Bold pure Z-axis diorama stack
        const zRange = Math.min(820, Math.max(520, total * 85));
        const zOffset = (relDepth - 0.42) * zRange * easedT;
        transform = `translate3d(0px, 0px, ${zOffset.toFixed(1)}px)`;
      }
    } else if (viewMode === 'parallax') {
      const factor = (relDepth - 0.18) * parallaxStrength * 1.45;
      const tx = pointerNorm.x * factor;
      const ty = pointerNorm.y * factor * 0.7;
      const scale = layer.role === 'background' ? 1.06 : 1;
      transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0px) scale(${scale})`;
    }

    const showOutline =
      viewMode === 'depth' &&
      showFrames &&
      layer.role !== 'background' &&
      (apart > 3 || isHovered || isSelected);

    return (
      <div
        key={layer.id}
        onClick={(e) => {
          e.stopPropagation();
          onSelectLayer(layer.id);
        }}
        onMouseEnter={() => onHoverLayer(layer.id)}
        onMouseLeave={() => onHoverLayer(null)}
        style={{
          position: 'absolute',
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${widthPct}%`,
          height: `${heightPct}%`,
          zIndex: idx + 1,
          opacity: dimmed ? 0.08 : layer.opacity,
          mixBlendMode: layer.blendMode === 'normal' ? undefined : layer.blendMode,
          transform,
          transformStyle: 'preserve-3d',
          transition: playing || dragRef.current.active ? 'opacity 180ms ease-out' : 'opacity 180ms ease-out, outline-color 150ms ease-out',
          outline: showOutline
            ? isSelected || isHovered
              ? '1.5px solid #d4ff3b'
              : '1px solid rgba(255, 255, 255, 0.24)'
            : 'none',
          borderRadius: layer.role === 'background' && apart > 3 ? '4px' : '2px',
          boxShadow:
            viewMode === 'depth' && apart > 10 && layer.role === 'background'
              ? '0 24px 60px rgba(0, 0, 0, 0.65)'
              : undefined,
          cursor: 'pointer',
          pointerEvents: dimmed ? 'none' : 'auto',
        }}
      >
        <img
          src={layer.imageUrl}
          alt={layer.name}
          draggable={false}
          className="h-full w-full select-none object-fill block"
          style={{
            borderRadius: layer.role === 'background' && apart > 3 ? '4px' : undefined,
          }}
        />
        {viewMode === 'depth' && (isHovered || isSelected) && apart > 5 && (
          <div
            className="pointer-events-none absolute -top-6 left-0 whitespace-nowrap rounded bg-[#0b0c0a]/90 px-1.5 py-0.5 text-[11px] font-medium text-[#d4ff3b] border border-[#d4ff3b]/40 tabular-nums"
          >
            {String(idx + 1).padStart(2, '0')} {layer.name}
          </div>
        )}
      </div>
    );
  };

  // Base perspective angle grows smoothly with `apart` (0% = dead flat, 100% = bold 3D angle)
  const baseYaw = spreadStyle === 'exploded' ? -19 * easedT : -38 * easedT;
  const basePitch = spreadStyle === 'exploded' ? 8 * easedT : 14 * easedT;
  const totalYaw = baseYaw + orbit.yaw;
  const totalPitch = basePitch + orbit.pitch;
  const scaleFactor = (1 - easedT * (spreadStyle === 'exploded' ? 0.22 : 0.24)) * orbit.zoom;

  const totalLayerCount = sortedLayers.length;
  const overallPct =
    isExtracting && extractProgress.total > 0
      ? Math.round((extractProgress.done / extractProgress.total) * 100)
      : totalLayerCount > 0
      ? Math.round((readyLayers.length / totalLayerCount) * 100)
      : 0;

  return (
    <div className="flex h-full flex-col bg-[#0b0c0a]">
      {/* Main Interactive Viewport */}
      <div
        ref={stageWrapRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={resetCamera}
        onClick={() => onSelectLayer(null)}
        className={`relative flex flex-1 items-center justify-center overflow-hidden select-none ${
          viewMode === 'depth' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, rgba(34, 38, 30, 0.55) 0%, rgba(11, 12, 10, 1) 75%)',
        }}
      >
        {/* Top-center live extraction progress / completion percentage pill */}
        {(isAnalyzing || isExtracting || totalLayerCount > 0) && (
          <div
            className="pointer-events-none absolute left-1/2 top-4 z-30 -translate-x-1/2"
          >
            {isAnalyzing ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-[#d4ff3b]/35 bg-[#131511]/92 px-3.5 py-1.5 text-xs font-medium text-[#f0efe9] shadow-lg backdrop-blur-md">
                <Loader2 className="w-3.5 h-3.5 text-[#d4ff3b] animate-spin" />
                <span>AI 장면·깊이 분석 중...</span>
              </div>
            ) : isExtracting ? (
              <div className="inline-flex items-center gap-3 rounded-full border border-[#d4ff3b]/45 bg-[#131511]/95 px-4 py-1.5 text-xs font-medium text-[#f0efe9] shadow-xl backdrop-blur-md tabular-nums">
                <Loader2 className="w-3.5 h-3.5 text-[#d4ff3b] animate-spin shrink-0" />
                <span>
                  레이어 추출 중 <strong className="text-[#d4ff3b]">{overallPct}%</strong>
                </span>
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-[#d4ff3b] transition-[width] duration-300"
                    style={{ width: `${overallPct}%` }}
                  />
                </div>
                <span className="text-[#9c9e95]">
                  {extractProgress.done}/{extractProgress.total}
                </span>
              </div>
            ) : readyLayers.length === totalLayerCount && totalLayerCount > 0 ? (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#d4ff3b]/30 bg-[#131511]/88 px-3 py-1 text-xs font-medium text-[#f0efe9] backdrop-blur-md tabular-nums">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#d4ff3b]" />
                <span>
                  추출 완료 <strong className="text-[#d4ff3b]">100%</strong>
                </span>
                <span className="text-[#9c9e95]">({readyLayers.length}/{totalLayerCount})</span>
              </div>
            ) : readyLayers.length > 0 ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#131511]/88 px-3 py-1 text-xs text-[#c8cac1] backdrop-blur-md tabular-nums">
                <span>
                  추출됨 <strong className="text-[#f0efe9]">{overallPct}%</strong> ({readyLayers.length}/{totalLayerCount})
                </span>
              </div>
            ) : null}
          </div>
        )}

        {/* Top-left subtle canvas HUD controls */}
        {hasReadyLayers && viewMode === 'depth' && (
          <div
            className="absolute left-4 top-4 z-20 flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#131511]/88 p-1 backdrop-blur-md"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSpreadStyle('exploded')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                spreadStyle === 'exploded'
                  ? 'bg-white/14 text-[#f0efe9]'
                  : 'text-[#9c9e95] hover:text-[#f0efe9]'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              분해 펼치기
            </button>
            <button
              type="button"
              onClick={() => setSpreadStyle('zstack')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                spreadStyle === 'zstack'
                  ? 'bg-white/14 text-[#f0efe9]'
                  : 'text-[#9c9e95] hover:text-[#f0efe9]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              3D 깊이 스택
            </button>
            <div className="mx-0.5 h-4 w-px bg-white/10" />
            <button
              type="button"
              onClick={() => setShowFrames((v) => !v)}
              className={`rounded-lg px-2 py-1 text-xs transition-colors ${
                showFrames ? 'text-[#d4ff3b]' : 'text-[#9c9e95] hover:text-[#f0efe9]'
              }`}
              title="레이어 외곽선 표시"
            >
              프레임
            </button>
            {(orbit.yaw !== 0 || orbit.pitch !== 0 || orbit.zoom !== 1) && (
              <button
                type="button"
                onClick={resetCamera}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#9c9e95] hover:bg-white/8 hover:text-[#f0efe9]"
                title="카메라 초기화 (더블클릭)"
              >
                <RotateCcw className="w-3 h-3" />
                초기화
              </button>
            )}
          </div>
        )}

        {hasReadyLayers && viewMode === 'parallax' && (
          <div
            className="absolute left-4 top-4 z-20 flex items-center gap-3 rounded-xl border border-white/10 bg-[#131511]/88 px-3.5 py-2 backdrop-blur-md text-xs text-[#9c9e95]"
            onClick={(e) => e.stopPropagation()}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#d4ff3b]" />
            <span>패럴랙스 강도</span>
            <input
              type="range"
              min={8}
              max={80}
              value={parallaxStrength}
              onChange={(e) => setParallaxStrength(Number(e.target.value))}
              className="studio-slider w-24"
            />
            <span className="tabular-nums text-[#f0efe9]">{parallaxStrength}px</span>
          </div>
        )}

        {/* If no layers are extracted yet, show the original image cleanly */}
        {!hasReadyLayers ? (
          <div
            className="relative overflow-hidden rounded-xl border border-white/10 shadow-2xl"
            style={{ width: fitted.w, height: fitted.h }}
          >
            <img
              src={project.sourceImageUrl}
              alt={project.name}
              className="h-full w-full object-contain block"
            />
            {isAnalyzing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-xs">
                <Sparkles className="w-7 h-7 text-[#d4ff3b] animate-pulse mb-2" />
                <p className="text-sm font-medium text-[#f0efe9]">
                  AI가 장면의 객체와 깊이를 분석하는 중...
                </p>
              </div>
            )}
            {isExtracting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-xs">
                <Sparkles className="w-7 h-7 text-[#d4ff3b] animate-pulse mb-2" />
                <p className="text-sm font-medium text-[#f0efe9] tabular-nums">
                  Nano Banana 3로 레이어를 추출하는 중... ({extractProgress.done}/{extractProgress.total})
                </p>
                <p className="mt-1 text-xs text-[#9c9e95]">
                  첫 번째 레이어가 완료되면 즉시 3D 깊이 스테이지가 활성화됩니다
                </p>
              </div>
            )}
            {!isAnalyzing && !isExtracting && sortedLayers.length > 0 && (
              <div className="absolute inset-x-0 bottom-5 flex justify-center px-4">
                <div className="flex items-center gap-3 rounded-2xl border border-[#d4ff3b]/35 bg-[#10120e]/92 px-4 py-2.5 shadow-2xl backdrop-blur-md">
                  <span className="text-xs text-[#f0efe9]">
                    <strong className="text-[#d4ff3b] tabular-nums">{sortedLayers.length}개</strong> 레이어 분석 완료 — 추출하면 3D 슬라이더와 썸네일이 활성화됩니다
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onExtractAll();
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#d4ff3b] px-3.5 py-1.5 text-xs font-semibold text-[#0b0c0a] hover:bg-[#e1ff70] transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    레이어 추출 시작
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : viewMode === 'compare' ? (
          /* Split-screen Compare View: Original (left) vs Reconstructed Layers (right) */
          <div
            ref={compareContainerRef}
            className="relative overflow-hidden rounded-xl border border-white/12 shadow-2xl"
            style={{ width: fitted.w, height: fitted.h }}
            onPointerMove={(e) => {
              if (e.buttons !== 1) return;
              const rect = compareContainerRef.current?.getBoundingClientRect();
              if (!rect) return;
              const pct = ((e.clientX - rect.left) / rect.width) * 100;
              setComparePos(Math.max(0, Math.min(100, pct)));
            }}
          >
            {/* Right: Reconstructed Layer Stack */}
            <div className="absolute inset-0 checkerboard-bg">
              {readyLayers.map((layer, idx) => {
                if (!layer.visible) return null;
                return (
                  <img
                    key={layer.id}
                    src={layer.imageUrl}
                    alt={layer.name}
                    draggable={false}
                    style={{
                      position: 'absolute',
                      left: `${((layer.bounds.x + layer.offsetX) / project.width) * 100}%`,
                      top: `${((layer.bounds.y + layer.offsetY) / project.height) * 100}%`,
                      width: `${(layer.bounds.w / project.width) * 100}%`,
                      height: `${(layer.bounds.h / project.height) * 100}%`,
                      zIndex: idx + 1,
                      opacity: layer.opacity,
                      mixBlendMode: layer.blendMode === 'normal' ? undefined : layer.blendMode,
                    }}
                  />
                );
              })}
            </div>

            {/* Left: Original Image clipped */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
            >
              <img
                src={project.sourceImageUrl}
                alt="Original"
                draggable={false}
                className="h-full w-full object-fill"
              />
            </div>

            {/* Divider handle */}
            <div
              className="absolute top-0 bottom-0 z-30 w-0.5 bg-[#d4ff3b] cursor-ew-resize"
              style={{ left: `${comparePos}%` }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
            >
              <div className="absolute top-1/2 -left-4 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-[#d4ff3b] text-[#0b0c0a] shadow-lg text-xs font-bold">
                ↔
              </div>
            </div>

            <div className="pointer-events-none absolute left-3 bottom-3 z-20 rounded-md bg-black/75 px-2.5 py-1 text-xs font-medium text-[#f0efe9]">
              원본 이미지
            </div>
            <div className="pointer-events-none absolute right-3 bottom-3 z-20 rounded-md bg-black/75 px-2.5 py-1 text-xs font-medium text-[#d4ff3b]">
              분리된 레이어 합성 ({readyLayers.length}층)
            </div>
          </div>
        ) : (
          /* 3D Depth Stage OR 2.5D Parallax Stage */
          <div
            style={{
              perspective: viewMode === 'depth' ? '1200px' : '1100px',
              width: fitted.w,
              height: fitted.h,
            }}
            className="relative flex items-center justify-center"
          >
            <div
              style={{
                width: fitted.w,
                height: fitted.h,
                position: 'relative',
                transformStyle: 'preserve-3d',
                transform:
                  viewMode === 'depth'
                    ? `scale(${scaleFactor.toFixed(3)}) rotateX(${totalPitch.toFixed(2)}deg) rotateY(${totalYaw.toFixed(2)}deg)`
                    : `rotateX(${(-pointerNorm.y * 3.5).toFixed(2)}deg) rotateY(${(pointerNorm.x * 4.5).toFixed(2)}deg)`,
                transition:
                  playing || dragRef.current.active || viewMode === 'parallax'
                    ? 'none'
                    : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                overflow: viewMode === 'parallax' ? 'hidden' : 'visible',
                borderRadius: viewMode === 'parallax' ? '12px' : undefined,
              }}
            >
              {readyLayers.map((layer, idx) => renderLayerNode(layer, idx, readyLayers.length))}
            </div>
          </div>
        )}

        {/* Subtle orbit hint */}
        {hasReadyLayers && viewMode === 'depth' && (
          <div className="pointer-events-none absolute right-4 top-4 text-[11px] text-[#9c9e95]/75">
            드래그하여 3D 회전 · 스크롤 확대/축소
          </div>
        )}
      </div>

      {/* Bottom Dock: Play + FLAT/APART Slider + Layer Pills (inspired by docs/image-01 & 02) */}
      <div className="border-t border-white/10 bg-[#10120e] px-5 py-3.5 space-y-3">
        {viewMode === 'depth' && (
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              disabled={!hasReadyLayers}
              onClick={() => {
                if (!playing && apart >= 90) setApart(0);
                setPlaying((p) => !p);
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#d4ff3b] px-4 text-xs font-semibold text-[#0b0c0a] hover:bg-[#e1ff70] transition-colors disabled:opacity-40"
            >
              {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              {playing ? 'Pause' : 'Play'}
            </button>

            <span className="text-[11px] font-medium tracking-wider text-[#9c9e95]">FLAT</span>

            <div className="relative flex flex-1 items-center">
              <div
                className="pointer-events-none absolute left-0 h-1 rounded-full bg-[#d4ff3b]"
                style={{ width: `${apart}%` }}
              />
              <input
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={apart}
                disabled={!hasReadyLayers}
                onChange={(e) => {
                  setPlaying(false);
                  setApart(Number(e.target.value));
                }}
                className="studio-slider relative z-10 w-full"
                aria-label="레이어 깊이 분리 정도"
              />
            </div>

            <span className="text-[11px] font-medium tracking-wider text-[#9c9e95]">APART</span>
            <span className="w-10 text-right text-xs font-semibold text-[#f0efe9] tabular-nums">
              {Math.round(apart)}%
            </span>
          </div>
        )}

        {/* Layer Pill Bar */}
        {sortedLayers.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {sortedLayers.map((layer, idx) => {
              const isSolo = soloLayerId === layer.id;
              const isSel = selectedLayerId === layer.id;
              const isReady = layer.status === 'ready';
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => {
                    if (!isReady) {
                      onSelectLayer(layer.id);
                      return;
                    }
                    if (isSolo) {
                      onSoloLayer(null);
                    } else {
                      onSoloLayer(layer.id);
                      onSelectLayer(layer.id);
                    }
                  }}
                  onMouseEnter={() => onHoverLayer(layer.id)}
                  onMouseLeave={() => onHoverLayer(null)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors tabular-nums ${
                    isSolo
                      ? 'border-[#d4ff3b] bg-[#d4ff3b]/16 text-[#d4ff3b] font-medium'
                      : isSel
                      ? 'border-white/35 bg-white/10 text-[#f0efe9]'
                      : isReady
                      ? 'border-white/10 bg-[#181b15] text-[#c8cac1] hover:border-white/25 hover:text-[#f0efe9]'
                      : 'border-white/8 bg-[#141612] text-[#6d7067]'
                  }`}
                >
                  <span className="text-[10px] opacity-70">{String(idx + 1).padStart(2, '0')}</span>
                  <span className="max-w-[140px] truncate">{layer.name}</span>
                  {layer.status === 'extracting' && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#d4ff3b] animate-ping" />
                  )}
                </button>
              );
            })}

            {hasReadyLayers && (
              <button
                type="button"
                onClick={() => onSoloLayer(null)}
                className={`ml-auto shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  soloLayerId === null
                    ? 'border-white/30 bg-white/12 text-[#f0efe9]'
                    : 'border-white/12 bg-transparent text-[#9c9e95] hover:border-white/25 hover:text-[#f0efe9]'
                }`}
              >
                모두 보기
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
