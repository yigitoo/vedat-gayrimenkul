const Payment = require('../models/payment');
const Expense = require('../models/expense');
const Tenant = require('../models/tenant');
const { categoryLabel } = require('../utils/categories');

/* Kira geliri vergi özeti (konut). Kira, Ödemeler/Takvim'de hangi ayın
   kirası olarak işaretlendiyse o aya ve yıla yazılır (ödemenin dönemi,
   ödeme günü değil): Aralık kirası Ocak'ta ödense de Aralık'a sayılır. Hesap istemcide yapılır ki
   istisna tutarı ve indirilecek gider kalemleri ekranda değiştirilebilsin.
   Bilinen istisna tutarları (GVK 21): gelir yılına göre. Listede olmayan
   yıl için null döner; ekran kullanıcıdan teyit ister. */
const EXEMPTIONS = { 2023: 21000, 2024: 33000, 2025: 47000, 2026: 58000 };
const LUMP_RATE = 0.15;
/* Gelir vergisi tarifesi (GVK 103, ücret dışı gelirler), gelir yılına göre.
   Her satır [dilimin üst sınırı, oran]; son dilimin sınırı null (sınırsız).
   Kira geliri o yılın tarifesiyle vergilendirilir (beyan ertesi yıl Mart). */
const TARIFFS = {
  2023: [[70000, 0.15], [150000, 0.2], [370000, 0.27], [1900000, 0.35], [null, 0.4]],
  2024: [[110000, 0.15], [230000, 0.2], [580000, 0.27], [3000000, 0.35], [null, 0.4]],
  2025: [[158000, 0.15], [330000, 0.2], [800000, 0.27], [4300000, 0.35], [null, 0.4]],
  2026: [[190000, 0.15], [400000, 0.2], [1000000, 0.27], [5300000, 0.35], [null, 0.4]],
};
// Gerçek gider yönteminde varsayılan olarak indirilen kalemler (değiştirilebilir).
const DEFAULT_DEDUCTIBLE = ['tamir', 'vergi', 'sigorta', 'komisyon'];

// Yılın tarifesi; bilinmiyorsa en yakın önceki yılınki (ekran uyarır).
function tariffFor(year) {
  const years = Object.keys(TARIFFS).map(Number).sort((a, b) => a - b);
  const tariffYear = TARIFFS[year] ? year : years.filter((y) => y <= year).pop() ?? years[0];
  return { tariff: TARIFFS[tariffYear], tariffYear, tariffKnown: tariffYear === year };
}

function yearRange(year) {
  // Türkiye saatiyle yıl başı/sonu (UTC+3).
  return {
    start: new Date(Date.UTC(year, 0, 1) - 3 * 3600000),
    end: new Date(Date.UTC(year + 1, 0, 1) - 3 * 3600000),
  };
}

async function taxReport(year) {
  const { start, end } = yearRange(year);
  const [payments, expenses] = await Promise.all([
    Payment.find({ year }).select('tenant amount month').lean(),
    Expense.find({ date: { $gte: start, $lt: end }, paid: true }).select('category amount date').lean(),
  ]);

  // Ay ay döküm: kira işaretlendiği aya, gider tarihinin ayına (TR saati).
  const monthOf = (date) => new Date(new Date(date).getTime() + 3 * 3600000).getUTCMonth();
  const months = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, gross: 0, expenses: {} }));
  for (const payment of payments) {
    const index = Number(payment.month) - 1;
    if (index >= 0 && index < 12) months[index].gross += payment.amount || 0;
  }
  for (const expense of expenses) {
    const bucket = months[monthOf(expense.date)].expenses;
    bucket[expense.category] = (bucket[expense.category] || 0) + (expense.amount || 0);
  }
  // Yıl sonu tahmini için: aktif kiracıların aylık kira toplamı.
  const active = await Tenant.find({ isActive: true, deletedAt: null }).select('rentAmount').lean();
  const expectedMonthly = active.reduce((sum, tenant) => sum + (tenant.rentAmount || 0), 0);

  const byTenant = new Map();
  for (const payment of payments) {
    const key = String(payment.tenant);
    const entry = byTenant.get(key) || { total: 0, count: 0 };
    entry.total += payment.amount || 0;
    entry.count += 1;
    byTenant.set(key, entry);
  }
  const tenants = await Tenant.find({ _id: { $in: [...byTenant.keys()] } }).select('name address isActive deletedAt').lean();
  const names = new Map(tenants.map((tenant) => [String(tenant._id), tenant]));
  const rows = [...byTenant.entries()]
    .map(([id, entry]) => {
      const tenant = names.get(id) || {};
      return {
        id,
        name: tenant.name || 'Silinmiş kiracı',
        address: tenant.address || '',
        isActive: Boolean(tenant.isActive) && !tenant.deletedAt,
        total: Math.round(entry.total * 100) / 100,
        count: entry.count,
      };
    })
    .sort((a, b) => b.total - a.total);

  const byCategory = new Map();
  for (const expense of expenses) {
    byCategory.set(expense.category, (byCategory.get(expense.category) || 0) + (expense.amount || 0));
  }

  return {
    year,
    gross: Math.round(rows.reduce((sum, row) => sum + row.total, 0) * 100) / 100,
    tenants: rows,
    months: months.map((item) => ({ ...item, gross: Math.round(item.gross * 100) / 100 })),
    expectedMonthly,
    expenses: [...byCategory.entries()]
      .map(([category, total]) => ({ category, label: categoryLabel(category), total: Math.round(total * 100) / 100 }))
      .sort((a, b) => b.total - a.total),
    exemption: EXEMPTIONS[year] ?? null,
    knownExemptions: EXEMPTIONS,
    ...tariffFor(year),
    lumpRate: LUMP_RATE,
    defaultDeductible: DEFAULT_DEDUCTIBLE,
  };
}

module.exports = { taxReport, EXEMPTIONS, LUMP_RATE, TARIFFS };
