import type { ComputedBoneWorld } from './skeletonSkinning';

export interface BoneOverlayDrawOptions {
  ctx: CanvasRenderingContext2D;
  bones: ComputedBoneWorld[];
  project: (normX: number, normY: number) => { x: number; y: number };
  hoveredBoneId: string | null;
  activeBoneId: string | null;
  editMode: boolean;
}

/**
 * Draws the iconic neon lime-green 2D skeletal bones and joint handles
 * inspired by professional 2D rigging tools (Spine / Higgsfield).
 */
export function drawBoneOverlay({
  ctx,
  bones,
  project,
  hoveredBoneId,
  activeBoneId,
  editMode,
}: BoneOverlayDrawOptions): void {
  if (!bones.length) return;

  const byId = new Map<string, { bone: ComputedBoneWorld; px: number; py: number }>();
  for (const b of bones) {
    const p = project(b.worldX, b.worldY);
    byId.set(b.id, { bone: b, px: p.x, py: p.y });
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Draw tapered neon bone segments (parent -> child)
  for (const b of bones) {
    if (!b.parentId) continue;
    const parent = byId.get(b.parentId);
    const child = byId.get(b.id);
    if (!parent || !child) continue;

    const dx = child.px - parent.px;
    const dy = child.py - parent.py;
    const len = Math.hypot(dx, dy);
    if (len < 2) continue;

    const nx = -dy / len;
    const ny = dx / len;
    const isHighlighted = b.id === activeBoneId || b.id === hoveredBoneId;

    // Outer dark halo for crisp legibility over bright illustrations
    ctx.beginPath();
    ctx.moveTo(parent.px, parent.py);
    ctx.lineTo(child.px, child.py);
    ctx.strokeStyle = 'rgba(10, 14, 10, 0.72)';
    ctx.lineWidth = isHighlighted ? 6.5 : 5;
    ctx.stroke();

    // Tapered bone polygon (Spine-style diamond/taper)
    const baseW = isHighlighted ? 4.2 : 3.0;
    const midX = parent.px + dx * 0.18;
    const midY = parent.py + dy * 0.18;

    ctx.beginPath();
    ctx.moveTo(parent.px, parent.py);
    ctx.lineTo(midX + nx * baseW, midY + ny * baseW);
    ctx.lineTo(child.px, child.py);
    ctx.lineTo(midX - nx * baseW, midY - ny * baseW);
    ctx.closePath();

    ctx.fillStyle = editMode
      ? isHighlighted
        ? 'rgba(56, 189, 248, 0.95)'
        : 'rgba(56, 189, 248, 0.65)'
      : isHighlighted
        ? 'rgba(217, 249, 157, 0.96)'
        : 'rgba(190, 242, 100, 0.85)';
    ctx.fill();

    ctx.strokeStyle = editMode ? '#38bdf8' : '#d9f99d';
    ctx.lineWidth = isHighlighted ? 2 : 1.25;
    ctx.stroke();
  }

  // 2. Draw joint circles
  for (const b of bones) {
    const item = byId.get(b.id);
    if (!item) continue;
    const { px, py } = item;
    const isRoot = !b.parentId;
    const isActive = b.id === activeBoneId;
    const isHovered = b.id === hoveredBoneId;
    const r = isActive ? 7.5 : isHovered ? 6.8 : isRoot ? 6.2 : 5.0;

    if (isActive || isHovered) {
      ctx.beginPath();
      ctx.arc(px, py, r + 5, 0, Math.PI * 2);
      ctx.fillStyle = editMode ? 'rgba(56, 189, 248, 0.28)' : 'rgba(190, 242, 100, 0.28)';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = editMode
      ? isActive
        ? '#e0f2fe'
        : '#38bdf8'
      : isActive
        ? '#fef08a'
        : isRoot
          ? '#a3e635'
          : '#d9f99d';
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = '#111811';
    ctx.stroke();

    // Floating label on hover / drag
    if (isActive || isHovered) {
      const label = `${b.labelKo} (${b.name})`;
      ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(label).width;
      const bx = px + 12;
      const by = py - 24;
      const padX = 8;
      const padY = 4;

      ctx.fillStyle = 'rgba(12, 16, 14, 0.88)';
      ctx.strokeStyle = editMode ? 'rgba(56, 189, 248, 0.7)' : 'rgba(190, 242, 100, 0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + padX * 2, 22, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f4f4f5';
      ctx.fillText(label, bx + padX, by + 15);
    }
  }

  ctx.restore();
}

export function hitTestBone(
  bones: ComputedBoneWorld[],
  project: (normX: number, normY: number) => { x: number; y: number },
  canvasX: number,
  canvasY: number,
  hitRadiusPx = 22
): ComputedBoneWorld | null {
  let best: ComputedBoneWorld | null = null;
  let bestDist = hitRadiusPx;

  for (const b of bones) {
    const p = project(b.worldX, b.worldY);
    const d = Math.hypot(canvasX - p.x, canvasY - p.y);
    if (d <= bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}
