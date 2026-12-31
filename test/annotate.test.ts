import { describe, expect, it } from 'vitest';
import { dragHandle, fitText, inkOn, markAt, markBox, markHandles, markUnit, moveMark, stepNumber, straighten, type Mark } from '../src/core';

const measure = (s: string) => s.length * 0.5;
const mark = (kind: Mark['kind'], ...pts: [number, number][]): Mark => ({ kind, pts: pts.map(([x, y]) => ({ x, y })), color: '#ef4444', size: 3 });
const at = (marks: Mark[], x: number, y: number) => markAt(marks, { x, y }, 4, 1, measure);

describe('annotations', () => {
  it('sizes follow the image, and long screenshots their width', () => {
    expect(markUnit(4000, 3000)).toBe(markUnit(3000, 4000));
    expect(markUnit(2000, 1500) * 2).toBe(markUnit(4000, 3000));
    expect(markUnit(1080, 4000)).toBe(markUnit(1080, 1920));
    expect(markUnit(20, 20)).toBe(0.6);
  });

  it('finds the topmost mark, on its line only', () => {
    const marks = [mark('rect', [100, 100], [300, 200]), mark('arrow', [0, 0], [400, 400]), mark('ellipse', [500, 100], [600, 200])];
    expect(at(marks, 100, 150)).toBe(0);
    expect(at(marks, 250, 120)).toBe(-1); // inside the box: free
    expect(at(marks, 151, 150)).toBe(1);
    expect(at(marks, 200, 200)).toBe(1); // box and arrow cross here
    expect(at(marks, 500, 150)).toBe(2);
    expect(at(marks, 502, 102)).toBe(-1); // the corner of the ellipse's box
    expect(at([mark('pen', [50, 50])], 52, 50)).toBe(0); // a dot
  });

  it('reshapes by handles, across the opposite corner too', () => {
    const r = mark('rect', [100, 100], [300, 200]);
    for (let h = 0; h < 4; h++) {
      const b = markBox(dragHandle(r, h, { x: 400, y: 400 }), 1, measure), fixed = markHandles(r)[(h + 2) % 4]!;
      expect([b.w, b.h].map((v) => Math.round(v - 3.1))).toEqual([400 - fixed.x, 400 - fixed.y]);
    }
    const a = mark('arrow', [0, 0], [100, 0]);
    expect(dragHandle(a, 0, { x: 5, y: 5 }).pts).toEqual([{ x: 5, y: 5 }, { x: 100, y: 0 }]);
    expect(dragHandle(a, 1, { x: 5, y: 5 }).pts).toEqual([{ x: 0, y: 0 }, { x: 5, y: 5 }]);
  });

  it('Shift gives squares and 45° lines', () => {
    expect(straighten({ x: 10, y: 10 }, { x: 0, y: 40 }, 'rect')).toEqual({ x: -20, y: 40 });
    expect(straighten({ x: 0, y: 0 }, { x: 100, y: 8 }, 'arrow').y).toBeCloseTo(0);
    const d = straighten({ x: 0, y: 0 }, { x: 100, y: 90 }, 'arrow');
    expect(d.x).toBeCloseTo(d.y);
  });

  it('marks stay reachable, and text is pushed back inside', () => {
    const b = markBox(moveMark(mark('step', [50, 50]), 9999, -9999, 400, 300, 1, measure), 1, measure);
    expect([b.x + b.w / 2, b.y + b.h / 2]).toEqual([400, 0]);
    const t = markBox(fitText({ ...mark('text', [390, 295]), text: 'hello\nworld!', plate: true }, 400, 300, 1, measure), 1, measure);
    expect(t.x + t.w).toBeCloseTo(400); expect(t.y + t.h).toBeCloseTo(300);
    expect(fitText({ ...mark('text', [390, 10]), text: 'x'.repeat(200) }, 400, 300, 1, measure).pts[0]!.x).toBe(0); // too long: from the left edge
  });

  it('numbers steps by order and picks readable ink', () => {
    const m = [mark('step', [0, 0]), mark('arrow', [0, 0], [1, 1]), mark('step', [0, 0]), mark('step', [0, 0])];
    expect([0, 2, 3].map((i) => stepNumber(m, i))).toEqual([1, 2, 3]);
    expect(stepNumber(m.slice(1), 1)).toBe(1);
    expect(['#000000', '#ef4444', '#2563eb'].map(inkOn)).toEqual(['#ffffff', '#ffffff', '#ffffff']);
    expect(['#ffffff', '#facc15'].map(inkOn)).toEqual(['#111111', '#111111']);
  });
});
