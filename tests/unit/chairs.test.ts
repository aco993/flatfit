import { describe, expect, it } from 'vitest';
import { chairShape } from '../../src/three/furniture/chairs';

describe('dining chairs in 3D', () => {
  it('draws each chair the way the store sells it', () => {
    expect(chairShape('GRÖTÅN Stolica, Tibbleby tamnobež')).toBe('frame');
    expect(chairShape('SANDSBERG Stolica, crna')).toBe('frame');
    expect(chairShape('TOSSBERG Stuhl, Metall schwarz/Gunnared dunkelgrau')).toBe('frame');
    expect(chairShape('KRYLBO Stolica, Tonerud tamnobež')).toBe('padded');
    expect(chairShape('Trpezarijska stolica JONSTRUP asfalt s. tk/natur hrast boja')).toBe('padded');
    expect(chairShape('TEODORES Stolica, plava')).toBe('shell');
    expect(chairShape('GRÖNSTA Stuhl, drinnen/draußen weiß/hellbraun/Holz')).toBe('shell');
    expect(chairShape('PINNTORP Stolica, belo bajcovano/borovina')).toBe('spindle');
    expect(chairShape('HÄGERNÄS sto 118×74 i 4 stolice, borovina (set)')).toBe('spindle');
  });
});
