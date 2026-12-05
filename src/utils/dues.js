const { formatMonthYear, now } = require('./format');
const { MONTH_SHORT } = require('./reports');

/* Aidat takibi. Bir "aidat kalemi" kategorisi aidat olan düzenli giderdir;
   bir ayın ödendiği, o döneme ait gider kaydının ödendi işaretli olmasıdır.
   Böylece aidat ayrı bir defter tutmaz: giderlere, takvime ve raporlara
   kendiliğinden akar. */

const MONTH_LONG = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

// Takvim yılının Ocak'ı (ay sayısı = yıl*12 + ay-1).
const fromYearStart = (index) => index - (index % 12);

function sortDues(recurrences) {
  return [...recurrences].sort((a, b) => {
    const left = (a.unit || '').trim();
    const right = (b.unit || '').trim();
    if (left && right && left !== right) return left.localeCompare(right, 'tr', { numeric: true });
    if (left && !right) return -1;
    if (!left && right) return 1;
    return (a.title || '').localeCompare(b.title || '', 'tr');
  });
}

/* onlyCovered: dönem çizelgesinde yalnız aktif (dönem içi) aylar sayılır;
   toplama başlamadan önceki aylar (işaretli olsa bile) pasif "—" görünür ve toplama girmez. */
function rowSummary(item, id, months, { onlyCovered = false } = {}) {
  const counts = (cell) => cell.paid && (!onlyCovered || cell.covered);
  const expected = months.reduce((sum, cell) => sum + (cell.covered ? cell.amount : 0), 0);
  const settled = months.reduce((sum, cell) => sum + (counts(cell) ? cell.amount : 0), 0);
  return {
    dueId: id,
    title: item.title,
    unit: item.unit || '',
    label: item.unit || item.title,
    amount: item.amount,
    dayOfMonth: item.dayOfMonth,
    tenantId: item.tenant?._id?.toString() || item.tenant?.toString() || '',
    tenantName: item.tenant?.name || '',
    archived: item.tenant?.isActive === false,
    note: item.note || '',
    isActive: item.isActive !== false,
    startDate: item.startDate ? new Date(item.startDate).toISOString() : null,
    endDate: item.endDate ? new Date(item.endDate).toISOString() : null,
    months,
    paidMonths: months.filter(counts).length,
    coveredMonths: months.filter((cell) => cell.covered).length,
    openMonths: months.filter((cell) => cell.status === 'overdue').length,
    expected,
    settled,
    outstanding: Math.max(expected - settled, 0),
    rate: expected ? Math.min(Math.round((settled / expected) * 100), 100) : 0,
  };
}

function gridTotals(rows) {
  const totals = rows.reduce(
    (acc, row) => ({
      expected: acc.expected + row.expected,
      settled: acc.settled + row.settled,
      paidMonths: acc.paidMonths + row.paidMonths,
      coveredMonths: acc.coveredMonths + row.coveredMonths,
      openMonths: acc.openMonths + row.openMonths,
    }),
    { expected: 0, settled: 0, paidMonths: 0, coveredMonths: 0, openMonths: 0 }
  );
  return {
    ...totals,
    dueCount: rows.length,
    outstanding: Math.max(totals.expected - totals.settled, 0),
    rate: totals.expected ? Math.min(Math.round((totals.settled / totals.expected) * 100), 100) : 0,
  };
}

function dueDateFor(item, month, year) {
  const daysInMonth = new Date(year, month, 0).getDate();
  const day = Math.min(Math.max(Number(item.dayOfMonth) || 1, 1), daysInMonth);
  return new Date(year, month - 1, day, 12);
}

function coversPeriod(item, month, year) {
  const due = dueDateFor(item, month, year);
  if (item.startDate && due < new Date(item.startDate)) return false;
  if (item.endDate && due > new Date(item.endDate)) return false;
  return true;
}

/* Dönem çizelgesinde kutu ay bazında değerlendirilir (gün değil): kalem
   ayın 20'sinde eklendiyse o ayın kutusu da işaretlenebilir. Kiracıya bağlı
   kalemde dönem kiracının kira yılıdır; 12 kutunun hepsi işaretlenebilir,
   kalemin eklenme tarihi kutuları kesmez. Açıkça girilmiş bitiş tarihinden
   sonraki aylar dönem dışıdır. */
function coversWindow(item, month, year, linked) {
  const index = year * 12 + (month - 1);
  const monthOf = (date) => {
    const d = new Date(new Date(date).getTime() + 3 * 3600000);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  if (!linked && item.startDate && index < monthOf(item.startDate)) return false;
  if (item.endDate && index > monthOf(item.endDate)) return false;
  return true;
}

function cellStatus({ covered, paid, recorded, daysUntilDue }) {
  if (!covered) return 'outside';
  if (paid) return 'paid';
  if (daysUntilDue < 0) return 'overdue';
  if (daysUntilDue <= 7) return 'upcoming';
  return 'future';
}

function buildDuesYearGrid({ year, recurrences, expenses, reference = now().toDate() }) {
  const today = new Date(reference);
  today.setHours(0, 0, 0, 0);
  const currentYear = today.getFullYear();

  const byCell = new Map();
  for (const expense of expenses) {
    if (expense.year !== year || !expense.recurrence) continue;
    byCell.set(expense.recurrence.toString() + ':' + expense.month, expense);
  }

  const ordered = sortDues(recurrences);

  const rows = ordered.map((item) => {
    const id = item._id.toString();

    const months = Array.from({ length: 12 }, (unused, index) => {
      const month = index + 1;
      const covered = coversPeriod(item, month, year);
      const expense = byCell.get(id + ':' + month) || null;
      const dueDate = dueDateFor(item, month, year);
      const dueDay = new Date(dueDate);
      dueDay.setHours(0, 0, 0, 0);
      const daysUntilDue = Math.round((dueDay - today) / 86400000);
      const paid = Boolean(expense?.paid);

      return {
        month,
        label: MONTH_SHORT[index],
        covered,
        recorded: Boolean(expense),
        paid,
        amount: expense ? expense.amount : item.amount,
        expenseId: expense ? expense._id.toString() : '',
        dueDate: dueDate.toISOString(),
        daysUntilDue,
        daysOverdue: -daysUntilDue,
        status: cellStatus({ covered, paid, recorded: Boolean(expense), daysUntilDue }),
      };
    });

    return rowSummary(item, id, months);
  });

  return {
    year,
    monthLabels: MONTH_SHORT,
    currentMonth: year === currentYear ? today.getMonth() + 1 : null,
    rows,
    totals: gridTotals(rows),
  };
}

/* Eski takvim yılı görünümünden kalan kaymış işaretler. Kiracıya bağlı
   kalemde, kira döneminin takvim yıllarında olup
   - sözleşme başlangıcından önceye düşen, ya da
   - dönem bittikten sonra aynı takvim yılında kalan
   ödenmiş aylar "kaymış" sayılır ve dönemin boş kutularına baştan sırayla
   yerleştirilmek üzere önerilir. Hiçbir şey kendiliğinden taşınmaz; panel
   önce listeyi gösterir, onaylanınca uygulanır. */
function planAlignment(item, id, from, months, expenses, monthIndexOfDate, collectFrom = null) {
  const tenant = item.tenant && item.tenant._id ? item.tenant : null;
  if (!tenant) return [];
  const to = from + 11;
  const contract = tenant.contractStart ? monthIndexOfDate(tenant.contractStart) : from;
  const years = new Set([Math.floor(from / 12), Math.floor(to / 12)]);
  const candidates = expenses
    .filter((expense) => expense.paid && String(expense.recurrence) === id)
    .map((expense) => ({ expense, index: expense.year * 12 + (expense.month - 1) }))
    .filter(({ index }) => years.has(Math.floor(index / 12)))
    // Dönem içinde aktif bir kutuda duran işaret yerindedir.
    .filter(({ index }) => !(index >= from && index <= to && (collectFrom === null || index >= collectFrom)))
    .filter(({ index }) => index < contract || index > to || (collectFrom !== null && index < collectFrom))
    .sort((a, b) => a.index - b.index);
  const slots = months.filter((cell) => !cell.paid && cell.covered);
  return candidates.slice(0, slots.length).map(({ expense }, i) => {
    const slot = slots[i];
    return {
      expenseId: expense._id.toString(),
      targetExpenseId: slot.expenseId || '',
      from: { month: expense.month, year: expense.year, label: MONTH_SHORT[expense.month - 1] + ' ' + expense.year },
      to: { month: slot.month, year: slot.year, label: MONTH_SHORT[slot.month - 1] + ' ' + slot.year },
      amount: expense.amount,
    };
  });
}

/* Aidat dönem çizelgesi: kira tablosundaki gibi her kalemin 12 kutusu
   kendi takviminden başlar. Kiracıya bağlı kalem, kiracının güncel kira
   yılını izler (ör. Ara 2025 – Kas 2026); kiracısız kalem başlangıç
   tarihinin ayından, o da yoksa Ocak'tan sayılır. offset ile önceki ve
   sonraki dönemlere geçilir. Kutular yıl aşabildiği için her kutu kendi
   yılını taşır. */
/* Aidat toplama başlangıcı ('YYYY-MM') ay sayısına; geçersizse null. */
function startIndexOf(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return Number(match[1]) * 12 + (month - 1);
}

function buildDuesRentGrid({ recurrences, expenses, payments = [], offset = 0, duesStart = '', reference = now().toDate() }) {
  const collectFrom = startIndexOf(duesStart);
  const { rentPeriods, monthIndexOfDate } = require('./rentPeriods');
  const today = new Date(reference);
  today.setHours(0, 0, 0, 0);
  const todayIndex = monthIndexOfDate(reference);
  const fromIndex = (index) => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  const shortLabel = (index) => {
    const { year, month } = fromIndex(index);
    return MONTH_SHORT[month - 1] + ' ' + String(year).slice(2);
  };
  const longLabel = (index) => {
    const { year, month } = fromIndex(index);
    return MONTH_LONG[month - 1] + ' ' + year;
  };

  const byCell = new Map();
  for (const expense of expenses) {
    if (!expense.recurrence) continue;
    byCell.set(expense.recurrence.toString() + ':' + expense.year + ':' + expense.month, expense);
  }

  function windowStart(item) {
    const tenant = item.tenant && item.tenant._id ? item.tenant : null;
    if (tenant && tenant.rentAmount !== undefined) {
      return rentPeriods(tenant, payments, reference).current.from;
    }
    const anchor = item.startDate ? monthIndexOfDate(item.startDate) : fromYearStart(todayIndex);
    return anchor + 12 * Math.floor((todayIndex - anchor) / 12);
  }

  const rows = sortDues(recurrences).map((item) => {
    const id = item._id.toString();
    const from = windowStart(item) + 12 * offset;
    const linked = Boolean(item.tenant && item.tenant._id && item.tenant.rentAmount !== undefined);

    const months = Array.from({ length: 12 }, (unused, index) => {
      const monthIndex = from + index;
      const { year, month } = fromIndex(monthIndex);
      // Aidat toplamaya başlanmadan önceki aylar pasif "—"; eski işaret varsa Hizala ile taşınır.
      const beforeStart = collectFrom !== null && monthIndex < collectFrom;
      const covered = !beforeStart && coversWindow(item, month, year, linked);
      const expense = byCell.get(id + ':' + year + ':' + month) || null;
      const dueDate = dueDateFor(item, month, year);
      const dueDay = new Date(dueDate);
      dueDay.setHours(0, 0, 0, 0);
      const daysUntilDue = Math.round((dueDay - today) / 86400000);
      const paid = Boolean(expense?.paid);
      return {
        month,
        year,
        label: shortLabel(monthIndex),
        isCurrent: monthIndex === todayIndex,
        beforeStart,
        covered,
        recorded: Boolean(expense),
        paid,
        amount: expense ? expense.amount : item.amount,
        expenseId: expense ? expense._id.toString() : '',
        dueDate: dueDate.toISOString(),
        daysUntilDue,
        daysOverdue: -daysUntilDue,
        status: cellStatus({ covered, paid, recorded: Boolean(expense), daysUntilDue }),
      };
    });

    const alignMoves = offset === 0 ? planAlignment(item, id, from, months, expenses, monthIndexOfDate, collectFrom) : [];

    // Bu dönemden önce/sonra işaretlenmiş aylar: dönem kaydığında gözden kaçmasın.
    let earlierPaid = 0;
    let laterPaid = 0;
    for (const expense of expenses) {
      if (!expense.paid || String(expense.recurrence) !== id) continue;
      const index = expense.year * 12 + (expense.month - 1);
      if (index < from) earlierPaid += 1;
      else if (index > from + 11) laterPaid += 1;
    }

    return {
      ...rowSummary(item, id, months, { onlyCovered: true }),
      earlierPaid,
      laterPaid,
      alignMoves,
      period: { label: longLabel(from) + ' – ' + longLabel(from + 11), from: longLabel(from), to: longLabel(from + 11) },
    };
  });

  return { mode: 'rent', offset, duesStart: collectFrom === null ? '' : duesStart, rows, totals: gridTotals(rows) };
}

/* Tek dönemin aidat özeti: aylık rapor ve panel için. */
function buildDuesPeriod({ month, year, recurrences, expenses, reference = now().toDate() }) {
  const grid = buildDuesYearGrid({ year, recurrences, expenses, reference });
  const rows = grid.rows
    .map((row) => ({
      dueId: row.dueId,
      title: row.title,
      unit: row.unit,
      label: row.label,
      tenantName: row.tenantName,
      archived: row.archived,
      dayOfMonth: row.dayOfMonth,
      ...row.months[month - 1],
    }))
    .filter((row) => row.covered);

  const expected = rows.reduce((sum, row) => sum + row.amount, 0);
  const settled = rows.filter((row) => row.paid).reduce((sum, row) => sum + row.amount, 0);

  return {
    month,
    year,
    label: formatMonthYear(month, year),
    rows,
    totals: {
      dueCount: rows.length,
      paidCount: rows.filter((row) => row.paid).length,
      overdueCount: rows.filter((row) => row.status === 'overdue').length,
      expected,
      settled,
      outstanding: Math.max(expected - settled, 0),
      rate: expected ? Math.min(Math.round((settled / expected) * 100), 100) : 0,
    },
  };
}

/* Arşivdeki kiracının aidat kalemi hiçbir toplama girmez. Binaya ait
   (kiracısız) kalemler yerinde kalır. */
function withoutArchivedTenants(recurrences = []) {
  return recurrences.filter((item) => !item.tenant || item.tenant.isActive !== false);
}

module.exports = {
  buildDuesPeriod,
  buildDuesRentGrid,
  buildDuesYearGrid,
  coversPeriod,
  startIndexOf,
  dueDateFor,
  withoutArchivedTenants,
};
