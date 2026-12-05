const { Schema, model, models } = require('mongoose');

/* Uygulama ayarları tek bir belgede durur (key: 'app').
   Liste boşsa ortam değişkenindeki değer geçerlidir; bu yüzden alanı
   temizlemek "varsayılana dön" anlamına gelir. */
const settingSchema = new Schema({
  key: { type: String, required: true, unique: true, default: 'app' },
  emailRecipients: { type: [String], default: [] },
  telegramChatIds: { type: [String], default: [] },
  // Giriş kodu için Telegram numarası (yalnız rakam, 90… biçiminde). Bu
  // numarayı botta "Numaramı paylaş" ile doğrulayan hesaplar otpChatIds'e
  // eklenir ve panel giriş kodunu alır (diğer bildirimleri almaz).
  otpPhone: { type: String, default: '' },
  otpChatIds: { type: [String], default: [] },
  // Gider notları için kullanıcının eklediği alanlar (ör. Banka/teminat).
  ledgerCategories: { type: [{ key: String, label: String }], default: [] },
  // Aidat toplamaya başlanan ay ('YYYY-MM'). Öncesindeki aidat kutuları pasif.
  duesStart: { type: String, default: '' },
}, { timestamps: true });

// Sıcak yenilemede model ikinci kez derlenmesin.
module.exports = models.Setting || model('Setting', settingSchema);
