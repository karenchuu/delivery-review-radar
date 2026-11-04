// Sign in with ChatGPT（開源 / 個人專案的 token sharing 流程，用 ChatGPT 訂閱額度跑推論）。
// 規格：https://developers.openai.com/siwc/token-sharing-open-source/sign-in
// 擴充無法監聽 loopback port，所以攔截瀏覽器導向 127.0.0.1:1455 的那一刻取 code。
import { t } from './i18n.js';
const AUTH = 'https://auth.openai.com/api/accounts/authorize';
const TOKEN = 'https://auth.openai.com/api/accounts/oauth/token';
const JWKS = 'https://auth.openai.com/.well-known/jwks.json';
const RESOURCE = 'https://api.openai.com/v1';
export const REDIRECT = 'http://127.0.0.1:1455/auth/callback';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const KEY = 'chatgptAuth';

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const jwtPart = (t, i) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.split('.')[i].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));

async function hostId() {
  const { extAgentHostId } = await chrome.storage.local.get('extAgentHostId');
  // 規格範例格式為 urn:uuid:<UUID>；舊版存的 review-radar-… 格式會被拒，自動換掉
  if (extAgentHostId?.startsWith('urn:uuid:')) return extAgentHostId;
  const id = `urn:uuid:${crypto.randomUUID()}`;
  await chrome.storage.local.set({ extAgentHostId: id });
  return id;
}

export const getAuth = async () => (await chrome.storage.local.get(KEY))[KEY] || null;
export const signOut = async () => { const a = await getAuth(); await chrome.storage.local.set({ [KEY]: a ? { client_id: a.client_id, email: a.email, signedOut: true } : null }); };

export async function startSignIn() {
  const prev = await getAuth();
  const pending = { state: rand(), nonce: rand(), verifier: rand(48), host: await hostId(), client_id: prev?.client_id || null };
  const q = new URLSearchParams({
    client_id: pending.client_id || 'dynamic_agent_client', ext_agent_host_id: pending.host, response_type: 'code',
    redirect_uri: REDIRECT, scope: SCOPE, resource: RESOURCE, state: pending.state, nonce: pending.nonce,
    code_challenge_method: 'S256', code_challenge: await sha256(pending.verifier),
  });
  if (!pending.client_id) q.set('agent_name_hint', 'Delivery Review Radar');
  else { if (prev?.id_token && !prev.signedOut) q.set('id_token_hint', prev.id_token); if (prev?.email) q.set('login_hint', prev.email); }
  await chrome.storage.session.set({ chatgptPending: pending });
  const tab = await chrome.tabs.create({ url: `${AUTH}?${q}` });
  await chrome.storage.session.set({ chatgptPendingTab: tab.id });
}

async function verifyIdToken(idToken, clientId, nonce) {
  const head = jwtPart(idToken, 0), claims = jwtPart(idToken, 1);
  const { keys } = await (await fetch(JWKS)).json();
  const jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk) throw new Error('ID token 簽章金鑰找不到');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const [h, p, s] = idToken.split('.');
  const sig = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, new TextEncoder().encode(`${h}.${p}`)))) throw new Error('ID token 簽章驗證失敗');
  const aud = [].concat(claims.aud);
  if (!aud.includes(clientId)) throw new Error('ID token aud 不符');
  if (nonce && claims.nonce !== nonce) throw new Error('ID token nonce 不符');
  if (!/auth\.openai\.com/.test(claims.iss || '')) throw new Error('ID token iss 不符');
  return claims;
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...params, resource: RESOURCE }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(t('ChatGPT 登入失敗：{e}', { e: j.error_description || j.error || res.status })), { code: j.error });
  return j;
}

// 由 background 在偵測到 callback 導向時呼叫
export async function handleCallback(url) {
  const { chatgptPending: p, chatgptPendingTab: tabId } = await chrome.storage.session.get(['chatgptPending', 'chatgptPendingTab']);
  if (!p) return null;
  const u = new URL(url), q = u.searchParams;
  await chrome.storage.session.remove(['chatgptPending', 'chatgptPendingTab']);
  if (tabId != null) chrome.tabs.remove(tabId).catch(() => {});
  if (q.get('state') !== p.state) throw new Error(t('state 不符，已中止'));
  if (q.get('error')) throw new Error(q.get('error') === 'access_denied' ? t('你取消了授權') : q.get('error'));
  const issued = q.get('client_id');
  if (p.client_id && issued && issued !== p.client_id) throw new Error('回傳的 client_id 與既有登錄不同，已拒絕');
  const clientId = p.client_id || issued;
  if (!clientId) throw new Error('沒有取得 client_id，登錄未完成');
  const t = await tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code: q.get('code'), code_verifier: p.verifier, redirect_uri: REDIRECT });
  const claims = await verifyIdToken(t.id_token, clientId, p.nonce);
  const prev = await getAuth();
  if (prev?.subject && prev.subject !== claims.sub && prev.client_id === clientId) throw new Error(t('登入的帳號與先前不同'));
  const scopes = (t.scope || q.get('scope') || '').split(/\s+/);
  const auth = {
    email: claims.email, issuer: claims.iss, subject: claims.sub, client_id: clientId, ext_agent_host_id: p.host, id_token: t.id_token,
    access_token: t.access_token, refresh_token: t.refresh_token, token_type: t.token_type || 'Bearer',
    expires_at: Date.now() + (t.expires_in || 3600) * 1000, scopes, saved_at: Date.now(), planUsage: scopes.includes('chatgpt.tokens.use.direct'),
  };
  await chrome.storage.local.set({ [KEY]: auth });
  return auth;
}

export async function accessToken() {
  const a = await getAuth();
  if (!a?.access_token || a.signedOut) throw new Error(t('尚未用 ChatGPT 登入（到設定頁按「Continue with ChatGPT」）'));
  if (!a.planUsage) throw new Error(t('授權時沒有勾選允許使用訂閱額度，請重新登入並勾選'));
  if (Date.now() < a.expires_at - 60_000) return a.access_token;
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', client_id: a.client_id, refresh_token: a.refresh_token });
    const next = { ...a, access_token: t.access_token, refresh_token: t.refresh_token || a.refresh_token, id_token: t.id_token || a.id_token, expires_at: Date.now() + (t.expires_in || 3600) * 1000, scopes: t.scope ? t.scope.split(/\s+/) : a.scopes, saved_at: Date.now() };
    await chrome.storage.local.set({ [KEY]: next });
    return next.access_token;
  } catch (e) {
    await chrome.storage.local.set({ [KEY]: { ...a, access_token: null } });
    throw new Error(t('ChatGPT 登入已過期，請重新登入（{e}）', { e: e.message }));
  }
}
