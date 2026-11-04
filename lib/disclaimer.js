import { getLang } from './i18n.js';

export const DISCLAIMER_VERSION = 1;

const ZH = [
  '本工具僅供個人點餐前參考。',
  '所有內容整理自 Google Maps 上第三方使用者公開發表的評論，經關鍵字比對與 AI 模型自動摘要產生，可能出現比對錯店家、斷章取義、內容過時或錯誤等情形。',
  '結果不代表本工具作者的意見，也不構成對任何店家衛生狀況、食品安全或合法性的事實陳述或認定；評論內容的真實性由原發表者自行負責。',
  '本工具與 foodpanda、Uber Eats、Google 及任何店家皆無關聯，也未獲其授權或背書。',
  '請勿將結果截圖、轉貼或公開散布，作為指控特定店家的依據。如有食安疑慮，請以各縣市衛生局、衛福部食藥署等主管機關的公告或稽查結果為準。',
  '使用本工具即表示你了解上述限制，並自行承擔使用風險。',
];
const EN = [
  'This tool is for your personal reference before ordering.',
  'Everything it shows comes from reviews that third-party users posted publicly on Google Maps, summarized automatically by keyword matching and an AI model. It may match the wrong restaurant, take reviews out of context, or be outdated or wrong.',
  'The results are not the opinion of the author of this tool, and they are not a statement or finding of fact about any restaurant\'s hygiene, food safety or legality. The original reviewers are responsible for what their reviews say.',
  'This tool is not affiliated with, authorized or endorsed by foodpanda, Uber Eats, Google or any restaurant.',
  'Do not screenshot, repost or publish the results as grounds for accusing a specific restaurant. If you have food safety concerns, rely on announcements and inspection results from the health authorities.',
  'By using this tool you accept these limits and use it at your own risk.',
];
const SHORT_ZH = '以下內容為 Google 第三方評論的自動摘要，可能有誤，不代表事實認定，僅供個人參考，請勿公開散布。';
const SHORT_EN = 'This is an automated summary of third-party Google reviews. It may be wrong, is not a finding of fact, and is for your personal reference only. Please do not publish it.';

export const disclaimer = () => (getLang() === 'en' ? EN : ZH);
export const short = () => (getLang() === 'en' ? SHORT_EN : SHORT_ZH);
