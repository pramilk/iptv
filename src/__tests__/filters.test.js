import { describe, it, expect } from 'vitest';
import {
  DEFAULT_FILTERS, yearOf, ratingOf, matchYear, isActive, sortItems,
  catAllowed, titleAllowed, isKidsText, isMatureText, sha,
} from '../filters.js';

describe('yearOf', () => {
  it('prefers a valid year field', () => expect(yearOf({ year: '2021', name: 'X (1999)' })).toBe(2021));
  it('falls back to (YYYY) in the title', () => expect(yearOf({ name: 'Wonder Woman 1984 (2020)(4K)' })).toBe(2020));
  it('falls back to releaseDate', () => expect(yearOf({ name: 'Show', releaseDate: '2023-03-23' })).toBe(2023));
  it('returns 0 when unknown', () => expect(yearOf({ name: 'No year here' })).toBe(0));
  it('ignores nonsense year fields', () => expect(yearOf({ year: '12', name: 'A (2010)' })).toBe(2010));
});

describe('ratingOf', () => {
  it('converts the 5-point scale to 10', () => expect(ratingOf({ rating_5based: 4.4 })).toBeCloseTo(8.8));
  it('is 0 for missing/invalid', () => {
    expect(ratingOf({})).toBe(0);
    expect(ratingOf({ rating_5based: 'abc' })).toBe(0);
  });
});

describe('matchYear', () => {
  const at = (y) => ({ name: `T (${y})` });
  it('any matches everything, even unknown years', () => expect(matchYear('any', { name: 'x' })).toBe(true));
  it('exact year', () => {
    expect(matchYear('2025', at(2025))).toBe(true);
    expect(matchYear('2025', at(2024))).toBe(false);
  });
  it('decades and old', () => {
    expect(matchYear('2010s', at(2015))).toBe(true);
    expect(matchYear('2010s', at(2020))).toBe(false);
    expect(matchYear('2000s', at(2009))).toBe(true);
    expect(matchYear('old', at(1995))).toBe(true);
    expect(matchYear('old', at(2000))).toBe(false);
  });
  it('excludes unknown years when a year is chosen', () => expect(matchYear('2025', { name: 'x' })).toBe(false));
});

describe('isActive', () => {
  it('is false for defaults and for content-only changes', () => {
    expect(isActive(DEFAULT_FILTERS)).toBe(false);
    expect(isActive({ ...DEFAULT_FILTERS, content: 'kids' })).toBe(false);
    expect(isActive({ ...DEFAULT_FILTERS, lang: 'tamil' })).toBe(false);
  });
  it('is true for year, rating or sort', () => {
    expect(isActive({ ...DEFAULT_FILTERS, year: '2025' })).toBe(true);
    expect(isActive({ ...DEFAULT_FILTERS, rating: 7 })).toBe(true);
    expect(isActive({ ...DEFAULT_FILTERS, sort: 'name' })).toBe(true);
  });
});

describe('sortItems', () => {
  const list = [
    { x: { name: 'b', added: '10', rating_5based: 3, year: 2001 } },
    { x: { name: 'a', added: '30', rating_5based: 5, year: 1999 } },
    { x: { name: 'c', added: '20', rating_5based: 4, year: 2020 } },
  ];
  const names = (l) => l.map((e) => e.x.name).join('');
  it('default keeps order', () => expect(names(sortItems(list, 'default'))).toBe('bac'));
  it('added: newest first', () => expect(names(sortItems(list, 'added'))).toBe('acb'));
  it('rating: highest first', () => expect(names(sortItems(list, 'rating'))).toBe('acb'));
  it('year: newest first', () => expect(names(sortItems(list, 'year'))).toBe('cba'));
  it('name: A to Z', () => expect(names(sortItems(list, 'name'))).toBe('abc'));
  it('does not mutate the input', () => { sortItems(list, 'name'); expect(names(list)).toBe('bac'); });
});

describe('parental classification', () => {
  it('flags mature category names', () => {
    ['HORROR MOVIES', 'BOLLYWOOD | BEAUTIES', 'ULLU', 'FOR Adults', 'Adult Swim'].forEach((n) => expect(isMatureText(n)).toBe(true));
  });
  it('does not flag ordinary names', () => {
    ['ENGLISH | FHD 2025', 'KIDS | MOVIES', 'INDIAN | GENERAL'].forEach((n) => expect(isMatureText(n)).toBe(false));
  });
  it('flags kids names', () => {
    ['KIDS | MOVIES', 'CBeebies', 'Nickelodeon', 'Disney+', 'INDIA | KIDS'].forEach((n) => expect(isKidsText(n)).toBe(true));
  });
  it('catAllowed per mode', () => {
    expect(catAllowed('all', 'HORROR MOVIES')).toBe(true);
    expect(catAllowed('no18', 'HORROR MOVIES')).toBe(false);
    expect(catAllowed('no18', 'ENGLISH | FHD 2025')).toBe(true);
    expect(catAllowed('kids', 'KIDS | MOVIES')).toBe(true);
    expect(catAllowed('kids', 'ENGLISH | FHD 2025')).toBe(false);
  });
  it('titleAllowed hides mature titles unless mode is all', () => {
    expect(titleAllowed('all', 'Some XXX title')).toBe(true);
    expect(titleAllowed('no18', 'Some XXX title')).toBe(false);
    expect(titleAllowed('kids', 'Finding Nemo')).toBe(true);
  });
});

describe('sha', () => {
  it('is deterministic and input-sensitive', async () => {
    expect(await sha('1234')).toBe(await sha('1234'));
    expect(await sha('1234')).not.toBe(await sha('1235'));
    expect(await sha('1234')).toMatch(/^[0-9a-f]{64}$/);
  });
});
