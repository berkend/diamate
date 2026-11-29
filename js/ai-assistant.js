/**
 * DiaMate AI Assistant - Production Server-Side Integration
 * Supports both server-side (Netlify) and client-side (fallback) modes
 */
import { getProfile, listEntries, getTodayEntries, getLatestEntry } from './store.js';
import { mean, stdDev, daysAgo, t, getLang } from './utils.js';
import { getGlucoseStatus } from './safety.js';
import { getSession } from './supabase.js';

// API Base URL - Supabase Edge Functions (primary) or Netlify Functions (fallback)
const API_BASE = window.DIAMATE_API_URL || 'https://rvqmbawssxhzqldkdpjo.supabase.co/functions/v1';

// AI Memory storage key (local conversation history)
const AI_MEMORY_KEY = 'diamate_ai_memory';

// Legacy client-side API key storage key (only used to clear old keys)
const API_KEY_STORAGE = 'diamate_ai_api_key';

// Check if we're in local dev mode (no Netlify Functions)
// Reset on each page load - don't persist this flag
let useClientSide = false;

// ==========================================
// ENTITLEMENT & STATUS
// ==========================================

let cachedEntitlement = null;

/**
 * Get auth token for API calls
 */
async function getAuthToken() {
    try {
        const session = await getSession();
        return session?.access_token || null;
    } catch {
        return null;
    }
}

/**
 * Build auth headers
 */
async function getAuthHeaders() {
    const token = await getAuthToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
}

/**
 * Get user entitlement (PRO status, quotas)
 */
export async function getEntitlement(forceRefresh = false) {
    if (cachedEntitlement && !forceRefresh) {
        return cachedEntitlement;
    }

    try {
        const headers = await getAuthHeaders();
        const response = await fetch(`${API_BASE}/entitlement`, { headers });
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        cachedEntitlement = await response.json();
        return cachedEntitlement;
    } catch (error) {
        console.warn('Entitlement check failed:', error);
        return {
            isPro: false,
            plan: 'FREE',
            quotas: { chatPerDay: 5, visionPerDay: 2, pdfExport: false, doctorShare: false },
            usage: { dailyChatCount: 0, dailyVisionCount: 0 }
        };
    }
}

/**
 * Clear cached entitlement (call after subscription change)
 */
export function clearEntitlementCache() {
    cachedEntitlement = null;
}

/**
 * Check if AI is ready (always true for server-side)
 */
export function hasApiKey() {
    return true; // Server handles API keys
}

// ==========================================
// AI CHAT
// ==========================================

/**
 * Generate chat response via server (or client-side fallback)
 */
export async function generateChatResponse(userMessage) {
    const lang = getLang();
    
    // Check quota before making request
    const entitlement = await getEntitlement();
    if (!entitlement.isPro && entitlement.usage?.dailyChatCount >= entitlement.quotas?.chatPerDay) {
        return lang === 'en'
            ? '⚠️ You\'ve reached your daily chat limit (5/day). Upgrade to PRO for unlimited access! 🚀'
            : '⚠️ Günlük sohbet limitinize ulaştınız (5/gün). Sınırsız erişim için PRO\'ya yükseltin! 🚀';
    }
    
    const memory = getAIMemory();
    
    // Build conversation history
    const recentHistory = memory.conversations.slice(-5).flatMap(conv => [
        { role: 'user', content: conv.user },
        { role: 'assistant', content: conv.bot }
    ]);
    
    const messages = [
        ...recentHistory,
        { role: 'user', content: userMessage }
    ];
    
    // Build recent context for personalization
    const recentContext = buildRecentContext();
    
    // Always try server-side first
    try {
        const headers = await getAuthHeaders();
        const response = await fetch(`${API_BASE}/ai-chat`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ messages, lang, recentContext })
        });
        
        // Try to parse JSON
        let data;
        try {
            data = await response.json();
        } catch {
            // Non-JSON response (likely HTML error page)
            console.log('Non-JSON response, using client-side');
            return generateClientSideResponse(userMessage, messages, lang);
        }
        
        if (!response.ok) {
            return handleAPIError(response.status, data, lang);
        }
        
        // Handle safety response
        let responseText = data.text;
        if (data.showCalculatorButton) {
            responseText += lang === 'en' 
                ? '\n\n📱 [Open Dose Calculator](#dose)' 
                : '\n\n📱 [Doz Hesaplayıcıyı Aç](#dose)';
        }
        
        return responseText;
        
    } catch (error) {
        // Network error - use client-side
        console.warn('Server request failed:', error.message);
        return generateClientSideResponse(userMessage, messages, lang);
    }
}

/**
 * Fallback when the AI server is unreachable.
 * Direct browser-to-AI-provider calls were removed: they bypassed server-side
 * auth, quotas, safety handling and privacy settings.
 */
function generateClientSideResponse(userMessage, messages, lang) {
    clearLegacyClientApiKey();
    return lang === 'en'
        ? '⚠️ The AI assistant is temporarily unavailable. Please check your connection and try again in a moment.'
        : '⚠️ AI asistanına şu an ulaşılamıyor. Lütfen bağlantınızı kontrol edip birazdan tekrar deneyin.';
}

/**
 * Remove any API key saved by the old client-side mode.
 */
function clearLegacyClientApiKey() {
    try { localStorage.removeItem(API_KEY_STORAGE); } catch { /* storage unavailable */ }
}

/**
 * Analyze food photo via server (or show fallback message)
 */
export async function analyzePhoto(imageDataUrl) {
    const lang = getLang();
    
    // Check quota before making request
    const entitlement = await getEntitlement();
    if (!entitlement.isPro && entitlement.usage?.dailyVisionCount >= entitlement.quotas?.visionPerDay) {
        return {
            error: true,
            message: lang === 'en'
                ? '⚠️ You\'ve reached your daily photo analysis limit (2/day). Upgrade to PRO for unlimited access! 🚀'
                : '⚠️ Günlük fotoğraf analizi limitinize ulaştınız (2/gün). Sınırsız erişim için PRO\'ya yükseltin! 🚀'
        };
    }
    
    // Always try server-side first
    try {
        const headers = await getAuthHeaders();
        const response = await fetch(`${API_BASE}/ai-vision`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ imageDataUrl, lang })
        });
        
        // Try to parse JSON
        let data;
        try {
            data = await response.json();
        } catch {
            // Non-JSON response - server not available
            return analyzePhotoClientSide(imageDataUrl, lang);
        }
        
        if (!response.ok) {
            return {
                error: true,
                message: handleAPIError(response.status, data, lang)
            };
        }
        
        return {
            success: true,
            items: data.items || [],
            totalCarbs: data.total_carbs_g || 0,
            total_calories: data.total_calories || 0,
            total_protein_g: data.total_protein_g || 0,
            total_fat_g: data.total_fat_g || 0,
            total_fiber_g: data.total_fiber_g || 0,
            glycemicImpact: data.glycemicImpact || 'medium',
            notes: data.notes || '',
            confidence: data.confidence || 'medium'
        };
        
    } catch (error) {
        console.warn('Server request failed:', error.message);
        return analyzePhotoClientSide(imageDataUrl, lang);
    }
}

/**
 * Photo analysis fallback when the AI server is unreachable.
 */
function analyzePhotoClientSide(imageDataUrl, lang) {
    clearLegacyClientApiKey();
    return {
        error: true,
        message: lang === 'en'
            ? '⚠️ Photo analysis is temporarily unavailable. Please try again in a moment.'
            : '⚠️ Fotoğraf analizi şu an kullanılamıyor. Lütfen birazdan tekrar deneyin.'
    };
}

// ==========================================
// ERROR HANDLING
// ==========================================

function handleAPIError(status, data, lang) {
    const code = data?.code || data?.error || 'unknown';
    const message = data?.message || '';
    
    switch (status) {
        case 401:
        case 403:
            return lang === 'en'
                ? '🔐 Authentication required. Please refresh the page.'
                : '🔐 Kimlik doğrulama gerekli. Sayfayı yenileyin.';
        
        case 402:
            return lang === 'en'
                ? '🔒 This feature requires PRO subscription. Upgrade to unlock!'
                : '🔒 Bu özellik PRO abonelik gerektirir. Yükseltmek için tıklayın!';
        
        case 429:
            if (code === 'quota_exceeded') {
                return lang === 'en'
                    ? '⚠️ You\'ve reached your daily limit. Upgrade to PRO for more!'
                    : '⚠️ Günlük limitinize ulaştınız. Daha fazlası için PRO\'ya yükseltin!';
            }
            return lang === 'en'
                ? '⏳ Too many requests. Please wait a moment and try again.'
                : '⏳ Çok fazla istek. Lütfen biraz bekleyin ve tekrar deneyin.';
        
        case 500:
        case 502:
        case 503:
            return lang === 'en'
                ? '❌ Server error. Please try again in a moment.'
                : '❌ Sunucu hatası. Biraz sonra tekrar deneyin.';
        
        default:
            return lang === 'en'
                ? `❌ Error: ${message || 'Something went wrong'}`
                : `❌ Hata: ${message || 'Bir şeyler yanlış gitti'}`;
    }
}

// ==========================================
// CONTEXT BUILDING
// ==========================================

function buildRecentContext() {
    const weekGlucose = listEntries('glucose', { fromTs: daysAgo(7) });
    const weekMeals = listEntries('meals', { fromTs: daysAgo(7) });
    const profile = getProfile();
    
    if (weekGlucose.length === 0) return null;
    
    const values = weekGlucose.map(g => g.value);
    const avgBG = Math.round(mean(values));
    const inRange = values.filter(v => v >= (profile.targetLow || 70) && v <= (profile.targetHigh || 180));
    const timeInRangePct = Math.round((inRange.length / values.length) * 100);
    const hypoEvents = values.filter(v => v < 70).length;
    const hyperEvents = values.filter(v => v > 250).length;
    
    return {
        stats: {
            avgBG,
            timeInRangePct,
            hypoEvents,
            hyperEvents,
            mealsLogged: weekMeals.length
        }
    };
}

// ==========================================
// LOCAL MEMORY (Conversation History)
// ==========================================

function getAIMemory() {
    try {
        const stored = localStorage.getItem(AI_MEMORY_KEY);
        if (stored) return JSON.parse(stored);
    } catch (e) {}
    return { conversations: [] };
}

function saveAIMemory(memory) {
    try {
        localStorage.setItem(AI_MEMORY_KEY, JSON.stringify(memory));
    } catch (e) {
        console.error('Error saving AI memory:', e);
    }
}

/**
 * Save conversation to local memory
 */
export function saveConversation(userMessage, botResponse) {
    const memory = getAIMemory();
    memory.conversations.push({
        ts: Date.now(),
        user: userMessage,
        bot: botResponse
    });
    
    // Keep only last 50 conversations
    if (memory.conversations.length > 50) {
        memory.conversations = memory.conversations.slice(-50);
    }
    
    saveAIMemory(memory);
}

/**
 * Get conversation history
 */
export function getConversationHistory(limit = 10) {
    const memory = getAIMemory();
    return memory.conversations.slice(-limit);
}

/**
 * Clear conversation history
 */
export function clearConversationHistory() {
    const memory = getAIMemory();
    memory.conversations = [];
    saveAIMemory(memory);
}

// ==========================================
// SUGGESTIONS & GREETING
// ==========================================

/**
 * Get smart suggestions based on current state
 */
export function getSmartSuggestions() {
    const suggestions = [];
    const lang = getLang();
    const todayGlucose = getTodayEntries('glucose');
    const latestGlucose = getLatestEntry('glucose');
    const hour = new Date().getHours();
    
    // Time-based suggestions
    if (hour >= 6 && hour < 9 && todayGlucose.length === 0) {
        suggestions.push({
            type: 'reminder',
            icon: '🌅',
            text: lang === 'en' ? 'Good morning! Time for fasting glucose check.' : 'Günaydın! Açlık glukoz ölçümü zamanı.',
            prompt: lang === 'en' ? 'What should my fasting glucose be?' : 'Açlık glukozum ne olmalı?'
        });
    }
    
    // Low glucose warning
    if (latestGlucose && latestGlucose.value < 80) {
        suggestions.push({
            type: 'warning',
            icon: '⚠️',
            text: lang === 'en' ? 'Your glucose is getting low' : 'Glukozunuz düşüyor',
            prompt: lang === 'en' ? 'My glucose is low, what should I do?' : 'Glukozum düşük, ne yapmalıyım?'
        });
    }
    
    // High glucose
    if (latestGlucose && latestGlucose.value > 200) {
        suggestions.push({
            type: 'warning',
            icon: '📈',
            text: lang === 'en' ? 'Your glucose is high' : 'Glukozunuz yüksek',
            prompt: lang === 'en' ? 'My glucose is high, how can I bring it down?' : 'Glukozum yüksek, nasıl düşürebilirim?'
        });
    }
    
    // General suggestions
    if (suggestions.length === 0) {
        suggestions.push({
            type: 'tip',
            icon: '💡',
            text: lang === 'en' ? 'Ask me anything about diabetes' : 'Diyabet hakkında her şeyi sorabilirsiniz',
            prompt: lang === 'en' ? 'Give me tips for better glucose control' : 'Daha iyi glukoz kontrolü için ipuçları ver'
        });
    }
    
    return suggestions.slice(0, 3);
}

/**
 * Get personalized greeting
 */
export function getPersonalizedGreeting() {
    const profile = getProfile();
    const name = profile.name?.split(' ')[0] || '';
    const hour = new Date().getHours();
    const lang = getLang();
    
    let timeGreeting;
    if (lang === 'en') {
        if (hour < 12) timeGreeting = 'Good morning';
        else if (hour < 18) timeGreeting = 'Good afternoon';
        else timeGreeting = 'Good evening';
    } else {
        if (hour < 12) timeGreeting = 'Günaydın';
        else if (hour < 18) timeGreeting = 'İyi günler';
        else timeGreeting = 'İyi akşamlar';
    }
    
    const greeting = name ? `${timeGreeting}, ${name}!` : `${timeGreeting}!`;
    
    return lang === 'en'
        ? `${greeting} 👋 I'm your DiaMate AI assistant. I can help you with diabetes management, answer questions, and provide personalized advice based on your data. How can I help you today?`
        : `${greeting} 👋 Ben DiaMate AI asistanınızım. Diyabet yönetiminde size yardımcı olabilir, sorularınızı yanıtlayabilir ve verilerinize göre kişiselleştirilmiş tavsiyeler sunabilirim. Bugün size nasıl yardımcı olabilirim?`;
}

// Legacy exports for compatibility (no-ops)
export function getApiKey() { return ''; }
export function setApiKey() {}
export function getProvider() { return 'server'; }
