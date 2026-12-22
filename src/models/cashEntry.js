const { Schema, model, models } = require('mongoose');

/* Kasa gideri. Kasa ekranında girilir ve yalnız o ayın kalanından düşer:
   Kalan = (kira tahsilatı + otobüs kalanı) − kasa giderleri.
   Gider notlarına ve mülk giderlerine karışmaz. Gün/ay/yıl ayrı tutulur,
   böylece saat dilimi kayması bir kaydı yan aya atamaz. */
const cashEntrySchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  amount: { type: Number, required: true, min: 0 },
  day: { type: Number, required: true, min: 1, max: 31 },
  month: { type: Number, required: true, min: 1, max: 12 },
  year: { type: Number, required: true },
  note: { type: String, default: '', trim: true, maxlength: 240 },
}, { timestamps: true });

cashEntrySchema.index({ year: 1, month: 1, day: 1 });

// Sıcak yenilemede model ikinci kez derlenmesin.
module.exports = models.CashEntry || model('CashEntry', cashEntrySchema);
