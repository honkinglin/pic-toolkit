import { describe, expect, it } from 'vitest';
import { baseName } from '../src/names';

describe('baseName', () => {
  it('strips query, extension and unsafe characters', () => {
    expect(baseName('https://cdn.example.com/a/b/photo.jpg?w=200#x')).toBe('photo');
    expect(baseName('https://x.com/%E7%8C%AB%20cat.webp')).toBe('猫 cat');
    expect(baseName('https://x.com/a:b*c.png')).toBe('a_b_c');
    expect(baseName('https://x.com/archive.tar.gz')).toBe('archive.tar');
  });
  it('falls back to "image"', () => {
    expect(baseName('data:image/png;base64,AAAA')).toBe('image');
    expect(baseName('blob:https://x.com/1234')).toBe('image');
    expect(baseName('https://x.com/')).toBe('image');
    expect(baseName('not a url')).toBe('image');
  });
});
