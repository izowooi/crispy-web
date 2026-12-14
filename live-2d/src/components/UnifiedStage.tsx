import React, { useEffect, useRef, useState } from 'react';
import { Live2DWebGL2Renderer } from '../engine/webgl2Renderer';
import { Live2DPhysicsEngine, evaluateMotion } from '../engine/physics';
import { DEFAULT_RIG_PARAMS, EXPRESSION_PRESETS, MOTION_PRESETS } from '../engine/presets';
import {
  createEmptyPoseOffsets,
  SkeletonWebGL2Renderer,
  type BonePoseOffsets,
  type ComputedBoneWorld,
} from '../engine/skeletonSkinning';
import {
  applyLive2DBoneDrag,
  computeLive2DWorldBones,
  createEmptyLive2DOverrides,
  type Live2DBoneManualOverrides,
} from '../engine/live2dBoneBridge';
import { drawBoneOverlay, hitTestBone } from '../engine/boneOverlayDraw';
import { evaluateChoreography } from '../engine/choreography';
import type { ChoreographyClip, ExpressionId, MotionId, RigParams, StageBackground } from '../types/rig';
import type { BoneNode, SkeletonActionId, StudioProject } from '../types/skeleton';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

export interface UnifiedStageProps {
  project: StudioProject;
  stageBackground: StageBackground;
  showBones: boolean;
  editBonesMode: boolean;
  cursorFollow: boolean;
  autoBlink: boolean;
  physicsEnabled: boolean;
  animIntensity: number;
  /** Live2D active expression */
  live2dExpression: ExpressionId;
  /** Live2D triggered motion pulse */
  live2dMotionPulse: { id: MotionId; seq: number } | null;
  /** GPT-6.3 Astra keyframe choreography playback */
  activeChoreography?: { clip: ChoreographyClip; seq: number } | null;
  /** Live2D manual slider overrides */
  live2dSliders: Partial<RigParams>;
  /** Optional wireframe mesh debug overlay */
  showMesh?: boolean;
  /** Optional highlighted part id from Layer Inspector */
  highlightedPartId?: string | null;
  /** Skeleton active action */
  skeletonAction: SkeletonActionId;
  /** Incrementing counter to smoothly release any manually dragged bone poses ("Let Go") */
  letGoSeq: number;
  /** Callback when user hovers or drags a bone */
  onActiveBoneChange?: (label: string | null) => void;
  /** Callback when user edits a bone's bind pose position in Edit Bones mode */
  onUpdateBones?: (bones: BoneNode[]) => void;
  /** Expose canvases to parent for GIF / PNG export */
  onCanvasRefs?: (webglCanvas: HTMLCanvasElement | null, overlayCanvas: HTMLCanvasElement | null) => void;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export const UnifiedStage: React.FC<UnifiedStageProps> = ({
  project,
  stageBackground,
  showBones,
  editBonesMode,
  cursorFollow,
  autoBlink,
  physicsEnabled,
  animIntensity,
  live2dExpression,
  live2dMotionPulse,
  activeChoreography,
  live2dSliders,
  showMesh = false,
  highlightedPartId = null,
  skeletonAction,
  letGoSeq,
  onActiveBoneChange,
  onUpdateBones,
  onCanvasRefs,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [loadingText, setLoadingText] = useState<string | null>(null);
  const [fps, setFps] = useState(60);

  // Mutable refs for 60FPS RAF loop without React re-renders
  const stateRef = useRef({
    project,
    showBones,
    editBonesMode,
    cursorFollow,
    autoBlink,
    physicsEnabled,
    animIntensity,
    live2dExpression,
    live2dSliders,
    showMesh,
    highlightedPartId,
    skeletonAction,
    zoom,
    pan,
  });
  stateRef.current = {
    project,
    showBones,
    editBonesMode,
    cursorFollow,
    autoBlink,
    physicsEnabled,
    animIntensity,
    live2dExpression,
    live2dSliders,
    showMesh,
    highlightedPartId,
    skeletonAction,
    zoom,
    pan,
  };

  // Interactive refs
  const live2dRendererRef = useRef<Live2DWebGL2Renderer | null>(null);
  const skeletonRendererRef = useRef<SkeletonWebGL2Renderer | null>(null);
  const skeletonImgRef = useRef<HTMLImageElement | null>(null);
  const physicsRef = useRef<Live2DPhysicsEngine>(new Live2DPhysicsEngine());
  const paramsRef = useRef<RigParams>({ ...DEFAULT_RIG_PARAMS });
  const activeMotionRef = useRef<{ id: MotionId; startMs: number; durationMs: number } | null>(null);
  const activeChoreoRef = useRef<{
    clip: ChoreographyClip;
    startMs: number;
    firedBounces: Set<number>;
  } | null>(null);
  const skelPoseRef = useRef<BonePoseOffsets>(createEmptyPoseOffsets());
  const l2dOverrideRef = useRef<Live2DBoneManualOverrides>(createEmptyLive2DOverrides());
  const worldBonesRef = useRef<ComputedBoneWorld[]>([]);
  const releasingRef = useRef(false);

  const cursorTargetRef = useRef({ x: 0, y: 0 });
  const blinkTimerRef = useRef({ nextBlink: 2.4, phase: -1 });
  const hoverBoneIdRef = useRef<string | null>(null);
  const dragBoneIdRef = useRef<string | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Expose canvas refs for GIF / PNG export
  useEffect(() => {
    onCanvasRefs?.(webglCanvasRef.current, overlayCanvasRef.current);
  }, [onCanvasRefs, project.id, project.mode]);

  // Trigger Live2D one-shot procedural motion
  useEffect(() => {
    if (live2dMotionPulse && project.mode === 'live2d') {
      const preset = MOTION_PRESETS.find((m) => m.id === live2dMotionPulse.id);
      activeChoreoRef.current = null;
      activeMotionRef.current = {
        id: live2dMotionPulse.id,
        startMs: performance.now(),
        durationMs: preset?.durationMs ?? 1400,
      };
      if (live2dMotionPulse.id === 'bounce') {
        physicsRef.current.triggerBounce(1.1);
      }
    }
  }, [live2dMotionPulse, project.mode]);

  // Trigger GPT-6.3 Astra keyframe choreography playback
  useEffect(() => {
    if (activeChoreography && project.mode === 'live2d') {
      activeMotionRef.current = null;
      activeChoreoRef.current = {
        clip: activeChoreography.clip,
        startMs: performance.now(),
        firedBounces: new Set<number>(),
      };
    } else if (!activeChoreography) {
      activeChoreoRef.current = null;
    }
  }, [activeChoreography, project.mode]);

  // "Let Go" button: smoothly spring-release manual bone drag poses back to 0
  useEffect(() => {
    if (letGoSeq > 0) {
      releasingRef.current = true;
      onActiveBoneChange?.(null);
    }
  }, [letGoSeq, onActiveBoneChange]);

  // Reset camera & manual poses when switching projects
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    skelPoseRef.current = createEmptyPoseOffsets();
    l2dOverrideRef.current = createEmptyLive2DOverrides();
    releasingRef.current = false;
    physicsRef.current.reset();
    paramsRef.current = { ...DEFAULT_RIG_PARAMS };
    activeMotionRef.current = null;
    activeChoreoRef.current = null;
    hoverBoneIdRef.current = null;
    dragBoneIdRef.current = null;
  }, [project.id]);

  // Initialize renderer whenever project.id or project.mode changes
  useEffect(() => {
    const canvas = webglCanvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    // Clean up previous renderer
    live2dRendererRef.current?.dispose();
    live2dRendererRef.current = null;
    skeletonRendererRef.current?.dispose();
    skeletonRendererRef.current = null;
    skeletonImgRef.current = null;

    if (project.mode === 'live2d') {
      const renderer = new Live2DWebGL2Renderer(canvas);
      live2dRendererRef.current = renderer;
      renderer.syncModel(project.avatar);
      setLoadingText(null);
    } else {
      setLoadingText('2D 본 스키닝 메시 생성 중...');
      const renderer = new SkeletonWebGL2Renderer(canvas);
      skeletonRendererRef.current = renderer;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        skeletonImgRef.current = img;
        renderer.loadModel(img, project.skeleton.bones);
        setLoadingText(null);
      };
      img.onerror = () => {
        if (!cancelled) setLoadingText('캐릭터 이미지를 불러오지 못했습니다.');
      };
      img.src = project.skeleton.sourceImageUrl;
    }

    return () => {
      cancelled = true;
      live2dRendererRef.current?.dispose();
      live2dRendererRef.current = null;
      skeletonRendererRef.current?.dispose();
      skeletonRendererRef.current = null;
    };
  }, [project.id, project.mode]);

  // Re-sync Live2D parts when visibility / edits change without recreating WebGL context
  useEffect(() => {
    if (project.mode === 'live2d' && live2dRendererRef.current) {
      live2dRendererRef.current.syncModel(project.avatar);
    }
  }, [project.mode === 'live2d' ? project.avatar.parts : null]);

  // Rebuild skeleton skinning if bones are edited in Edit Mode
  useEffect(() => {
    if (project.mode === 'skeleton' && skeletonRendererRef.current && skeletonImgRef.current) {
      skeletonRendererRef.current.rebuildRig(skeletonImgRef.current, project.skeleton.bones);
    }
  }, [project.mode === 'skeleton' ? project.skeleton.bones : null]);

  // Helper to map normalized image coords [0..1] <-> overlay canvas CSS pixels
  const getLive2DProjector = (cw: number, ch: number, curZoom: number, curPan: { x: number; y: number }) => {
    const modelW = project.mode === 'live2d' ? project.avatar.width || 864 : 864;
    const modelH = project.mode === 'live2d' ? project.avatar.height || 1152 : 1152;
    const aspect = modelW / Math.max(1, modelH);
    const canvasAspect = cw / Math.max(1, ch);
    const fitScale = 0.92 * curZoom;
    let drawW: number;
    let drawH: number;
    if (aspect > canvasAspect) {
      drawW = cw * fitScale;
      drawH = drawW / aspect;
    } else {
      drawH = ch * fitScale;
      drawW = drawH * aspect;
    }
    const left = (cw - drawW) * 0.5 + curPan.x;
    const top = (ch - drawH) * 0.5 + curPan.y;
    return {
      toCanvas: (nx: number, ny: number) => ({ x: left + nx * drawW, y: top + ny * drawH }),
      toImage: (cx: number, cy: number) => ({
        x: (cx - left) / Math.max(1, drawW),
        y: (cy - top) / Math.max(1, drawH),
      }),
    };
  };

  // Main 60FPS animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsClock = lastTime;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const tSec = now / 1000;

      fpsFrames++;
      if (now - fpsClock >= 600) {
        setFps(Math.round((fpsFrames * 1000) / (now - fpsClock)));
        fpsFrames = 0;
        fpsClock = now;
      }

      const st = stateRef.current;
      const container = containerRef.current;
      const glCanvas = webglCanvasRef.current;
      const ovCanvas = overlayCanvasRef.current;

      if (container && glCanvas && ovCanvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cssW = Math.max(300, container.clientWidth);
        const cssH = Math.max(300, container.clientHeight);
        const targetW = Math.round(cssW * dpr);
        const targetH = Math.round(cssH * dpr);

        if (glCanvas.width !== targetW || glCanvas.height !== targetH) {
          glCanvas.width = targetW;
          glCanvas.height = targetH;
        }
        if (ovCanvas.width !== targetW || ovCanvas.height !== targetH) {
          ovCanvas.width = targetW;
          ovCanvas.height = targetH;
        }

        // Smooth spring release when "Let Go" was pressed
        if (releasingRef.current) {
          const decay = Math.exp(-dt * 8.5);
          if (st.project.mode === 'skeleton') {
            const po = skelPoseRef.current;
            po.rootDx *= decay;
            po.rootDy *= decay;
            let maxAbs = Math.abs(po.rootDx) + Math.abs(po.rootDy);
            for (const k of Object.keys(po.rotations)) {
              po.rotations[k] *= decay;
              maxAbs = Math.max(maxAbs, Math.abs(po.rotations[k]));
              if (Math.abs(po.rotations[k]) < 0.001) delete po.rotations[k];
            }
            if (maxAbs < 0.0015) {
              po.rootDx = 0;
              po.rootDy = 0;
              releasingRef.current = false;
            }
          } else {
            const ov = l2dOverrideRef.current;
            let maxAbs = 0;
            (Object.keys(ov) as (keyof Live2DBoneManualOverrides)[]).forEach((k) => {
              ov[k] *= decay;
              maxAbs = Math.max(maxAbs, Math.abs(ov[k]));
              if (Math.abs(ov[k]) < 0.002) ov[k] = 0;
            });
            if (maxAbs < 0.003) releasingRef.current = false;
          }
        }

        const ovCtx = ovCanvas.getContext('2d');
        if (ovCtx) {
          ovCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ovCtx.clearRect(0, 0, cssW, cssH);
        }

        if (st.project.mode === 'live2d' && live2dRendererRef.current) {
          // Compose Live2D RigParams: Expression + Breathing + Blink + Cursor + Motion + Sliders + Manual Bone Drag
          const base: RigParams = { ...DEFAULT_RIG_PARAMS };
          const exprPreset = EXPRESSION_PRESETS.find((e) => e.id === st.live2dExpression);
          if (exprPreset?.overrides) Object.assign(base, exprPreset.overrides);

          // Active procedural motion pulse (nod, tilt, talk, breeze, bounce)
          if (activeMotionRef.current) {
            const elapsed = now - activeMotionRef.current.startMs;
            if (elapsed >= activeMotionRef.current.durationMs) {
              activeMotionRef.current = null;
    activeChoreoRef.current = null;
            } else {
              const tNorm = elapsed / activeMotionRef.current.durationMs;
              const motionDelta = evaluateMotion(activeMotionRef.current.id, tNorm);
              (Object.keys(motionDelta) as (keyof RigParams)[]).forEach((k) => {
                const v = motionDelta[k];
                if (typeof v === 'number') {
                  if (k === 'mouthOpenY' || k === 'wind') base[k] = Math.max(base[k], v);
                  else base[k] += v;
                }
              });
            }
          }

          // Active GPT-6.3 Astra keyframe choreography clip
          if (activeChoreoRef.current) {
            const c = activeChoreoRef.current;
            const elapsed = now - c.startMs;
            const duration = Math.max(800, c.clip.durationMs);
            if (!c.clip.loop && elapsed >= duration) {
              activeChoreoRef.current = null;
            } else {
              const tNorm = c.clip.loop ? (elapsed % duration) / duration : elapsed / duration;
              if (c.clip.loop && elapsed > duration && tNorm < 0.08) {
                c.firedBounces.clear();
              }
              c.clip.keyframes.forEach((kf, idx) => {
                if (kf.bounce && tNorm >= kf.t && !c.firedBounces.has(idx)) {
                  c.firedBounces.add(idx);
                  physicsRef.current.triggerBounce(kf.bounce);
                }
              });
              const choreoParams = evaluateChoreography(c.clip, tNorm, base);
              Object.assign(base, choreoParams);
            }
          }

          const amp = st.animIntensity;
          // Natural breathing & idle sway
          base.breath = (Math.sin(tSec * 2.1) * 0.5 + 0.5) * amp;
          base.bodyAngleZ += Math.sin(tSec * 1.15) * 1.6 * amp;
          base.angleZ += Math.sin(tSec * 1.15 - 0.5) * 2.4 * amp;
          base.angleY += Math.sin(tSec * 2.1 - 0.4) * 1.8 * amp;
          base.armL += Math.sin(tSec * 2.1 + 0.3) * 0.22 * amp;
          base.armR += -Math.sin(tSec * 2.1 + 0.3) * 0.22 * amp;

          // Cursor follow
          if (st.cursorFollow && !dragBoneIdRef.current) {
            const cx = cursorTargetRef.current.x;
            const cy = cursorTargetRef.current.y;
            base.angleX += cx * 22;
            base.angleY += -cy * 16;
            base.bodyAngleX += cx * 7;
            base.eyeBallX = Math.max(-1, Math.min(1, base.eyeBallX + cx * 0.85));
            base.eyeBallY = Math.max(-1, Math.min(1, base.eyeBallY - cy * 0.7));
          }

          // Auto blink
          if (st.autoBlink) {
            const bt = blinkTimerRef.current;
            if (bt.phase >= 0) {
              bt.phase += dt * 7.2;
              if (bt.phase >= Math.PI) {
                bt.phase = -1;
                bt.nextBlink = tSec + 2.4 + Math.random() * 2.8;
              } else {
                const closeFactor = Math.sin(bt.phase);
                base.eyeLOpen *= 1 - closeFactor;
                base.eyeROpen *= 1 - closeFactor;
              }
            } else if (tSec >= bt.nextBlink) {
              bt.phase = 0;
            }
          }

          // Manual sliders
          Object.assign(base, st.live2dSliders);

          // Manual bone drag overrides
          const ov = l2dOverrideRef.current;
          base.angleX = Math.max(-30, Math.min(30, base.angleX + ov.angleX));
          base.angleY = Math.max(-30, Math.min(30, base.angleY + ov.angleY));
          base.angleZ = Math.max(-30, Math.min(30, base.angleZ + ov.angleZ));
          base.bodyAngleX = Math.max(-15, Math.min(15, base.bodyAngleX + ov.bodyAngleX));
          base.bodyAngleZ = Math.max(-12, Math.min(12, base.bodyAngleZ + ov.bodyAngleZ));
          base.bodyPosY = Math.max(-1, Math.min(1, base.bodyPosY + ov.bodyPosY));
          base.armL = Math.max(-1, Math.min(1, base.armL + ov.armL));
          base.armR = Math.max(-1, Math.min(1, base.armR + ov.armR));
          base.eyeBallX = Math.max(-1, Math.min(1, base.eyeBallX + ov.eyeBallX));
          base.eyeBallY = Math.max(-1, Math.min(1, base.eyeBallY + ov.eyeBallY));
          base.wind = Math.min(2, base.wind + ov.windBoost);

          // Smoothly interpolate current params
          const cur = paramsRef.current;
          const k = 1 - Math.exp(-dt * 14);
          (Object.keys(base) as (keyof RigParams)[]).forEach((key) => {
            cur[key] = lerp(cur[key], base[key], k);
          });

          const phys = physicsRef.current.step(cur, dt, st.physicsEnabled);
          live2dRendererRef.current.render(
            st.project.avatar,
            cur,
            phys,
            {
              zoom: st.zoom,
              panX: (st.pan.x / Math.max(1, cssW)) * 2,
              panY: -(st.pan.y / Math.max(1, cssH)) * 2,
            },
            {
              bangsShadow: true,
              eyeThroughBangs: true,
              showMesh: st.showMesh,
              highlightedPartId: st.highlightedPartId,
            }
          );

          const worldBones = computeLive2DWorldBones(st.project.bones, cur, phys);
          worldBonesRef.current = worldBones;

          if (st.showBones && ovCtx) {
            const proj = getLive2DProjector(cssW, cssH, st.zoom, st.pan);
            drawBoneOverlay({
              ctx: ovCtx,
              bones: worldBones,
              project: proj.toCanvas,
              hoveredBoneId: hoverBoneIdRef.current,
              activeBoneId: dragBoneIdRef.current,
              editMode: st.editBonesMode,
            });
          }
        } else if (st.project.mode === 'skeleton' && skeletonRendererRef.current) {
          const worldBones = skeletonRendererRef.current.render({
            time: tSec,
            action: st.editBonesMode ? 'idle' : st.skeletonAction,
            kind: st.project.skeleton.kind,
            poseOffsets: st.editBonesMode ? createEmptyPoseOffsets() : skelPoseRef.current,
            animIntensity: st.editBonesMode ? 0 : st.animIntensity,
            panX: st.pan.x * dpr,
            panY: st.pan.y * dpr,
            zoom: st.zoom,
          });
          worldBonesRef.current = worldBones;

          if (st.showBones && ovCtx) {
            const skelRenderer = skeletonRendererRef.current;
            drawBoneOverlay({
              ctx: ovCtx,
              bones: worldBones,
              project: (nx, ny) => {
                const p = skelRenderer.imageToCanvas(nx, ny, st.pan.x * dpr, st.pan.y * dpr, st.zoom);
                return { x: p.x / dpr, y: p.y / dpr };
              },
              hoveredBoneId: hoverBoneIdRef.current,
              activeBoneId: dragBoneIdRef.current,
              editMode: st.editBonesMode,
            });
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Pointer handlers for bone dragging, rig editing, cursor follow, and canvas pan
  const getPointerInContainer = (e: React.PointerEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0, w: 1, h: 1 };
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      w: rect.width,
      h: rect.height,
    };
  };

  const projectForHitTest = (w: number, h: number) => {
    const st = stateRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (st.project.mode === 'skeleton' && skeletonRendererRef.current) {
      const r = skeletonRendererRef.current;
      return {
        toCanvas: (nx: number, ny: number) => {
          const p = r.imageToCanvas(nx, ny, st.pan.x * dpr, st.pan.y * dpr, st.zoom);
          return { x: p.x / dpr, y: p.y / dpr };
        },
        toImage: (cx: number, cy: number) => r.canvasToImage(cx * dpr, cy * dpr, st.pan.x * dpr, st.pan.y * dpr, st.zoom),
      };
    }
    return getLive2DProjector(w, h, st.zoom, st.pan);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    const pt = getPointerInContainer(e);
    const st = stateRef.current;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    if (st.showBones) {
      const proj = projectForHitTest(pt.w, pt.h);
      const hit = hitTestBone(worldBonesRef.current, proj.toCanvas, pt.x, pt.y, 24);
      if (hit) {
        dragBoneIdRef.current = hit.id;
        releasingRef.current = false;
        onActiveBoneChange?.(`${hit.labelKo} (${hit.name})`);
        return;
      }
    }

    // Otherwise pan the canvas
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: st.pan.x,
      origY: st.pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const pt = getPointerInContainer(e);
    const st = stateRef.current;

    // Update cursor follow normalized coords [-1..1]
    cursorTargetRef.current = {
      x: Math.max(-1, Math.min(1, ((pt.x / pt.w) - 0.5) * 2)),
      y: Math.max(-1, Math.min(1, ((pt.y / pt.h) - 0.5) * 2)),
    };

    if (dragBoneIdRef.current) {
      const proj = projectForHitTest(pt.w, pt.h);
      const imgPt = proj.toImage(pt.x, pt.y);
      const nx = Math.max(0.02, Math.min(0.98, imgPt.x));
      const ny = Math.max(0.02, Math.min(0.98, imgPt.y));

      if (st.editBonesMode && onUpdateBones) {
        const curBones = st.project.mode === 'skeleton' ? st.project.skeleton.bones : st.project.bones;
        const updated = curBones.map((b) => (b.id === dragBoneIdRef.current ? { ...b, x: nx, y: ny } : b));
        onUpdateBones(updated);
        return;
      }

      if (st.project.mode === 'skeleton' && skeletonRendererRef.current) {
        skeletonRendererRef.current.solveDragIK(dragBoneIdRef.current, nx, ny, skelPoseRef.current);
      } else if (st.project.mode === 'live2d') {
        const bone = st.project.bones.find((b) => b.id === dragBoneIdRef.current);
        if (bone) {
          applyLive2DBoneDrag(bone, nx, ny, l2dOverrideRef.current);
        }
      }
      return;
    }

    if (panDragRef.current) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      setPan({ x: panDragRef.current.origX + dx, y: panDragRef.current.origY + dy });
      return;
    }

    if (st.showBones) {
      const proj = projectForHitTest(pt.w, pt.h);
      const hit = hitTestBone(worldBonesRef.current, proj.toCanvas, pt.x, pt.y, 22);
      hoverBoneIdRef.current = hit ? hit.id : null;
      if (containerRef.current) {
        containerRef.current.style.cursor = hit ? 'grab' : 'default';
      }
    } else if (containerRef.current) {
      containerRef.current.style.cursor = 'grab';
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragBoneIdRef.current = null;
    panDragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setZoom((z) => Math.max(0.45, Math.min(2.6, Number((z * factor).toFixed(3)))));
  };

  const bgClass =
    stageBackground === 'studio'
      ? 'bg-studio-light'
      : stageBackground === 'transparent'
        ? 'bg-studio-checker'
        : stageBackground === 'chroma'
          ? 'bg-studio-chroma'
          : 'bg-studio-dark';

  const sourceThumb =
    project.mode === 'live2d' ? project.avatar.sourceImageUrl : project.skeleton.sourceImageUrl;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className={`relative w-full h-full overflow-hidden select-none touch-none ${bgClass}`}
    >
      {/* WebGL2 Live2D / Skeleton Canvas */}
      <canvas ref={webglCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {/* 2D Neon Bone Overlay Canvas */}
      <canvas ref={overlayCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {/* Top-Left Generated Image Card (Higgsfield-style reference preview) */}
      <div className="absolute top-4 left-4 z-10 pointer-events-auto">
        <div className="w-36 rounded-xl bg-zinc-950/75 border border-white/10 backdrop-blur-md p-2 shadow-xl">
          <div className="w-full h-24 rounded-lg bg-zinc-900/90 overflow-hidden flex items-center justify-center">
            <img
              src={sourceThumb}
              alt={project.name}
              className="max-w-full max-h-full object-contain"
              draggable={false}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between px-0.5">
            <span className="text-[11px] font-medium text-zinc-300 truncate">원본 이미지</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-lime-400/15 text-lime-300 font-semibold">
              {project.mode === 'live2d' ? 'Live2D' : '2D 본'}
            </span>
          </div>
        </div>
      </div>

      {/* Top-Right Compact Telemetry & Camera Controls */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-1.5 pointer-events-auto">
        <div className="px-2.5 py-1 rounded-lg bg-zinc-950/70 border border-white/10 backdrop-blur-md text-[11px] font-mono text-zinc-300">
          {fps} FPS
        </div>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.6, z * 1.15))}
          title="확대"
          className="p-1.5 rounded-lg bg-zinc-950/70 border border-white/10 hover:border-lime-400/50 text-zinc-300 hover:text-lime-300 transition"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.45, z * 0.85))}
          title="축소"
          className="p-1.5 rounded-lg bg-zinc-950/70 border border-white/10 hover:border-lime-400/50 text-zinc-300 hover:text-lime-300 transition"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          title="화면 중앙 복귀"
          className="p-1.5 rounded-lg bg-zinc-950/70 border border-white/10 hover:border-lime-400/50 text-zinc-300 hover:text-lime-300 transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Edit Bones Mode Banner */}
      {editBonesMode && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10 px-4 py-1.5 rounded-full bg-sky-500/20 border border-sky-400/50 backdrop-blur-md text-xs font-medium text-sky-200 shadow-lg">
          본 위치 보정 모드 — 하늘색 관절을 드래그해서 캐릭터에 딱 맞게 조정하세요
        </div>
      )}

      {/* Loading overlay */}
      {loadingText && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm">
          <div className="px-5 py-3 rounded-xl bg-zinc-900 border border-white/10 text-sm text-zinc-200 flex items-center gap-3 shadow-2xl">
            <span className="w-4 h-4 rounded-full border-2 border-lime-400 border-t-transparent animate-spin" />
            {loadingText}
          </div>
        </div>
      )}
    </div>
  );
};
