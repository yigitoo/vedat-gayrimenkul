const mongoose = require('mongoose');
require('dotenv').config();

const connectDB = require('../db');
const CashEntry = require('../models/cashEntry');
const LedgerEntry = require('../models/ledgerEntry');
const Payment = require('../models/payment');
const Tenant = require('../models/tenant');
const BusDay = require('../models/busDay');
const { requireWebAuth } = require('../utils/webAuth');
const { requireMoney } = require('../utils/money');
const { buildCashYear } = require('../utils/cashbook');

/* Kasa: GET ?year= ay ay gelir (kira + otobüs), gider ve kalan.
   Gider = o ayın gider notları (Gider notları ekranı) + varsa eski kasa
   kayıtları. Yeni gider Kasa ekranından da /api/ledger'a yazılır; burada
   POST/PATCH ?id=/DELETE ?id= yalnız eski kasa kayıtları içindir. */

function serializeEntry(entry, source = 'kasa') {
  return {
    source,
    category: entry.category || '',
    id: entry._id.toString(),
    title: entry.title,
    amount: entry.amount,
    day: entry.day,
    month: entry.month,
    year: entry.year,
    note: entry.note || '',
  };
}

function parseYear(value) {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('Geçersiz yıl.');
  return year;
}

// "2026-12-22" gelir; Date'e çevirmeden bölünür ki UTC kayması olmasın.
function parseDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (!match) throw new Error('Geçersiz gider tarihi.');
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(year, month - 1, day);
  if (check.getMonth() !== month - 1 || check.getDate() !== day) throw new Error('Geçersiz gider tarihi.');
  return { year: parseYear(year), month, day };
}

function parseEntryInput(body = {}) {
  const title = String(body.title || '').trim();
  if (!title || title.length > 120) throw new Error('Gider adı 1-120 karakter olmalı.');
  return {
    title,
    amount: requireMoney(body.amount, 'expense'),
    ...parseDay(body.date),
    note: String(body.note || '').trim().slice(0, 240),
  };
}

async function loadYear(year) {
  const rangeStart = new Date(year, 0, 1);
  const rangeEnd = new Date(year + 1, 0, 1);
  const [tenants, payments, busDays, cashEntries, ledgerEntries] = await Promise.all([
    Tenant.find({ isActive: true }).select('_id'),
    Payment.find({ date: { $gte: rangeStart, $lt: rangeEnd } }).select('tenant amount date'),
    BusDay.find({ year }).select('month year gross net'),
    CashEntry.find({ year }),
    LedgerEntry.find({ year }),
  ]);
  const entries = [
    ...ledgerEntries.map((item) => serializeEntry(item, 'ledger')),
    ...cashEntries.map((item) => serializeEntry(item, 'kasa')),
  ].sort((a, b) => b.month - a.month || b.day - a.day);
  // Arşivdeki kiracının tahsilatı raporlardaki gibi hiçbir toplama girmez.
  const activeIds = new Set(tenants.map((tenant) => tenant._id.toString()));
  const visible = payments.filter((item) => item.tenant && activeIds.has(item.tenant.toString()));
  return {
    ...buildCashYear({ year, payments: visible, busDays, entries }),
    entries,
  };
}

module.exports = async (req, res) => {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireWebAuth(req, res)) return;

  try {
    if (mongoose.connection.readyState !== 1) await connectDB();

    if (req.method === 'GET') {
      return res.status(200).json(await loadYear(parseYear(req.query.year)));
    }

    if (req.method === 'POST') {
      const entry = await CashEntry.create(parseEntryInput(req.body));
      return res.status(201).json({ entry: serializeEntry(entry) });
    }

    const id = String(req.query.id || req.body?.id || '').trim();
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: 'Geçersiz kayıt kimliği.' });
    const entry = await CashEntry.findById(id);
    if (!entry) return res.status(404).json({ error: 'Kayıt bulunamadı.' });

    if (req.method === 'DELETE') {
      await entry.deleteOne();
      return res.status(200).json({ entry: serializeEntry(entry) });
    }

    Object.assign(entry, parseEntryInput(req.body));
    await entry.save();
    return res.status(200).json({ entry: serializeEntry(entry) });
  } catch (error) {
    console.error('Cashbook API error:', error);
    const status = /olmalı|Geçersiz|Tutar|tutar/.test(error.message || '') ? 400 : 500;
    return res.status(status).json({ error: error.message || 'Kasa işlemi başarısız.' });
  }
};
