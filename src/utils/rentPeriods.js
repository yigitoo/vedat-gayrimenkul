const { rentAtMonth } = require('./rentSchedule');

/* Kira dönemleri (kira yılları). Her kiracının 12 kutusu sözleşme başlangıç
   ayından sayılır (ör. Ara 2026 – Kas 2027). Dönem, zam girilince kapanır ve
   kart yeni fiyatla 12 boş kutuyla yeniden başlar; kapanan dönemler arşivde
   toplam ve aylık ortalamayla görünür. Dönemler saklanmaz, ödeme kayıtlarından
   her istekte hesaplanır: ödemeler silinmez, vergi ve raporlar bozulmaz.

   Ay sayısı = yıl*12 + (ay-1). Tarihler Türkiye saatine göre aya çevrilir. */

const MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const MONTH_LONG = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

function monthIndexOfDate(date) {
  const d = new Date(new Date(date).getTime() + 3 * 3600000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}
const toIndex = (year, month) => year * 12 + (month - 1);
const fromIndex = (index) => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });
const shortLabel = (index) => {
  const { year, month } = fromIndex(index);
  return MONTH_SHORT[month - 1] + ' ' + String(year).slice(2);
};
const longLabel = (index) => {
  const { year, month } = fromIndex(index);
  return MONTH_LONG[month - 1] + ' ' + year;
};

/* Kira yılının başladığı ay: sözleşme başlangıcı; yoksa ilk işaretlenen
   kutu; o da yoksa ilk kira kaydı ya da kiracının eklendiği gün.
   (rentIncreases.tenancyStart ile aynı sıra.) */
function startIndex(tenant, payments) {
  if (tenant.contractStart) return monthIndexOfDate(tenant.contractStart);
  const paid = payments.filter((p) => p.amount > 0).map((p) => toIndex(p.year, p.month));
  if (paid.length) return Math.min(...paid);
  const first = (tenant.rentHistory || [])
    .map((item) => item.effectiveFrom)
    .filter(Boolean)
    .sort((a, b) => new Date(a) - new Date(b))[0];
  return monthIndexOfDate(first || tenant.createdAt || new Date());
}

/* Bu dönemin ardından zam girildi mi: dönüm ayına (±) denk gelen, önceki
   tutarı olan bir kira değişikliği. "Baştan başlat" ve düzeltmeler zam sayılmaz. */
function raisedAt(tenant, anniversaryIndex) {
  return (tenant.rentHistory || []).some((item) => {
    if (!item.effectiveFrom || !(item.previousAmount > 0) || item.amount === item.previousAmount) return false;
    const at = monthIndexOfDate(item.effectiveFrom);
    return at >= anniversaryIndex - 1 && at <= anniversaryIndex + 2;
  });
}

// Zam sorusu bu dönüm için "şimdilik geç" ile kapatıldı mı.
function dismissedAt(tenant, anniversaryIndex) {
  return (tenant.raiseDismissedFor || []).some((date) => monthIndexOfDate(date) === anniversaryIndex);
}

function paidByMonth(payments) {
  const map = new Map();
  for (const payment of payments) {
    const key = toIndex(payment.year, payment.month);
    map.set(key, (map.get(key) || 0) + (payment.amount || 0));
  }
  return map;
}

function buildWindow(tenant, k, start, paid, todayIndex) {
  const from = start + 12 * k;
  const months = Array.from({ length: 12 }, (unused, offset) => {
    const index = from + offset;
    const { year, month } = fromIndex(index);
    const expected = rentAtMonth(tenant, month, year);
    const amount = Math.round((paid.get(index) || 0) * 100) / 100;
    return {
      index,
      year,
      month,
      label: shortLabel(index),
      expected,
      paid: amount,
      isPaid: expected > 0 && amount >= expected,
      isDue: index <= todayIndex,
    };
  });
  const total = Math.round(months.reduce((sum, m) => sum + m.paid, 0) * 100) / 100;
  return {
    k,
    from,
    to: from + 11,
    label: longLabel(from) + ' – ' + longLabel(from + 11),
    months,
    total,
    paidMonths: months.filter((m) => m.isPaid).length,
    hasPayments: months.some((m) => m.paid > 0),
    fullyPaid: months.every((m) => m.isPaid),
    unpaidDue: months.some((m) => m.isDue && !m.isPaid),
  };
}

/* Kiracının dönemleri. current: kartta gösterilecek dönem.
   - Bugünün içinde olduğu dönem esastır.
   - Bir önceki dönemde ödenmemiş (vadesi geçmiş) ay kaldıysa ve o dönem
     takip ediliyorsa (en az bir ödeme var) kart o dönemde kalır.
   - 12 kutusu dolan dönemin ardından zam girildiyse kart yeni döneme geçer;
     zam girilmediyse dolu dönem kalır ve zam sorulur. */
function rentPeriods(tenant, payments, reference = new Date()) {
  const own = payments.filter((p) => String(p.tenant) === String(tenant._id));
  const start = startIndex(tenant, own);
  const paid = paidByMonth(own);
  const todayIndex = monthIndexOfDate(reference);
  const kToday = Math.max(0, Math.floor((todayIndex - start) / 12));

  const windows = new Map();
  const windowAt = (k) => {
    if (!windows.has(k)) windows.set(k, buildWindow(tenant, k, start, paid, todayIndex));
    return windows.get(k);
  };

  let current = kToday;
  if (kToday > 0) {
    const previous = windowAt(kToday - 1);
    const anniversary = start + 12 * kToday;
    if (previous.hasPayments && previous.unpaidDue) current = kToday - 1;
    // 12 kutusu dolu ama zam henüz girilmemiş dönem, zam sorusu açıkken
    // (dönümden sonraki ~2 ay) kartta kalır; "şimdilik geç" denirse ya da
    // süre geçerse kart yeni döneme geçer, takılı kalmaz.
    else if (
      previous.fullyPaid &&
      !raisedAt(tenant, anniversary) &&
      !dismissedAt(tenant, anniversary) &&
      todayIndex - anniversary < 2
    ) current = kToday - 1;
  }
  while (windowAt(current).fullyPaid && raisedAt(tenant, start + 12 * (current + 1))) current += 1;

  // Arşiv: güncelden önceki, en az bir ödemesi olan dönemler.
  const past = [];
  for (let k = 0; k < current; k += 1) {
    const w = windowAt(k);
    if (!w.hasPayments) continue;
    past.push({ ...w, closedBy: raisedAt(tenant, w.to + 1) ? 'raise' : 'completed' });
  }

  // Güncel dönemden sonra (önden) ödenmiş aylar varsa onlar da kayıtta kalır.
  return { start, todayIndex, current: windowAt(current), past };
}

/* Arşiv özeti: dönem başına toplam ve aylık ortalama. Biten dönemde ortalama
   12 aya, arşive alınan kiracının yarım döneminde geçen ay sayısına bölünür. */
function summarizeWindow(window, endIndex = window.to) {
  const span = Math.max(1, Math.min(window.to, endIndex) - window.from + 1);
  const months = window.months.filter((m) => m.index <= window.from + span - 1);
  const total = Math.round(months.reduce((sum, m) => sum + m.paid, 0) * 100) / 100;
  const rents = [...new Set(months.map((m) => m.expected).filter((v) => v > 0))];
  return {
    label: longLabel(window.from) + ' – ' + longLabel(window.from + span - 1),
    from: fromIndex(window.from),
    to: fromIndex(window.from + span - 1),
    months: months.map((m) => ({ year: m.year, month: m.month, label: m.label, expected: m.expected, paid: m.paid, isPaid: m.isPaid })),
    rent: rents.length === 1 ? rents[0] : null,
    rents,
    total,
    paidMonths: months.filter((m) => m.isPaid).length,
    monthCount: span,
    average: Math.round((total / span) * 100) / 100,
  };
}

/* Arşiv görünümü. Aktif kiracı: kapanmış dönemleri. Arşive alınan kiracı:
   ilk ödemeden arşive alındığı aya kadar bütün dönemleri (son dönem yarım
   kalabilir; ortalama geçen ay sayısına bölünür). */
function tenantArchive(tenant, payments, reference = new Date()) {
  const own = payments.filter((p) => String(p.tenant) === String(tenant._id));
  let periods;
  if (tenant.isActive) {
    periods = rentPeriods(tenant, own, reference).past.map((w) => ({ ...summarizeWindow(w), closedBy: w.closedBy }));
  } else {
    const start = startIndex(tenant, own);
    const paid = paidByMonth(own);
    const lastPaid = own.filter((p) => p.amount > 0).map((p) => toIndex(p.year, p.month));
    const end = tenant.archivedAt
      ? monthIndexOfDate(tenant.archivedAt)
      : lastPaid.length ? Math.max(...lastPaid) : start;
    const todayIndex = monthIndexOfDate(reference);
    periods = [];
    for (let k = 0; start + 12 * k <= end; k += 1) {
      const w = buildWindow(tenant, k, start, paid, todayIndex);
      if (!w.hasPayments) continue;
      const isLast = start + 12 * (k + 1) > end;
      periods.push({
        ...summarizeWindow(w, isLast ? end : w.to),
        closedBy: isLast ? 'archived' : raisedAt(tenant, w.to + 1) ? 'raise' : 'completed',
      });
    }
  }
  const total = Math.round(periods.reduce((sum, p) => sum + p.total, 0) * 100) / 100;
  const monthCount = periods.reduce((sum, p) => sum + p.monthCount, 0);
  return {
    tenantId: String(tenant._id),
    name: tenant.name,
    address: tenant.address,
    isActive: Boolean(tenant.isActive),
    archivedAt: tenant.archivedAt ? new Date(tenant.archivedAt).toISOString() : null,
    rentAmount: tenant.rentAmount,
    periods: periods.reverse(),
    total,
    monthCount,
    average: monthCount ? Math.round((total / monthCount) * 100) / 100 : 0,
  };
}

module.exports = {
  MONTH_LONG,
  tenantArchive,
  fromIndex,
  longLabel,
  monthIndexOfDate,
  rentPeriods,
  shortLabel,
  startIndex,
  summarizeWindow,
  toIndex,
};
