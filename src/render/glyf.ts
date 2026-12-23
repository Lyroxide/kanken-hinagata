export interface GlyphShape {
  contours: number;
  points: number;
  /** Font units, y up. */
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

interface Point {
  x: number;
  y: number;
  onCurve: boolean;
}

const ON_CURVE = 1;
const X_SHORT = 2;
const Y_SHORT = 4;
const REPEAT = 8;
const X_SAME_OR_POSITIVE = 16;
const Y_SAME_OR_POSITIVE = 32;
const HEADER_LENGTH = 10;

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Undefined for a glyph without ink, whose entry is empty. */
export function shapeOf(outline: Uint8Array): GlyphShape | undefined {
  if (!outline.length) return undefined;
  const view = viewOf(outline);
  const contours = view.getInt16(0);
  return {
    contours,
    points: view.getUint16(HEADER_LENGTH + 2 * (contours - 1)) + 1,
    xMin: view.getInt16(2),
    yMin: view.getInt16(4),
    xMax: view.getInt16(6),
    yMax: view.getInt16(8),
  };
}

/** The outline as SVG path data in font units, turned over so that y points down. */
export function svgPathOf(outline: Uint8Array): string {
  return contoursOf(outline).map(contourPath).join('');
}

function contoursOf(outline: Uint8Array): Point[][] {
  const shape = shapeOf(outline);
  if (!shape) return [];
  const view = viewOf(outline);
  const ends = Array.from({ length: shape.contours }, (_, i) => view.getUint16(HEADER_LENGTH + 2 * i) + 1);
  let at = HEADER_LENGTH + 2 * shape.contours;
  at += 2 + view.getUint16(at);

  const flags: number[] = [];
  while (flags.length < shape.points) {
    const flag = outline[at++];
    for (let times = flag & REPEAT ? outline[at++] + 1 : 1; times > 0; times--) flags.push(flag);
  }
  const coordinates = (short: number, sameOrPositive: number): number[] => {
    let value = 0;
    return flags.map((flag) => {
      if (flag & short) {
        value += flag & sameOrPositive ? outline[at] : -outline[at];
        at += 1;
      } else if (!(flag & sameOrPositive)) {
        value += view.getInt16(at);
        at += 2;
      }
      return value;
    });
  };
  const xs = coordinates(X_SHORT, X_SAME_OR_POSITIVE);
  const ys = coordinates(Y_SHORT, Y_SAME_OR_POSITIVE);
  const points = flags.map((flag, i) => ({ x: xs[i], y: -ys[i], onCurve: (flag & ON_CURVE) !== 0 }));
  return ends.map((end, i) => points.slice(ends[i - 1] ?? 0, end));
}

const middle = (p: Point, q: Point): Point => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, onCurve: true });

/** Relative commands, which are shorter; between two control points lies an implied point on the curve. */
function contourPath(points: Point[]): string {
  if (points.length < 2) return '';
  const first = points.findIndex((p) => p.onCurve);
  const start = first < 0 ? middle(points.at(-1)!, points[0]) : points[first];
  const rest = first < 0 ? points : [...points.slice(first + 1), ...points.slice(0, first)];

  let path = `M${start.x} ${start.y}`;
  let pen = start;
  let control: Point | undefined;
  const curveTo = (via: Point, to: Point) => {
    path += `q${via.x - pen.x} ${via.y - pen.y} ${to.x - pen.x} ${to.y - pen.y}`;
    pen = to;
  };
  for (const point of rest) {
    if (point.onCurve) {
      if (control) curveTo(control, point);
      else {
        path += `l${point.x - pen.x} ${point.y - pen.y}`;
        pen = point;
      }
      control = undefined;
    } else {
      if (control) curveTo(control, middle(control, point));
      control = point;
    }
  }
  if (control) curveTo(control, start);
  return `${path}z`;
}
