// 商店截圖用的示範資料：店家與評論全部虛構，不對應任何真實店家。
import { scanReview, scanAll, scanDims, dimTags, stats, scanOps, otherNegatives, menuMentions } from '../../lib/keywords.js';

const raw = [
  [2, '2 個月前', '鍋貼很香，但這次水餃裡吃到一根頭髮，有點掃興。'],
  [2, '7 個月前', '吃完當天晚上肚子不太舒服，不確定是不是這家的問題。'],
  [5, '1 週前', '招牌鍋貼皮脆餡多汁，超好吃，會再訂！'],
  [4, '2 週前', '韭菜水餃好吃，老闆很親切，還多送一杯豆漿。'],
  [3, '3 週前', '午餐尖峰等了 25 分鐘，鍋貼還是好吃。'],
  [2, '1 個月前', '等很久才出餐，酸辣湯太鹹了。'],
  [5, '1 個月前', '必點鍋貼！價格實惠，CP 值高。'],
  [4, '1 個月前', '出餐很快，外送到還是熱的。'],
  [1, '2 個月前', '外送湯灑出來一半，店家態度很差。'],
  [5, '2 個月前', '老闆人很好，記得我每次都要加辣。'],
  [3, '3 個月前', '味道普通，但份量很夠。'],
  [4, '3 個月前', '好吃，鍋貼底部煎得很脆。'],
  [2, '4 個月前', '等了 40 分鐘，下次不會尖峰來。'],
  [5, '4 個月前', '大推韭菜水餃，回購第三次。'],
  [4, '5 個月前', '服務很好，環境乾淨。'],
  [3, '5 個月前', '酸辣湯偏鹹，鍋貼不錯。'],
  [5, '6 個月前', '超好吃，朋友也說讚。'],
  [2, '6 個月前', '出餐太慢，店員不耐煩。'],
  [4, '8 個月前', '很香的鍋貼，價格親民。'],
  [5, '9 個月前', '好吃又便宜，學生的好朋友。'],
  [3, '10 個月前', '還不錯，但外送等了快一小時。'],
  [4, '11 個月前', '老闆親切，鍋貼好吃。'],
];

const MENU = ['招牌鍋貼（10 顆）', '韭菜水餃（10 顆）', '酸辣湯', '豆漿'];

export function demoResult({ name = '阿明鍋貼 大安店', at = Date.now(), lang = 'zh' } = {}) {
  const reviews = raw.map(([rating, date, text], i) => ({ id: `d${i}`, author: `使用者 ${i + 1}`, rating, date, text, via: 'newest', hygiene: scanReview(text, rating), dims: dimTags(text) }));
  const scan = scanAll(reviews);
  return {
    key: `cache:foodpanda:demo-${name}`, at, provider: 'chatgpt', model: '',
    store: { platform: 'foodpanda', isStore: true, name, address: '台北市大安區光明路 88 號', source: 'structured', url: 'https://example.com', storeId: `demo-${name}`, menu: MENU },
    place: { name, address: '106台北市大安區光明路88號', rating: 4.2, count: 1286, url: '#', match: { score: 0.92, nameSim: 1, distance: 12, addrMatch: 1, level: 'high' } },
    candidates: [], reviews, scan, dims: scanDims(reviews), ops: scanOps(reviews), others: otherNegatives(reviews), items: menuMentions(reviews, MENU), stats: stats(reviews), warnings: [],
    recency: { months: 12, kept: reviews.length, dropped: 9 },
    ai: {
      verdict: '可以點但留意', biggest_issue: '午餐尖峰出餐慢', operations: { alert: false, summary: '', review_idx: [] }, hygiene_risk: '中', one_liner: '鍋貼好評多，近期有評論提到異物', confidence: '中',
      hygiene_findings: [
        { issue: '異物（頭髮）', detail: '有評論者表示水餃裡吃到一根頭髮', when: '2 個月前', rating: 2, review_index: 0 },
        { issue: '腸胃不適', detail: '一位評論者提到吃完當晚肚子不舒服，本人也不確定原因', when: '7 個月前', rating: 2, review_index: 1 },
      ],
      dimensions: {
        taste: { score: 4.4, summary: '鍋貼皮脆餡多，酸辣湯偏鹹', pos: 11, neg: 3 },
        speed: { score: 3.1, summary: '午餐尖峰常等 20 分鐘以上', pos: 1, neg: 5 },
        service: { score: 4.0, summary: '老闆親切，尖峰時偶有忙亂', pos: 5, neg: 2 },
      },
      top_complaints: [{ point: '尖峰出餐慢', mentions: 5 }, { point: '酸辣湯偏鹹', mentions: 2 }, { point: '外送湯品偶爾灑出', mentions: 1 }],
      top_praises: ['鍋貼皮脆、餡料多汁', '價格實惠', '老闆記得熟客口味'],
      recommended_items: ['招牌鍋貼', '韭菜水餃'], avoid_items: ['酸辣湯（多則說偏鹹）'],
      delivery_notes: '湯品建議另外加封膜；尖峰時段預留 30 分鐘以上。',
      summary: '整體口味評價好，鍋貼是多數人推薦的品項。近一年有兩則評論提到衛生相關狀況（頭髮、腸胃不適），屬於單一事件，沒有多人重複提到。主要抱怨集中在尖峰出餐慢。',
    },
    ...(lang === 'en' ? { ai: AI_EN } : {}),
  };
}

// 英文介面用的示範 AI 結果（列舉值維持中文，介面會翻譯）
const AI_EN = {
  verdict: '可以點但留意', biggest_issue: 'Slow at lunch rush', operations: { alert: false, summary: '', review_idx: [] }, hygiene_risk: '中', one_liner: 'Potstickers get lots of praise; one recent review found a hair', confidence: '中',
  hygiene_findings: [
    { issue: 'Foreign object (hair)', detail: 'A reviewer says they found a hair in the dumplings', when: '2 個月前', rating: 2, review_index: 0 },
    { issue: 'Stomach upset', detail: 'One reviewer felt unwell that night but was not sure this store was the cause', when: '7 個月前', rating: 2, review_index: 1 },
  ],
  dimensions: {
    taste: { score: 4.4, summary: 'Crispy, juicy potstickers; hot and sour soup is salty', pos: 11, neg: 3 },
    speed: { score: 3.1, summary: 'Often 20+ minutes at lunch rush', pos: 1, neg: 5 },
    service: { score: 4.0, summary: 'Friendly owner, a bit hectic at peak times', pos: 5, neg: 2 },
  },
  top_complaints: [{ point: 'Slow at peak times', mentions: 5 }, { point: 'Hot and sour soup too salty', mentions: 2 }, { point: 'Soup sometimes spills in delivery', mentions: 1 }],
  top_praises: ['Crispy potstickers with juicy filling', 'Good value', 'The owner remembers regulars'],
  recommended_items: ['招牌鍋貼 (signature potstickers)', '韭菜水餃 (chive dumplings)'], avoid_items: ['酸辣湯 (several say it is too salty)'],
  delivery_notes: 'Ask for soups to be sealed; allow 30+ minutes at peak times.',
  summary: 'Taste gets good reviews overall, and the potstickers are what most people recommend. Two reviews in the past year mention hygiene-related problems (a hair, stomach upset); each is a single incident that no one else repeats. Most complaints are about slow service at peak times.',
};

const other = (name, verdict, scores, one, days, lvl = 0) => ({
  key: `cache:ubereats:demo-${name}`, at: Date.now() - days * 86400e3, provider: 'chatgpt', model: '',
  store: { platform: 'ubereats', name }, place: { name, rating: scores[3] }, scan: { maxLevel: lvl, flagged: [], tags: {} },
  ai: { verdict, one_liner: one, dimensions: { taste: { score: scores[0] }, speed: { score: scores[1] }, service: { score: scores[2] } } }, reviews: [],
});

export const demoHistory = () => [
  demoResult(),
  other('小巷咖哩 公館店', '放心點', [4.6, 4.2, 4.5, 4.6], '咖哩濃郁，出餐快，沒有衛生相關抱怨', 1),
  other('晨光早午餐 信義店', '放心點', [4.3, 3.8, 4.4, 4.4], '份量大、店員親切，假日要等', 3),
  other('好味便當 中山店', '可以點但留意', [3.6, 4.5, 3.2, 3.9], '出餐快但口味兩極，偶有態度抱怨', 6),
  other('夜貓炸物 師大店', '建議避開', [3.1, 2.8, 2.9, 3.4], '近期多則提到吃完腸胃不適', 9, 2),
];
