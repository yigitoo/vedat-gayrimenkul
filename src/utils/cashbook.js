/* Kasa: ay ay gelir, gider ve kalan. Saf hesap; API ve testler aynı işlevi
   kullanır.
   - Kira geliri: paranın geldiği ay (ödeme tarihi). Önden ödenen Ocak kirası
     Aralık'ta geldiyse Aralık kasasına girer.
   - Otobüs geliri: o ayın gün kayıtlarının kalanı (toplam − mazot, yövmiye…).
   - Gider: o ayın gider notları (Gider notları ekranı ya da Kasa satırı) ve
     varsa eski kasa kayıtları.
   Kalan = gelir − gider; birikim yıl başından o aya kadar kalanların toplamı. */

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

function monthOfDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

function buildCashYear({ year, payments = [], busDays = [], entries = [] }) {
  const months = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    rent: 0,
    rentCount: 0,
    bus: 0,
    busGross: 0,
    busDays: 0,
    expense: 0,
    expenseCount: 0,
  }));

  for (const payment of payments) {
    const at = monthOfDate(payment.date);
    if (!at || at.year !== year) continue;
    const cell = months[at.month - 1];
    cell.rent += Number(payment.amount) || 0;
    cell.rentCount += 1;
  }
  for (const day of busDays) {
    if (day.year !== year || !day.month) continue;
    const cell = months[day.month - 1];
    cell.bus += Number(day.net) || 0;
    cell.busGross += Number(day.gross) || 0;
    cell.busDays += 1;
  }
  for (const entry of entries) {
    if (entry.year !== year || !entry.month) continue;
    const cell = months[entry.month - 1];
    cell.expense += Number(entry.amount) || 0;
    cell.expenseCount += 1;
  }

  let running = 0;
  const rows = months.map((cell) => {
    const income = round2(cell.rent + cell.bus);
    const balance = round2(income - cell.expense);
    running = round2(running + balance);
    return {
      ...cell,
      rent: round2(cell.rent),
      bus: round2(cell.bus),
      busGross: round2(cell.busGross),
      expense: round2(cell.expense),
      income,
      balance,
      cumulative: running,
      empty: !cell.rentCount && !cell.busDays && !cell.expenseCount,
    };
  });

  const totals = rows.reduce(
    (acc, row) => ({
      rent: round2(acc.rent + row.rent),
      bus: round2(acc.bus + row.bus),
      income: round2(acc.income + row.income),
      expense: round2(acc.expense + row.expense),
      balance: round2(acc.balance + row.balance),
    }),
    { rent: 0, bus: 0, income: 0, expense: 0, balance: 0 }
  );

  return { year, months: rows, totals };
}

module.exports = { buildCashYear };
