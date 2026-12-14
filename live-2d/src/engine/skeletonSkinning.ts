import type { BoneNode, SkeletonActionId, SkeletonKind } from '../types/skeleton';

export interface ComputedBoneWorld {
  id: string;
  name: string;
  labelKo: string;
  parentId: string | null;
  bindX: number;
  bindY: number;
  worldX: number;
  worldY: number;
  worldAngle: number;
  bindAngle: number;
}

export interface BonePoseOffsets {
  /** Per-bone manual local rotation offset (radians) set by user dragging */
  rotations: Record<string, number>;
  /** Root manual translation offset in normalized image coordinates */
  rootDx: number;
  rootDy: number;
}

export function createEmptyPoseOffsets(): BonePoseOffsets {
  return { rotations: {}, rootDx: 0, rootDy: 0 };
}

interface InternalBone {
  node: BoneNode;
  index: number;
  parentIdx: number;
  restLen: number;
  restLocalAngle: number;
  bindWorldAngle: number;
}

interface SkinVertex {
  u: number;
  v: number;
  /** Up to 4 influencing bone indices & normalized weights */
  bIdx: [number, number, number, number];
  bW: [number, number, number, number];
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  const projX = ax + t * vx;
  const projY = ay + t * vy;
  return Math.hypot(px - projX, py - projY);
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class SkeletonWebGL2Renderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private posBuffer: WebGLBuffer;
  private uvBuffer: WebGLBuffer;
  private idxBuffer: WebGLBuffer;
  private texture: WebGLTexture | null = null;

  private uTransformLoc: WebGLUniformLocation | null;
  private uTexLoc: WebGLUniformLocation | null;

  private imgWidth = 1024;
  private imgHeight = 1024;
  private bones: InternalBone[] = [];
  private vertices: SkinVertex[] = [];
  private indices: Uint16Array = new Uint16Array(0);
  private posArray: Float32Array = new Float32Array(0);
  private uvArray: Float32Array = new Float32Array(0);

  private currentWorld: ComputedBoneWorld[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('WebGL2를 초기화할 수 없습니다.');
    }
    this.gl = gl;

    const vsSrc = `#version 300 es
      in vec2 a_pos;
      in vec2 a_uv;
      uniform vec4 u_transform; // xy = scale, zw = offset
      out vec2 v_uv;
      void main() {
        vec2 p = a_pos * u_transform.xy + u_transform.zw;
        gl_Position = vec4(p, 0.0, 1.0);
        v_uv = a_uv;
      }
    `;
    const fsSrc = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      uniform sampler2D u_tex;
      out vec4 outColor;
      void main() {
        vec4 c = texture(u_tex, v_uv);
        if (c.a < 0.005) discard;
        outColor = c;
      }
    `;

    const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || 'Shader link failed');
    }
    this.program = prog;
    this.uTransformLoc = gl.getUniformLocation(prog, 'u_transform');
    this.uTexLoc = gl.getUniformLocation(prog, 'u_tex');

    this.vao = gl.createVertexArray()!;
    this.posBuffer = gl.createBuffer()!;
    this.uvBuffer = gl.createBuffer()!;
    this.idxBuffer = gl.createBuffer()!;
  }

  private compileShader(type: number, source: string): WebGLShader {
    const { gl } = this;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) || 'Shader compile error');
    }
    return sh;
  }

  public loadModel(img: HTMLImageElement, boneNodes: BoneNode[]): void {
    const { gl } = this;
    this.imgWidth = img.naturalWidth || img.width || 1024;
    this.imgHeight = img.naturalHeight || img.height || 1024;

    if (this.texture) gl.deleteTexture(this.texture);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    this.texture = tex;

    this.rebuildRig(img, boneNodes);
  }

  public rebuildRig(img: HTMLImageElement, boneNodes: BoneNode[]): void {
    // 1. Build internal bone hierarchy with rest lengths & rest local angles
    const idToIdx = new Map<string, number>();
    boneNodes.forEach((b, i) => idToIdx.set(b.id, i));

    const aspect = this.imgWidth / Math.max(1, this.imgHeight);
    this.bones = boneNodes.map((node, index) => {
      const parentIdx = node.parentId && idToIdx.has(node.parentId) ? idToIdx.get(node.parentId)! : -1;
      let restLen = 0;
      let bindWorldAngle = 0;
      if (parentIdx >= 0) {
        const p = boneNodes[parentIdx];
        const dx = (node.x - p.x) * aspect;
        const dy = node.y - p.y;
        restLen = Math.hypot(dx, dy);
        bindWorldAngle = Math.atan2(dy, dx);
      }
      return {
        node,
        index,
        parentIdx,
        restLen,
        restLocalAngle: bindWorldAngle,
        bindWorldAngle,
      };
    });

    for (const b of this.bones) {
      if (b.parentIdx >= 0) {
        const parentAngle = this.bones[b.parentIdx].bindWorldAngle;
        b.restLocalAngle = normalizeAngle(b.bindWorldAngle - parentAngle);
      } else {
        b.restLocalAngle = 0;
      }
    }

    // 2. Sample alpha mask on a small offscreen canvas to build tight mesh
    const cols = 42;
    const rows = 42;
    const sampleW = 128;
    const sampleH = 128;
    const off = document.createElement('canvas');
    off.width = sampleW;
    off.height = sampleH;
    const ctx = off.getContext('2d');
    let alphaData: Uint8ClampedArray | null = null;
    if (ctx) {
      ctx.drawImage(img, 0, 0, sampleW, sampleH);
      try {
        alphaData = ctx.getImageData(0, 0, sampleW, sampleH).data;
      } catch {
        alphaData = null;
      }
    }

    const isCellOpaque = (cx: number, cy: number): boolean => {
      if (!alphaData) return true;
      const u0 = cx / cols;
      const u1 = (cx + 1) / cols;
      const v0 = cy / rows;
      const v1 = (cy + 1) / rows;
      const x0 = Math.max(0, Math.floor(u0 * sampleW) - 1);
      const x1 = Math.min(sampleW - 1, Math.ceil(u1 * sampleW) + 1);
      const y0 = Math.max(0, Math.floor(v0 * sampleH) - 1);
      const y1 = Math.min(sampleH - 1, Math.ceil(v1 * sampleH) + 1);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (alphaData[(y * sampleW + x) * 4 + 3] > 8) return true;
        }
      }
      return false;
    };

    const gridToVert = new Int32Array((cols + 1) * (rows + 1)).fill(-1);
    const verts: SkinVertex[] = [];
    const tris: number[] = [];

    const getOrCreateVert = (gx: number, gy: number): number => {
      const key = gy * (cols + 1) + gx;
      if (gridToVert[key] !== -1) return gridToVert[key];
      const u = gx / cols;
      const v = gy / rows;
      const idx = verts.length;
      verts.push(this.computeVertexWeights(u, v, aspect));
      gridToVert[key] = idx;
      return idx;
    };

    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        if (!isCellOpaque(cx, cy)) continue;
        const v00 = getOrCreateVert(cx, cy);
        const v10 = getOrCreateVert(cx + 1, cy);
        const v01 = getOrCreateVert(cx, cy + 1);
        const v11 = getOrCreateVert(cx + 1, cy + 1);
        tris.push(v00, v10, v11, v00, v11, v01);
      }
    }

    // Fallback if image was fully transparent or unreadable
    if (tris.length === 0) {
      for (let cy = 0; cy < rows; cy++) {
        for (let cx = 0; cx < cols; cx++) {
          const v00 = getOrCreateVert(cx, cy);
          const v10 = getOrCreateVert(cx + 1, cy);
          const v01 = getOrCreateVert(cx, cy + 1);
          const v11 = getOrCreateVert(cx + 1, cy + 1);
          tris.push(v00, v10, v11, v00, v11, v01);
        }
      }
    }

    this.vertices = verts;
    this.indices = new Uint16Array(tris);
    this.posArray = new Float32Array(verts.length * 2);
    this.uvArray = new Float32Array(verts.length * 2);

    for (let i = 0; i < verts.length; i++) {
      this.uvArray[i * 2] = verts[i].u;
      this.uvArray[i * 2 + 1] = verts[i].v;
    }

    const { gl } = this;
    gl.bindVertexArray(this.vao);

    const aPos = gl.getAttribLocation(this.program, 'a_pos');
    const aUv = gl.getAttribLocation(this.program, 'a_uv');

    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.posArray, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.uvArray, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
  }

  private computeVertexWeights(u: number, v: number, aspect: number): SkinVertex {
    const px = u * aspect;
    const py = v;

    const scored: { idx: number; w: number }[] = [];
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i];
      const bx = b.node.x * aspect;
      const by = b.node.y;
      let dist: number;
      if (b.parentIdx >= 0) {
        const p = this.bones[b.parentIdx];
        dist = pointToSegmentDist(px, py, p.node.x * aspect, p.node.y, bx, by);
      } else {
        dist = Math.hypot(px - bx, py - by);
      }
      const r = Math.max(0.05, b.node.radius);
      const normDist = dist / r;
      // Smooth inverse-distance falloff for organic 2D mesh skinning
      const w = 1 / (Math.pow(normDist, 3.4) + 0.015);
      scored.push({ idx: i, w });
    }

    scored.sort((a, b) => b.w - a.w);
    const top = scored.slice(0, 4);
    while (top.length < 4) top.push({ idx: 0, w: 0 });
    const sum = top.reduce((acc, item) => acc + item.w, 0) || 1;

    return {
      u,
      v,
      bIdx: [top[0].idx, top[1].idx, top[2].idx, top[3].idx],
      bW: [top[0].w / sum, top[1].w / sum, top[2].w / sum, top[3].w / sum],
    };
  }

  /**
   * Computes procedural animation angles + manual pose offsets, solves FK,
   * updates vertex positions via Linear Blend Skinning, and renders to WebGL2.
   */
  public render(opts: {
    time: number;
    action: SkeletonActionId;
    kind: SkeletonKind;
    poseOffsets: BonePoseOffsets;
    animIntensity: number;
    panX: number;
    panY: number;
    zoom: number;
  }): ComputedBoneWorld[] {
    const { gl } = this;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (!this.texture || this.bones.length === 0 || this.vertices.length === 0) {
      return [];
    }

    const aspect = this.imgWidth / Math.max(1, this.imgHeight);
    const t = opts.time;
    const amp = opts.animIntensity;

    // 1. Procedural animation offsets per bone
    const animRot = new Float32Array(this.bones.length);
    let animRootDx = 0;
    let animRootDy = 0;

    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i];
      const g = b.node.group;
      const id = b.node.id.toLowerCase();
      let r = 0;

      if (opts.action === 'idle') {
        const breath = Math.sin(t * 2.2);
        animRootDy = breath * 0.008 * amp;
        if (g === 'spine') r = breath * 0.04 * amp;
        else if (g === 'neck') r = Math.sin(t * 2.2 - 0.5) * 0.06 * amp;
        else if (g === 'head') r = Math.sin(t * 2.2 - 1.0) * 0.055 * amp;
        else if (g === 'jaw') r = (Math.sin(t * 2.2) * 0.5 + 0.5) * 0.04 * amp;
        else if (g === 'wing_l' || g === 'wing_r') r = Math.sin(t * 2.2 - 0.3) * 0.09 * amp;
        else if (g === 'tail') r = Math.sin(t * 2.6 - i * 0.45) * 0.14 * amp;
        else if (g === 'arm_l') r = Math.sin(t * 2.2 + 0.4) * 0.07 * amp;
        else if (g === 'arm_r') r = -Math.sin(t * 2.2 + 0.4) * 0.07 * amp;
        else if (g === 'hair_l' || g === 'hair_r' || g === 'hair_front')
          r = Math.sin(t * 2.8 + i) * 0.06 * amp;
      } else if (opts.action === 'fly') {
        const flap = Math.sin(t * 6.5);
        animRootDy = (-0.035 + Math.sin(t * 6.5 - 0.7) * 0.035) * amp;
        if (g === 'root') r = -0.08 * amp + Math.sin(t * 3.2) * 0.04 * amp;
        else if (g === 'wing_l' || g === 'wing_r') {
          const isTip = id.includes('tip') || id.includes('mid');
          r = (isTip ? Math.sin(t * 6.5 - 0.8) * 0.42 : flap * 0.48) * amp;
        } else if (g === 'tail') r = Math.sin(t * 6.5 - i * 0.6) * 0.22 * amp;
        else if (g === 'neck' || g === 'head') r = Math.sin(t * 6.5 - 0.4) * 0.09 * amp;
        else if (g === 'leg_l' || g === 'leg_r') r = (0.28 + Math.sin(t * 6.5) * 0.08) * amp;
      } else if (opts.action === 'walk') {
        const stride = Math.sin(t * 5.2);
        animRootDy = -Math.abs(Math.sin(t * 5.2)) * 0.018 * amp;
        animRootDx = Math.sin(t * 5.2) * 0.006 * amp;
        if (g === 'leg_l') r = stride * 0.28 * amp;
        else if (g === 'leg_r') r = -stride * 0.28 * amp;
        else if (g === 'arm_l') r = -stride * 0.32 * amp;
        else if (g === 'arm_r') r = stride * 0.32 * amp;
        else if (g === 'spine') r = Math.sin(t * 5.2 * 2) * 0.035 * amp;
        else if (g === 'neck' || g === 'head') r = Math.sin(t * 5.2 * 2 - 0.4) * 0.06 * amp;
        else if (g === 'tail') r = Math.sin(t * 5.2 - i * 0.5) * 0.16 * amp;
        else if (g === 'wing_l' || g === 'wing_r') r = Math.sin(t * 5.2 * 2) * 0.07 * amp;
      } else if (opts.action === 'roar') {
        const pulse = Math.sin(t * 2.8) * 0.5 + 0.5;
        const shake = Math.sin(t * 26) * 0.035 * pulse;
        animRootDy = -0.015 * pulse * amp;
        if (g === 'spine') r = (-0.12 * pulse + shake) * amp;
        else if (g === 'neck') r = (-0.18 * pulse + shake) * amp;
        else if (g === 'head') r = (-0.22 * pulse + shake * 1.4) * amp;
        else if (g === 'jaw') r = (0.48 * pulse + shake) * amp;
        else if (g === 'wing_l' || g === 'wing_r') r = (-0.36 * pulse + Math.sin(t * 8) * 0.06) * amp;
        else if (g === 'tail') r = (Math.sin(t * 7 - i * 0.5) * 0.25) * amp;
        else if (g === 'arm_l') r = -0.45 * pulse * amp;
        else if (g === 'arm_r') r = 0.45 * pulse * amp;
      } else if (opts.action === 'wave' || opts.action === 'happy') {
        const wave = Math.sin(t * 7.5);
        animRootDy = -Math.abs(Math.sin(t * 3.75)) * 0.014 * amp;
        if (g === 'arm_l') {
          const isHand = id.includes('hand') || id.includes('elbow');
          r = (isHand ? -0.55 + wave * 0.35 : -0.95 + wave * 0.15) * amp;
        } else if (g === 'arm_r') {
          r = (0.12 + Math.sin(t * 3.75) * 0.08) * amp;
        } else if (g === 'head') {
          r = Math.sin(t * 3.75) * 0.14 * amp;
        } else if (g === 'spine') {
          r = Math.sin(t * 3.75) * 0.05 * amp;
        } else if (g === 'tail' || g === 'hair_l' || g === 'hair_r') {
          r = Math.sin(t * 5.5 - i * 0.4) * 0.15 * amp;
        }
      } else if (opts.action === 'jump') {
        const phase = (t * 2.6) % (Math.PI * 2);
        const air = Math.max(0, Math.sin(phase));
        animRootDy = -air * 0.085 * amp;
        if (g === 'arm_l') r = -air * 0.65 * amp;
        else if (g === 'arm_r') r = air * 0.65 * amp;
        else if (g === 'leg_l') r = air * 0.25 * amp;
        else if (g === 'leg_r') r = -air * 0.25 * amp;
        else if (g === 'wing_l' || g === 'wing_r') r = -air * 0.45 * amp;
        else if (g === 'head') r = -air * 0.1 * amp;
        else if (g === 'tail' || g === 'hair_l' || g === 'hair_r') r = air * 0.22 * amp;
      } else if (opts.action === 'dance') {
        const beat = Math.sin(t * 6.0);
        const half = Math.sin(t * 3.0);
        animRootDy = -Math.abs(beat) * 0.025 * amp;
        animRootDx = half * 0.018 * amp;
        if (g === 'spine') r = half * 0.12 * amp;
        else if (g === 'head') r = -half * 0.16 * amp;
        else if (g === 'arm_l') r = (-0.5 + beat * 0.45) * amp;
        else if (g === 'arm_r') r = (0.5 + beat * 0.45) * amp;
        else if (g === 'leg_l') r = beat * 0.16 * amp;
        else if (g === 'leg_r') r = -beat * 0.16 * amp;
        else if (g === 'tail' || g === 'hair_l' || g === 'hair_r') r = Math.sin(t * 6.0 - i * 0.5) * 0.22 * amp;
      }

      animRot[i] = r;
    }

    // 2. Forward Kinematics (FK) in aspect-corrected space
    const n = this.bones.length;
    const worldX = new Float32Array(n);
    const worldY = new Float32Array(n);
    const worldAngle = new Float32Array(n);
    const deltaAngle = new Float32Array(n);
    const cosD = new Float32Array(n);
    const sinD = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const b = this.bones[i];
      const manualR = opts.poseOffsets.rotations[b.node.id] || 0;
      const localDelta = animRot[i] + manualR;

      if (b.parentIdx < 0) {
        worldX[i] = (b.node.x + animRootDx + opts.poseOffsets.rootDx) * aspect;
        worldY[i] = b.node.y + animRootDy + opts.poseOffsets.rootDy;
        worldAngle[i] = localDelta;
      } else {
        const p = b.parentIdx;
        worldAngle[i] = worldAngle[p] + b.restLocalAngle + localDelta;
        worldX[i] = worldX[p] + Math.cos(worldAngle[i]) * b.restLen;
        worldY[i] = worldY[p] + Math.sin(worldAngle[i]) * b.restLen;
      }

      deltaAngle[i] = worldAngle[i] - b.bindWorldAngle;
      cosD[i] = Math.cos(deltaAngle[i]);
      sinD[i] = Math.sin(deltaAngle[i]);
    }

    // 3. Linear Blend Skinning (LBS) over mesh vertices
    for (let vIdx = 0; vIdx < this.vertices.length; vIdx++) {
      const v = this.vertices[vIdx];
      const vx = v.u * aspect;
      const vy = v.v;
      let outX = 0;
      let outY = 0;

      for (let k = 0; k < 4; k++) {
        const w = v.bW[k];
        if (w <= 0.0001) continue;
        const bi = v.bIdx[k];
        const b = this.bones[bi];
        const bindX = b.node.x * aspect;
        const bindY = b.node.y;
        const rx = vx - bindX;
        const ry = vy - bindY;
        const tx = worldX[bi] + rx * cosD[bi] - ry * sinD[bi];
        const ty = worldY[bi] + rx * sinD[bi] + ry * cosD[bi];
        outX += tx * w;
        outY += ty * w;
      }

      // Store in normalized image space [0..1]
      this.posArray[vIdx * 2] = outX / aspect;
      this.posArray[vIdx * 2 + 1] = outY;
    }

    // 4. Compute NDC transform so image fits comfortably inside canvas with zoom/pan
    const canvasAspect = cw / Math.max(1, ch);
    const fitScale = 0.84 * opts.zoom;
    let scaleX: number;
    let scaleY: number;
    if (aspect > canvasAspect) {
      scaleX = fitScale * 2;
      scaleY = (fitScale * 2 * canvasAspect) / aspect;
    } else {
      scaleY = fitScale * 2;
      scaleX = (fitScale * 2 * aspect) / canvasAspect;
    }
    // Map [0..1] -> NDC [-1..1] (with Y flipped so 0 is top, 1 is bottom)
    const ndcScaleX = scaleX;
    const ndcScaleY = -scaleY;
    const ndcOffsetX = -scaleX * 0.5 + (opts.panX / Math.max(1, cw)) * 2;
    const ndcOffsetY = scaleY * 0.5 - (opts.panY / Math.max(1, ch)) * 2;

    // 5. Upload deformed vertices and draw
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.posArray);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.uTexLoc, 0);
    gl.uniform4f(this.uTransformLoc, ndcScaleX, ndcScaleY, ndcOffsetX, ndcOffsetY);

    gl.drawElements(gl.TRIANGLES, this.indices.length, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);

    // 6. Export world bone positions in normalized [0..1] image coordinates for overlay/hit-test
    this.currentWorld = this.bones.map((b, i) => ({
      id: b.node.id,
      name: b.node.name,
      labelKo: b.node.labelKo,
      parentId: b.node.parentId,
      bindX: b.node.x,
      bindY: b.node.y,
      worldX: worldX[i] / aspect,
      worldY: worldY[i],
      worldAngle: worldAngle[i],
      bindAngle: b.bindWorldAngle,
    }));

    return this.currentWorld;
  }

  /**
   * Solve 2-Bone / Chain IK when the user drags a bone joint to target image coords (tx, ty).
   * Mutates poseOffsets in place for smooth, direct manipulation.
   */
  public solveDragIK(
    boneId: string,
    targetNormX: number,
    targetNormY: number,
    poseOffsets: BonePoseOffsets
  ): void {
    const idx = this.bones.findIndex((b) => b.node.id === boneId);
    if (idx < 0) return;

    const targetBone = this.bones[idx];
    // If dragging the root bone, translate the whole character
    if (targetBone.parentIdx < 0) {
      poseOffsets.rootDx = Math.max(-0.35, Math.min(0.35, targetNormX - targetBone.node.x));
      poseOffsets.rootDy = Math.max(-0.35, Math.min(0.35, targetNormY - targetBone.node.y));
      return;
    }

    const aspect = this.imgWidth / Math.max(1, this.imgHeight);
    const tx = targetNormX * aspect;
    const ty = targetNormY;

    // Collect ancestor chain up to 3 joints (excluding root) for natural CCD IK bending
    const chain: number[] = [idx];
    let cur = targetBone.parentIdx;
    while (cur >= 0 && this.bones[cur].parentIdx >= 0 && chain.length < 3) {
      chain.push(cur);
      cur = this.bones[cur].parentIdx;
    }

    // Run 4 quick CCD iterations
    for (let iter = 0; iter < 4; iter++) {
      // Recompute FK with current manual offsets
      const wx = new Float32Array(this.bones.length);
      const wy = new Float32Array(this.bones.length);
      const wa = new Float32Array(this.bones.length);
      for (let i = 0; i < this.bones.length; i++) {
        const b = this.bones[i];
        const r = poseOffsets.rotations[b.node.id] || 0;
        if (b.parentIdx < 0) {
          wx[i] = (b.node.x + poseOffsets.rootDx) * aspect;
          wy[i] = b.node.y + poseOffsets.rootDy;
          wa[i] = r;
        } else {
          const p = b.parentIdx;
          wa[i] = wa[p] + b.restLocalAngle + r;
          wx[i] = wx[p] + Math.cos(wa[i]) * b.restLen;
          wy[i] = wy[p] + Math.sin(wa[i]) * b.restLen;
        }
      }

      for (const jointIdx of chain) {
        const j = this.bones[jointIdx];
        const p = j.parentIdx;
        if (p < 0) continue;
        const pivotX = wx[p];
        const pivotY = wy[p];

        const curAng = Math.atan2(wy[idx] - pivotY, wx[idx] - pivotX);
        const tgtAng = Math.atan2(ty - pivotY, tx - pivotX);
        const diff = normalizeAngle(tgtAng - curAng);

        const prev = poseOffsets.rotations[j.node.id] || 0;
        // Clamp per-joint rotation so mesh never folds inside out
        const next = Math.max(-1.45, Math.min(1.45, prev + diff * 0.65));
        poseOffsets.rotations[j.node.id] = next;
      }
    }
  }

  public imageToCanvas(
    normX: number,
    normY: number,
    panX: number,
    panY: number,
    zoom: number
  ): { x: number; y: number } {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const aspect = this.imgWidth / Math.max(1, this.imgHeight);
    const canvasAspect = cw / Math.max(1, ch);
    const fitScale = 0.84 * zoom;

    let drawW: number;
    let drawH: number;
    if (aspect > canvasAspect) {
      drawW = cw * fitScale;
      drawH = drawW / aspect;
    } else {
      drawH = ch * fitScale;
      drawW = drawH * aspect;
    }
    const left = (cw - drawW) * 0.5 + panX;
    const top = (ch - drawH) * 0.5 + panY;
    return {
      x: left + normX * drawW,
      y: top + normY * drawH,
    };
  }

  public canvasToImage(
    canvasX: number,
    canvasY: number,
    panX: number,
    panY: number,
    zoom: number
  ): { x: number; y: number } {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const aspect = this.imgWidth / Math.max(1, this.imgHeight);
    const canvasAspect = cw / Math.max(1, ch);
    const fitScale = 0.84 * zoom;

    let drawW: number;
    let drawH: number;
    if (aspect > canvasAspect) {
      drawW = cw * fitScale;
      drawH = drawW / aspect;
    } else {
      drawH = ch * fitScale;
      drawW = drawH * aspect;
    }
    const left = (cw - drawW) * 0.5 + panX;
    const top = (ch - drawH) * 0.5 + panY;
    return {
      x: (canvasX - left) / Math.max(1, drawW),
      y: (canvasY - top) / Math.max(1, drawH),
    };
  }

  public getLastWorldBones(): ComputedBoneWorld[] {
    return this.currentWorld;
  }

  public dispose(): void {
    const { gl } = this;
    if (this.texture) gl.deleteTexture(this.texture);
    gl.deleteBuffer(this.posBuffer);
    gl.deleteBuffer(this.uvBuffer);
    gl.deleteBuffer(this.idxBuffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}
