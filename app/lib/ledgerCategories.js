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

const BY_KEY = new Map(LEDGER_CATEGORIES.map((item) => [item.key, item]));

export function guessCategory(title) {
  const text = " " + String(title || "").toLocaleLowerCase("tr-TR") + " ";
  for (const item of LEDGER_CATEGORIES) {
    if (item.words.some((word) => text.includes(word))) return item.key;
  }
  return "diger";
}

// Kayıtlı alan; yoksa başlıktan tahmin.
export function categoryOf(entry) {
  return BY_KEY.has(entry.category) ? entry.category : guessCategory(entry.title);
}

export function categoryInfo(key) {
  return BY_KEY.get(key) || BY_KEY.get("diger");
}
