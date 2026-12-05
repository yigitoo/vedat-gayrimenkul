const mongoose = require('mongoose');
require('dotenv').config();

const connectDB = require('../db');
const { requireWebAuth } = require('../utils/webAuth');
const { now } = require('../utils/format');
const { alignDues, setDuesStart, loadPeriod, loadRentGrid, loadYearGrid, markDuePaid, repriceDues, setDueAmount, unmarkDue } = require('../services/dues');
const { requireMoney } = require('../utils/money');

function parseYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : now().year();
}

function parseMonth(value) {
  const month = Number(value);
  return Number.isInteger(month) && month >= 1 && month <= 12 ? month : now().month() + 1;
}

module.exports = async (req, res) => {
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireWebAuth(req, res)) return;

  try {
    if (mongoose.connection.readyState !== 1) await connectDB();

    if (req.method === 'GET') {
      const year = parseYear(req.query.year);
      if (String(req.query.scope || '') === 'period') {
        return res.status(200).json(await loadPeriod(parseMonth(req.query.month), year));
      }
      if (String(req.query.scope || '') === 'rent') {
        const offset = Number(req.query.offset);
        return res.status(200).json(await loadRentGrid(Number.isInteger(offset) && Math.abs(offset) <= 50 ? offset : 0));
      }
      return res.status(200).json(await loadYearGrid(year));
    }

    // Aidat toplama başlangıcı (öncesi pasif).
    if (req.method === 'POST' && req.body?.action === 'start') {
      return res.status(200).json(await setDuesStart(req.body?.duesStart));
    }

    // Kaymış işaretleri sözleşme takvimine hizala (önce panel önizler).
    if (req.method === 'POST' && req.body?.action === 'align') {
      const dueIds = Array.isArray(req.body?.dueIds) ? req.body.dueIds.map(String).filter((id) => mongoose.isValidObjectId(id)) : [];
      return res.status(200).json(await alignDues({ dueIds }));
    }

    // Toplu fiyat değişikliği: seçilen kalemler ve kalan (ödenmemiş) ayları.
    if (req.method === 'PUT') {
      const dueIds = Array.isArray(req.body?.dueIds) ? req.body.dueIds.map(String) : [];
      if (!dueIds.length || !dueIds.every((id) => mongoose.isValidObjectId(id))) {
        return res.status(400).json({ error: 'Geçersiz aidat kalemi.' });
      }
      const amount = requireMoney(req.body?.amount, 'due');
      return res.status(200).json(await repriceDues({ dueIds, amount }));
    }

    const dueId = String(req.query.dueId || req.body?.dueId || '').trim();
    if (!mongoose.isValidObjectId(dueId)) {
      return res.status(400).json({ error: 'Geçersiz aidat kalemi.' });
    }

    const month = Number(req.query.month ?? req.body?.month);
    const year = Number(req.query.year ?? req.body?.year);
    if (!Number.isInteger(month) || month < 1 || month > 12 ||
        !Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({ error: 'Geçersiz dönem.' });
    }

    if (req.method === 'DELETE') {
      const result = await unmarkDue({ dueId, month, year, source: 'web' });
      return res.status(200).json({ skipped: result.skipped, reason: result.reason, month, year });
    }

    if (req.body?.amount !== undefined && String(req.body.amount).trim() !== '') {
      const amount = requireMoney(req.body.amount, 'due');
      const result = await setDueAmount({
        dueId,
        month,
        year,
        amount,
        paid: req.body.paid !== false,
        source: 'web',
      });
      return res.status(200).json({ action: 'set', amount: result.expense.amount, month, year });
    }

    const result = await markDuePaid({ dueId, month, year, source: 'web' });
    return res.status(result.skipped ? 200 : 201).json({
      skipped: result.skipped,
      reason: result.reason,
      amount: result.expense?.amount ?? 0,
      month,
      year,
    });
  } catch (error) {
    console.error('Dues API error:', error);
    const status = /Geçersiz|bulunamadı|olmalı/.test(error.message || '') ? 400 : 500;
    return res.status(status).json({ error: error.message || 'Aidat işlemi başarısız.' });
  }
};
