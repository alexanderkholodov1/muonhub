/** Orthographic drawing of tilted plates (spec 0102 FR3): x across, y deep, z up, in cm. */
export interface Plate3D {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Side of the square active area, and thickness. */
  readonly side: number;
  readonly thickness: number;
  /** Rotation about x, as in the assembly's side view. */
  readonly tiltDeg: number;
}

export interface Face {
  readonly id: string;
  readonly points: readonly (readonly [number, number])[];
  /** Larger is nearer. */
  readonly depth: number;
  /** 0 to 1: how much the face looks at the viewer. */
  readonly light: number;
}

type V = readonly [number, number, number];
const RAD = Math.PI / 180;

/** Screen x (right), screen y (up) and nearness of a point seen from `yaw`, `pitch` (degrees). */
export function project([x, y, z]: V, yaw: number, pitch: number): V {
  const [a, b] = [yaw * RAD, pitch * RAD];
  const across = x * Math.cos(a) + y * Math.sin(a);
  const away = -x * Math.sin(a) + y * Math.cos(a);
  return [across, z * Math.cos(b) + away * Math.sin(b), z * Math.sin(b) - away * Math.cos(b)];
}

const QUADS = [
  [0, 1, 3, 2],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 3, 7, 5],
] as const;

export function facesOf(plates: readonly Plate3D[], yaw: number, pitch: number): Face[] {
  return plates
    .flatMap((p) => {
      const [c, s] = [Math.cos(p.tiltDeg * RAD), Math.sin(p.tiltDeg * RAD)];
      const corners = Array.from({ length: 8 }, (_, i) => {
        const [dx, dy, dz] = [
          (((i >> 2) & 1) - 0.5) * p.side,
          (((i >> 1) & 1) - 0.5) * p.side,
          ((i & 1) - 0.5) * p.thickness,
        ];
        return project([p.x + dx, p.y + dy * c - dz * s, p.z + dy * s + dz * c], yaw, pitch);
      });
      const centre = project([p.x, p.y, p.z], yaw, pitch);
      return QUADS.flatMap((q) => {
        const v = q.map((i) => corners[i]!);
        const depth = v.reduce((sum, w) => sum + w[2], 0) / 4;
        // The three hidden faces of a box are those farther than its centre.
        if (depth <= centre[2] + 1e-9) return [];
        const area = Math.abs(
          v.reduce((sum, w, i) => sum + w[0] * v[(i + 1) % 4]![1] - v[(i + 1) % 4]![0] * w[1], 0) /
            2,
        );
        const full =
          Math.hypot(v[0]![0] - v[1]![0], v[0]![1] - v[1]![1], v[0]![2] - v[1]![2]) *
          Math.hypot(v[1]![0] - v[2]![0], v[1]![1] - v[2]![1], v[1]![2] - v[2]![2]);
        return [
          {
            id: p.id,
            points: v.map((w) => [w[0], w[1]] as const),
            depth,
            light: full > 0 ? area / full : 0,
          },
        ];
      });
    })
    .sort((a, b) => a.depth - b.depth);
}
