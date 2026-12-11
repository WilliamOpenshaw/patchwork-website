// Languages. Visitors pick English, Chinese (Traditional, Taiwan) or both in
// the reading preferences bar; the choice is kept in the `pw-lang` cookie so
// pages can be built in that language on the server.
//
// Two kinds of text are translated:
//   - Site content that admins edit (headings, mission, tags, …). Each of those
//     fields has a Chinese twin in the content editor, named "zh:<key>".
//     The first Chinese wording comes from ZH_CONTENT below.
//   - Fixed words around the site (menu, preferences bar, buttons): UI below.
// Anything without a Chinese version is shown in English.
const { esc } = require('./markup');

const LANGS = ['en', 'zh', 'both'];
const ZH = 'zh-Hant-TW'; // the HTML lang code for Traditional Chinese, Taiwan

function langOf(req) {
  const m = /(?:^|;\s*)pw-lang=(en|zh|both)(?:;|$)/.exec(req?.headers?.cookie || '');
  return m ? m[1] : 'en';
}

// <html lang>: "both" pages are mainly English, with Chinese parts marked.
const htmlLang = (lang) => (lang === 'zh' ? ZH : 'en');

// First Chinese wording for content fields. From the "Patchwork Translation -
// Home" sheet; admins can change it in the content editor.
const ZH_CONTENT = {
  'site.tagline': '不同的布塊，一起美麗。',
  'home.banner_title': '你好！',
  'home.banner_sub': '在下方搜尋你的標籤！',
  'home.intro_title': '不同的布塊，一起美麗',
  'home.mission':
    'Patchwork 是一個對神經多樣者友善的社群，讓大家能以最自在的方式分享興趣、故事、經歷、建議，以及任何問題。我們的使命是凝聚不同溝通方式、生命經歷、身分認同與神經類型的人，共同打造真實的連結——在這個空間裡，每個人都能感到安全、受到尊重，並可以自由表達自己，不需擔心被評論。',
  'home.pillar1_title': '一個安全的空間',
  'home.pillar1_text': '一個安全友善的空間，讓大家自由分享',
  'home.pillar2_title': '創意表達',
  'home.pillar2_text': '讓你展現真實自我的布塊',
  'home.pillar3_title': '擁抱神經多樣性',
  'home.pillar3_text': '禮讚每一種人',
  'home.pillar4_title': '人人共融',
  'home.pillar4_text': '打造一個人人都有歸屬感的世界。',
  'home.learn_title': '了解更多！',
  'home.learn_sub': '點擊按鈕以了解更多！',
  'home.tags_title': '我們的標籤',
  'terms.title': '我們的用語說明',
  'conditions.title': '神經多樣狀況',
};
const ZH_TAGS = {
  artwork: ['藝術作品', '創意作品，如插圖、繪畫、漫畫、攝影，以及數位藝術，表達神經多樣者的觀點與經歷。'],
  writing: ['寫作', '來自神經多樣者的個人散文、詩歌、短篇小說、反思，以及創意寫作。'],
  audio: ['音訊', '播客、口語表演、訪談、音樂，以及語音錄音，分享故事、想法與經歷。'],
  advocacy: ['倡導', '提升意識的刊物，挑戰汙名化，推動無障礙，並為神經多樣社群帶來正向改變。'],
  'lived-experiences': ['生命經歷', '關於日常生活、學校、工作、人際關係、身分認同，以及作為神經多樣者如何面對世界的第一手故事。'],
  'cross-connection': ['跨群連結', '促進神經多樣者與神經典型者之間理解、合作與友誼的故事與對話。'],
  'education-and-resources': ['教育與資源', '內容豐富的刊物，涵蓋研究、指南、學習技巧、調適措施，以及學習與日常生活的實用工具。'],
  'questions-and-advice': ['問題與建議', '由社群推動的討論，大家在此提問題、分享建議，並根據個人經歷提供支持。'],
  'special-interests': ['特殊興趣', '深入探討讓神經多樣者感到快樂與興奮的興趣、熱情，以及主題。'],
  'sensory-and-accessibility': ['感官與無障礙', '探討感官經驗、無障礙、因應策略，以及打造共融環境建議的內容。'],
  'community-and-events': ['社群與活動', '分享在地與線上活動、支持團體、工作坊、聚會，以及與他人連結的機會的最新消息。'],
  'celebrations-and-wins': ['慶祝與成就', '慶祝個人成就、里程碑、成長，以及大大小小成功時刻的正向故事。'],
};
for (const [slug, [name, description]] of Object.entries(ZH_TAGS)) {
  ZH_CONTENT[`tag.${slug}.name`] = name;
  ZH_CONTENT[`tag.${slug}.description`] = description;
}

// Fixed words around the site. Keys are the English, exactly as written in the pages.
const UI = {
  // From the translation sheet.
  Home: '首頁',
  'My Patches': '我的布塊',
  'Our Team': '我們的團隊',
  Feedback: '意見回饋',
  Resources: '資源',
  'Text Size': '文字大小',
  Weight: '字重',
  Font: '字體',
  'Our Terminology': '我們的用語說明',
  'Neurodivergent Conditions': '神經多樣狀況',
  // Not in the sheet yet: please check these.
  'Patch Gallery': '布塊藝廊',
  'Share a patch': '分享布塊',
  'My patches': '我的布塊',
  'Zine Creator': 'Zine 製作器',
  'Account settings': '帳號設定',
  "Patchy's Story": 'Patchy 的故事',
  'How To Make A Zine': '如何製作 Zine',
  'Community Guidelines': '社群守則',
  'Our Instagram': '我們的 Instagram',
  Terminology: '用語說明',
  'Send feedback': '傳送意見回饋',
  Menu: '選單',
  'Skip to content': '跳到主要內容',
  'Reading preferences': '閱讀偏好設定',
  Normal: '一般',
  Medium: '中等',
  Bold: '粗體',
  'Standard sans-serif': '標準字體',
  Listen: '朗讀',
  'Listen to Glossary': '朗讀用語說明',
  'Back to Home': '回到首頁',
  'Search tags': '搜尋標籤',
  'Try “art”, “advice” or “sensory”': '試試「藝術」、「建議」或「感官」',
  'No tags match that search.': '沒有符合的標籤。',
  'Show more details': '顯示更多細節',
};

// Put English and Chinese HTML together for the chosen language. `zh` is null
// when there's no Chinese version. `block` wraps in a <div>, else a <span>.
function combine(lang, en, zh, block = false) {
  const wrap = (html, code, cls = '') =>
    block ? `<div lang="${code}"${cls}>${html}</div>` : `<span lang="${code}"${cls}>${html}</span>`;
  if (lang === 'zh') return zh != null ? zh : wrap(en, 'en');
  if (lang === 'both' && zh != null) return en + wrap(zh, ZH, ' class="tr"');
  return en;
}

// Plain text in the chosen language (for page titles, <option>s, attributes).
function plain(lang, en, zh) {
  if (!zh || lang === 'en') return en;
  return lang === 'zh' ? zh : `${en} · ${zh}`;
}

// A fixed word, as HTML ({{t:…}} in pages) or plain text ({{ta:…}}).
const t = (text, lang) => combine(lang, esc(text), UI[text] != null ? esc(UI[text]) : null);
const ta = (text, lang) => plain(lang, text, UI[text]);

module.exports = { LANGS, ZH, ZH_CONTENT, UI, langOf, htmlLang, combine, plain, t, ta };
