const Setting = require('../models/setting');

const SETTING_KEY = 'app';
const CACHE_MS = 15000;
const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
const CHAT_ID_PATTERN = /^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/;

let cache = null;
let cachedAt = 0;

function splitList(value) {
  return String(value || '')
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function unique(list) {
  return Array.from(new Set(list));
}

function envEmailRecipients() {
  return unique(splitList(process.env.EMAIL_TO));
}

function envTelegramChatIds() {
  return unique(splitList(process.env.OWNER_CHAT_ID));
}

/* Türkiye numarasını tek biçime indirir: 0551…, 551…, +90 551…, 90551…
   hepsi 90551… olur. Boşsa boş döner. */
function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = '90' + digits.slice(1);
  if (digits.length === 10 && digits.startsWith('5')) digits = '90' + digits;
  return digits;
}

function shape(stored) {
  const emailOverride = unique(stored?.emailRecipients || []);
  const telegramOverride = unique(stored?.telegramChatIds || []);
  const emailDefaults = envEmailRecipients();
  const telegramDefaults = envTelegramChatIds();

  return {
    emailRecipients: emailOverride.length ? emailOverride : emailDefaults,
    telegramChatIds: telegramOverride.length ? telegramOverride : telegramDefaults,
    usesEmailDefaults: emailOverride.length === 0,
    usesTelegramDefaults: telegramOverride.length === 0,
    emailDefaults,
    telegramDefaults,
    otpPhone: stored?.otpPhone || '',
    otpChatIds: unique(stored?.otpChatIds || []),
  };
}

function invalidate() {
  cache = null;
  cachedAt = 0;
}

/* Veritabanına ulaşılamazsa ayar okumak bildirim göndermeyi engellememeli;
   o durumda ortam değişkenindeki hedeflere düşülür. */
async function getSettings() {
  if (cache && Date.now() - cachedAt < CACHE_MS) return cache;

  let stored = null;
  try {
    stored = await Setting.findOne({ key: SETTING_KEY }).lean();
  } catch (error) {
    console.error('Ayarlar okunamadı, ortam değişkenlerine düşülüyor:', error.message);
    return shape(null);
  }

  cache = shape(stored);
  cachedAt = Date.now();
  return cache;
}

function validate({ emailRecipients, telegramChatIds }) {
  const emails = unique(Array.isArray(emailRecipients) ? emailRecipients.map((v) => String(v).trim()).filter(Boolean) : []);
  const chatIds = unique(Array.isArray(telegramChatIds) ? telegramChatIds.map((v) => String(v).trim()).filter(Boolean) : []);

  if (emails.length > 20) throw new Error('En fazla 20 e-posta adresi eklenebilir.');
  if (chatIds.length > 20) throw new Error('En fazla 20 Telegram hedefi eklenebilir.');

  const badEmail = emails.find((value) => !EMAIL_PATTERN.test(value));
  if (badEmail) throw new Error('Geçersiz e-posta adresi: ' + badEmail);

  const badChat = chatIds.find((value) => !CHAT_ID_PATTERN.test(value));
  if (badChat) throw new Error('Geçersiz Telegram hedefi: ' + badChat + ' (sayısal sohbet kimliği ya da @kullaniciadi)');

  return { emails, chatIds };
}

async function saveSettings(input) {
  const { emails, chatIds } = validate(input);
  const update = { emailRecipients: emails, telegramChatIds: chatIds };
  if (input.otpPhone !== undefined) {
    const phone = normalizePhone(input.otpPhone);
    if (phone && !/^905\d{9}$/.test(phone)) {
      throw new Error('Geçersiz telefon numarası: 05XX XXX XX XX biçiminde yaz.');
    }
    const current = await Setting.findOne({ key: SETTING_KEY }).lean();
    update.otpPhone = phone;
    // Numara değişince eski numarayla bağlanan hesaplar kod almasın.
    if ((current?.otpPhone || '') !== phone) update.otpChatIds = [];
  }
  await Setting.findOneAndUpdate(
    { key: SETTING_KEY },
    { $set: update },
    { upsert: true, new: true }
  );
  invalidate();
  return getSettings();
}

/* Botta numarasını paylaşan ve kayıtlı numarayla eşleşen hesabı giriş
   kodu alıcılarına ekler. Eşleşmezse false. */
async function linkOtpChat(chatId, phone) {
  const settings = await getSettings();
  const wanted = normalizePhone(settings.otpPhone);
  if (!wanted || normalizePhone(phone) !== wanted) return false;
  await Setting.findOneAndUpdate(
    { key: SETTING_KEY },
    { $addToSet: { otpChatIds: String(chatId) } },
    { upsert: true }
  );
  invalidate();
  return true;
}

module.exports = {
  linkOtpChat,
  normalizePhone,
  envEmailRecipients,
  envTelegramChatIds,
  getSettings,
  invalidate,
  saveSettings,
  splitList,
};
