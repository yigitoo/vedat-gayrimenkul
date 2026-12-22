# Vedat Gayrimenkul · Kira Takip — Proje özeti

Bu metin iki bölümden oluşur: **1) Uygulamanın altyapısı**, **2) Bu sohbette yapılanların geçmişi**.
Başka bir yapay zekâya ya da geliştiriciye projeyi devretmek için olduğu gibi kopyalanabilir.
Şifre, anahtar ve e-posta gibi gizli değerler bilerek yazılmadı; yalnız ayar adları var.

Depo: `github.com/yigitoo/vedat-gayrimenkul` (ana dal: `master`) · Yayın: Vercel

---

## 1. Altyapı

### 1.1 Genel yapı
Tek kullanıcılı, Türkçe bir kira takip paneli. Üç parça aynı veritabanını kullanır:

| Parça | Ne yapar | Nerede |
|---|---|---|
| **Web paneli (PWA)** | Telefona kurulabilen, çevrimdışı da açılabilen yönetim paneli | `app/` (Next.js), `styles.css` |
| **API** | Panelin konuştuğu sunucu uçları | `pages/api/[...route].js` → `src/api/*.js` |
| **Telegram botu** | Ödeme girme, kiracı ekleme, özet ve hatırlatma mesajları | `src/index.js`, `src/commands/`, `src/scenes/` |
| **Zamanlanmış görevler (cron)** | Hatırlatmalar, aylık rapor, TÜFE ve zam kontrolü | `src/api/cron.js`, `vercel.json` |

### 1.2 Teknolojiler
- **Next.js 16** (App Router) + **React 19**, düz CSS (`styles.css`, katmanlı; tasarım kuralları `docs/tasarim-sistemi.md`)
- **MongoDB** + **Mongoose 9**
- **Telegraf 4** (Telegram botu)
- **pdfkit** (PDF raporları, gömülü Inter yazı tipi), **exceljs** (Excel dışa aktarım)
- **nodemailer 10** (e-posta: giriş kodu, aylık rapor)
- **dayjs**, **node-cron**, ikonlar **@phosphor-icons/react** · Next.js 16.4.6, mongoose 9.13
- Barındırma: **Vercel** (Hobby). Tüm API'ler tek işlevde toplanır (Hobby'de işlev sayısı sınırı yüzünden): `pages/api/[...route].js`.

### 1.3 Ekranlar (panel)
Menü grupları: **Genel, Kira, İşletme, Planlama** + Ayarlar. Adres: `?ekran=<ad>`.

| Ekran | Adres | Özet |
|---|---|---|
| Özet | `ozet` | Dönem tahsilatı (büyük rakam + ilerleme), açık bakiye/net gelir, durum kartları, bekleyen kiralar, gündem, son ödemeler |
| Takvim | `takvim` | Ay/ajanda; üstte özet (beklenen, tahsil edilen, kalan, **geciken kira sayısı**, net) + yüzdeli tahsilat çizgisi; seçili günün altında **günün beklenen toplamı** (ödendikçe düşer) |
| Ödemeler | `odemeler` | 4 sekme: **Yıl tablosu** (varsayılan; her kiracının kartı kendi **kira yılını** gösterir, ör. Ara 26 – Kas 27; zam girilince yeni fiyatla 12 boş kutu; Toplu düzelt), **Dönem defteri**, **Günlük tahsilat** (üstte Gecikenler, ortada günün tahsilatı, en altta zam önerileri), **Arşiv** (kapanan kira yılları ve arşive alınan kiracılar; dönem ve kiracı başına toplam + aylık ortalama, Excel) |
| Kiracılar | `kiracilar` | Kiracı dosyası, arşiv, silinenler (15 gün), zam önerileri |
| Aidat | `aidat` | Aidat kalemleri × 12 ay |
| Otobüs | `otobus` | Hat defteri: günlük hasılat, mazot, yövmiye |
| Gider notları | `gidernotlari` | Bağımsız harcamalar; üstte ay özeti (nereye gitti, en büyük 5 harcama), alan (otomatik tahmin) |
| **Depozito** | `depozito` | Kiracı başına depozito: Alındı / Alınmadı / kısmi tutar / Depozitosuz (işaretlenmemiş); arşivde iade |
| Yapılacaklar | `yapilacaklar` | Takvime not, geri sayım |
| Raporlar | `raporlar` | Aylık/yıllık rapor, PDF/Excel, **Vergi özeti** (kira geliri beyanı) |
| Akış | `akis` | Son kayıtlar, bildirim geçmişi |
| Ayarlar | `ayarlar` | Bildirimler, TÜFE oranları, oturum |

### 1.4 Veri modelleri (`src/models/`)
`tenant` (kiracı, kira geçmişi `rentHistory`, ertelemeler, zam "şimdilik geç" kayıtları, arşiv/silme) ·
`payment` (kiracı, ay, yıl, tutar, tarih, kaynak: web/telegram/system) ·
`expense`, `recurrence` (düzenli gider/aidat), `ledgerEntry`, `bus`, `busDay`, `todo`,
`notification`, `setting`, `loginOtp`, `cpiRate` (TÜFE oranları). Kiracıda depozito alanları: `deposit` (tutar), `depositReceived` (alınan), `depositExpected` (Alınmadı işareti), `depositReturnedAt` (iade).

### 1.5 API uçları (`/api/...`)
`dashboard`, `payments` (`?scope=year`, `?scope=today`, toplu düzelt `bulk`), `tenants`, `rent-increases`,
`deferments`, `dues`, `expenses`, `recurrences`, `ledger`, `bus`, `todos`, `reports`, `notifications`,
`settings`, `session` (giriş), **`deposits`**, `reports?scope=tax`, `webhook` (Telegram), `cron`.

### 1.6 Önemli iş kuralları
- **Beklenen kira** her ay için kira geçmişinden bulunur (`src/utils/rentSchedule.js` → `rentAtMonth`). Zam o tarihten sonrasına işler, eski aylar eski tutarda kalır. "Düzeltme" ise tutarı baştan beri öyleymiş gibi yazar.
- **Kira yılı (zam için):** Sözleşme başlangıcı varsa o; **yoksa yıl tablosunda ilk işaretlenen kutunun ayı.** O kira yılının **12 kutusu dolunca** zam penceresi hemen açılır (kutuya her dokunuşta, geri alıp tekrar işaretlense de). Ayrıca dönüme 30 gün kala da önerilir.
- **Zam penceresi:** 3 seçenek — **TÜFE tavsiyesi** (önceki ayın 12 aylık ortalama TÜFE'si, TBK 344 tavanı), **Elle yeni fiyat** (isteğe bağlı oran hesaplayıcı), **Kiracı çıkıyor → arşive gönder**. "Bekle" öneriyi beklemede bırakır. Onaylanınca yeni kira sonraki 12 aya işlenir.
- **TÜFE:** `src/services/cpi.js`; her sabah TCMB ve ersindogan.av.tr'den çekilir (her ayın 3'ünden sonra), Ayarlar'dan elle de girilebilir.
- **Günlük tahsilat:** son günü bugün olanlar + eksik ödenenler + bugün eklenen kiracılar; altta gecikenler (geçen yıl dahil). Ay tam ödenince listeden düşer.
- **Toplu düzelt:** seçilen ayların eski kayıtlarını silip tek tutarla yeniden yazar; istenirse kirayı "düzeltme" olarak günceller (sarı/eksik görünen aylar yeşile döner).
- **Depozito:** tutar girilmemişse 1 aylık kira varsayılır. Durum: tamamı → Alındı, kısmen → Kısmi, hiç alınmamış ve işaretli → Alınmadı, hiç işaretlenmemiş → Depozitosuz (gri, toplamlara girmez; depozitosuz oturanlar için bir şey yapmak gerekmez). Seçili düğmeye yeniden basmak işareti kaldırır. Özet sayfasının üst kartında depozito gösterilmez (Kiracılar, kiracı ayrıntısı ve Raporlar'da görünmeye devam eder). Kiracı arşivlenince Depozito'da Arşiv'e geçer, iade işaretlenir; silinen kiracı listeden çıkar.
- **Vergi özeti (Raporlar):** konut kirası; kira, Ödemeler/Takvim'de hangi ay ve yıla işaretlendiyse oraya sayılır (ödeme günü değil, dönemi). Brüt − istisna = vergiye tabi gelir; götürü gider %15 ile gerçek gider (istisnaya düşen pay indirilemez) karşılaştırılır. Bilinen istisnalar: 2023 21.000, 2024 33.000, 2025 47.000, 2026 58.000 TL; listede olmayan yıl için ekranda girilir. Ayrı **Devlete ödenecek vergi** bölümü: seçilen yöntemin matrahına o yılın gelir vergisi tarifesi (GVK 103, ücret dışı; 2023–2026 kayıtlı) uygulanır; toplam vergi, Mart/Temmuz taksitleri, dilim dökümü. Yalnız kira geliri varsayılır. Bilgilendirme amaçlıdır.
- **Saat dilimi:** sunucu UTC'de; API yönlendiricisi ve bot başında `TZ=Europe/Istanbul` ayarlanır (gece 00:00–03:00 kayması giderildi).

### 1.7 Zamanlanmış görevler (`vercel.json`)
| Zaman (UTC) | Türkiye | Görev |
|---|---|---|
| `0 6 * * *` | her gün 09:00 | Düzenli giderler, ödeme hatırlatmaları, günlük/aylık özet, ayın 1'inde PDF'li aylık rapor e-postası, 15 günü dolan silinenlerin temizliği, TÜFE + zam kontrolü |

Cron uçları `CRON_SECRET` ile korunur.

### 1.8 Ortam değişkenleri (değerler yazılmadı)
`MONGODB_URI`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `OWNER_CHAT_ID`, `PANEL_PASSWORD`, `SESSION_SECRET`,
`PUBLIC_APP_URL`, `CRON_SECRET`, `TIMEZONE` (Europe/Istanbul), `DUE_REMINDER_DAYS`, `LATE_REMINDER_DAYS`,
`EMAIL_USER`, `EMAIL_PASS`, `EMAIL_TO`, `OTP_EMAIL`, `REPORT_EMAIL`.

### 1.9 Giriş ve güvenlik
Panel şifresi + e-postaya gelen tek kullanımlık kod (`loginOtp`), imzalı oturum (`SESSION_SECRET`). "Tutarları gizle" (gizlilik modu, ⌘⇧H) tüm tutarları maskeler. Çevrimdışıyken son özet verisi gösterilir, çıkışta silinir.

### 1.10 Geliştirme kuralları (AGENTS.md / CLAUDE.md özeti)
- Arayüz metni **Türkçe**, kısa, **"sen"** hitaplı. Para `formatCurrency` ile (`45.000 TL`).
- Ham renk yazılmaz, **token** kullanılır; **7 renk paleti + koyu tema** her zaman çalışmalı.
- Hareket yalnız transform/opacity; `prefers-reduced-motion` ile kapanmalı.
- Kırılımlar: ≥1081 tam menü, 721–1080 dar ray, ≤720 alt sekme çubuğu. Dokunma hedefi ≥44 px.
- Onay için `askConfirm`, pencere için `SheetFrame`, bildirim için `setFlash`; `window.confirm/alert` yok.
- **Yeni npm paketi eklemeden önce sor.** Testler gerçek `MONGODB_URI` ile çalıştırılmaz.
- Arayüz/PDF/e-posta değişikliğinden önce `docs/tasarim-sistemi.md` okunur.

---

## 2. Sohbet geçmişi (Kasım 2026)

Her madde: **istek → yapılan → PR**. Hepsi `master`'a birleştirildi.

1. **Bugün tahsil edilecekler + 12 ay dolunca zam sorusu.** Ödemeler'e yıl tablosu ve dönem defterinin yanına bugünün ödemeleri ve gecikenler listesi; 12 aylık kira takvimi dolunca zam sorulsun, "Bekle" düğmesi olsun, zam oranı sorulup hesaplansın ama tutarı kullanıcı girsin. → Yeni sekme, zam penceresi (oran → hesap → tutarı sen yaz), Bekle. Codex'in bulduğu 2 hata düzeltildi ("bugün alınan" tutarı, zam sonrası liste yenileme). **PR #3**
2. **"Ay ay zam yapılmaz, sene sonunda yapılır."** → Sözleşme yılına göre yılda bir; pencere metni "Yıllık zam oranı" oldu. (PR #3)
3. **"12 aylık tablo dolduğunda direkt sorsun."** → 12/12 ödenince pencere hemen, her ekranda açılıyor. (PR #3)
4. **Günlük tahsilat sekmesi** görünmüyordu (canlıya geçmemişti) + eksik ödenenler ve o gün eklenenler de listeye girsin, ay tamamlanınca çıksın. → Sekme adı "Günlük tahsilat", varsayılan sekme oldu, liste genişletildi. (PR #3)
5. **Zam penceresi: TÜFE tavsiye fiyatı, kiracı çıkarsa arşive gönder, manuel yeni fiyat; onayda 12 kutu yeni fiyatla.** → 3 seçenekli pencere. (PR #3)
6. **Takvim:** en üstteki Gider kutusu kalksın, yerine sayı; tahsilat çizgisinin yanına yüzde. → Önce "Ödenmemiş kira", sonra isteğe göre **"Geciken kira" sayısı**; çizgi yanında %. **PR #3, #4**
7. **Sözleşme tarihi girilmeyen kiracılar:** ilk işaretlenen kutu başlangıç sayılsın, 12 kutu dolunca yeni sözleşme penceresi açılsın (denendi, açılmamıştı). → Kural uygulandı; Codex'in bulduğu tutarsızlık geri alındı; uçtan uca sınandı. **PR #5**
8. **Bir kiracının kirası yanlış tutarla girilmişti;** bir ay hariç her ay ödendi olsun, kalan aya basınca zam sorulsun. → Canlı veritabanına erişim olmadığı için veriyi doğrudan değiştiremedim; yerine **Toplu düzelt** aracı eklendi (tutar + ay seçimi, kirayı düzelt). **PR #6**
9. **"Sarı oluyor, geçmiş aylar yeşil olsun."** → Kira "Zam" ile değiştirildiği için eski aylar eski tutarı bekliyordu; Toplu düzelt bu durumu da düzeltecek şekilde güncellendi. **PR #7**
10. **İptal edip tekrar basınca zam penceresi çıkmadı; her 12. kutuda çıksın.** + TÜFE internetten mi geliyor? → Her dokunuşta açılıyor (Bekle sonrası kendiliğinden tekrar açılmıyor). TÜFE her sabah otomatik çekiliyor, Ayarlar'dan elle de girilebiliyor. **PR #8**
11. **Optimizasyon, modernizasyon, PC/tablet/telefon kontrolü.** → 30+ ekran tarandı; takvim noktalarının renksiz olması, tablette özet düzeni, kısa tarih, ana alanın üst şeridi şişirmesi düzeltildi. (PR #9)
12. **Borsa sekmesi:** kağıtlar kutu kutu yan yana, + / − ile lot, her alımda lot ve fiyat girilsin, alt ortada ortalama fiyat, üst ortada şirket logosu. → Eklendi. (PR #9)
13. **Kutular küçük/sade olsun, logolar mutlaka; daha önce istenip eksik kalan varsa ekle; ortalama = farklı günlerdeki alımların ortalaması.** → Sade kutular, otomatik logo, zam penceresine oran hesaplayıcı geri eklendi; ortalama lot ağırlıklı. (PR #9)
14. **Güncel fiyatlar internetten (haftalık ya da en mantıklısı).** → Yahoo Finance; her sabah + "Fiyatları güncelle" düğmesi + elle fiyat; kutuda güncel fiyat ve kâr/zarar. (PR #9)
15. **Kağıt toplam değeri, en üstte genel bilgi paneli, tek çubukta kağıtların yüzde payı; logolar; borsa uygulamalarından tasarım örnekleri.** → Portföy paneli, doğrulanmış renklerle dağılım çubuğu, kutuda toplam değer ve portföy payı, 116 kağıda logo. Düzen Midas/Robinhood/Trading 212 tipi uygulamaların yaygın yapısına göre. (PR #9)
16. **Hafta içi borsa kapanışına yakın gün sonu fiyatı; logolar bulunamazsa internetten.** → Hafta içi 18:05–19:00 ayrı görev; logo önce şirket sitesinden. **PR #9**
17. **Son kontrol ve birleştirme.** → Tüm sınamalar ve 40 ekranlık tarama temiz; otomatik fiyat çekme yalnız eldeki kağıtlar; tasarım belgesi güncellendi. **PR #10**

18. **Proje özeti metni** istendi → bu dosya. Depo herkese açık olduğu için kiracı adı ve tutarlar çıkarıldı. **PR #11**
19. **Vergi özeti, gece saat farkı, takvimde günün toplamı, Özet'in yenilenmesi, Borsa'nın kaldırılıp yerine Depozito.** → Raporlar › Vergi özeti; `TZ=Europe/Istanbul`; seçili günün beklenen toplamı (ödendikçe düşer); yeni Özet düzeni; Borsa tamamen kaldırıldı (veritabanındaki eski kayıtlar pasif kalır), Depozito sayfası (Alındı/Alınmadı/kısmi, arşivde iade, Kiracılar ile bütünleşik). Güvenlik yamaları: Next.js 16.4.6, mongoose 9.13. (PR #11)
20. **2026 istisnası ve depozitosuz kiracılar.** → 2026 konut kira istisnası 58.000 TL; Depozito'da işaretlenmemiş kiracı "Depozitosuz" (kırmızı değil, toplama girmez). (PR #12)
21. **Devlete ödenecek vergi.** → Vergi özetinde ayrı bölüm: dilimli gelir vergisi, taksitler, yöntem seçimi. (PR #13)
23. **Vergi: ay ay pay ve ödeme takvimi.** → Kira takvimde işaretlendiği aya yazılır; her ayın vergisi = ayın kirası × yılın etkin oranı (bu yıl için aktif kiralarla yıl sonu tahmini); Mart beyanı/Temmuz taksiti takvimi ve kalan gün; Nisan'dan itibaren varsayılan yıl bu yıl. (PR #13)
24. **Kiracı dosyası › Baştan başlat.** → Kiracının bütün ödemeleri ve ertelemeleri silinir, kira geçmişi tek satır (her ay aynı tutar), seçilen ay sözleşmenin ilk ayı; istenirse ilk ay ödendi yazılır. 12. kutu işaretlenince zam ekranı açılır. (`PATCH /api/tenants?action=restart`)
25. **Giriş kodu: Gmail hatası ve Telegram numarası.** → Gmail EAUTH (uygulama şifresi reddi) giriş ekranında açıkça gösterilir, şifredeki boşluklar atılır. Ayarlar › Panel girişi: telefon numarası girilir; o numaranın Telegram'ında bota yazılıp "Numaramı paylaş" basılınca hesap yalnız giriş kodlarını alır (`Setting.otpPhone/otpChatIds`, `sendLoginCode`). Numara değişirse bağlı hesaplar silinir. (PR #16)
26. **Ödemeler düzeni.** → Ödemeler her açılışta Yıl tablosuyla başlar; Günlük tahsilat sırası: Gecikenler, Günlük tahsilat, zam önerileri. (PR #16)
27. **Kira yılı kartları ve kira arşivi.** → Yıl tablosu kiracı başına kira yılına göre (`scope=rent`, `src/utils/rentPeriods.js`); 12 kutu dolup zam girilince kart yeni döneme geçer, eski dönem Ödemeler › Arşiv'e (`scope=archive`). Arşive alınan kiracının dönemleri `archivedAt`'e kadar; toplam ve aylık ortalama. Dönemler saklanmaz, ödeme kayıtlarından hesaplanır (silinmez). Toplu düzelt iki yıla yayılan dönemi `{ periods }` ile yazar. (PR #17)
28. **Sadeleştirme 1. aşama.** → Kompakt/Rahat görünüm (`html[data-density]`, üst çubuk + Ayarlar); Özet tek şerit (tahsilat + 4 durum), zam önerileri tek satır, bekleyen kiralar en üstte gecikenler başta; net kira geliri ile gider notları sonrası ayrı; Ödemeler sık tablo (ay + tutar kareler, ⋯ satır menüsü, tek Bekliyor simgesi, "Bugün vadesi gelenleri ödendi işaretle" + Geri al); açılışta otomatik zam penceresi yok (yalnız 12. kutu işaretlenince); ileri tarihli ödeme engellendi; "." gibi boş notlar gizli; Otobüs kalan hesabında Diğer gösterilir; Kiracılar'da "anlaşılan depozito". (PR #18)
29. **Sadeleştirme 2. aşama.** → Aidat Ödemeler gibi sık tablo (birim × 12 ay; başlangıçtan önceki aylar pasif "—", "1/3 ay" sayımı, ⋯ menü); Otobüs'te o ay geliri olmayan araçlar "+N araç" altında gizli, gün hücresi yalnız net (yeşil kâr, kırmızı zarar); Gider notları tek satır hızlı giriş (Enter kaydeder) ve kendi alanların (`Setting.ledgerCategories`, `?action=categories`; silinen alanın kayıtları otomatik alana döner), alan geçmiş kayıtlardan öğrenilir; Takvim hücreleri daha kısa, uzun adlar "Ad S." (tam ad üzerine gelince), dört buton yerine tek "+ Ekle ▾" menüsü. (PR #19)
30. **Önden ödeme (2-3 aylık peşin kira).** → Kutular işaretlendiği aya yazılır (kiracı o ay "ödendi"), ama Takvim/Özet şeridinde para geldiği ayın tahsilatıdır: önceki ay alınmış kısım o ayın beklenen kirasından düşer, gelen ayın "Tahsil edilen"ine önden alınan aylar eklenir ("… önden (2 ay) dahil"). Oran yalnız ayın kendi kirasına bakar; Kalan kiracı bazında. Vergi ve raporlar işaretlenen aya göre kalır. (`src/api/dashboard.js`, PR #19)
31. **Özet › Yaklaşan = 3 gün.** → Özet şeridindeki Yaklaşan kartı tahsilat gününe 3 gün ya da daha az kalan (bugün dahil) ödenmemiş kiraları sayar; dokununca Ödemeler › "3 gün" süzgeci açılır (`isSoon`, `app/page.js`). (PR #20)
32. **Özet kısayolları.** → Özet şeridinden Eksik kartı kalktı (kısmi ödeme tahsilat satırında yazıyor, Ödemeler › Eksik süzgeci duruyor). Durum kartları üç sütun (Ödendi, Geciken, Yaklaşan); altında aynı sütunlarda küçük yönlendirme düğmeleri: "Gider gir" (Gider notları açılır, "Ne için" kutusuna odaklanır), "Otobüs", "Aidat". Ödemeler Yıl tablosundaki "Hepsini ödendi işaretle" kaldırıldı; kutular tek tek işaretlenir. (PR #21)
33. **Önden ödeme işaretlendiği ayda da sayılır.** → Aralık'ta Ocak kutusu işaretlenirse Ocak'a geçince o kira Ocak'ın beklenen kirasında kalır ve Ocak tahsilatına girer; çubuk ilerler (madde 30'daki "beklenenden düş" kaldırıldı; altta not yazmaz). Paranın geldiği ay önden alınanı tahsilatına ve çubuğuna (oran = tahsil edilen / beklenen, en çok %100) katar. (PR #22)
34. **Tahsilat kutu esaslı.** → Takvim/Özet'teki "Tahsil edilen" ve çubuk, o aya işaretlenen yeşil kutuların toplamı; beklenen kira hedef olarak kalır, eksik kalırsa ne kadar tamamlandıysa o yazar. Önden ödemede her kira kendi ayında sayılır (Aralık'ta işaretlenen Ocak kirası Aralık çubuğuna eklenmez, Ocak'ta görünür); madde 30 ve 33'teki "paranın geldiği aya ekle" kaldırıldı. (PR #23)
35. **Görünüm hep kompakt, cihaz uyumu.** → Üst çubuktaki iki oklu yoğunluk düğmesi ve Ayarlar'daki Yoğunluk paneli kaldırıldı; kompakt görünüm `layout.js`'te sabit. MacBook, iPad Pro 12.9" (dikey/yatay), iPhone 13 ve iPhone 17 Pro Max'te 12 sayfa tarandı: yatay taşma yok; Ödemeler sekmeleri telefonda tek satıra sığacak şekilde daraltıldı. (PR #24)
36. **Aidat kiracının ödeme takvimine göre.** → Aidat tablosundaki her satır, bağlı olduğu kiracının Ödemeler'deki kira dönemine göre sıralanır (sözleşme ayından başlayan 12 kutu, yıl aşabilir); kiracısız kalem başlangıç ayından sayılır. Üstte yıl yerine dönem gezintisi. İşaretleme aynı: kutuya dokun → o ayın aidat gideri ödendi. (PR #25)
37. **Aidat fiyat değişikliği.** → Aidat sayfasının üstünde "Tutar değiştir": yeni aylık tutar bir kerede seçilen bütün kalemlere yazılır; kalan (ödenmemiş) bütün kutular yeni tutara geçer, ödenmiş aylar olduğu gibi kalır. Kira dönemi ilerleyince eski işaretler kaybolmuş sanılmasın diye satırda "Önceki dönemlerde N ay işaretli (‹ ile gör)" notu çıkar. Eski takvim yılı görünümünden kaymış işaretler (sözleşmeden önceye ya da dönem sonrasına düşen, aynı takvim yılındaki ödenmiş aylar) "Hizala" şeridiyle önce listelenir, onaylanınca sözleşme başlangıcından itibaren boş kutulara taşınır; tutar ve ödendi bilgisi korunur. (PR #26)
38. **Aidatta çizgili ay yok.** → Kiracıya bağlı aidat satırında 12 kutunun hepsi işaretlenebilir; kalemin panele eklendiği tarih kutuları "—" (dönem dışı) yapmaz. Örn. Mart'ta başlayan kiracının aidatı Mart'tan başlar, 1 yıllık takip 12 kutuda. Kiracısız kalemde başlangıç ayı da gün yerine ay bazında sayılır. Yalnız açıkça girilen bitiş tarihinden sonrası dönem dışıdır. (PR #27)
39. **Menü klavyeyi açmaz.** → Telefonda alt bardaki "Menü"ye basınca liste açılır ama arama kutusuna odaklanılmaz, klavye çıkmaz. Klavye yalnız üstteki arama ikonuna basınca (ya da kutuya dokununca) açılır. Denendi: zam girilince (öneri kartından, elle ya da geç) aidat satırı da kira kartıyla birlikte yeni 12 aylık döneme geçip sıfırlanıyor; eski işaretler ‹ ile önceki dönemde duruyor. Aidat sayfasında eski takvim yılı "Hizala" uyarısı kaldırıldı; her satırın sağında artık yalnız alınacak tutar var (kırmızı kutu sayısı × aidat, yani gecikmiş kutuların toplamı). (PR #29)
40. **Önden ödenen ay takvimde görünür.** → Ödemeler'de önden işaretlenen ay (ör. Maude'un Ocak kirası Aralık'ta ödendi) o ayın takviminde ödeme gününde (6 Ocak) yeşil topla "Ödendi" görünür; ayrıntıda "Önden ödendi · 4 Aralık 2026". Önceden ödeme tarihi başka ayda olduğu için hiçbir güne düşmüyordu. Geç ödenen ay da kendi ödeme gününde yeşil görünür. Aynı kural Telegram ve e-posta takviminde. Kendi ayında ödenen kira eskisi gibi paranın geldiği gün görünür. (PR #30)
41. **Hız, dokunma ve dil düzeltmeleri.** → İlk açılışta inen JavaScript 292 KB → 246 KB (gzip, %16 az): sık kullanılmayan ekran ve pencereler ayrı parça, girişten sonra boşta önceden iniyor. Telefon/tablette küçük düğmelerin (takvim "+", yapılacak işareti, gider notu alanı sil, Ödemeler'de kiracı adı, otobüs satırı, geri sayım başlığı) basılan alanı ~44 px; görünüm aynı. 8.5–9 px yazılar 9.5–10 px. Arayüzde kalan "siz" hitapları (31 yer: "ekleyin", "tekrar giriş yapın", "dokunun"…) "sen"e çevrildi. 7 cihazda (MacBook, iPad Pro dikey/yatay, iPad mini, iPhone SE/13/17 Pro Max) 12 sayfa, açık ve koyu tema: taşma 0, hata 0. (PR #31)
22. **Gider notlarında ay özeti.** → Üstte seçili ayın toplamı, geçen aya göre fark, en çok giden alan, alanlara göre dağılım (dokununca süzer), en büyük 5 harcama. Kayda "alan" eklendi (otomatik tahmin; eski kayıtlar başlıktan tahmin edilir). (PR #13)
42. **Kasa: ay ay gelir, gider, kalan.** → İşletme altında yeni "Kasa" bölümü (kasa ikonu; telefonda Menü'de). Gelir = o ay gelen kira + otobüs kalanı; gider = Kasa'da girdiğin kayıtlar; Kalan = gelir − gider. Üstte seçili ayın Gelir / Gider / Kalan kutuları ve hızlı gider satırı (Gider kutusuna dokununca ayın giderleri açılır: düzenle, sil); altta geçen aylar kutu kutu (gelir, gider, kalan), dokununca o ay açılır. Yıl kalanı ve Excel dışa aktarma. Gider notlarına ve mülk giderlerine dokunmaz. (PR #32)
43. **Kasa gideri = Gider notları.** → Kasa'nın gider tarafı artık Gider notlarına girdiğin kayıtları okuyor: o ayın gider notları toplamı gelirden düşer. Kasa'daki "Gider ekle" satırı da Gider notlarına yazar (iki ekranda aynı kayıt); Gider kutusundaki pencereden düzenleme ve silme Gider notlarına işler. Mülk giderleri (tamir, vergi, aidat) karışmaz. Ekran taraması (7 cihaz × 13 sayfa, açık/koyu): taşma 0, hata 0; Kasa'da tablette gider satırındaki boşluk kapandı, telefonda Excel ay seçicinin yanına alındı; Gider notları alt başlığı "Kasa'da gider olarak düşer" oldu. (PR #33)

### Açık kalanlar / canlıda kontrol edilecekler
- Kirası yanlış girilmiş kiracı için Toplu düzelt (doğru tutar, "düzelt" işaretli, son ay boş) → son aya dokununca zam penceresi.
- Depoda eskimiş iki Dependabot PR'ı açık: **#1** (node-cron), **#2** (nodemailer). Projede zaten daha yeni sürümler var; kapatılabilir.
- Kalan bağımlılık uyarısı: exceljs içindeki uuid (orta önem, kullanılmayan fonksiyon); düzeltmesi exceljs'i eski sürüme düşürmek olduğundan bırakıldı.
