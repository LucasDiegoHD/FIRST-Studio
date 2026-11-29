import type {
  FieldZone,
  RobotBorderSide,
  ZonePoint,
  ZoneShape,
} from "../schema/ciprix-project";
import {
  clamp,
  getRebuilt2026Landmarks,
  isPointInShape,
  isPointInZone,
  mirrorShape,
  type FieldRect,
} from "./rebuilt-2026";

export interface FieldSnapEdge {
  a: ZonePoint;
  b: ZonePoint;
  /** Outward unit normal pointing from the obstacle/wall into drivable space. */
  normal: ZonePoint;
  label: string;
  allowedSide?: RobotBorderSide;
}

export interface BumperMagnetSnapParams {
  anchor: ZonePoint;
  rotationRad: number;
  halfL: number;
  halfW: number;
  edges: FieldSnapEdge[];
  rangeMeters?: number;
  clearanceMeters?: number;
  angleSnapDeg?: number;
}

export interface BumperMagnetSnapResult {
  snapped: boolean;
  anchor: ZonePoint;
  rotationRad: number;
  angleSnapped: boolean;
  side?: Exclude<RobotBorderSide, "any">;
  bumperSegment?: [ZonePoint, ZonePoint];
  edgeSegment?: [ZonePoint, ZonePoint];
  targetLabel?: string;
}

export interface TrajectoryCollision {
  id: string;
  label: string;
  kind: "forbidden" | "obstacle";
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function normalizeAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function rectSnapEdges(
  r: FieldRect,
  label: string,
  fieldL: number,
  fieldW: number,
  allowedSide?: RobotBorderSide,
): FieldSnapEdge[] {
  const minX = Math.min(r.x1, r.x2);
  const maxX = Math.max(r.x1, r.x2);
  const minY = Math.min(r.y1, r.y2);
  const maxY = Math.max(r.y1, r.y2);
  const out: FieldSnapEdge[] = [];
  if (minX > 0.05) {
    out.push({
      a: { x: minX, y: minY },
      b: { x: minX, y: maxY },
      normal: { x: -1, y: 0 },
      label,
      allowedSide,
    });
  }
  if (maxX < fieldL - 0.05) {
    out.push({
      a: { x: maxX, y: minY },
      b: { x: maxX, y: maxY },
      normal: { x: 1, y: 0 },
      label,
      allowedSide,
    });
  }
  if (minY > 0.05) {
    out.push({
      a: { x: minX, y: minY },
      b: { x: maxX, y: minY },
      normal: { x: 0, y: -1 },
      label,
      allowedSide,
    });
  }
  if (maxY < fieldW - 0.05) {
    out.push({
      a: { x: minX, y: maxY },
      b: { x: maxX, y: maxY },
      normal: { x: 0, y: 1 },
      label,
      allowedSide,
    });
  }
  return out;
}

function polygonSnapEdges(
  vertices: ZonePoint[],
  label: string,
  allowedSide?: RobotBorderSide,
): FieldSnapEdge[] {
  if (vertices.length < 3) return [];
  let signedArea2 = 0;
  for (let i = 0; i < vertices.length; i += 1) {
    const p1 = vertices[i];
    const p2 = vertices[(i + 1) % vertices.length];
    signedArea2 += p1.x * p2.y - p2.x * p1.y;
  }
  const ccwSign = signedArea2 >= 0 ? 1 : -1;
  const out: FieldSnapEdge[] = [];
  for (let i = 0; i < vertices.length; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;
    // For CCW vertices, outward normal is (dy, -dx)/len; invert for CW.
    const normal = {
      x: (ccwSign * dy) / len,
      y: (ccwSign * -dx) / len,
    };
    out.push({ a, b, normal, label, allowedSide });
  }
  return out;
}

function shapeSnapEdges(
  shape: ZoneShape,
  label: string,
  fieldL: number,
  fieldW: number,
  allowedSide?: RobotBorderSide,
): FieldSnapEdge[] {
  if (shape.kind === "rectangle") {
    return rectSnapEdges(shape, label, fieldL, fieldW, allowedSide);
  }
  if (shape.kind === "polygon") {
    return polygonSnapEdges(shape.vertices, label, allowedSide);
  }
  const verts: ZonePoint[] = [];
  const segs = 12;
  for (let i = 0; i < segs; i += 1) {
    const ang = (2 * Math.PI * i) / segs;
    verts.push({
      x: shape.cx + shape.radius * Math.cos(ang),
      y: shape.cy + shape.radius * Math.sin(ang),
    });
  }
  return polygonSnapEdges(verts, label, allowedSide);
}

/** Builds all snappable border segments for field walls, REBUILT elements, and magnet zones. */
export function getFieldSnapEdges(
  fieldL: number,
  fieldW: number,
  zones: FieldZone[] = [],
): FieldSnapEdge[] {
  const edges: FieldSnapEdge[] = [
    { a: { x: 0, y: 0 }, b: { x: fieldL, y: 0 }, normal: { x: 0, y: 1 }, label: "Parede Sul" },
    {
      a: { x: 0, y: fieldW },
      b: { x: fieldL, y: fieldW },
      normal: { x: 0, y: -1 },
      label: "Parede Norte",
    },
    { a: { x: 0, y: 0 }, b: { x: 0, y: fieldW }, normal: { x: 1, y: 0 }, label: "Parede Azul" },
    {
      a: { x: fieldL, y: 0 },
      b: { x: fieldL, y: fieldW },
      normal: { x: -1, y: 0 },
      label: "Parede Vermelha",
    },
  ];

  const lm = getRebuilt2026Landmarks(fieldL, fieldW);
  edges.push(
    ...rectSnapEdges(lm.blueHub, "Hub Azul", fieldL, fieldW),
    ...rectSnapEdges(lm.redHub, "Hub Vermelho", fieldL, fieldW),
    ...rectSnapEdges(lm.blueTower, "Tower Azul", fieldL, fieldW),
    ...rectSnapEdges(lm.redTower, "Tower Vermelho", fieldL, fieldW),
    ...rectSnapEdges(lm.blueDepot, "Depot Azul", fieldL, fieldW),
    ...rectSnapEdges(lm.redDepot, "Depot Vermelho", fieldL, fieldW),
    ...rectSnapEdges(lm.blueOutpost, "Outpost Azul", fieldL, fieldW),
    ...rectSnapEdges(lm.redOutpost, "Outpost Vermelho", fieldL, fieldW),
  );

  for (const z of zones) {
    if (z.type !== "magnet") continue;
    edges.push(...shapeSnapEdges(z.shape, z.name, fieldL, fieldW, z.magnetSide));
    if (z.mirror !== "none") {
      edges.push(
        ...shapeSnapEdges(
          mirrorShape(z.shape, z.mirror, fieldL, fieldW),
          `${z.name} (Red)`,
          fieldL,
          fieldW,
          z.magnetSide,
        ),
      );
    }
  }

  return edges;
}

type RobotSideDef = {
  side: Exclude<RobotBorderSide, "any">;
  angleOffset: number;
  sideDepth: number;
  halfSpan: number;
};

function computeBumperSegment(
  anchor: ZonePoint,
  rotRad: number,
  side: Exclude<RobotBorderSide, "any">,
  halfL: number,
  halfW: number,
): [ZonePoint, ZonePoint] {
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  const u = { x: c, y: s };
  const v = { x: -s, y: c };

  if (side === "front") {
    return [
      { x: anchor.x + halfL * u.x - halfW * v.x, y: anchor.y + halfL * u.y - halfW * v.y },
      { x: anchor.x + halfL * u.x + halfW * v.x, y: anchor.y + halfL * u.y + halfW * v.y },
    ];
  }
  if (side === "back") {
    return [
      { x: anchor.x - halfL * u.x - halfW * v.x, y: anchor.y - halfL * u.y - halfW * v.y },
      { x: anchor.x - halfL * u.x + halfW * v.x, y: anchor.y - halfL * u.y + halfW * v.y },
    ];
  }
  if (side === "left") {
    return [
      { x: anchor.x - halfL * u.x + halfW * v.x, y: anchor.y - halfL * u.y + halfW * v.y },
      { x: anchor.x + halfL * u.x + halfW * v.x, y: anchor.y + halfL * u.y + halfW * v.y },
    ];
  }
  return [
    { x: anchor.x - halfL * u.x - halfW * v.x, y: anchor.y - halfL * u.y - halfW * v.y },
    { x: anchor.x + halfL * u.x - halfW * v.x, y: anchor.y + halfL * u.y - halfW * v.y },
  ];
}

/**
 * Snaps the closest robot bumper border side to field walls, REBUILT elements, or magnet zones
 * within `rangeMeters` (default 0.15 m), leaving `clearanceMeters` (default 0.02 m) and aligning
 * rotation if within `angleSnapDeg` (default 10°).
 */
export function snapWaypointToFieldEdges({
  anchor,
  rotationRad,
  halfL,
  halfW,
  edges,
  rangeMeters = 0.15,
  clearanceMeters = 0.02,
  angleSnapDeg = 10,
}: BumperMagnetSnapParams): BumperMagnetSnapResult {
  const angleSnapRad = (angleSnapDeg * Math.PI) / 180;
  const sideDefs: RobotSideDef[] = [
    { side: "front", angleOffset: 0, sideDepth: halfL, halfSpan: halfW },
    { side: "back", angleOffset: Math.PI, sideDepth: halfL, halfSpan: halfW },
    { side: "left", angleOffset: Math.PI / 2, sideDepth: halfW, halfSpan: halfL },
    { side: "right", angleOffset: -Math.PI / 2, sideDepth: halfW, halfSpan: halfL },
  ];

  let bestScore = Infinity;
  let bestCandidate: BumperMagnetSnapResult | null = null;

  for (const edge of edges) {
    const ex = edge.b.x - edge.a.x;
    const ey = edge.b.y - edge.a.y;
    const edgeLen = Math.hypot(ex, ey);
    if (edgeLen < 1e-4) continue;
    const t = { x: ex / edgeLen, y: ey / edgeLen };
    const n = edge.normal;
    const targetNormalAngle = Math.atan2(-n.y, -n.x);
    const minOverlap = Math.min(0.08, edgeLen * 0.45);

    const projCenter = (anchor.x - edge.a.x) * t.x + (anchor.y - edge.a.y) * t.y;
    const distCenterAlongN = (anchor.x - edge.a.x) * n.x + (anchor.y - edge.a.y) * n.y;

    for (const sd of sideDefs) {
      if (edge.allowedSide && edge.allowedSide !== "any" && edge.allowedSide !== sd.side) {
        continue;
      }

      const sideAngle = normalizeAngleRad(rotationRad + sd.angleOffset);
      const delta = normalizeAngleRad(targetNormalAngle - sideAngle);
      const absDelta = Math.abs(delta);

      if (absDelta <= angleSnapRad) {
        const overlap =
          Math.min(projCenter + sd.halfSpan, edgeLen) - Math.max(projCenter - sd.halfSpan, 0);
        if (overlap < minOverlap) continue;

        const gap = distCenterAlongN - sd.sideDepth;
        if (gap < -0.12 || gap > rangeMeters) continue;

        const shift = clearanceMeters - gap;
        const snappedAnchor = {
          x: round3(anchor.x + shift * n.x),
          y: round3(anchor.y + shift * n.y),
        };
        const snappedRot = normalizeAngleRad(rotationRad + delta);
        const score = Math.abs(gap) + absDelta * 0.05;
        if (score < bestScore) {
          bestScore = score;
          bestCandidate = {
            snapped: true,
            anchor: snappedAnchor,
            rotationRad: snappedRot,
            angleSnapped: true,
            side: sd.side,
            bumperSegment: computeBumperSegment(snappedAnchor, snappedRot, sd.side, halfL, halfW),
            edgeSegment: [edge.a, edge.b],
            targetLabel: edge.label,
          };
        }
      } else {
        const nSide = { x: Math.cos(sideAngle), y: Math.sin(sideAngle) };
        const facingDot = nSide.x * -n.x + nSide.y * -n.y;
        if (facingDot <= 0.25) continue;

        const [p1, p2] = computeBumperSegment(anchor, rotationRad, sd.side, halfL, halfW);
        const t1 = (p1.x - edge.a.x) * t.x + (p1.y - edge.a.y) * t.y;
        const t2 = (p2.x - edge.a.x) * t.x + (p2.y - edge.a.y) * t.y;
        const overlap = Math.min(Math.max(t1, t2), edgeLen) - Math.max(Math.min(t1, t2), 0);
        if (overlap < -0.05) continue;

        const d1 = (p1.x - edge.a.x) * n.x + (p1.y - edge.a.y) * n.y;
        const d2 = (p2.x - edge.a.x) * n.x + (p2.y - edge.a.y) * n.y;
        const minGap = Math.min(d1, d2);
        if (minGap < -0.12 || minGap > rangeMeters) continue;

        const shift = clearanceMeters - minGap;
        const snappedAnchor = {
          x: round3(anchor.x + shift * n.x),
          y: round3(anchor.y + shift * n.y),
        };
        const score = Math.abs(minGap) + 0.08;
        if (score < bestScore) {
          bestScore = score;
          bestCandidate = {
            snapped: true,
            anchor: snappedAnchor,
            rotationRad,
            angleSnapped: false,
            side: sd.side,
            bumperSegment: computeBumperSegment(snappedAnchor, rotationRad, sd.side, halfL, halfW),
            edgeSegment: [edge.a, edge.b],
            targetLabel: edge.label,
          };
        }
      }
    }
  }

  return (
    bestCandidate ?? {
      snapped: false,
      anchor,
      rotationRad,
      angleSnapped: false,
    }
  );
}

/** Detects collisions along a Blue-alliance path with forbidden zones and solid REBUILT structures. */
export function detectTrajectoryCollisions(
  states: { x: number; y: number }[],
  zones: FieldZone[],
  fieldL: number,
  fieldW: number,
): TrajectoryCollision[] {
  if (states.length === 0) return [];
  const landmarks = getRebuilt2026Landmarks(fieldL, fieldW);
  const obstacles: { id: string; label: string; rect: FieldRect }[] = [
    { id: "obs-blue-hub", label: "Hub Azul", rect: landmarks.blueHub },
    { id: "obs-red-hub", label: "Hub Vermelho", rect: landmarks.redHub },
    { id: "obs-blue-tower", label: "Tower Azul", rect: landmarks.blueTower },
    { id: "obs-red-tower", label: "Tower Vermelho", rect: landmarks.redTower },
  ];
  const forbiddenZones = zones.filter((z) => z.type === "forbidden");

  const found = new Map<string, TrajectoryCollision>();
  for (const pt of states) {
    for (const z of forbiddenZones) {
      if (found.has(`z-${z.id}`)) continue;
      if (isPointInZone(z, pt, "Blue", fieldL, fieldW)) {
        found.set(`z-${z.id}`, {
          id: `z-${z.id}`,
          label: z.name,
          kind: "forbidden",
        });
      }
    }
    for (const obs of obstacles) {
      if (found.has(obs.id)) continue;
      const minX = Math.min(obs.rect.x1, obs.rect.x2);
      const maxX = Math.max(obs.rect.x1, obs.rect.x2);
      const minY = Math.min(obs.rect.y1, obs.rect.y2);
      const maxY = Math.max(obs.rect.y1, obs.rect.y2);
      if (pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY) {
        found.set(obs.id, {
          id: obs.id,
          label: obs.label,
          kind: "obstacle",
        });
      }
    }
  }
  return Array.from(found.values());
}

function shapeBounds(shape: ZoneShape): FieldRect {
  if (shape.kind === "rectangle") {
    return {
      x1: Math.min(shape.x1, shape.x2),
      y1: Math.min(shape.y1, shape.y2),
      x2: Math.max(shape.x1, shape.x2),
      y2: Math.max(shape.y1, shape.y2),
    };
  }
  if (shape.kind === "circle") {
    return {
      x1: shape.cx - shape.radius,
      y1: shape.cy - shape.radius,
      x2: shape.cx + shape.radius,
      y2: shape.cy + shape.radius,
    };
  }
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const v of shape.vertices) {
    x1 = Math.min(x1, v.x);
    y1 = Math.min(y1, v.y);
    x2 = Math.max(x2, v.x);
    y2 = Math.max(y2, v.y);
  }
  return { x1, y1, x2, y2 };
}

/** Approximate overlap check between two Blue-origin zone shapes via bounding-box intersection grid. */
export function shapesOverlapApprox(a: ZoneShape, b: ZoneShape): boolean {
  const ba = shapeBounds(a);
  const bb = shapeBounds(b);
  const ox1 = Math.max(ba.x1, bb.x1);
  const oy1 = Math.max(ba.y1, bb.y1);
  const ox2 = Math.min(ba.x2, bb.x2);
  const oy2 = Math.min(ba.y2, bb.y2);
  if (ox2 < ox1 - 1e-4 || oy2 < oy1 - 1e-4) return false;

  const steps = 6;
  for (let i = 0; i <= steps; i += 1) {
    const x = clamp(ox1 + ((ox2 - ox1) * i) / steps, ox1, ox2);
    for (let j = 0; j <= steps; j += 1) {
      const y = clamp(oy1 + ((oy2 - oy1) * j) / steps, oy1, oy2);
      if (isPointInShape(a, { x, y }) && isPointInShape(b, { x, y })) {
        return true;
      }
    }
  }
  return false;
}
