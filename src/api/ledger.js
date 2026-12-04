const mongoose = require('mongoose');
require('dotenv').config();

const connectDB = require('../db');
const LedgerEntry = require('../models/ledgerEntry');
const Setting = require('../models/setting');
const { requireWebAuth } = require('../utils/webAuth');
const { requireMoney } = require('../utils/money');

// app/lib/ledgerCategories.js ile aynı anahtarlar.
const LEDGER_CATEGORY_KEYS = ['market', 'yemek', 'arac', 'ulasim', 'fatura', 'saglik', 'ev', 'resmi', 'kisisel', 'diger'];

function serializeEntry(entry) {
  return {
    id: entry._id.toString(),
    title: entry.title,
    amount: entry.amount,
    day: entry.day,
    month: entry.month,
    year: entry.year,
    note: entry.note || '',
    category: entry.category || '',
    createdAt: entry.createdAt ? new Date(entry.createdAt).toISOString() : null,
  };
}

function parseYear(value) {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('Geçersiz yıl.');
  return year;
}

// "2026-10-22" gelir; Date'e çevirmeden bölünür ki UTC kayması olmasın.
function parseDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (!match) throw new Error('Geçersiz gider tarihi.');
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(year, month - 1, day);
  if (check.getMonth() !== month - 1 || check.getDate() !== day) throw new Error('Geçersiz gider tarihi.');
  return { year: parseYear(year), month, day };
}

/* Kullanıcının eklediği alanlar ayarlar belgesinde durur. */
async function customCategories() {
  const doc = await Setting.findOne({ key: 'app' }).lean();
  return (doc?.ledgerCategories || []).map((item) => ({ key: item.key, label: item.label }));
}

function slugify(label) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
  return String(label).toLocaleLowerCase('tr-TR').replace(/[çğıöşü]/g, (c) => map[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20);
}

function parseEntryInput(body = {}, allowed = LEDGER_CATEGORY_KEYS) {
  const title = String(body.title || '').trim();
  if (!title || title.length > 120) throw new Error('Gider başlığı 1-120 karakter olmalı.');
  return {
    title,
    amount: requireMoney(body.amount, 'expense'),
    ...parseDay(body.date),
    note: String(body.note || '').trim().slice(0, 240),
    category: allowed.includes(body.category) ? body.category : '',
  };
}

module.exports = async (req, res) => {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireWebAuth(req, res)) return;

  try {
    if (mongoose.connection.readyState !== 1) await connectDB();

    const action = String(req.query.action || '');
    // Alan (kategori) yönetimi: POST ?action=categories { label } ekler,
    // DELETE ?action=categories&key=… kaldırır (kayıtlar "Diğer"e düşer).
    if (action === 'categories') {
      const current = await customCategories();
      if (req.method === 'POST') {
        const label = String(req.body?.label || '').trim().slice(0, 24);
        if (!label) return res.status(400).json({ error: 'Alan adı yazılmalı.' });
        if (current.length >= 20) return res.status(400).json({ error: 'En fazla 20 alan eklenebilir.' });
        if (current.some((item) => item.label.toLocaleLowerCase('tr-TR') === label.toLocaleLowerCase('tr-TR'))) {
          return res.status(400).json({ error: 'Bu alan zaten var.' });
        }
        let key = 'k-' + (slugify(label) || 'alan');
        while (current.some((item) => item.key === key) || LEDGER_CATEGORY_KEYS.includes(key)) key += '-';
        const next = [...current, { key, label }];
        await Setting.findOneAndUpdate({ key: 'app' }, { $set: { ledgerCategories: next } }, { upsert: true });
        return res.status(201).json({ categories: next, category: { key, label } });
      }
      if (req.method === 'DELETE') {
        const key = String(req.query.key || '');
        const next = current.filter((item) => item.key !== key);
        await Setting.findOneAndUpdate({ key: 'app' }, { $set: { ledgerCategories: next } }, { upsert: true });
        await LedgerEntry.updateMany({ category: key }, { $set: { category: '' } });
        return res.status(200).json({ categories: next });
      }
      return res.status(405).json({ error: 'Method not allowed' });
    }

    if (req.method === 'GET') {
      const year = parseYear(req.query.year);
      const [entries, months] = await Promise.all([
        LedgerEntry.find({ year }).sort({ month: -1, day: -1, createdAt: -1 }),
        // Genel toplam paneli yıldan bağımsız: girilen her kayıt, ay ay.
        LedgerEntry.aggregate([
          { $group: { _id: { year: '$year', month: '$month' }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
          { $sort: { '_id.year': -1, '_id.month': -1 } },
        ]),
      ]);
      const summary = months.map((item) => ({
        year: item._id.year,
        month: item._id.month,
        total: item.total,
        count: item.count,
      }));
      return res.status(200).json({
        year,
        entries: entries.map(serializeEntry),
        categories: await customCategories(),
        summary: {
          total: summary.reduce((sum, item) => sum + item.total, 0),
          count: summary.reduce((sum, item) => sum + item.count, 0),
          months: summary,
        },
      });
    }

    if (req.method === 'POST') {
      const custom = await customCategories();
      const entry = await LedgerEntry.create(parseEntryInput(req.body, [...LEDGER_CATEGORY_KEYS, ...custom.map((c) => c.key)]));
      return res.status(201).json({ entry: serializeEntry(entry) });
    }

    const id = String(req.query.id || req.body?.id || '').trim();
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: 'Geçersiz kayıt kimliği.' });
    const entry = await LedgerEntry.findById(id);
    if (!entry) return res.status(404).json({ error: 'Kayıt bulunamadı.' });

    if (req.method === 'DELETE') {
      await entry.deleteOne();
      return res.status(200).json({ entry: serializeEntry(entry) });
    }

    const custom = await customCategories();
    Object.assign(entry, parseEntryInput(req.body, [...LEDGER_CATEGORY_KEYS, ...custom.map((c) => c.key)]));
    await entry.save();
    return res.status(200).json({ entry: serializeEntry(entry) });
  } catch (error) {
    console.error('Ledger API error:', error);
    const status = /olmalı|Geçersiz/.test(error.message || '') ? 400 : 500;
    return res.status(status).json({ error: error.message || 'Gider notu işlemi başarısız.' });
  }
};
