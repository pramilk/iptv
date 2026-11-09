// Language filters, matched against category names (movies + series).
const NOT_HINDI = /hindi|\bindian\b|bollywood|hotstar/i;

export const LANGS = [
  { id: 'all', label: 'All languages' },
  { id: 'english', label: 'English', rx: /english|netflix|hbo|hulu|bbc|amazon prime|disney|apple tv|paramount|marvel|james bond|fast & furious|jurassic|indiana|harry potter|star wars|godfather|alien|predator|die hard|terminator|rambo|rocky|denzel|morgan freeman|bruce lee|van damme|oscar|blockbuster|horror|romantic|documentar|australian|showtime|starz/i, not: NOT_HINDI },
  { id: 'hindi', label: 'Hindi', rx: /hindi|\bindian\b(?! idol)|bollywood|rajesh khanna|dilip kumar|salman khan|shah rukh|aamir khan|amitabh|raj kapoor|kapil sharma|star plus|zee tv|\bsab\b|and tv|sony \(set\)|star bharat|bigg boss|\btvf\b|epic tv|zee5|alt balaji|sony liv|mx player|voot|hungama|\bjio\b|hotstar|saregama|ullu/i },
  { id: 'tamil', label: 'Tamil', rx: /tamil|vijay/i },
  { id: 'telugu', label: 'Telugu', rx: /telugu|star maa|gemini|\betv\b|\baha\b/i },
  { id: 'malayalam', label: 'Malayalam', rx: /malayalam|asianet|surya|media one/i },
  { id: 'kannada', label: 'Kannada', rx: /kannada|suvarna|udaya/i },
  { id: 'marathi', label: 'Marathi', rx: /marathi|star pravah/i },
  { id: 'gujarati', label: 'Gujarati', rx: /gujarati/i },
  { id: 'bangla', label: 'Bangla', rx: /bangla|bengali|jalsha|aath|hoichoi|addatimes|chorki/i },
  { id: 'punjabi', label: 'Punjabi', rx: /punjabi|chaupal/i },
  { id: 'urdu', label: 'Urdu / Pakistani', rx: /pakistan|urdu|waheed murad|umer sharif|nadeem|hum tv|\bgeo\b|ary digital|express tv|ptv|green tv|tv one|aplus|aan tv|aur life|mun tv|play entertainment/i },
  { id: 'turkish', label: 'Turkish', rx: /turkish/i },
  { id: 'arabic', label: 'Arabic', rx: /arabic|islamic|quran/i },
];

export const matchLang = (id, name = '') => {
  const l = LANGS.find((x) => x.id === id);
  if (!l || !l.rx) return true;
  return l.rx.test(name) && !(l.not && l.not.test(name));
};

export const CAM_CAT = /\bcam\b/i;
export const CAM_TITLE = /\bcam\b|\bhdts\b|\bts\b/i;

// A language named in the title, e.g. "Hunter (Hindi)" or "Movie [Tamil]", overrides the category's language.
const TAG_RX = /[(\[]\s*(hindi|tamil|telugu|malayalam|kannada|marathi|gujarati|bangla|bengali|punjabi|urdu|turkish|arabic|english)\b/i;
const TAG_ID = { bengali: 'bangla' };
export function tagLang(title = '') {
  const m = TAG_RX.exec(title);
  if (!m) return null;
  const w = m[1].toLowerCase();
  return TAG_ID[w] || w;
}
export function matchLangItem(id, catName, title) {
  if (id === 'all') return true;
  const t = tagLang(title);
  return t ? t === id : matchLang(id, catName);
}
