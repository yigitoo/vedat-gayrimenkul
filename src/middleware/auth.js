const { Markup } = require('telegraf');
const { linkOtpChat, getSettings } = require('../services/settings');

/* Bot yalnız sahibine (OWNER_CHAT_ID) açıktır. Başkası yazarsa sohbet
   kimliği söylenir; panelde giriş kodu telefonu tanımlıysa "Numaramı
   paylaş" düğmesi de çıkar. Paylaşılan numara kayıtlı numarayla eşleşirse
   bu hesap yalnız panel giriş kodlarını almak üzere eklenir (botun geri
   kalanına yine erişemez). */
const SHARE_LABEL = '📱 Numaramı paylaş';

async function handleStranger(ctx, userId) {
  const contact = ctx.message?.contact;
  if (contact) {
    // Yalnız kişinin kendi numarası kabul edilir; başkasının kartı değil.
    if (String(contact.user_id) !== userId) {
      return ctx.reply('Lütfen başkasının değil, kendi numaranı paylaş.');
    }
    const linked = await linkOtpChat(ctx.chat.id, contact.phone_number);
    if (linked) {
      return ctx.reply(
        '✅ Numaran doğrulandı. Panel giriş kodları artık buraya da gelecek.',
        Markup.removeKeyboard()
      );
    }
    return ctx.reply('Bu numara panel giriş kodu için kayıtlı değil.', Markup.removeKeyboard());
  }

  let phoneSet = false;
  try {
    phoneSet = Boolean((await getSettings()).otpPhone);
  } catch {
    phoneSet = false;
  }
  if (phoneSet) {
    return ctx.reply(
      'Panel giriş kodunu Telegram\'dan almak için numaranı doğrula: aşağıdaki düğmeye bas.\nSenin ID: ' + userId,
      Markup.keyboard([[Markup.button.contactRequest(SHARE_LABEL)]]).oneTime().resize()
    );
  }
  return ctx.reply(`Yetkisiz erişim. Senin ID: ${userId}`);
}

module.exports = async function authMiddleware(ctx, next) {
  const userId = String(ctx.from?.id);
  if (userId !== process.env.OWNER_CHAT_ID) {
    console.log(`Auth rejected: user=${userId}, expected=${process.env.OWNER_CHAT_ID}`);
    return handleStranger(ctx, userId);
  }
  return next();
};
