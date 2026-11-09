import { matchesAdultWords } from './filters.js';

// Live TV grouping: classify each provider category by topic (News, Sports…) and by language / region.
// Works purely from the category name, e.g. "SPORTS | CRICKET", "TAMIL | NEWS", "HINDI | MOVIES 24/7".

export const TOPICS = [
  ['news', 'News'], ['sports', 'Sports'], ['movies', 'Movies'], ['entertainment', 'Entertainment'],
  ['music', 'Music'], ['kids', 'Kids'], ['documentary', 'Documentary'], ['religious', 'Religious'],
  ['adult', 'Adult 18+'], ['other', 'Other'],
];

// first matching rule wins
const TOPIC_RULES = [
  ['adult', /adult|18\+|xxx/i],
  ['kids', /\bkids?\b|cartoon/i],
  ['news', /\bnews\b/i],
  ['documentary', /documentar/i],
  ['music', /music|singers?|songs?/i],
  ['religious', /religious|islamic|christian|quran|\bdevotional\b/i],
  ['movies', /movies?|cinema|actors|web series|netflix|amazon/i],
  ['sports', /^sports|\bcricket\b|\bepl\b|\bnfl\b|\bmlb\b|\bnba\b|\bufc\b|\bppv\b|live events?|live only|league pass|\bf1\b/i],
  ['entertainment', /entertainment|\btv\b|drama|general|reality|bigg boss|\bactive\b|\bsd\b|asian|24\/7|^(europe|asia|africa|middle east|south america|canada|usa|uk)\b/i],
];
export function topicOf(name = '') {
  if (matchesAdultWords(name)) return 'adult'; // the user's own words win
  for (const [id, rx] of TOPIC_RULES) if (rx.test(name)) return id;
  return 'other';
}

export const LIVE_LANGS = [
  ['all', 'All languages / regions'],
  ['hindi', 'Hindi / India'], ['english', 'English (UK / US)'], ['punjabi', 'Punjabi'], ['tamil', 'Tamil'], ['telugu', 'Telugu'],
  ['malayalam', 'Malayalam'], ['kannada', 'Kannada'], ['marathi', 'Marathi'], ['gujarati', 'Gujarati'], ['bengali', 'Bengali'],
  ['odia', 'Odia'], ['assamese', 'Assamese'], ['bhojpuri', 'Bhojpuri'], ['urdu', 'Urdu / Pakistani'], ['arabic', 'Arabic / Middle East'],
  ['turkish', 'Turkish'], ['europe', 'Europe'], ['asia', 'Asia & Pacific'], ['africa', 'Africa & Americas'],
];

// order matters: specific languages and regions before the broad ones
const LANG_RULES = [
  ['arabic', /arabic|middle east|shahed/i],
  ['turkish', /turk/i],
  ['punjabi', /^punjabi/i], ['tamil', /^tamil/i], ['telugu', /^telugu/i], ['malayalam', /^malayalam/i],
  ['kannada', /^kannada/i], ['marathi', /^marathi/i], ['gujarati', /^gujarati/i], ['bengali', /^bengali|^bangla/i],
  ['odia', /^odia/i], ['assamese', /^assamese/i], ['bhojpuri', /^bhojpuri/i],
  ['urdu', /^pakistan/i],
  ['english', /english|^uk\b|^usa\b|^canada\b|^epl\b|^nfl\b|^mlb\b|^nba\b|^sports \| (uk|espn|mls|fox|nba|mlb|milb|wnba|ufc|pdc|peacock|paramount|max|cbc|stan|tsn)/i],
  ['hindi', /^hindi\b|^india\b|bigg boss|sports \| india/i],
  ['europe', /^europe/i],
  ['asia', /^asia\b/i],
  ['africa', /^africa|^south america|caribbean/i],
];
export function liveLangOf(name = '') {
  for (const [id, rx] of LANG_RULES) if (rx.test(name)) return id;
  return 'other'; // language-neutral (e.g. "SPORTS | CRICKET"): shown under "All languages"
}
