/**
 * DiaMate Dashboard View
 */
import { getTodayEntries, listEntries, getLatestEntry, getProfile } from '../store.js';
import { SafetyPolicy, getGlucoseStatus, getStatusColor } from '../safety.js';
import { formatRelativeTime, t } from '../utils.js';
import { navigateTo } from '../router.js';
import { getSmartSuggestions } from '../ai-assistant.js';
import { icon, iconBadge } from '../icons.js';

const HOUR = 60 * 60 * 1000;

const STATUS_VAR = { low: 'var(--error)', high: 'var(--warning)', normal: 'var(--primary)' };

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Render dashboard
 */
export function renderDashboard() {
    renderCurrentGlucose();
    renderGlucoseChart();
    renderTodayStats();
    renderAICard();
    renderRecentActivity();
    renderNudges();
}

/**
 * Render current glucose
 */
function renderCurrentGlucose() {
    const latestGlucose = getLatestEntry('glucose');
    const glucoseEl = document.getElementById('currentGlucose');
    const trendEl = document.getElementById('glucoseTrend');
    const statusEl = document.getElementById('glucoseStatus');

    if (!latestGlucose) {
        if (glucoseEl) {
            glucoseEl.textContent = '--';
            glucoseEl.style.color = 'var(--text-secondary)';
        }
        if (trendEl) trendEl.innerHTML = '';
        if (statusEl) {
            statusEl.textContent = t('Henüz glukoz ölçümü yok. İlk ölçümünü kaydet.', 'No glucose readings yet. Record your first one.');
            statusEl.style.background = 'var(--muted-bg)';
            statusEl.style.color = 'var(--text-secondary)';
        }
        return;
    }

    const value = latestGlucose.value;
    const status = getGlucoseStatus(value);
    const color = STATUS_VAR[status] || getStatusColor(status);
    const timeSince = formatRelativeTime(latestGlucose.ts);

    if (glucoseEl) {
        glucoseEl.textContent = value;
        glucoseEl.style.color = status === 'normal' ? 'var(--text-primary)' : color;
    }

    // Trend from the last 2 readings
    const recentGlucose = listEntries('glucose', { fromTs: Date.now() - 4 * HOUR });
    let trendIcon = 'arrowRight';
    let trendText = t('Sabit', 'Steady');
    if (recentGlucose.length >= 2) {
        const diff = recentGlucose[0].value - recentGlucose[1].value;
        if (diff > 20) {
            trendIcon = 'arrowUpRight';
            trendText = t('Yükseliyor', 'Rising');
        } else if (diff < -20) {
            trendIcon = 'arrowDownRight';
            trendText = t('Düşüyor', 'Falling');
        }
    }

    if (trendEl) {
        trendEl.innerHTML = `<span style="color: ${color}; display: flex;">${icon(trendIcon, 18, 2.2)}</span><span>${trendText}</span>`;
    }

    if (statusEl) {
        let statusText;
        if (status === 'low') {
            statusText = t('Düşük: hemen 15–20 g hızlı karbonhidrat al', 'Low: take 15–20 g fast carbs now');
        } else if (status === 'high') {
            statusText = t('Yüksek: Doz Hesaplayıcı ile kontrol et', 'High: check with the Dose Calculator');
        } else {
            statusText = t('Hedef aralıkta', 'In target range');
        }
        statusEl.textContent = `${statusText} · ${timeSince}`;
        statusEl.style.background = status === 'low' ? 'var(--error-soft)' : status === 'high' ? 'var(--warning-soft)' : 'var(--primary-soft)';
        statusEl.style.color = color;
    }
}

/**
 * Render a 12-hour glucose line with the target band
 */
function renderGlucoseChart() {
    const el = document.getElementById('glucoseChart');
    if (!el) return;

    const now = Date.now();
    const span = 12 * HOUR;
    const readings = listEntries('glucose', { fromTs: now - span }).slice().sort((a, b) => a.ts - b.ts);
    if (readings.length < 2) {
        el.innerHTML = '';
        return;
    }

    const profile = getProfile();
    const low = profile.targetLow || SafetyPolicy.hypoThreshold;
    const high = profile.targetHigh || SafetyPolicy.hyperThreshold;
    const W = 350, H = 76, padY = 6;
    const minV = Math.min(50, ...readings.map(r => r.value));
    const maxV = Math.max(250, ...readings.map(r => r.value));
    const x = ts => ((ts - (now - span)) / span) * W;
    const y = v => padY + (1 - (v - minV) / (maxV - minV)) * (H - 2 * padY);

    const points = readings.map(r => `${x(r.ts).toFixed(1)},${y(r.value).toFixed(1)}`).join(' ');
    const last = readings[readings.length - 1];
    const lastColor = STATUS_VAR[getGlucoseStatus(last.value)];
    const label = t(`Son 12 saatte ${readings.length} ölçüm`, `${readings.length} readings in the last 12 hours`);

    el.innerHTML = `
        <svg class="sparkline" role="img" aria-label="${label}" viewBox="0 0 ${W} ${H + 16}" preserveAspectRatio="none">
            <rect x="0" y="${y(high).toFixed(1)}" width="${W}" height="${(y(low) - y(high)).toFixed(1)}" rx="8" fill="var(--primary-soft)"></rect>
            <polyline points="${points}" fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"></polyline>
            <circle cx="${x(last.ts).toFixed(1)}" cy="${y(last.value).toFixed(1)}" r="4.5" fill="${lastColor}"></circle>
            <text x="0" y="${H + 14}" font-size="11" fill="var(--text-secondary)" font-family="Inter, sans-serif">-12 ${t('sa', 'h')}</text>
            <text x="${W}" y="${H + 14}" font-size="11" fill="var(--text-secondary)" font-family="Inter, sans-serif" text-anchor="end">${t('Şimdi', 'Now')}</text>
        </svg>
    `;
}

/**
 * Render today's stats
 */
function renderTodayStats() {
    const todayMeals = getTodayEntries('meals');
    const todayInsulin = getTodayEntries('insulin');

    const totalCarbs = todayMeals.reduce((sum, m) => sum + (m.estimatedCarbs || 0), 0);
    const carbsEl = document.getElementById('todayCarbs');
    if (carbsEl) carbsEl.textContent = `${totalCarbs} g`;

    const totalInsulin = todayInsulin
        .filter(i => i.insulinType === 'rapid')
        .reduce((sum, i) => sum + (i.units || 0), 0);
    const insulinEl = document.getElementById('todayInsulin');
    if (insulinEl) insulinEl.textContent = `${Math.round(totalInsulin * 10) / 10} ${t('ü', 'u')}`;

    const mealsEl = document.getElementById('todayMeals');
    if (mealsEl) mealsEl.textContent = todayMeals.length;
}

/**
 * Render recent activity
 */
function renderRecentActivity() {
    const container = document.getElementById('recentActivity');
    if (!container) return;

    const since = Date.now() - 24 * HOUR;
    const allEntries = [
        ...listEntries('glucose', { fromTs: since }).map(e => ({ ...e, type: 'glucose' })),
        ...listEntries('meals', { fromTs: since }).map(e => ({ ...e, type: 'meal' })),
        ...listEntries('insulin', { fromTs: since }).map(e => ({ ...e, type: 'insulin' }))
    ].sort((a, b) => b.ts - a.ts).slice(0, 5);

    if (allEntries.length === 0) {
        container.innerHTML = `
            <div style="display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 24px 0 28px; text-align: center;">
                ${iconBadge('plus', { size: 44, iconSize: 22 })}
                <div style="font-weight: 600;">${t('Henüz kayıt yok', 'No entries yet')}</div>
                <div class="muted" style="font-size: 13px;">${t('Glukoz, öğün veya insülin ekleyerek başla', 'Start by adding glucose, a meal or insulin')}</div>
            </div>
        `;
        return;
    }

    container.innerHTML = allEntries.map(entry => {
        if (entry.type === 'glucose') {
            const status = getGlucoseStatus(entry.value);
            const color = STATUS_VAR[status] || getStatusColor(status);
            const tone = status === 'low' ? 'error' : status === 'high' ? 'warning' : 'accent';
            const statusText = status === 'low' ? t('Düşük', 'Low') : status === 'high' ? t('Yüksek', 'High') : t('Aralıkta', 'In range');
            return `
                <div class="list-row">
                    ${iconBadge('drop', { tone })}
                    <div>
                        <div class="primary">${escapeHtml(entry.value)} mg/dL</div>
                        <div class="secondary">${t('Glukoz', 'Glucose')} · ${formatRelativeTime(entry.ts)}</div>
                    </div>
                    <span class="trailing" style="color: ${color};">${statusText}</span>
                </div>`;
        }
        if (entry.type === 'meal') {
            return `
                <div class="list-row">
                    ${iconBadge('meal', { tone: 'warning' })}
                    <div>
                        <div class="primary">${escapeHtml(entry.items?.[0]?.name || t('Öğün', 'Meal'))}</div>
                        <div class="secondary">${escapeHtml(entry.estimatedCarbs)} g ${t('karb.', 'carbs')} · ${formatRelativeTime(entry.ts)}</div>
                    </div>
                    <span class="trailing muted">${escapeHtml(entry.estimatedCarbs)} g</span>
                </div>`;
        }
        return `
            <div class="list-row">
                ${iconBadge('syringe', { tone: 'info' })}
                <div>
                    <div class="primary">${entry.insulinType === 'rapid' ? t('Hızlı insülin', 'Rapid insulin') : t('Bazal insülin', 'Basal insulin')}</div>
                    <div class="secondary">${escapeHtml(entry.units)} ${t('ünite', 'units')} · ${formatRelativeTime(entry.ts)}</div>
                </div>
                <span class="trailing" style="color: var(--info);">${escapeHtml(entry.units)} ${t('ü', 'u')}</span>
            </div>`;
    }).join('');
}

/**
 * Render nudge chips
 */
function renderNudges() {
    const nudgeContainer = document.getElementById('nudgeContainer');
    if (!nudgeContainer) return;

    const nudges = [];
    const todayGlucose = getTodayEntries('glucose');

    if (todayGlucose.length === 0) {
        nudges.push({
            icon: 'drop',
            text: t('Bugün glukoz ölçümü yok', 'No glucose reading today'),
            action: () => navigateTo('log', 'add-glucose'),
            color: 'var(--primary)'
        });
    }

    const highReadings = todayGlucose.filter(g => g.value > SafetyPolicy.hyperThreshold);
    if (highReadings.length >= 3) {
        nudges.push({
            icon: 'warning',
            text: t(`Bugün ${highReadings.length} yüksek ölçüm`, `${highReadings.length} high readings today`),
            action: () => navigateTo('reports'),
            color: 'var(--warning)'
        });
    }

    const lowReadings = todayGlucose.filter(g => g.value < SafetyPolicy.hypoThreshold);
    if (lowReadings.length > 0) {
        nudges.push({
            icon: 'warning',
            text: t(`Bugün ${lowReadings.length} düşük ölçüm`, `${lowReadings.length} low readings today`),
            action: () => navigateTo('reports'),
            color: 'var(--error)'
        });
    }

    if (nudges.length === 0) {
        nudgeContainer.style.display = 'none';
        nudgeContainer.innerHTML = '';
        return;
    }

    nudgeContainer.style.display = 'flex';
    nudgeContainer.innerHTML = nudges.map(n => `
        <button class="nudge" type="button">
            <span style="color: ${n.color}; display: flex;">${icon(n.icon, 18)}</span>
            <span>${n.text}</span>
        </button>
    `).join('');

    nudgeContainer.querySelectorAll('button').forEach((btn, i) => {
        btn.addEventListener('click', nudges[i].action);
    });
}

/**
 * Initialize dashboard
 */
export function initDashboard() {
    renderDashboard();
}

/**
 * Render AI Assistant Card
 */
function renderAICard() {
    const aiCard = document.getElementById('aiAssistantCard');
    if (!aiCard) return;

    const suggestions = getSmartSuggestions();
    const topSuggestion = suggestions[0];
    const text = topSuggestion
        ? topSuggestion.text.substring(0, 80) + (topSuggestion.text.length > 80 ? '…' : '')
        : t('Beslenme ve glukoz paternlerin hakkında soru sor', 'Ask about your food and glucose patterns');

    aiCard.innerHTML = `
        <button type="button" class="ai-card" id="aiCardButton">
            ${iconBadge('sparkle', { size: 44, iconSize: 22, tone: 'solid' })}
            <span style="flex: 1; min-width: 0;">
                <span class="title" style="display: block;">${t('DiaMate Asistan', 'DiaMate Assistant')}</span>
                <span class="text" style="display: block;">${escapeHtml(text)}</span>
            </span>
            <span class="muted" style="display: flex;">${icon('chevronRight', 20)}</span>
        </button>
    `;
    aiCard.querySelector('#aiCardButton').addEventListener('click', () => navigateTo('chat'));
}
