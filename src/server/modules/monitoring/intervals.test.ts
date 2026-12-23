import { describe, expect, it } from 'vitest';
import { clip, intersect, subtract, total, union } from './intervals.js';

describe('intervals', () => {
  it('union merges overlapping and adjacent ranges', () => {
    expect(
      union([
        [5, 7],
        [1, 3],
        [2, 4],
        [7, 9],
        [10, 10],
      ]),
    ).toEqual([
      [1, 4],
      [5, 9],
    ]);
  });
  it('clip', () => {
    expect(
      clip(
        [
          [0, 10],
          [20, 30],
        ],
        5,
        25,
      ),
    ).toEqual([
      [5, 10],
      [20, 25],
    ]);
  });
  it('intersect', () => {
    expect(
      intersect(
        [
          [0, 10],
          [20, 30],
        ],
        [[5, 25]],
      ),
    ).toEqual([
      [5, 10],
      [20, 25],
    ]);
  });
  it('subtract', () => {
    expect(
      subtract(
        [
          [0, 10],
          [20, 30],
        ],
        [
          [2, 3],
          [5, 22],
          [29, 40],
        ],
      ),
    ).toEqual([
      [0, 2],
      [3, 5],
      [22, 29],
    ]);
    expect(subtract([[0, 10]], [])).toEqual([[0, 10]]);
    expect(subtract([[0, 10]], [[0, 10]])).toEqual([]);
  });
  it('total', () => {
    expect(
      total([
        [0, 2],
        [5, 9],
      ]),
    ).toBe(6);
  });
});
