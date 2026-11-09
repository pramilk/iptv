// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { isMatureText, catAllowed, setAdultWords, getAdultWords, parseWords } from '../filters.js';
import { topicOf } from '../liveGroups.js';

beforeEach(() => { localStorage.clear(); setAdultWords([]); });

describe('custom adult words', () => {
  it('parses comma / line separated words, lower-cased and de-duplicated', () => {
    expect(parseWords(' Late Night,\nmature, LATE NIGHT ,,')).toEqual(['late night', 'mature']);
  });
  it('nothing extra is blocked by default', () => {
    expect(isMatureText('Moonlight Specials')).toBe(false);
  });
  it('a custom word marks titles and categories as mature, and Hide 18+ hides them', () => {
    setAdultWords(['moonlight']);
    expect(getAdultWords()).toEqual(['moonlight']);
    expect(isMatureText('Moonlight Specials')).toBe(true);
    expect(catAllowed('no18', 'MOONLIGHT | CHANNELS')).toBe(false);
    expect(catAllowed('all', 'MOONLIGHT | CHANNELS')).toBe(true);
  });
  it('a custom word also puts a live category under the Adult topic', () => {
    expect(topicOf('MOONLIGHT | CHANNELS')).toBe('other');
    setAdultWords(['moonlight']);
    expect(topicOf('MOONLIGHT | CHANNELS')).toBe('adult');
  });
  it('special characters are treated literally, not as a pattern', () => {
    setAdultWords(['a.c', '(x']);
    expect(isMatureText('abc')).toBe(false);
    expect(isMatureText('a.c')).toBe(true);
    expect(isMatureText('(x')).toBe(true);
  });
  it('removing all words switches it off again', () => {
    setAdultWords(['moonlight']); setAdultWords([]);
    expect(isMatureText('Moonlight')).toBe(false);
  });
});
