import {
  DotsThreeCircle,
  FirstAidKit,
  ForkKnife,
  GasPump,
  Hammer,
  Lightning,
  ShoppingCart,
  Stamp,
  Taxi,
  Tag,
  TShirt,
} from "@phosphor-icons/react";

/* Gider notu alanları. Kayıtta alan seçilmemişse (eski kayıtlar) başlıktaki
   kelimeden tahmin edilir: "Migros" → Market, "benzin" → Akaryakıt & araç.
   Anahtarlar sunucuda da doğrulanır (src/api/ledger.js LEDGER_CATEGORY_KEYS). */
export const LEDGER_CATEGORIES = [
  { key: "market", label: "Market & mutfak", icon: ShoppingCart, words: ["market", "migros", "bim", "a101", "şok", "carrefour", "manav", "kasap", "fırın", "ekmek", "bakkal", "pazar", "süt", "et ", "tavuk", "meyve", "sebze"] },
  { key: "yemek", label: "Yemek & kafe", icon: ForkKnife, words: ["yemek", "restoran", "kafe", "cafe", "kahve", "lokanta", "döner", "pide", "pizza", "burger", "çay", "kahvaltı", "tatlı", "paket"] },
  { key: "arac", label: "Akaryakıt & araç", icon: GasPump, words: ["benzin", "mazot", "motorin", "akaryakıt", "yakıt", "lpg", "otopark", "araba", "araç", "lastik", "yıkama", "köprü", "otoyol", "hgs", "ogs", "muayene istasyonu", "servis", "kasko"] },
  { key: "ulasim", label: "Ulaşım", icon: Taxi, words: ["taksi", "metro", "uçak", "bilet", "istanbulkart", "dolmuş", "otobüs", "marmaray", "vapur", "uber"] },
  { key: "fatura", label: "Fatura", icon: Lightning, words: ["elektrik", "su faturası", "doğalgaz", "doğal gaz", "internet", "telefon", "fatura", "aidat", "gsm", "turkcell", "vodafone", "türk telekom", "netflix", "abonelik"] },
  { key: "saglik", label: "Sağlık", icon: FirstAidKit, words: ["eczane", "ilaç", "doktor", "hastane", "muayene", "diş", "tahlil", "gözlük"] },
  { key: "ev", label: "Ev & tamir", icon: Hammer, words: ["tamir", "tadilat", "boya", "usta", "mobilya", "hırdavat", "bauhaus", "koçtaş", "temizlik", "beyaz eşya", "tesisat", "elektrikçi", "çilingir", "perde", "halı"] },
  { key: "resmi", label: "Resmî & vergi", icon: Stamp, words: ["noter", "vergi", "harç", "tapu", "ceza", "sigorta", "avukat", "belediye", "emlak", "dask", "mahkeme", "sgk"] },
  { key: "kisisel", label: "Giyim & kişisel", icon: TShirt, words: ["giyim", "kıyafet", "ayakkabı", "kuaför", "berber", "kozmetik", "parfüm", "mont", "pantolon", "gömlek"] },
  { key: "diger", label: "Diğer", icon: DotsThreeCircle, words: [] },
];

const BUILT_IN = new Map(LEDGER_CATEGORIES.map((item) => [item.key, item]));
let custom = [];
let byKey = new Map(BUILT_IN);
let learned = new Map();

const norm = (value) => String(value || "").toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();

/* Kullanıcının eklediği alanlar (sunucudan gelir). "Diğer" hep sonda kalır. */
export function setCustomCategories(list = []) {
  custom = list.map((item) => ({ key: item.key, label: item.label, icon: Tag, words: [], custom: true }));
  byKey = new Map([...BUILT_IN, ...custom.map((item) => [item.key, item])]);
}

export function allCategories() {
  const builtIns = LEDGER_CATEGORIES.filter((item) => item.key !== "diger");
  return [...builtIns, ...custom, BUILT_IN.get("diger")];
}

/* Geçmişten öğren: alanı elle seçilmiş kayıtların başlığı (ve ilk kelimesi)
   o alana bağlanır. Aynı başlık yeniden yazılınca o alan önerilir. */
export function learnFrom(entries = []) {
  const map = new Map();
  const sorted = [...entries].sort((a, b) => (a.year - b.year) || (a.month - b.month) || (a.day - b.day));
  for (const entry of sorted) {
    if (!entry.category || !byKey.has(entry.category) || entry.category === "diger") continue;
    const title = norm(entry.title);
    if (!title) continue;
    map.set(title, entry.category);
    const first = title.split(" ")[0];
    if (first.length >= 3 && !map.has("1:" + first)) map.set("1:" + first, entry.category);
    else if (first.length >= 3) map.set("1:" + first, entry.category);
  }
  learned = map;
}

export function guessCategory(title) {
  const t = norm(title);
  if (learned.has(t)) return learned.get(t);
  const first = t.split(" ")[0];
  if (first && learned.has("1:" + first)) return learned.get("1:" + first);
  const text = " " + t + " ";
  for (const item of LEDGER_CATEGORIES) {
    if (item.words.some((word) => text.includes(word))) return item.key;
  }
  return "diger";
}

// Kayıtlı alan; yoksa başlıktan (önce geçmişten) tahmin.
export function categoryOf(entry) {
  return byKey.has(entry.category) ? entry.category : guessCategory(entry.title);
}

export function categoryInfo(key) {
  return byKey.get(key) || BUILT_IN.get("diger");
}
