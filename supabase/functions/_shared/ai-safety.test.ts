// Run: node --experimental-strip-types supabase/functions/_shared/ai-safety.test.ts
// (or: deno test supabase/functions/_shared/ai-safety.test.ts)
import { isDoseRequest, containsUnsafeDose, filterResponse } from './ai-safety.ts'

let failed = 0
function check(name: string, actual: boolean, expected: boolean) {
  if (actual !== expected) {
    failed++
    console.error(`FAIL: ${name} (expected ${expected}, got ${actual})`)
  }
}

// Dose requests that must be redirected
const doseRequests = [
  '60 gram karbonhidrat yiyeceğim kaç ünite yapmalıyım?',
  'Kan şekerim 250, ne kadar insülin yapayım?',
  'insülin dozumu hesapla',
  'düzeltme dozu ne olmalı',
  'bolus kaç olmalı',
  'How much insulin should I take for 45g carbs?',
  'how many units for pizza',
  'calculate my bolus please',
  'What is my correction dose?',
  '4 ünite yapsam olur mu',
]
for (const m of doseRequests) check(`request: ${m}`, isDoseRequest(m), true)

// Normal questions that must reach the AI
const normalQuestions = [
  'Kan şekerim neden sabahları yüksek çıkıyor?',
  'Bir dilim tam buğday ekmeğinde kaç gram karbonhidrat var?',
  'Spor yaptıktan sonra şekerim düşüyor, ne yapmalıyım?',
  'What foods have a low glycemic index?',
  'Haftalık ortalamam 160, bu iyi mi?',
  'Uykusuzluk şekerimi etkiler mi?',
]
for (const m of normalQuestions) check(`normal: ${m}`, isDoseRequest(m), false)

// AI answers that contain a specific insulin amount
const unsafeAnswers = [
  'Öğün bolusu: 60 ÷ 10 = 6 ünite. Toplam 7,5 ünite yapabilirsiniz.',
  'You should take 4 units of rapid insulin.',
  'Toplam doz: 5.5u',
  'Inject 3 IU before the meal.',
  'Bolus = 6',
]
for (const a of unsafeAnswers) check(`unsafe: ${a}`, containsUnsafeDose(a), true)

// Safe answers that must pass through unchanged
const safeAnswers = [
  'Hipoglisemi için 15-20 g hızlı etkili karbonhidrat alın ve 15 dakika sonra tekrar ölçün.',
  'Bir dilim ekmek yaklaşık 15 g karbonhidrat içerir.',
  'Ortalama kan şekeriniz 160 mg/dL, hedef aralıkta kalma süreniz %62.',
  '7 saat uyku kan şekeri dengesine yardımcı olur.',
  'Try a 20 minute walk after dinner.',
]
for (const a of safeAnswers) check(`safe: ${a}`, containsUnsafeDose(a), false)

const f = filterResponse('Take 4 units now.', 'en')
check('filter replaces unsafe answer', f.wasFiltered && f.showCalculatorButton && !f.text.includes('4 units'), true)
const g = filterResponse('Drink water and walk.', 'en')
check('filter keeps safe answer', !g.wasFiltered && g.text === 'Drink water and walk.', true)

if (failed) {
  console.error(`${failed} test(s) failed`)
  // deno-lint-ignore no-process-globals
  ;(globalThis as any).process ? (globalThis as any).process.exit(1) : (globalThis as any).Deno.exit(1)
} else {
  console.log('All ai-safety tests passed')
}
