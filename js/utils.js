/**
 * DiaMate Utilities
 */

// Current language state
let currentLang = 'tr';

/**
 * Get current language
 */
export function getLang() {
    return currentLang;
}

/**
 * Set current language
 */
export function setLang(lang) {
    currentLang = lang;
}

/**
 * Get translated text
 */
export function t(tr, en) {
    return currentLang === 'en' ? en : tr;
}

/**
 * Generate UUID
 */
export function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

/**
 * Format relative time
 */
export function formatRelativeTime(ts) {
    const now = Date.now();
    const diff = now - ts;
    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (seconds < 60) return t('Şimdi', 'Just now');
    if (minutes < 60) return t(`${minutes}dk önce`, `${minutes}m ago`);
    if (hours < 24) return t(`${hours}sa önce`, `${hours}h ago`);
    if (days < 7) return t(`${days}g önce`, `${days}d ago`);
    
    return formatDateTime(ts);
}

/**
 * Format date time
 */
export function formatDateTime(ts) {
    const date = new Date(ts);
    const locale = currentLang === 'en' ? 'en-US' : 'tr-TR';
    return date.toLocaleDateString(locale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

/**
 * Format date only
 */
export function formatDate(ts) {
    const date = new Date(ts);
    const locale = currentLang === 'en' ? 'en-US' : 'tr-TR';
    return date.toLocaleDateString(locale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
}

/**
 * Format time only
 */
export function formatTime(ts) {
    const date = new Date(ts);
    const locale = currentLang === 'en' ? 'en-US' : 'tr-TR';
    return date.toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit'
    });
}

/**
 * Clamp value between min and max
 */
export function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

/**
 * Round to increment
 */
export function roundToIncrement(value, increment) {
    return Math.round(value / increment) * increment;
}

/**
 * Calculate mean
 */
export function mean(values) {
    if (!values || values.length === 0) return 0;
    return values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Calculate standard deviation
 */
export function stdDev(values) {
    if (!values || values.length < 2) return 0;
    const avg = mean(values);
    const squareDiffs = values.map(v => Math.pow(v - avg, 2));
    return Math.sqrt(mean(squareDiffs));
}

/**
 * Get start of day timestamp
 */
export function startOfDay(ts = Date.now()) {
    const date = new Date(ts);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
}

/**
 * Get days ago timestamp
 */
export function daysAgo(days) {
    return Date.now() - (days * 24 * 60 * 60 * 1000);
}

// Toast container
let toastContainer = null;

/**
 * Create toast notification
 */
export function createToast(type, message, duration = 3000) {
    if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.id = 'toast-container';
        toastContainer.style.cssText = `
            position: fixed;
            top: 20px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 10000;
            display: flex;
            flex-direction: column;
            gap: 10px;
            max-width: 90%;
            width: 360px;
        `;
        document.body.appendChild(toastContainer);
    }
    
    const svg = (d) => `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    const colors = {
        success: { accent: '#7FD1E6', icon: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16 10"/>') },
        error: { accent: '#FDA29B', icon: svg('<circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6"/><path d="M9 9l6 6"/>') },
        warning: { accent: '#F7B27A', icon: svg('<path d="M12 3l9 16H3z"/><path d="M12 10v4"/><path d="M12 17h.01"/>') },
        info: { accent: '#A4BCF5', icon: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>') }
    };
    
    const style = colors[type] || colors.info;
    
    const toast = document.createElement('div');
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.style.cssText = `
        background: #0B1B2B;
        color: #FFFFFF;
        border-radius: 14px;
        padding: 14px 16px;
        display: flex;
        align-items: center;
        gap: 12px;
        box-shadow: 0 12px 32px rgba(11,27,43,0.25);
        animation: dmToastIn 0.25s ease;
    `;
    
    toast.innerHTML = `
        <span style="color: ${style.accent}; display: flex;">${style.icon}</span>
        <span style="flex: 1; font-size: 14px; font-weight: 600; line-height: 1.4;">${message}</span>
    `;
    
    toastContainer.appendChild(toast);
    
    setTimeout(() => {
        toast.style.animation = 'dmToastOut 0.25s ease forwards';
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

// Add toast animations
const style = document.createElement('style');
style.textContent = `
    @keyframes dmToastIn {
        from { opacity: 0; transform: translateY(-12px); }
        to { opacity: 1; transform: translateY(0); }
    }
    @keyframes dmToastOut {
        from { opacity: 1; transform: translateY(0); }
        to { opacity: 0; transform: translateY(-12px); }
    }
`;
document.head.appendChild(style);

/**
 * Show confirmation dialog
 */
export function showConfirm(title, message, onConfirm, onCancel) {
    const overlay = document.createElement('div');
    overlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(11,27,43,0.45);
        z-index: 10001;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
    `;
    
    overlay.innerHTML = `
        <div role="dialog" aria-modal="true" style="background: var(--surface, #FFFFFF); border-radius: 24px; padding: 24px; max-width: 360px; width: 100%; box-shadow: 0 16px 48px rgba(11,27,43,0.2);">
            <div style="font-family: var(--font-display); font-size: 18px; font-weight: 800; color: var(--text-primary, #0B1B2B); margin-bottom: 8px;">${title}</div>
            <div style="font-size: 14px; color: var(--text-secondary, #5B6B7B); margin-bottom: 20px; line-height: 1.5;">${message}</div>
            <div style="display: flex; gap: 10px;">
                <button id="confirmCancel" style="flex: 1; height: 48px; border: 1px solid var(--border-strong, #D5DCE2); background: var(--surface, #FFFFFF); color: var(--text-primary, #0B1B2B); border-radius: 14px; font-size: 15px; font-weight: 700; cursor: pointer;">${t('İptal', 'Cancel')}</button>
                <button id="confirmOk" style="flex: 1; height: 48px; border: none; background: var(--error, #B42318); color: #FFFFFF; border-radius: 14px; font-size: 15px; font-weight: 700; cursor: pointer;">${t('Onayla', 'Confirm')}</button>
            </div>
        </div>
    `;
    
    document.body.appendChild(overlay);
    
    overlay.querySelector('#confirmCancel').onclick = () => {
        overlay.remove();
        if (onCancel) onCancel();
    };
    
    overlay.querySelector('#confirmOk').onclick = () => {
        overlay.remove();
        if (onConfirm) onConfirm();
    };
    
    overlay.onclick = (e) => {
        if (e.target === overlay) {
            overlay.remove();
            if (onCancel) onCancel();
        }
    };
}

/**
 * Validate numeric input
 */
export function validateNumeric(value, min = 0, max = Infinity) {
    const num = parseFloat(value);
    if (isNaN(num)) return { valid: false, error: t('Geçerli bir sayı girin', 'Enter a valid number') };
    if (num < min) return { valid: false, error: t(`Minimum değer: ${min}`, `Minimum value: ${min}`) };
    if (num > max) return { valid: false, error: t(`Maksimum değer: ${max}`, `Maximum value: ${max}`) };
    return { valid: true, value: num };
}

/**
 * Show inline error
 */
export function showInputError(inputId, message) {
    const input = document.getElementById(inputId);
    if (!input) return;
    
    input.style.borderColor = 'var(--error)';
    
    let errorEl = input.parentElement.querySelector('.input-error');
    if (!errorEl) {
        errorEl = document.createElement('div');
        errorEl.className = 'input-error';
        errorEl.style.cssText = 'color: var(--error); font-size: 12px; margin-top: 6px; font-weight: 600;';
        input.parentElement.appendChild(errorEl);
    }
    errorEl.textContent = message;
}

/**
 * Clear inline error
 */
export function clearInputError(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    
    input.style.borderColor = '';
    
    const errorEl = input.parentElement.querySelector('.input-error');
    if (errorEl) errorEl.remove();
}

/**
 * Clear all input errors
 */
export function clearAllInputErrors() {
    document.querySelectorAll('.input-error').forEach(el => el.remove());
    document.querySelectorAll('input, select').forEach(el => el.style.borderColor = '');
}
