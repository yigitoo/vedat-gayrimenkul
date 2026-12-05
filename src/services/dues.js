const Expense = require('../models/expense');
const Recurrence = require('../models/recurrence');
const Payment = require('../models/payment');
const Setting = require('../models/setting');
const { now } = require('../utils/format');
const { buildDuesPeriod, buildDuesRentGrid, buildDuesYearGrid, dueDateFor, startIndexOf, withoutArchivedTenants } = require('../utils/dues');
const { notifyDueSettled, notifyDueReopened } = require('./notificationService');

/* Aidat kalemi = kategorisi "aidat" olan düzenli gider. Panel ve bot bu
   servisi çağırır; ikisi de aynı gider kaydını yazar. */

const CATEGORY = 'aidat';

function normalizePeriod(month, year) {
  const m = Number(month);
  const y = Number(year);
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new Error('Geçersiz ay.');
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error('Geçersiz yıl.');
  return { month: m, year: y };
}

function dueFilter() {
  return { category: CATEGORY };
}

async function findDue(dueId) {
  const due = await Recurrence.findOne({ _id: dueId, category: CATEGORY });
  if (!due) throw new Error('Aidat kalemi bulunamadı.');
  return due;
}

async function loadDues() {
  const dues = await Recurrence.find(dueFilter()).sort({ dayOfMonth: 1, title: 1 }).populate('tenant', 'name isActive');
  return withoutArchivedTenants(dues);
}

async function loadYearGrid(year) {
  const [recurrences, expenses] = await Promise.all([
    loadDues(),
    Expense.find({ year, category: CATEGORY, recurrence: { $ne: null } }),
  ]);
  return buildDuesYearGrid({ year, recurrences, expenses });
}

/* Dönem çizelgesi: kiracıya bağlı kalem kiracının kira yılını izler; bunun
   için kiracının tamamı ve kira ödemeleri de okunur. */
/* Aidat toplama başlangıcı. Kayıtlı değilse Ekim 2026 (aidat o ay
   toplanmaya başlandı). Panelden değiştirilebilir. */
const DEFAULT_DUES_START = '2026-10';

async function getDuesStart() {
  const doc = await Setting.findOne({ key: 'app' }).select('duesStart').lean();
  return doc?.duesStart || DEFAULT_DUES_START;
}

async function setDuesStart(value) {
  const text = String(value || '').trim();
  if (text && startIndexOf(text) === null) throw new Error('Geçersiz başlangıç ayı.');
  await Setting.findOneAndUpdate({ key: 'app' }, { $set: { duesStart: text || DEFAULT_DUES_START } }, { upsert: true });
  return { duesStart: text || DEFAULT_DUES_START };
}

async function loadRentGrid(offset = 0) {
  const dues = withoutArchivedTenants(
    await Recurrence.find(dueFilter()).sort({ dayOfMonth: 1, title: 1 }).populate('tenant')
  );
  const tenantIds = dues.map((item) => item.tenant?._id).filter(Boolean);
  const [expenses, payments, duesStart] = await Promise.all([
    Expense.find({ category: CATEGORY, recurrence: { $in: dues.map((item) => item._id) } }),
    tenantIds.length ? Payment.find({ tenant: { $in: tenantIds } }) : [],
    getDuesStart(),
  ]);
  return buildDuesRentGrid({ recurrences: dues, expenses, payments, offset, duesStart });
}

async function loadPeriod(month, year) {
  const [recurrences, expenses] = await Promise.all([
    loadDues(),
    Expense.find({ year, category: CATEGORY, recurrence: { $ne: null } }),
  ]);
  return buildDuesPeriod({ month, year, recurrences, expenses });
}

/* Kutucuk işaretlendi: dönemin gider kaydı yoksa açılır, varsa ödendi
   işaretlenir. Aynı dönem için ikinci kayıt açılmaz (benzersiz dizin). */
async function markDuePaid({ dueId, month, year, source = 'web' }) {
  const period = normalizePeriod(month, year);
  const due = await findDue(dueId);
  const date = dueDateFor(due, period.month, period.year);

  let expense = await Expense.findOne({ recurrence: due._id, month: period.month, year: period.year });
  if (expense && expense.paid) {
    return { due, expense, skipped: true, reason: 'already_paid', ...period };
  }

  if (expense) {
    expense.paid = true;
    expense.paidAt = now().toDate();
    await expense.save();
  } else {
    try {
      expense = await Expense.create({
        title: due.title,
        category: CATEGORY,
        amount: due.amount,
        date,
        month: period.month,
        year: period.year,
        tenant: due.tenant || null,
        recurrence: due._id,
        note: due.note,
        paid: true,
        paidAt: now().toDate(),
      });
    } catch (error) {
      // Zamanlanmış iş aynı anda kalemi yükümlülüğe çevirmiş olabilir;
      // benzersiz dizin ikinci kaydı reddeder, var olanı işaretleriz.
      if (error.code !== 11000) throw error;
      expense = await Expense.findOne({ recurrence: due._id, month: period.month, year: period.year });
      if (!expense) throw error;
      expense.paid = true;
      expense.paidAt = now().toDate();
      await expense.save();
    }
  }

  const notification = await notifyDueSettled(due, { ...period, amount: expense.amount, source });
  return { due, expense, skipped: false, notification, ...period };
}

/* İşaret kaldırıldı: yükümlülük duruyor, yalnız ödendi bilgisi düşüyor.
   Kayıt silinmez; aidat borcu kaybolmasın. */
async function unmarkDue({ dueId, month, year, source = 'web' }) {
  const period = normalizePeriod(month, year);
  const due = await findDue(dueId);
  const expense = await Expense.findOne({ recurrence: due._id, month: period.month, year: period.year });

  if (!expense || !expense.paid) {
    return { due, skipped: true, reason: 'not_marked', ...period };
  }

  expense.paid = false;
  expense.paidAt = null;
  await expense.save();

  const notification = await notifyDueReopened(due, { ...period, amount: expense.amount, source });
  return { due, expense, skipped: false, notification, ...period };
}

/* Bir ayın aidat tutarını doğrudan yaz. Yanlış girilen ay burada düzelir;
   kayıt yoksa açılır, varsa tutarı ve ödendi bilgisi güncellenir. */
async function setDueAmount({ dueId, month, year, amount, paid = true, source = 'web' }) {
  const period = normalizePeriod(month, year);
  const due = await findDue(dueId);
  const tutar = Math.round((Number(amount) || 0) * 100) / 100;
  if (tutar <= 0) throw new Error('Aidat tutarı pozitif olmalı.');

  let expense = await Expense.findOne({ recurrence: due._id, month: period.month, year: period.year });
  if (expense) {
    expense.amount = tutar;
    expense.paid = Boolean(paid);
    expense.paidAt = paid ? now().toDate() : null;
    await expense.save();
  } else {
    expense = await Expense.create({
      title: due.title,
      category: CATEGORY,
      amount: tutar,
      date: dueDateFor(due, period.month, period.year),
      month: period.month,
      year: period.year,
      tenant: due.tenant || null,
      recurrence: due._id,
      note: due.note,
      paid: Boolean(paid),
      paidAt: paid ? now().toDate() : null,
    });
  }

  const notification = paid
    ? await notifyDueSettled(due, { ...period, amount: tutar, source })
    : await notifyDueReopened(due, { ...period, amount: tutar, source });

  return { due, expense, notification, action: 'set', ...period };
}

/* Aidat fiyat değişikliği: seçilen kalemlerin tutarı yenilenir, ödenmemiş
   (kalan) bütün ayların kaydı da yeni tutara çekilir. Ödenmiş aylar
   gerçekleşmiş harcamadır, onlara dokunulmaz. */
async function repriceDues({ dueIds, amount }) {
  const tutar = Math.round((Number(amount) || 0) * 100) / 100;
  if (tutar <= 0) throw new Error('Aidat tutarı pozitif olmalı.');
  const ids = [...new Set((dueIds || []).map(String))];
  if (!ids.length) throw new Error('Geçersiz aidat kalemi: en az bir kalem seçin.');
  const dues = await Recurrence.find({ _id: { $in: ids }, category: CATEGORY }).select('_id');
  if (dues.length !== ids.length) throw new Error('Aidat kalemi bulunamadı.');
  const found = dues.map((item) => item._id);
  const [kalemler, aylar] = await Promise.all([
    Recurrence.updateMany({ _id: { $in: found } }, { $set: { amount: tutar } }),
    Expense.updateMany({ recurrence: { $in: found }, paid: false }, { $set: { amount: tutar } }),
  ]);
  return { amount: tutar, dueCount: kalemler.modifiedCount || 0, openMonths: aylar.modifiedCount || 0 };
}

/* Kaymış işaretleri sözleşme takvimine taşı (planAlignment önerisi).
   Hedef ayda ödenmemiş kayıt varsa o kayıt ödendi olur ve kaymış kayıt
   silinir; yoksa kaymış kaydın ayı/yılı/tarihi hedefe çekilir. Tutar ve
   ödeme zamanı korunur. */
async function alignDues({ dueIds } = {}) {
  const grid = await loadRentGrid(0);
  const only = Array.isArray(dueIds) && dueIds.length ? new Set(dueIds.map(String)) : null;
  let moved = 0;
  for (const row of grid.rows) {
    if (only && !only.has(row.dueId)) continue;
    const due = await findDue(row.dueId);
    for (const move of row.alignMoves) {
      const source = await Expense.findOne({ _id: move.expenseId, recurrence: due._id, paid: true });
      if (!source) continue;
      const target = await Expense.findOne({ recurrence: due._id, month: move.to.month, year: move.to.year });
      if (target && target.paid) continue;
      if (target) {
        target.amount = source.amount;
        target.paid = true;
        target.paidAt = source.paidAt || now().toDate();
        await target.save();
        await source.deleteOne();
      } else {
        source.month = move.to.month;
        source.year = move.to.year;
        source.date = dueDateFor(due, move.to.month, move.to.year);
        await source.save();
      }
      moved += 1;
    }
  }
  return { moved };
}

async function toggleDue({ dueId, month, year, source = 'web' }) {
  const period = normalizePeriod(month, year);
  const due = await findDue(dueId);
  const expense = await Expense.findOne({ recurrence: due._id, month: period.month, year: period.year });

  if (expense?.paid) {
    const result = await unmarkDue({ dueId, ...period, source });
    return { ...result, action: 'unmarked' };
  }
  const result = await markDuePaid({ dueId, ...period, source });
  return { ...result, action: 'marked' };
}

module.exports = { CATEGORY, DEFAULT_DUES_START, alignDues, getDuesStart, setDuesStart, loadPeriod, loadRentGrid, loadYearGrid, markDuePaid, repriceDues, setDueAmount, toggleDue, unmarkDue };
