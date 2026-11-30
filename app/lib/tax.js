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
