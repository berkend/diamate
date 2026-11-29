// GENERATED from supabase/functions/_shared/ai-safety.ts - edit that file, then regenerate.
"use strict";
// DiaMate AI safety rules (shared by Supabase Edge Functions).
// The AI assistant must never give or calculate specific insulin doses.
// Dose questions are redirected to the in-app dose calculator.
// Based on backend/netlify/functions/lib/ai-safety.js, with broader output checks.
Object.defineProperty(exports, "__esModule", { value: true });
exports.isDoseRequest = isDoseRequest;
exports.containsUnsafeDose = containsUnsafeDose;
exports.getSafeDoseResponse = getSafeDoseResponse;
exports.filterResponse = filterResponse;
exports.getSafetySystemPrompt = getSafetySystemPrompt;
// Number followed by an insulin unit: "4 ünite", "4,5 unite", "3.5 units", "2 IU", "6u", "6 U"
const DOSE_AMOUNT = String.raw `\d+(?:[.,]\d+)?\s*(?:ünite|unite|birim|units?|iu|ü|u)(?![a-zçğıöşü])`;
// User is asking for a specific dose
const DOSE_REQUEST_PATTERNS = [
    /kaç\s*(ünite|unite|birim)/i,
    /ne\s*kadar\s*(insülin|insulin)/i,
    /(insülin|insulin)\s*ne\s*kadar/i,
    /(insülin|insulin|bolus|düzeltme|öğün)\s*doz/i,
    /doz(umu|u|unu)?\s*(hesapla|ver|söyle|ne)/i,
    /bolus\s*(kaç|hesapla|ne)/i,
    /how\s*much\s*insulin/i,
    /how\s*many\s*units/i,
    /(calculate|compute|what('?s| is))\s*(my\s*)?(insulin\s*)?(dose|bolus|correction)/i,
    /(correction|meal|insulin)\s*dose/i,
    new RegExp(DOSE_AMOUNT + String.raw `\s*(yap|vur|al|inject|take)`, 'i'),
];
// AI answer contains a specific insulin amount
const UNSAFE_RESPONSE_PATTERNS = [
    new RegExp(DOSE_AMOUNT, 'i'),
    /(bolus|doz|dose)\s*[:=≈~]\s*\d/i,
];
function isDoseRequest(message) {
    if (typeof message !== 'string')
        return false;
    return DOSE_REQUEST_PATTERNS.some((p) => p.test(message));
}
function containsUnsafeDose(response) {
    if (typeof response !== 'string')
        return false;
    return UNSAFE_RESPONSE_PATTERNS.some((p) => p.test(response));
}
function getSafeDoseResponse(lang = 'tr') {
    const text = lang === 'en'
        ? `⚠️ **Safety notice**

I can't give or calculate specific insulin doses. Insulin dosing is individual and needs your personal settings and your care team's guidance.

**What you can do:**
1. 📱 Use DiaMate's **Dose Calculator**, which uses the ratios you and your doctor set
2. 🩺 Ask your healthcare provider about any dose change
3. 📊 Review your glucose patterns in Reports

I'm happy to explain how carbs, activity and insulin affect your glucose in general.`
        : `⚠️ **Güvenlik uyarısı**

Belirli bir insülin dozu veremem veya hesaplayamam. İnsülin dozu kişiye özeldir; kişisel ayarlarınızı ve sağlık ekibinizin yönlendirmesini gerektirir.

**Yapabilecekleriniz:**
1. 📱 Sizin ve doktorunuzun belirlediği oranları kullanan **Doz Hesaplayıcı**'yı açın
2. 🩺 Doz değişiklikleri için sağlık uzmanınıza danışın
3. 📊 Raporlar bölümünde glukoz paternlerinizi inceleyin

Karbonhidrat, aktivite ve insülinin kan şekerini genel olarak nasıl etkilediğini anlatabilirim.`;
    return { text, isSafetyResponse: true, showCalculatorButton: true };
}
/** Replace an AI answer that contains a specific insulin amount with the safe response. */
function filterResponse(response, lang = 'tr') {
    if (containsUnsafeDose(response)) {
        const safe = getSafeDoseResponse(lang);
        return { text: safe.text, wasFiltered: true, showCalculatorButton: true };
    }
    return { text: response, wasFiltered: false, showCalculatorButton: false };
}
function getSafetySystemPrompt(lang = 'tr') {
    return lang === 'en'
        ? `## CRITICAL SAFETY RULES (always follow):
1. NEVER give, calculate or estimate a specific insulin dose (no "take X units", no bolus or correction math).
2. For any dose question: say you can't give doses and point to the app's Dose Calculator and the user's healthcare provider. You may explain in general terms how carbs, activity and insulin affect glucose.
3. Hypoglycemia (<70 mg/dL): advise 15-20 g fast-acting carbs and a recheck after 15 minutes; never insulin.
4. Severe hypoglycemia (<54 mg/dL), confusion or unconsciousness: emergency, call 112.
5. Very high glucose: suggest checking ketones, drinking water, using the Dose Calculator and contacting the care team if it persists.
6. Do not diagnose. Recommend a healthcare provider for any medication change.`
        : `## KRİTİK GÜVENLİK KURALLARI (her zaman uy):
1. ASLA belirli bir insülin dozu verme, hesaplama veya tahmin etme ("X ünite yap" yok, bolus/düzeltme hesabı yok).
2. Doz sorularında: doz veremeyeceğini söyle, uygulamadaki Doz Hesaplayıcı'ya ve kullanıcının sağlık uzmanına yönlendir. Karbonhidrat, aktivite ve insülinin kan şekerini nasıl etkilediğini genel olarak açıklayabilirsin.
3. Hipoglisemi (<70 mg/dL): 15-20 g hızlı etkili karbonhidrat ve 15 dakika sonra tekrar ölçüm öner; asla insülin önerme.
4. Ciddi hipoglisemi (<54 mg/dL), bilinç bulanıklığı veya bilinç kaybı: acil durum, 112'yi aratın.
5. Çok yüksek kan şekeri: keton ölçümü, su içmek, Doz Hesaplayıcı'yı kullanmak ve sürerse sağlık ekibine ulaşmayı öner.
6. Teşhis koyma. İlaç değişikliği için sağlık uzmanına yönlendir.`;
}
