const mongoose = require('mongoose');
require('dotenv').config();

const connectDB = require('../db');
const Tenant = require('../models/tenant');
const Payment = require('../models/payment');
const Notification = require('../models/notification');
const { requireWebAuth } = require('../utils/webAuth');
const { parsePeriod, serializePayment, serializeStatus } = require('../utils/api');
const { formatMonthYear } = require('../utils/format');
const { buildPaymentsByTenant, getMonthlyStatuses } = require('../utils/rentSchedule');
const { isTelegramConfigured } = require('../services/telegram');
const { isMailConfigured } = require('../utils/mailer');
const { getSettings } = require('../services/settings');
const Expense = require('../models/expense');
const LedgerEntry = require('../models/ledgerEntry');
const { serializeExpense } = require('../utils/api');
const { buildAgenda } = require('../utils/reports');
const { categoryLabel } = require('../utils/categories');
const { plannedFor } = require('../services/recurrence');
const Recurrence = require('../models/recurrence');
const { buildDuesPeriod } = require('../utils/dues');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!requireWebAuth(req, res)) return;

  try {
    if (mongoose.connection.readyState !== 1) await connectDB();

    const { month, year } = parsePeriod(req.query);
    const settings = await getSettings();
    const tenants = await Tenant.find({ isActive: true }).sort({ name: 1 });
    const archivedCount = await Tenant.countDocuments({ isActive: false, deletedAt: null });
    const payments = await Payment.find({ month, year }).sort({ date: -1 });
    const expenses = await Expense.find({ month, year }).sort({ date: -1 }).populate('tenant', 'name');
    const paymentsByTenant = buildPaymentsByTenant(payments);
    const statuses = getMonthlyStatuses(tenants, paymentsByTenant, month, year);
    const recentPayments = await Payment.find()
      .sort({ date: -1 })
      .limit(8)
      .populate('tenant', 'name');
    const notifications = await Notification.find()
      .sort({ createdAt: -1 })
      .limit(12)
      .lean();

    /* Önden ödeme (2-3 aylık peşin kira). Kutu hangi aya işaretlendiyse o
       ayın tahsilatıdır: Aralık'ta Ocak kutusu işaretlenirse Ocak'a geçince
       o kira Ocak tahsilatında görünür, çubuk ilerler ("önceden alındı").
       Paranın geldiği ay (Aralık) ise sonraki aylara işaretlenen kısmı da
       "önden" diye tahsilatına ekler. Ay sınırları Türkiye saatine göre. */
    const monthStart = new Date(Date.UTC(year, month - 1, 1) - 3 * 3600000);
    const monthEnd = new Date(Date.UTC(year, month, 1) - 3 * 3600000);
    const prepaidByTenant = {};
    for (const payment of payments) {
      if (payment.date && payment.date < monthStart) {
        const key = payment.tenant.toString();
        prepaidByTenant[key] = (prepaidByTenant[key] || 0) + payment.amount;
      }
    }
    const prepaidIn = statuses.reduce(
      (sum, item) => sum + Math.min(item.expected, prepaidByTenant[item.tenant._id.toString()] || 0),
      0
    );
    const prepaidCount = statuses.filter((item) => prepaidByTenant[item.tenant._id.toString()] > 0).length;
    const advancePayments = await Payment.find({
      date: { $gte: monthStart, $lt: monthEnd },
      $or: [{ year: { $gt: year } }, { year, month: { $gt: month } }],
    }).lean();
    const advanceReceived = advancePayments.reduce((sum, payment) => sum + payment.amount, 0);
    const advanceMonths = new Set(advancePayments.map((p) => p.tenant + ':' + p.year + ':' + p.month)).size;

    // Ayın beklenen kirası kira geçmişinden gelir; ileri tarihli zam bu ayı şişirmez.
    const ownReceived = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const totalExpected = statuses.reduce((sum, item) => sum + item.expected, 0);
    const totalReceived = ownReceived + advanceReceived;
    const partialReceived = statuses.filter((item) => item.partial).reduce((sum, item) => sum + item.totalPaid, 0);
    const paidCount = statuses.filter((item) => item.paid).length;
    const partialCount = statuses.filter((item) => item.partial).length;
    const overdueCount = statuses.filter((item) => item.status === 'overdue').length;
    const upcomingCount = statuses.filter((item) => item.status === 'upcoming').length;
    // Çubuk bu ay eline geçen bütün kirayı gösterir: bu ayın kirası
    // (önceden alınanlar dahil) + bu ay gelip sonraki aylara işaretlenen önden ödemeler.
    const collectionRate = totalExpected
      ? Math.min(Math.round((totalReceived / totalExpected) * 100), 100)
      : statuses.length ? 100 : 0;
    const totalExpense = expenses.reduce((sum, expense) => sum + expense.amount, 0);
    // Gider notları (kişisel harcamalar) net kira gelirine karışmaz; Özet'te
    // ayrı satırda "gider notları sonrası" gösterilir.
    const ledgerRows = await LedgerEntry.aggregate([
      { $match: { month, year } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    const ledgerTotal = ledgerRows[0]?.total || 0;
    const planned = await plannedFor(month, year);
    const dueItems = await Recurrence.find({ category: 'aidat' })
      .sort({ dayOfMonth: 1, title: 1 })
      .populate('tenant', 'name');
    const dues = buildDuesPeriod({ month, year, recurrences: dueItems, expenses });
    const agenda = buildAgenda(tenants);

    return res.status(200).json({
      period: {
        month,
        year,
        label: formatMonthYear(month, year),
      },
      metrics: {
        totalExpected,
        totalReceived,
        outstanding: statuses.reduce((sum, item) => sum + item.remaining, 0),
        ownReceived,
        advanceReceived,
        advanceMonths,
        prepaidIn,
        prepaidCount,
        partialReceived,
        collectionRate,
        tenantCount: tenants.length,
        paidCount,
        partialCount,
        overdueCount,
        upcomingCount,
        totalExpense,
        netIncome: totalReceived - totalExpense,
        ledgerTotal,
        afterLedger: totalReceived - totalExpense - ledgerTotal,
        dueExpected: dues.totals.expected,
        dueSettled: dues.totals.settled,
        dueOutstanding: dues.totals.outstanding,
        dueOverdueCount: dues.totals.overdueCount,
        deposits: tenants.reduce((sum, tenant) => sum + (tenant.deposit || 0), 0),
      },
      expenses: expenses.map(serializeExpense),
      dues,
      expenseCategories: Expense.CATEGORIES.map((value) => ({ value, label: categoryLabel(value) })),
      planned,
      agenda,
      statuses: statuses.map(serializeStatus),
      payments: payments.map(serializePayment),
      recentPayments: recentPayments.map(serializePayment),
      notifications: notifications.map((item) => ({
        id: item._id.toString(),
        type: item.type,
        title: item.title,
        message: item.message,
        channel: item.channel,
        status: item.status,
        error: item.error || '',
        sentAt: item.sentAt ? new Date(item.sentAt).toISOString() : null,
        createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : null,
      })),
      integrations: {
        telegram: isTelegramConfigured() && settings.telegramChatIds.length > 0,
        email: isMailConfigured() && settings.emailRecipients.length > 0,
        telegramTokenSet: isTelegramConfigured(),
        emailTransportSet: isMailConfigured(),
      },
      settings,
      archivedCount,
    });
  } catch (error) {
    console.error('Dashboard API error:', error);
    return res.status(500).json({ error: 'Panel verisi alınamadı.' });
  }
};
