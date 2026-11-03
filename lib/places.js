// Google Places API (New)。官方 API 每個地點最多只回 5 則評論。
const BASE = 'https://places.googleapis.com/v1';
const SEARCH_MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri,places.businessStatus';
const DETAIL_MASK = 'id,displayName,formattedAddress,location,rating,userRatingCount,googleMapsUri,reviews';

const toPlace = (p) => ({
  id: p.id, name: p.displayName?.text, address: p.formattedAddress, lat: p.location?.latitude, lng: p.location?.longitude,
  rating: p.rating ?? null, count: p.userRatingCount ?? null, url: p.googleMapsUri, closed: p.businessStatus === 'CLOSED_PERMANENTLY',
});

async function call(url, key, mask, init = {}) {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask, ...init.headers } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Places API ${res.status}: ${j.error?.message || res.statusText}`);
  return j;
}

export async function searchPlaces(key, store, lang = 'zh-TW') {
  const body = { textQuery: [store.name, store.address].filter(Boolean).join(' '), languageCode: lang, maxResultCount: 5 };
  if (store.lat && store.lng) body.locationBias = { circle: { center: { latitude: store.lat, longitude: store.lng }, radius: 1500 } };
  const j = await call(`${BASE}/places:searchText`, key, SEARCH_MASK, { method: 'POST', body: JSON.stringify(body) });
  return (j.places || []).map(toPlace);
}

export async function placeDetails(key, id, lang = 'zh-TW') {
  const p = await call(`${BASE}/places/${encodeURIComponent(id)}?languageCode=${lang}`, key, DETAIL_MASK);
  return {
    place: toPlace(p),
    reviews: (p.reviews || []).map((r) => ({
      id: r.name, author: r.authorAttribution?.displayName || '', rating: r.rating ?? null,
      date: r.relativePublishTimeDescription || r.publishTime || '', publishTime: r.publishTime || null, text: r.originalText?.text || r.text?.text || '', via: 'places-api',
    })),
  };
}

// 用地址取得座標（外送頁沒給座標時用來限定範圍）
export async function geocode(key, address, lang = 'zh-TW') {
  const j = await call(`${BASE}/places:searchText`, key, 'places.location', { method: 'POST', body: JSON.stringify({ textQuery: address, languageCode: lang, maxResultCount: 1 }) });
  const l = j.places?.[0]?.location;
  return l ? { lat: l.latitude, lng: l.longitude } : null;
}

// 這個地址附近的餐飲店家：外送平台的店名和 Google 上不同時，用來讓使用者挑
export async function nearbyFood(key, { lat, lng }, lang = 'zh-TW') {
  const j = await call(`${BASE}/places:searchNearby`, key, SEARCH_MASK, { method: 'POST', body: JSON.stringify({
    includedTypes: ['restaurant', 'meal_takeaway', 'meal_delivery', 'cafe', 'bakery', 'fast_food_restaurant'],
    maxResultCount: 10, rankPreference: 'DISTANCE', languageCode: lang,
    locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: 80 } },
  }) });
  return (j.places || []).map((p) => ({ ...toPlace(p), nearby: true }));
}

export const mapsUrl = (store, placeId) => {
  const q = encodeURIComponent([store.name, store.address].filter(Boolean).join(' '));
  return placeId ? `https://www.google.com/maps/search/?api=1&query=${q}&query_place_id=${placeId}&hl=zh-TW` : `https://www.google.com/maps/search/${q}?hl=zh-TW`;
};
