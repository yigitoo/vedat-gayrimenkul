/* Gelir vergisi tarifesini matraha uygular (GVK 103, artan oranlı).
   tariff: [[dilim üst sınırı | null, oran], ...]. Her dilimde vergilenen
   tutar ve vergi ile toplam vergiyi döner. */
export function incomeTax(base, tariff) {
  const rows = [];
  let lower = 0;
  let total = 0;
  if (!(base > 0) || !tariff) return { total: 0, rows };
  for (const [upper, rate] of tariff) {
    if (base <= lower) break;
    const top = upper === null ? base : Math.min(base, upper);
    const tax = (top - lower) * rate;
    rows.push({ from: lower, to: upper, rate, amount: top - lower, tax });
    total += tax;
    if (upper === null || base <= upper) break;
    lower = upper;
  }
  return { total: Math.round(total * 100) / 100, rows };
}

/* Konut kira vergisi: istisna → götürü (%15) ya da gerçek gider (istisnaya
   düşen pay indirilmez) → matrah → tarife. Ay ay birikimli hesap için de
   aynı fonksiyon kullanılır; böylece ayların vergisi toplamı yıllığa eşittir. */
export function rentTax({ gross, deductibleExpenses = 0, exemption = 0, method = "lump", lumpRate = 0.15, tariff }) {
  const taxable = Math.max(gross - exemption, 0);
  const share = gross > 0 ? taxable / gross : 0;
  const lumpBase = taxable * (1 - lumpRate);
  const realBase = Math.max(taxable - deductibleExpenses * share, 0);
  const base = gross <= exemption ? 0 : method === "real" ? realBase : lumpBase;
  return { taxable, share, lumpBase, realBase, base, tax: incomeTax(base, tariff).total };
}
