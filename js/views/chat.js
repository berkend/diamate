/**
 * DiaMate AI Chat View - Production Server-Side Integration
 * NO API key UI - all AI calls go through server
 */
import { t, getLang, createToast } from '../utils.js';
import { 
    getPersonalizedGreeting, 
    getSmartSuggestions, 
    generateChatResponse, 
    saveConversation,
    getConversationHistory,
    clearConversationHistory,
    getEntitlement
} from '../ai-assistant.js';
import { navigateTo } from '../router.js';
import { icon, iconBadge } from '../icons.js';

let chatMessages = [];
let isTyping = false;
let entitlement = null;

/**
 * Initialize chat view
 */
export function initChat() {
    renderChatView();
    loadEntitlement();
}

async function loadEntitlement() {
    entitlement = await getEntitlement();
}

/**
 * Render chat view
 */
export function renderChatView() {
    const container = document.getElementById('chatScreen');
    if (!container) return;
    
    // Load conversation history
    const history = getConversationHistory(20);
    chatMessages = history.map(h => [
        { type: 'user', text: h.user, ts: h.ts },
        { type: 'bot', text: h.bot, ts: h.ts }
    ]).flat();
    
    // Add welcome message if no history
    if (chatMessages.length === 0) {
        const greeting = getPersonalizedGreeting();
        chatMessages.push({ type: 'bot', text: greeting, ts: Date.now() });
    }
    
    const suggestions = getSmartSuggestions();
    const lang = getLang();
    
    container.innerHTML = `
        <div class="chat-shell">
            <div class="chat-header">
                ${iconBadge('sparkle', { size: 40, iconSize: 20, tone: 'solid' })}
                <div style="flex: 1; min-width: 0;">
                    <div style="font-family: var(--font-display); font-size: 16px; font-weight: 800;">DiaMate ${t('Asistan', 'Assistant')}</div>
                    <div class="muted" style="font-size: 12px;">${t('Beslenme ve glukoz paternleri · doz önermez', 'Food and glucose patterns · no dosing advice')}</div>
                </div>
                <button id="clearChatBtn" class="icon-btn" aria-label="${t('Sohbeti temizle', 'Clear chat')}" title="${t('Sohbeti temizle', 'Clear chat')}">${icon('trash', 20)}</button>
            </div>

            ${suggestions.length > 0 ? `
                <div class="chip-row">
                    ${suggestions.map(s => `
                        <button class="chip suggestion-chip ${s.type === 'warning' ? 'chip--warning' : ''}" data-prompt="${escapeAttr(s.prompt)}">
                            ${s.text.substring(0, 38)}${s.text.length > 38 ? '…' : ''}
                        </button>
                    `).join('')}
                </div>
            ` : ''}

            <div id="chatMessages" class="chat-messages" aria-live="polite">
                ${renderMessages()}
            </div>

            <div id="typingIndicator" style="display: none; padding: 0 16px 8px;">
                <div class="bubble bubble--bot" style="display: inline-flex; align-items: center; gap: 10px;">
                    <div class="typing-dots"><span></span><span></span><span></span></div>
                    <span class="muted" style="font-size: 13px;">${t('Yazıyor…', 'Typing…')}</span>
                </div>
            </div>

            <div class="chip-row" style="border-top: 1px solid var(--border);">
                <button class="chip quick-ask" data-msg="${t('Bugün nasılım?', 'How am I doing today?')}">${t('Bugünkü durumum', 'My day so far')}</button>
                <button class="chip quick-ask" data-msg="${t('Yemek önerileri ver', 'Give me meal suggestions')}">${t('Öğün fikri', 'Meal ideas')}</button>
                <button class="chip quick-ask" data-msg="${t('Düşük şekerde ne yapmalıyım?', 'What should I do for low blood sugar?')}">${t('Hipo ne yapmalı?', 'Low: what to do?')}</button>
                <button class="chip quick-ask" data-msg="${t('Yüksek şekeri nasıl düşürürüm?', 'How do I lower high blood sugar?')}">${t('Yüksek şeker', 'High glucose')}</button>
                <button class="chip quick-ask" data-msg="${t('Egzersiz ve diyabet hakkında bilgi ver', 'Tell me about exercise and diabetes')}">${t('Egzersiz', 'Exercise')}</button>
            </div>

            <form class="chat-input" id="chatForm" onsubmit="return false">
                <label for="chatInput" class="sr-only">${t('Mesaj', 'Message')}</label>
                <input type="text" id="chatInput" autocomplete="off" placeholder="${t('Bir şey sor…', 'Ask something…')}">
                <button id="sendBtn" type="submit" aria-label="${t('Gönder', 'Send')}">${icon('send', 20, 2.2)}</button>
            </form>
        </div>

        <style>
            .chat-shell { display: flex; flex-direction: column; height: calc(100vh - 200px); min-height: 420px; background: var(--card-bg); border-radius: var(--radius-lg); box-shadow: var(--shadow); overflow: hidden; }
            .chat-header { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--border); }
            .icon-btn { width: 44px; height: 44px; border-radius: 12px; border: none; background: transparent; color: var(--text-secondary); cursor: pointer; display: flex; align-items: center; justify-content: center; }
            .icon-btn:hover { background: var(--muted-bg); color: var(--text-primary); }
            .chip-row { display: flex; gap: 8px; overflow-x: auto; padding: 10px 16px; scrollbar-width: none; }
            .chip-row::-webkit-scrollbar { display: none; }
            .chip { flex-shrink: 0; height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--surface); color: var(--text-primary); font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
            .chip:hover { border-color: var(--primary); }
            .chip--warning { background: var(--warning-soft); border-color: var(--warning-border); color: var(--warning-text); }
            .chat-messages { flex: 1; overflow-y: auto; padding: 16px; background: var(--background); display: flex; flex-direction: column; gap: 10px; }
            .bubble { max-width: 85%; padding: 12px 14px; font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
            .bubble--user { align-self: flex-end; background: var(--primary); color: #FFFFFF; border-radius: 18px 18px 4px 18px; }
            [data-theme="dark"] .bubble--user { color: #0D1318; }
            .bubble--bot { align-self: flex-start; background: var(--card-bg); color: var(--text-primary); border-radius: 18px 18px 18px 4px; box-shadow: var(--shadow); }
            .bubble--bot a.dose-link { display: inline-flex; align-items: center; justify-content: center; margin-top: 8px; height: 40px; padding: 0 14px; border-radius: 12px; background: var(--primary); color: #FFFFFF; font-weight: 700; text-decoration: none; }
            .chat-input { display: flex; gap: 10px; align-items: center; padding: 12px 16px; border-top: 1px solid var(--border); }
            .chat-input input { flex: 1; height: 48px; padding: 0 18px; border: 1px solid var(--border-strong); border-radius: 24px; font-size: 15px; background: var(--input-bg); color: var(--text-primary); outline: none; }
            .chat-input input:focus { border-color: var(--primary); box-shadow: 0 0 0 4px var(--primary-soft); }
            .chat-input button { width: 48px; height: 48px; border-radius: 24px; border: none; background: var(--primary); color: #FFFFFF; cursor: pointer; display: flex; align-items: center; justify-content: center; }
            .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
            .typing-dots { display: flex; gap: 4px; }
            .typing-dots span { width: 7px; height: 7px; background: var(--primary); border-radius: 50%; animation: dmBounce 1.4s infinite ease-in-out both; }
            .typing-dots span:nth-child(1) { animation-delay: -0.32s; }
            .typing-dots span:nth-child(2) { animation-delay: -0.16s; }
            @keyframes dmBounce { 0%, 80%, 100% { transform: scale(0); } 40% { transform: scale(1); } }
        </style>
    `;

    wireChatEvents();
    scrollToBottom();
}

function escapeAttr(str) {
    return str.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderMessages() {
    return chatMessages.map(msg => msg.type === 'user'
        ? `<div class="bubble bubble--user">${escapeHtml(msg.text)}</div>`
        : `<div class="bubble bubble--bot">${formatBotMessage(msg.text)}</div>`
    ).join('');
}

function formatBotMessage(text) {
    let formatted = escapeHtml(String(text).trim())
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br>');

    // Dose calculator link rendered as a button
    formatted = formatted.replace(
        /\[([^\]]+)\]\(#dose\)/g,
        '<a href="#dose" class="dose-link" onclick="window.navigateTo(\'dose\'); return false;">$1</a>'
    );

    return formatted;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function wireChatEvents() {
    const input = document.getElementById('chatInput');
    const sendBtn = document.getElementById('sendBtn');
    
    sendBtn?.addEventListener('click', sendMessage);
    
    // Enter submits the form, which clicks the send button
    
    document.querySelectorAll('.quick-ask').forEach(btn => {
        btn.addEventListener('click', () => {
            const msg = btn.dataset.msg;
            document.getElementById('chatInput').value = msg;
            sendMessage();
        });
    });
    
    document.querySelectorAll('.suggestion-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const prompt = chip.dataset.prompt;
            document.getElementById('chatInput').value = prompt;
            sendMessage();
        });
    });
    
    document.getElementById('clearChatBtn')?.addEventListener('click', () => {
        if (confirm(t('Sohbet geçmişini silmek istediğinizden emin misiniz?', 'Are you sure you want to clear chat history?'))) {
            clearConversationHistory();
            chatMessages = [];
            const greeting = getPersonalizedGreeting();
            chatMessages.push({ type: 'bot', text: greeting, ts: Date.now() });
            updateMessages();
            createToast('success', t('Sohbet temizlendi', 'Chat cleared'));
        }
    });
}

async function sendMessage() {
    const input = document.getElementById('chatInput');
    const message = input?.value?.trim();
    
    if (!message || isTyping) return;
    
    chatMessages.push({ type: 'user', text: message, ts: Date.now() });
    input.value = '';
    
    updateMessages();
    scrollToBottom();
    showTyping();
    
    try {
        const response = await generateChatResponse(message);
        hideTyping();
        addBotMessage(response);
        saveConversation(message, response);
    } catch (error) {
        hideTyping();
        addBotMessage(t('Bir hata oluştu. Lütfen tekrar deneyin.', 'An error occurred. Please try again.'));
    }
}

function addBotMessage(text) {
    chatMessages.push({ type: 'bot', text, ts: Date.now() });
    updateMessages();
    scrollToBottom();
}

function updateMessages() {
    const container = document.getElementById('chatMessages');
    if (container) {
        container.innerHTML = renderMessages();
    }
}

function scrollToBottom() {
    const container = document.getElementById('chatMessages');
    if (container) {
        setTimeout(() => {
            container.scrollTop = container.scrollHeight;
        }, 50);
    }
}

function showTyping() {
    isTyping = true;
    const indicator = document.getElementById('typingIndicator');
    if (indicator) indicator.style.display = 'block';
    scrollToBottom();
}

function hideTyping() {
    isTyping = false;
    const indicator = document.getElementById('typingIndicator');
    if (indicator) indicator.style.display = 'none';
}

// Expose navigateTo globally for inline links
window.navigateTo = navigateTo;
