import { describe, expect, it } from 'vitest';
import { ctcDecode, dbBoxes, detSize, joinParagraph, linesToText, minAreaRect, onnxMetadata, rectQuad, recTensor, type OcrLine } from '../src/core/ocr';
import type { Quad } from '../src/core/scan';

const box = (x: number, y: number, w: number, h: number): Quad => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

describe('ocr geometry', () => {
  it('detection size is a multiple of 32 within range', () => {
    expect(detSize(4000, 3000)).toEqual({ width: 1600, height: 1216 });
    expect(detSize(320, 100)).toEqual({ width: 640, height: 192 });
    expect(detSize(1000, 20)).toEqual({ width: 992, height: 32 });
  });

  it('min-area rect of a rotated rectangle, long side pointing right', () => {
    const a = (20 * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
    const pts = [];
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 4; j++) {
      const u = (i / 10) * 100 - 50, v = (j / 4) * 20 - 10;
      pts.push({ x: 200 + u * ux - v * uy, y: 100 + u * uy + v * ux });
    }
    const r = minAreaRect(pts);
    expect(r.w).toBeCloseTo(100, 3);
    expect(r.h).toBeCloseTo(20, 3);
    expect(r.ux).toBeCloseTo(ux, 3);
    expect(r.uy).toBeCloseTo(uy, 3);
    expect(r.cx).toBeCloseTo(200, 3);
    const q = rectQuad(r);
    expect(q[0].x).toBeLessThan(q[1].x); // top-left before top-right
    expect(q[0].y).toBeLessThan(q[3].y); // top above bottom
  });

  it('a tall rectangle still gets its long side as width', () => {
    const r = minAreaRect([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 50 }, { x: 0, y: 50 }]);
    expect(r.w).toBeCloseTo(50);
    expect(r.h).toBeCloseTo(10);
    expect(r.ux).toBeGreaterThanOrEqual(0);
  });
});

describe('ocr detection post-processing', () => {
  it('finds text regions, grows them and drops weak ones', () => {
    const w = 200, h = 100, p = new Float32Array(w * h);
    const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) p[y * w + x] = v;
    };
    fill(10, 10, 110, 20, 0.9); // line 1: 100×10
    fill(10, 40, 60, 48, 0.8); // line 2: 50×8
    fill(150, 70, 190, 80, 0.4); // above thresh, below box threshold → dropped
    fill(150, 10, 152, 12, 0.9); // tiny → dropped
    const boxes = dbBoxes(p, w, h).sort((a, b) => a.rect.cy - b.rect.cy);
    expect(boxes).toHaveLength(2);
    const [a, b] = boxes;
    // unclip: d = 100·10·1.5 / (2·110) ≈ 6.8
    expect(a!.rect.w).toBeCloseTo(100 + 2 * (1000 * 1.5) / 220, 1);
    expect(a!.rect.h).toBeCloseTo(10 + 2 * (1000 * 1.5) / 220, 1);
    expect(a!.rect.cx).toBeCloseTo(60, 1);
    expect(a!.rect.cy).toBeCloseTo(15, 1);
    expect(b!.score).toBeCloseTo(0.8, 5);
  });
});

describe('ocr recognition', () => {
  it('CTC decoding merges repeats and drops blanks', () => {
    const chars = ['a', 'b', '中'];
    const classes = chars.length + 2; // blank + chars + space
    // steps: a a blank a b b space 中 blank
    const seq = [1, 1, 0, 1, 2, 2, 4, 3, 0];
    const probs = new Float32Array(seq.length * classes);
    seq.forEach((c, t) => { probs[t * classes + c] = 0.9; });
    const r = ctcDecode(probs, seq.length, classes, [...chars, ' ']);
    expect(r.text).toBe('aab 中');
    expect(r.score).toBeCloseTo(0.9, 5);
  });

  it('puts back a dropped space where the space class has some probability', () => {
    const chars = [...'abcdefghijklmnopqrstuvwxyz', ' '], classes = chars.length + 1, sp = classes - 1;
    // "meetingnotes" with letters 3 steps apart; the space class reaches 0.2 only between g and n.
    const hits = [...'meetingnotes'].map((ch, i) => [i * 3, chars.indexOf(ch) + 1] as const);
    const steps = 40, probs = new Float32Array(steps * classes);
    for (let t = 0; t < steps; t++) probs[t * classes] = 0.5;
    for (const [t, c] of hits) probs[t * classes + c] = 0.9;
    probs[19 * classes + sp] = 0.2; // between "g" (t=18) and "n" (t=21)
    probs[4 * classes + sp] = 0.03; // noise inside "meeting": ignored
    expect(ctcDecode(probs, steps, classes, chars).text).toBe('meeting notes');
  });

  it('crops a line to 48 px high, padded to at least 320 wide', () => {
    const W = 100, H = 40, data = new Uint8ClampedArray(W * H * 4).fill(255);
    const t = recTensor({ data, width: W, height: H }, box(10, 10, 80, 20))!;
    expect(t.width).toBe(320);
    expect(t.data.length).toBe(3 * 48 * 320);
    expect(t.data[0]).toBeCloseTo(1); // white → +1
    expect(t.data[48 * 320 - 1]).toBe(0); // padding
  });
});

describe('ocr layout', () => {
  it('orders lines into rows and joins pieces', () => {
    const l = (q: Quad, text: string): OcrLine => ({ quad: q, text, score: 1 });
    const text = linesToText([
      l(box(300, 102, 100, 20), 'Value'),
      l(box(10, 200, 300, 20), 'Second row'),
      l(box(10, 100, 120, 20), 'Name:'),
      l(box(135, 101, 60, 20), '张三'),
    ]);
    expect(text).toBe('Name:张三 Value\nSecond row');
  });
});

describe('ocr paragraph breaks', () => {
  it('a larger vertical gap becomes a blank line', () => {
    const l = (y: number, text: string): OcrLine => ({ quad: box(10, y, 200, 20), text, score: 1 });
    expect(linesToText([l(0, 'a'), l(30, 'b'), l(60, 'c'), l(130, 'd'), l(160, 'e')])).toBe('a\nb\nc\n\nd\ne');
  });
});

describe('ocr paragraphs', () => {
  it('joins CJK without spaces, Latin with spaces, and rejoins hyphenated words', () => {
    expect(joinParagraph('第一条 甲方应当\n按时支付租金。\nThe tenant agrees to pay the\nrent on the first day of each\nmon-\nth.')).toBe(
      '第一条 甲方应当按时支付租金。The tenant agrees to pay the rent on the first day of each month.');
    expect(joinParagraph('one\ntwo\n\nthree')).toBe('one two\n\nthree');
  });
});

describe('onnx metadata', () => {
  it('reads metadata_props without a protobuf library', () => {
    const enc = new TextEncoder();
    const field = (n: number, body: Uint8Array) => {
      const len: number[] = [];
      let v = body.length;
      do { len.push((v & 0x7f) | (v > 0x7f ? 0x80 : 0)); v >>= 7; } while (v);
      return new Uint8Array([(n << 3) | 2, ...len, ...body]);
    };
    const kv = (k: string, v: string) => field(14, new Uint8Array([...field(1, enc.encode(k)), ...field(2, enc.encode(v))]));
    const chars = Array.from({ length: 200 }, (_, i) => String.fromCharCode(0x4e00 + i)).join('\n');
    const bytes = new Uint8Array([
      0x08, 0x07, // ir_version varint
      ...field(7, new Uint8Array(300)), // graph (skipped)
      ...kv('character', chars),
      ...kv('shape', '[3, 48, 320]'),
    ]);
    const m = onnxMetadata(bytes);
    expect(m.character!.split('\n')).toHaveLength(200);
    expect(m.shape).toBe('[3, 48, 320]');
  });
});
