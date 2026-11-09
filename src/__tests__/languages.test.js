import { describe, it, expect } from 'vitest';
import { matchLang, matchLangItem, tagLang, CAM_CAT, CAM_TITLE, LANGS } from '../languages.js';

describe('matchLang (category names)', () => {
  it('all matches anything', () => expect(matchLang('all', 'whatever')).toBe(true));
  it('hindi', () => {
    ['INDIAN | FHD 2025', 'HINDI | OLD MOVIES', 'BOLLYWOOD | COMEDY', 'ENGLISH | HINDI DUBBED', 'COLORS HINDI', 'SHAH RUKH KHAN | COLLECTION']
      .forEach((n) => expect(matchLang('hindi', n)).toBe(true));
  });
  it('hindi excludes Indian Idol and Indiana Jones', () => {
    expect(matchLang('hindi', 'INDIAN IDOL | 2021')).toBe(false);
    expect(matchLang('hindi', 'INDIANA JONES | COMPLETE COLLECTION')).toBe(false);
  });
  it('english excludes Hindi-dubbed and Indian categories', () => {
    expect(matchLang('english', 'ENGLISH | NETFLIX')).toBe(true);
    expect(matchLang('english', 'ENGLISH | HINDI DUBBED')).toBe(false);
    expect(matchLang('english', 'INDIAN | FHD 2025')).toBe(false);
    expect(matchLang('english', 'INDIANA JONES | COMPLETE COLLECTION')).toBe(true);
  });
  it('south indian and other languages', () => {
    expect(matchLang('tamil', 'TAMIL | 2026')).toBe(true);
    expect(matchLang('telugu', 'ZEE TELUGU')).toBe(true);
    expect(matchLang('malayalam', 'ASIANET')).toBe(true);
    expect(matchLang('bangla', 'ZEE BANGLA')).toBe(true);
    expect(matchLang('urdu', 'PAKISTANI DRAMA')).toBe(true);
    expect(matchLang('turkish', 'TURKISH | 2025')).toBe(true);
    expect(matchLang('tamil', 'TELUGU | 2026')).toBe(false);
  });
  it('every language option has a matcher except "all"', () => {
    LANGS.filter((l) => l.id !== 'all').forEach((l) => expect(l.rx).toBeInstanceOf(RegExp));
  });
});

describe('tagLang (title tags)', () => {
  it('reads a language from brackets', () => {
    expect(tagLang('Hunter - Tootega Nahi, Todega (Hindi)')).toBe('hindi');
    expect(tagLang('Money Heist (HINDI)')).toBe('hindi');
    expect(tagLang('Movie [Tamil]')).toBe('tamil');
  });
  it('maps Bengali to bangla', () => expect(tagLang('Show (Bengali)')).toBe('bangla'));
  it('returns null with no tag', () => {
    expect(tagLang('Plain Title')).toBeNull();
    expect(tagLang('Hindi Medium')).toBeNull(); // not in brackets
  });
});

describe('matchLangItem', () => {
  it('title tag overrides the category', () => {
    expect(matchLangItem('english', 'ENGLISH | AMAZON PRIME', 'Mirzapur (Hindi)')).toBe(false);
    expect(matchLangItem('hindi', 'ENGLISH | AMAZON PRIME', 'Mirzapur (Hindi)')).toBe(true);
  });
  it('without a tag, the category decides', () => {
    expect(matchLangItem('english', 'ENGLISH | AMAZON PRIME', 'The Boys')).toBe(true);
    expect(matchLangItem('hindi', 'ENGLISH | AMAZON PRIME', 'The Boys')).toBe(false);
  });
  it('all always matches', () => expect(matchLangItem('all', 'x', 'y (Hindi)')).toBe(true));
});

describe('CAM detection', () => {
  it('categories', () => {
    expect(CAM_CAT.test('INDIAN | 2026 CAM')).toBe(true);
    expect(CAM_CAT.test('INDIAN | FHD 2026')).toBe(false);
  });
  it('titles', () => {
    expect(CAM_TITLE.test('Ramayana: Rise of a Legend (2026) (Hindi) (CAM)')).toBe(true);
    expect(CAM_TITLE.test('Cameron Diaz Movie')).toBe(false);
    expect(CAM_TITLE.test('Some Film HDTS')).toBe(true);
  });
});
