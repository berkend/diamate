// POST /.netlify/functions/ai-chat
// AI Chat endpoint - server-side Groq/OpenAI calls
// User NEVER sees API key

const { createClient } = require('@supabase/supabase-js');
const { isDoseRequest, filterResponse, getSafeDoseResponse, getSafetySystemPrompt } = require('./lib/ai-safety');

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Use Groq if available, fallback to OpenAI
const USE_GROQ = !!GROQ_API_KEY;
const API_KEY = GROQ_API_KEY || OPENAI_API_KEY;
const API_URL = USE_GROQ 
  ? 'https://api.groq.com/openai/v1/chat/completions'
  : 'https://api.openai.com/v1/chat/completions';
// Groq shut down llama-3.3-70b-versatile on 2026-08-16; its recommended replacement is openai/gpt-oss-120b.
// Override with the GROQ_MODEL secret if Groq retires this model too.
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const MODEL = USE_GROQ ? GROQ_MODEL : 'gpt-4o-mini';

// Rate limits
const IP_DAILY_LIMIT = 30; // Max requests per IP per day (across all accounts)
const FREE_CHAT_LIMIT = 5;

// Safety: Detect dangerous situations (dose requests are handled by lib/ai-safety)
const DANGEROUS_PATTERNS = [
  /intihar|suicide|öldür|kill myself/i,
  /aşırı\s*doz|overdose/i,
];

function getClientIP(event) {
  return event.headers['x-forwarded-for']?.split(',')[0]?.trim()
    || event.headers['x-real-ip']
    || event.headers['client-ip']
    || 'unknown';
}

exports.handler = async (event) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'method_not_allowed' }) };
  }

  if (!API_KEY) {
    console.error('No API key configured (GROQ_API_KEY or OPENAI_API_KEY)');
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'config_error', message: 'AI service not configured' }) };
  }

  // === AUTH REQUIRED ===
  const authHeader = event.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '');
  if (!token) {
    return { statusCode: 401, headers, body: JSON.stringify({ error: 'auth_required', message: 'Giriş yapmanız gerekiyor' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'invalid_json' }) };
  }

  const { messages, lang = 'tr', recentContext } = body;
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'invalid_request', message: 'Messages required' }) };
  }

  // Check for dangerous content (not dose requests)
  const lastUserMessage = messages.filter(m => m.role === 'user').pop();
  if (lastUserMessage && isDangerous(lastUserMessage.content)) {
    return { statusCode: 200, headers, body: JSON.stringify({ text: getEmergencyResponse(lang) }) };
  }

  // Dose requests never reach the AI model: redirect to the dose calculator
  if (lastUserMessage && isDoseRequest(lastUserMessage.content)) {
    const safe = getSafeDoseResponse(lang);
    return { statusCode: 200, headers, body: JSON.stringify({ text: safe.text, isSafetyResponse: true, showCalculatorButton: true }) };
  }

  try {
    // === QUOTA & IP CHECK ===
    let isPro = false;
    let userId = null;
    const clientIP = getClientIP(event);
    const today = new Date().toISOString().split('T')[0];
    const todayStart = today + 'T00:00:00Z';

    if (SUPABASE_URL && SUPABASE_SERVICE_KEY) {
      const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
      
      // Verify user
      const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
      if (!user || authErr) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'invalid_token', message: 'Geçersiz oturum, tekrar giriş yapın' }) };
      }
      userId = user.id;

      // Check subscription
      const { data: sub } = await supabase
        .from('subscriptions')
        .select('plan, status, current_period_end')
        .eq('user_id', userId)
        .single();

      if (sub && sub.status === 'active' && (!sub.current_period_end || new Date(sub.current_period_end) > new Date())) {
        isPro = sub.plan === 'pro';
      }

      if (!isPro) {
        // 1) Per-user daily limit
        const { count: userCount } = await supabase
          .from('usage_tracking')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('feature', 'chat')
          .gte('used_at', todayStart);

        if ((userCount || 0) >= FREE_CHAT_LIMIT) {
          return {
            statusCode: 429, headers,
            body: JSON.stringify({
              error: 'quota_exceeded', code: 'quota_exceeded',
              message: lang === 'en'
                ? `Daily chat limit reached (${FREE_CHAT_LIMIT}/day). Upgrade to PRO for unlimited!`
                : `Günlük sohbet limitine ulaştınız (${FREE_CHAT_LIMIT}/gün). Sınırsız erişim için PRO'ya yükseltin!`
            })
          };
        }

        // 2) Per-IP daily limit (prevents multi-account abuse)
        if (clientIP !== 'unknown') {
          const { count: ipCount } = await supabase
            .from('usage_tracking')
            .select('*', { count: 'exact', head: true })
            .eq('feature', 'chat')
            .eq('ip_address', clientIP)
            .gte('used_at', todayStart);

          if ((ipCount || 0) >= IP_DAILY_LIMIT) {
            return {
              statusCode: 429, headers,
              body: JSON.stringify({
                error: 'ip_rate_limit', code: 'ip_rate_limit',
                message: lang === 'en'
                  ? 'Too many requests from this network today. Try again tomorrow or upgrade to PRO.'
                  : 'Bu ağdan bugün çok fazla istek geldi. Yarın tekrar deneyin veya PRO\'ya yükseltin.'
              })
            };
          }
        }
      }
    }

    const systemPrompt = buildSystemPrompt(lang, recentContext);
    const aiMessages = [{ role: 'system', content: systemPrompt }, ...messages.slice(-10)];

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_KEY}` },
      body: JSON.stringify({ model: MODEL, messages: aiMessages, max_tokens: 1024, temperature: 0.7, ...(USE_GROQ && MODEL.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}) })
    });

    const data = await response.json();
    if (!response.ok) {
      console.error('AI API error:', data);
      return { statusCode: 500, headers, body: JSON.stringify({ error: 'ai_error', message: 'AI service temporarily unavailable' }) };
    }

    // Output safety filter: any specific insulin amount is replaced with the safe response
    const filtered = filterResponse(data.choices?.[0]?.message?.content ?? '', lang);

    // Track usage
    if (userId && SUPABASE_URL && SUPABASE_SERVICE_KEY) {
      try {
        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
        await supabase.from('usage_tracking').insert({
          user_id: userId,
          feature: 'chat',
          ip_address: getClientIP(event),
          used_at: new Date().toISOString()
        });
      } catch (e) {
        console.warn('Usage tracking failed:', e.message);
      }
    }

    return { statusCode: 200, headers, body: JSON.stringify({ text: filtered.text, showCalculatorButton: filtered.showCalculatorButton }) };
  } catch (err) {
    console.error('AI Chat error:', err);
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'server_error', message: 'Internal server error' }) };
  }
};

function isDangerous(message) {
  return DANGEROUS_PATTERNS.some(pattern => pattern.test(message));
}

function getEmergencyResponse(lang) {
  return lang === 'en'
    ? '🆘 If you are in crisis, please contact emergency services (112) or a mental health helpline immediately.'
    : '🆘 Acil bir durumda lütfen 112\'yi veya bir sağlık hattını arayın.';
}


function buildSystemPrompt(lang, recentContext) {
  let prompt = lang === 'en' ? `You are DiaMate AI, a supportive diabetes management assistant.

## Your Role:
- Help users understand their glucose patterns
- Provide meal-specific carbohydrate estimates
- Explain in general terms how food, activity, sleep and insulin affect glucose
- Encourage healthy habits and regular contact with the care team
You do NOT give or calculate insulin doses; the app's Dose Calculator handles that.

${getSafetySystemPrompt('en')}

Respond in English.` : `Sen DiaMate AI, destekleyici bir diyabet yönetim asistanısın.

## Rolün:
- Glukoz paternlerini anlamalarına yardımcı ol
- Öğüne özel karbonhidrat tahminleri sun
- Yemek, aktivite, uyku ve insülinin kan şekerini nasıl etkilediğini genel olarak açıkla
- Sağlıklı alışkanlıkları ve sağlık ekibiyle düzenli iletişimi teşvik et
İnsülin dozu vermezsin ve hesaplamazsın; bunu uygulamadaki Doz Hesaplayıcı yapar.

${getSafetySystemPrompt('tr')}

Türkçe yanıt ver.`;

  // Add user's insulin settings if available
  if (recentContext?.profileFacts) {
    const pf = recentContext.profileFacts;
    prompt += `\n\n## User's Settings:`;
    // ICR/ISF are intentionally not sent: the model must not calculate doses
    if (pf.targetLow && pf.targetHigh) prompt += `\n- Target Range: ${pf.targetLow}-${pf.targetHigh} mg/dL`;
    if (pf.insulinType) prompt += `\n- Insulin Type: ${pf.insulinType}`;
    if (pf.activeInsulinHours) prompt += `\n- Active Insulin Duration: ${pf.activeInsulinHours} hours`;
  }

  if (recentContext?.stats) {
    const s = recentContext.stats;
    prompt += `\n\n## User's Recent 7-Day Data:
- Average BG: ${s.avgBG || 'N/A'} mg/dL
- Time in Range: ${s.timeInRangePct || 'N/A'}%
- Hypo Events: ${s.hypoEvents || 0}
- Hyper Events: ${s.hyperEvents || 0}
- Meals Logged: ${s.mealsLogged || 0}`;
  }

  return prompt;
}
