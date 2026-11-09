import { describe, it, expect } from 'vitest';
import { TOPICS, LIVE_LANGS, topicOf, liveLangOf } from '../liveGroups.js';

describe('topicOf (real provider category names)', () => {
  const cases = {
    news: ['ENGLISH | NEWS', 'INDIA | NEWS', 'TAMIL | NEWS', 'MIDDLE EAST | ARABIC NEWS', 'PAKISTAN | NEWS'],
    sports: ['SPORTS | CRICKET', 'SPORTS | INDIA', 'EPL | LIVE ONLY', 'NBA | LEAGUE PASS', 'PPV | LIVE EVENTS', 'SPORTS | F1 MOTOGP', 'CANADA | LIVE EVENT ONLY'],
    movies: ['INDIA | HINDI MOVIES', 'HINDI | MOVIES 24/7', 'HINDI | WEB SERIES 24/7', 'TAMIL | MOVIES', 'UK | MOVIES', 'MIDDLE EAST | BEIN MOVIES', 'ENGLISH Movies 24/7'],
    music: ['INDIA | MUSIC', 'HINDI | SINGERS 24/7', 'MALAYALAM | SONGS', 'MIDDLE EAST | ARABIC MUSIC'],
    kids: ['INDIA | KIDS', 'UK | KIDS'],
    documentary: ['INDIA | DOCUMENTARY', 'UK | DOCUMENTARY'],
    religious: ['RELIGIOUS | ISLAMIC', 'RELIGIOUS | CHRISTIAN'],
    adult: ['FOR Adults'],
    entertainment: ['INDIA | ENTERTAINMENT', 'TAMIL | TV', 'USA | TV', 'EUROPE | GERMANY', 'MIDDLE EAST | UAE', 'ASIA | NEPAL', 'BIGG BOSS 24X7', 'PAKISTAN | DRAMA 24/7'],
    other: ['REAL 4K | 2160P', 'OTHER | HUB PREMIER'],
  };
  for (const [topic, names] of Object.entries(cases)) {
    it(`classifies ${topic}`, () => names.forEach((n) => expect(topicOf(n), n).toBe(topic)));
  }
  it('every topic id is listed in TOPICS', () => {
    const ids = TOPICS.map(([id]) => id);
    Object.keys(cases).forEach((t) => expect(ids).toContain(t));
  });
  it('is case-insensitive and tolerates empty input', () => {
    expect(topicOf('india | news')).toBe('news');
    expect(topicOf('')).toBe('other');
    expect(topicOf()).toBe('other');
  });
});

describe('liveLangOf', () => {
  const cases = {
    hindi: ['INDIA | NEWS', 'HINDI | MOVIES 24/7', 'BIGG BOSS 24X7', 'SPORTS | INDIA', 'INDIA | KIDS'],
    english: ['ENGLISH | NEWS', 'UK | NEWS', 'USA | TV', 'CANADA | TV', 'INDIA | ENGLISH MOVIES', 'EPL | LIVE ONLY', 'SPORTS | ESPN+', 'ENGLISH Movies 24/7'],
    tamil: ['TAMIL | TV', 'TAMIL | NEWS'], telugu: ['TELUGU | TV'], malayalam: ['MALAYALAM | SONGS'], kannada: ['KANNADA | TV'],
    marathi: ['MARATHI | TV'], gujarati: ['GUJARATI | TV'], bengali: ['BENGALI | MOVIES 24/7'], punjabi: ['PUNJABI | SINGERS 24/7'],
    odia: ['ODIA | TV'], assamese: ['ASSAMESE | TV'], bhojpuri: ['BHOJPURI | TV'],
    urdu: ['PAKISTAN | TV', 'PAKISTANI | SINGERS 24/7', 'PAKISTAN | DRAMA 24/7'],
    arabic: ['MIDDLE EAST | UAE', 'SPORTS | ARABIC', 'MIDDLE EAST | BEIN MOVIES'],
    turkish: ['EUROPE | TURKEY'],
    europe: ['EUROPE | GERMANY', 'EUROPE | RUSSIA'],
    asia: ['ASIA | NEPAL', 'ASIA | AUSTRALIA'],
    africa: ['AFRICA | EGYPT', 'SOUTH AMERICA | BRASIL'],
    other: ['SPORTS | CRICKET', 'REAL 4K | 2160P', 'RELIGIOUS | ISLAMIC', 'FOR Adults'],
  };
  for (const [lang, names] of Object.entries(cases)) {
    it(`classifies ${lang}`, () => names.forEach((n) => expect(liveLangOf(n), n).toBe(lang)));
  }
  it('Turkey is Turkish, not generic Europe', () => expect(liveLangOf('EUROPE | TURKEY')).toBe('turkish'));
  it('every language id is listed in LIVE_LANGS', () => {
    const ids = LIVE_LANGS.map(([id]) => id);
    Object.keys(cases).filter((l) => l !== 'other').forEach((l) => expect(ids).toContain(l));
  });
});
