# DiaMate – Claude Code Proje Rehberi

DiaMate, yapay zekâ destekli bir diyabet yönetim platformu: AI sohbet asistanı, fotoğrafla öğün analizi, HealthKit / Health Connect / Dexcom CGM entegrasyonu ve abonelik sistemi (Free + Pro $4.99/ay).
Geliştirici: Berken Doğan (Beslenme ve Diyetetik öğrencisi; tek kişilik ekip). Yazılım geçmişi profesyonel değil, o yüzden yaptığın değişiklikleri kısaca ve sade Türkçeyle açıkla.

## İletişim
- Benimle Türkçe konuş. Kod, değişken adı ve commit mesajları İngilizce olsun.
- Bir şeyden emin değilsen kesinmiş gibi sunma, "doğrulanmadı" diye belirt.
- Büyük bir değişiklikten önce (birden fazla dosya, şema değişikliği, bağımlılık ekleme, deploy ayarı) önce kısa bir plan göster ve onay bekle.

## Mimari (repodan doğrulandı, Kasım 2026)
- **Web ön yüz:** `index.html`, `DiaMate-Standalone.html` (tek dosyalık sürüm), `js/` (app, router, store, safety, api-client, ai-assistant, supabase, views/).
- **Web'in şu an çağırdığı backend:** Supabase Edge Functions → `supabase/functions/` (`ai-chat`, `ai-vision`, `entitlement`, `_shared/cors.ts`; TypeScript/Deno). `js/api-client.js` ve `js/ai-assistant.js` `https://<proje>.supabase.co/functions/v1` adresini kullanıyor.
- **Statik site deploy:** Cloudflare Pages (`wrangler.toml`, rehber: `CLOUDFLARE-DEPLOY.md`). Yalnızca `scripts/build-web.mjs`'in `dist/`'e kopyaladığı dosyalar yayınlanır; yeni bir herkese açık dosya eklersen oradaki `PUBLIC_FILES` listesine ekle. Wrangler `.cfignore` okumaz, repo kökünü (`.`) asla doğrudan deploy etme.
- **Eski / paralel backend'ler (hangisinin canlı olduğunu değiştirmeden önce SOR):**
  - `netlify/functions/` → `netlify.toml`'un deploy ettiği klasör; Stripe içerir (`create-checkout.js`, `stripe-webhook.js`, `iap-verify.js`).
  - `backend/netlify/functions/` → README'de anlatılan tam sürüm (ai-chat, ai-vision, ai-insight, ai-memory-update, entitlement, iap-apple-verify, iap-google-verify, weekly-summary-cron, cgm-connect, health-sync, health-summary) + `lib/`. Ortam şablonu: `backend/.env.example` (OpenAI/Groq, Supabase, Apple/Google IAP, RevenueCat, Dexcom).
  - Aynı işi yapan üç fonksiyon kümesi var; bir özelliği değiştirirken hangi kümenin canlı olduğunu netleştirmeden kod yazma. Uzun vadeli hedef: tek backend'e indirmek.
- **SQL şemaları:** `backend/supabase/` (core, health integrations, subscriptions).
- **Mobil:** `mobile/` – React Native + Expo + EAS (`App.tsx`, `src/`, `app.config.ts`, `eas.json`, `patches/` → `patch-package`). Mağaza notları: `mobile/STORE-SUBMISSION.md`, APK: `APK-OLUSTURMA.md`.

## Komutlar
- Mobil: `cd mobile && npm install` → `npm start` (expo start), `npm run android`, `npm run build:android` / `build:ios` (EAS).
- Netlify backend (lokal): `cd backend && npm install && cp .env.example .env` → `npm run dev` (netlify dev).
- Supabase Edge Functions: Supabase CLI ile (`supabase functions deploy <ad>`); ayrıntı `CLOUDFLARE-DEPLOY.md`.
- Cloudflare Pages: `npm run deploy:web` (önce `dist/` oluşturur, sonra yükler).
- Testler: AI güvenlik filtresi → `node --experimental-strip-types supabase/functions/_shared/ai-safety.test.ts`. Doz hesaplayıcı ve kota için henüz test yok; eklemek öncelikli iş.

## KIRMIZI ÇİZGİLER – asla ihlal etme
1. **AI asla belirli bir insülin dozu vermez veya hesaplamaz.** Doz soruları doz hesaplayıcıya yönlendirilir. Kurallar tek kaynakta: `supabase/functions/_shared/ai-safety.ts` (giriş filtresi `isDoseRequest`, çıkış filtresi `filterResponse`, system prompt kuralları `getSafetySystemPrompt`). Netlify kopyası `netlify/functions/lib/ai-safety.js` bu dosyadan üretilir; TS'yi değiştirirsen JS'yi yeniden üret. ICR/ISF değerleri AI'ya gönderilmez. Bu filtreyi kaldıran, atlayan ya da zayıflatan bir değişiklik yapma; kural değişikliğinde `node --experimental-strip-types supabase/functions/_shared/ai-safety.test.ts` testleri geçmeli.
2. **Doz hesaplayıcı mantığına** (formüller, birimler, yuvarlama, mg/dL ↔ mmol/L) dokunmadan önce dur ve beni uyar. Buradaki bir hata doğrudan hasta güvenliği sorunudur. Bu kodda her değişiklik test ile birlikte gelmeli.
3. **Ham sağlık verisini loglama** (glikoz, öğün, ilaç, uyku vb.), `console.log` dahil. Hata loglarında sadece ID ve hata tipi olsun.
4. **Gizli anahtarları asla koda veya commit'e yazma** (OpenAI/Groq key, Supabase service role key, JWT secret, IAP/RevenueCat/Dexcom kimlik bilgileri, Stripe secret). Hepsi ortam değişkenlerinden okunur. Supabase **anon key** ön yüzde olabilir (tasarım gereği herkese açık) ama bu yalnızca RLS doğru kurulduğu sürece güvenlidir. Service role key asla ön yüze gitmez.
5. **Supabase RLS'i kapatma veya gevşetme.** Yeni tablo eklenirse RLS açık ve kullanıcıya özel politikalarla gelsin.
6. **Kullanıcı gizlilik ayarlarına uy:** "AI'ya sağlık verisi gönder" kapalıysa o veri hiçbir AI sağlayıcısına gitmez. Veri silme ve CGM bağlantısını kesme akışlarını bozma.
7. **Kota ve rate limit** (Free: günde 5 mesaj; Pro aylık kotalar; kullanıcı başına dakikada 10 istek) sunucu tarafında uygulanır; istemci kontrolü tek başına yeterli değildir.
8. **Satın alma / abonelik doğrulaması** her zaman sunucu tarafında yapılır; istemciden gelen "pro" bilgisine güvenme.

## Bilinen riskler (dokunmadan önce benimle konuş)
- Tarayıcıdan doğrudan AI sağlayıcısına istek atan yol `js/ai-assistant.js`'den kaldırıldı (PR #2). Geri ekleme.
- `DiaMate-Standalone.html` kendi-anahtarını-getir (BYO key) demo sürümüdür; `PUBLIC_FILES` listesinde olmadığı için yayınlanmaz, yalnızca yerelde açılır.
- Ödeme için hem Stripe (`netlify/functions/`) hem Apple/Google IAP + RevenueCat (`backend/`) kodu var. Hangisi kullanılacak, netleşmedi.
- `node_modules/` artık izlenmiyor (PR #1). `.gitignore`'da kalmalı; repoya geri ekleme.

## Kod kuralları
- Yeni bağımlılık eklemeden önce sor; mümkünse mevcut olanlarla çöz.
- Arayüz: renk, yazı ve köşe değerleri `index.html` içindeki `:root` / `[data-theme="dark"]` değişkenlerinden gelir (ör. `var(--primary)`, `var(--card-bg)`); sabit hex ve gradyan ekleme. Emoji yerine `js/icons.js` (`icon('drop', 20)`) kullan. Kullanıcı verisini `innerHTML` ile basarken kaçışla (escape).
- Glikoz verisi normalize formatta tutulur: source, timestamp, value (mg/dL), trend, device, meal context.
- Her serverless/edge fonksiyon: JWT doğrula → kota kontrol et → işi yap → hata durumunda kullanıcıya genel mesaj, loga ayrıntısız hata.
- Kullanıcıya görünen metinler Türkçe (ve İngilizce) ve tıbbi açıdan temkinli olsun ("doktorunuza danışın" gibi yönlendirmeler gereken yerde kalsın).
- `index.html` ile `DiaMate-Standalone.html` ayrı tutuluyor; birinde yapılan değişiklik diğerine de gerekiyorsa sor.

## Git
- Küçük, anlamlı commit'ler; mesajlar İngilizce ve emir kipinde (ör. `fix: validate JWT before quota check`).
- `main`'e doğrudan büyük değişiklik push'lama; özellik için branch aç.
