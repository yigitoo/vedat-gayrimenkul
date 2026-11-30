const mongoose = require('mongoose');
require('dotenv').config();

const connectDB = require('../db');
const Tenant = require('../models/tenant');
const { requireWebAuth } = require('../utils/webAuth');

/* Depozito takibi. Kiracı kaydının üzerinde durur (ayrı koleksiyon yok):
   arşivlenen kiracı burada da arşive düşer, silinen kiracı listeden çıkar.
   Tutar girilmemişse bir aylık kira bedeli varsayılır.
   Durum: alınan ≥ tutar → full, 0 < alınan → partial, hiç alınmamış ve
   "Alınmadı" işaretli → none, hiç işaretlenmemiş → free (depozitosuz;
   toplamlara girmez).
   GET liste · PATCH ?id { amount, received, expected, returned } */

function serialize(tenant) {
  const amount = tenant.deposit > 0 ? tenant.deposit : tenant.rentAmount;
  const received = Math.max(Number(tenant.depositReceived) || 0, 0);
  const expected = Boolean(tenant.depositExpected);
  const status = received >= amount ? 'full' : received > 0 ? 'partial' : expected ? 'none' : 'free';
  return {
    id: tenant._id.toString(),
    name: tenant.name,
    address: tenant.address,
    rentAmount: tenant.rentAmount,
    amount,
    amountIsDefault: !(tenant.deposit > 0),
    received,
    expected,
    remaining: Math.max(amount - received, 0),
    status,
    isActive: tenant.isActive,
    returnedAt: tenant.depositReturnedAt ? new Date(tenant.depositReturnedAt).toISOString() : null,
  };
}

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function parseAmount(value, label) {
  const text = String(value ?? '').trim().replace(/\s/g, '');
  const normalized = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text.replace(/\.(?=\d{3}(\D|$))/g, '');
  const number = Number(normalized);
  if (text === '' || !Number.isFinite(number) || number < 0 || number > 100000000) {
    throw badRequest(label + ' geçerli bir tutar olmalı.');
  }
  return Math.round(number * 100) / 100;
}

module.exports = async (req, res) => {
  if (!['GET', 'PATCH'].includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireWebAuth(req, res)) return;

  try {
    if (mongoose.connection.readyState !== 1) await connectDB();

    if (req.method === 'GET') {
      const tenants = await Tenant.find({ deletedAt: null }).sort({ name: 1 });
      return res.status(200).json({ deposits: tenants.map(serialize) });
    }

    const id = String(req.query.id || req.body?.id || '').trim();
    if (!mongoose.isValidObjectId(id)) throw badRequest('Geçersiz kiracı.');
    const tenant = await Tenant.findOne({ _id: id, deletedAt: null });
    if (!tenant) return res.status(404).json({ error: 'Kiracı bulunamadı.' });

    const body = req.body || {};
    if (body.amount !== undefined) {
      const amount = parseAmount(body.amount, 'Depozito');
      if (amount <= 0) throw badRequest('Depozito sıfırdan büyük olmalı.');
      tenant.deposit = amount;
    }
    if (body.received !== undefined) {
      tenant.depositReceived = parseAmount(body.received, 'Alınan tutar');
    }
    if (body.expected !== undefined) {
      tenant.depositExpected = Boolean(body.expected);
    }
    if (body.returned !== undefined) {
      tenant.depositReturnedAt = body.returned ? new Date() : null;
    }
    await tenant.save();
    return res.status(200).json({ deposit: serialize(tenant) });
  } catch (error) {
    if (error.status !== 400) console.error('Deposits API error:', error);
    return res.status(error.status || 500).json({ error: error.message || 'Depozito işlemi başarısız.' });
  }
};
