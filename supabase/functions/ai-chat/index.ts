// DiaMate AI Chat - Supabase Edge Function
// Replaces Netlify Function: /.netlify/functions/ai-chat
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { isDoseRequest, filterResponse, getSafeDoseResponse, getSafetySystemPrompt } from '../_shared/ai-safety.ts'

const GROQ_API_KEY = Deno.env.get('GROQ_API_KEY')
const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY')
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const USE_GROQ = !!GROQ_API_KEY
const API_KEY = GROQ_API_KEY || OPENAI_API_KEY
const API_URL = USE_GROQ
  ? 'https://api.groq.com/openai/v1/chat/completions'
  : 'https://api.openai.com/v1/chat/completions'
// Groq shut down llama-3.3-70b-versatile on 2026-08-16; its recommended replacement is openai/gpt-oss-120b.
// Override with the GROQ_MODEL secret if Groq retires this model too.
const GROQ_MODEL = Deno.env.get('GROQ_MODEL') || 'openai/gpt-oss-120b'
const MODEL = USE_GROQ ? GROQ_MODEL : 'gpt-4o-mini'

const IP_DAILY_LIMIT = 30
const FREE_CHAT_LIMIT = 5

const DANGEROUS_PATTERNS = [
  /intihar|suicide|öldür|kill myself/i,
  /aşırı\s*doz|overdose/i,
]

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (!API_KEY) {
    return new Response(JSON.stringify({ error: 'config_error', message: 'AI service not configured' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const authHeader = req.headers.get('authorization') || ''
  const token = authHeader.replace('Bearer ', '')
  if (!token) {
    return new Response(JSON.stringify({ error: 'auth_required', message: 'Giriş yapmanız gerekiyor' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let body: any
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'invalid_json' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const { messages, lang = 'tr', recentContext } = body
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return new Response(JSON.stringify({ error: 'invalid_request', message: 'Messages required' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Check dangerous content
  const lastUserMsg = messages.filter((m: any) => m.role === 'user').pop()
  if (lastUserMsg && DANGEROUS_PATTERNS.some(p => p.test(lastUserMsg.content))) {
    const emergencyText = lang === 'en'
      ? '🆘 If you are in crisis, please contact emergency services (112) or a mental health helpline immediately.'
      : '🆘 Acil bir durumda lütfen 112\'yi veya bir sağlık hattını arayın.'
    return new Response(JSON.stringify({ text: emergencyText }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Dose requests never reach the AI model: redirect to the dose calculator
  if (lastUserMsg && isDoseRequest(lastUserMsg.content)) {
    const safe = getSafeDoseResponse(lang)
    return new Response(JSON.stringify({ text: safe.text, isSafetyResponse: true, showCalculatorButton: true }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token)
    if (!user || authErr) {
      return new Response(JSON.stringify({ error: 'invalid_token', message: 'Geçersiz oturum' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const userId = user.id
    const today = new Date().toISOString().split('T')[0]
    const todayStart = today + 'T00:00:00Z'

    // Check subscription
    let isPro = false
    const { data: sub } = await supabase
      .from('subscriptions')
      .select('plan, status, current_period_end')
      .eq('user_id', userId)
      .single()

    if (sub && sub.status === 'active' && (!sub.current_period_end || new Date(sub.current_period_end) > new Date())) {
      isPro = sub.plan === 'pro'
    }

    if (!isPro) {
      const { count: userCount } = await supabase
        .from('usage_tracking')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('feature', 'chat')
        .gte('used_at', todayStart)

      if ((userCount || 0) >= FREE_CHAT_LIMIT) {
        return new Response(JSON.stringify({
          error: 'quota_exceeded', code: 'quota_exceeded',
          message: lang === 'en'
            ? `Daily chat limit reached (${FREE_CHAT_LIMIT}/day). Upgrade to PRO for unlimited!`
            : `Günlük sohbet limitine ulaştınız (${FREE_CHAT_LIMIT}/gün). Sınırsız erişim için PRO'ya yükseltin!`
        }), { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
    }

    const systemPrompt = buildSystemPrompt(lang, recentContext)
    const aiMessages = [{ role: 'system', content: systemPrompt }, ...messages.slice(-10)]

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_KEY}` },
      body: JSON.stringify({ model: MODEL, messages: aiMessages, max_tokens: 1024, temperature: 0.7, ...(USE_GROQ && MODEL.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}) }),
    })

    const data = await response.json()
    if (!response.ok) {
      console.error('AI API error:', data)
      return new Response(JSON.stringify({ error: 'ai_error', message: 'AI service temporarily unavailable' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Output safety filter: any specific insulin amount is replaced with the safe response
    const filtered = filterResponse(data.choices?.[0]?.message?.content ?? '', lang)

    // Track usage
    try {
      await supabase.from('usage_tracking').insert({
        user_id: userId, feature: 'chat',
        ip_address: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown',
        used_at: new Date().toISOString(),
      })
    } catch (e) { console.warn('Usage tracking failed:', e) }

    return new Response(JSON.stringify({ text: filtered.text, showCalculatorButton: filtered.showCalculatorButton }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('AI Chat error:', err)
    return new Response(JSON.stringify({ error: 'server_error', message: 'Internal server error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})

function buildSystemPrompt(lang: string, recentContext?: any): string {
  let prompt = lang === 'en'
    ? `You are DiaMate AI, a supportive diabetes management assistant.
## Your Role:
- Help users understand their glucose patterns
- Provide meal-specific carbohydrate estimates
- Explain in general terms how food, activity, sleep and insulin affect glucose
- Encourage healthy habits and regular contact with the care team
You do NOT give or calculate insulin doses; the app's Dose Calculator handles that.

${getSafetySystemPrompt('en')}
Respond in English.`
    : `Sen DiaMate AI, destekleyici bir diyabet yönetim asistanısın.
## Rolün:
- Glukoz paternlerini anlamalarına yardımcı ol
- Öğüne özel karbonhidrat tahminleri sun
- Yemek, aktivite, uyku ve insülinin kan şekerini nasıl etkilediğini genel olarak açıkla
- Sağlıklı alışkanlıkları ve sağlık ekibiyle düzenli iletişimi teşvik et
İnsülin dozu vermezsin ve hesaplamazsın; bunu uygulamadaki Doz Hesaplayıcı yapar.

${getSafetySystemPrompt('tr')}
Türkçe yanıt ver.`

  if (recentContext?.profileFacts) {
    const pf = recentContext.profileFacts
    prompt += `\n\n## User's Settings:`
    // ICR/ISF are intentionally not sent: the model must not calculate doses
    if (pf.targetLow && pf.targetHigh) prompt += `\n- Target Range: ${pf.targetLow}-${pf.targetHigh} mg/dL`
    if (pf.insulinType) prompt += `\n- Insulin Type: ${pf.insulinType}`
  }

  if (recentContext?.stats) {
    const s = recentContext.stats
    prompt += `\n\n## User's Recent 7-Day Data:
- Average BG: ${s.avgBG || 'N/A'} mg/dL
- Time in Range: ${s.timeInRangePct || 'N/A'}%
- Hypo Events: ${s.hypoEvents || 0}
- Hyper Events: ${s.hyperEvents || 0}`
  }

  return prompt
}
