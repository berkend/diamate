/**
 * DiaMate Dose Calculator View
 */
import { getProfile, getLatestEntry, listEntries, addEntry } from '../store.js';
import { SafetyPolicy, isHypo } from '../safety.js';
import { roundToIncrement, createToast, showConfirm, validateNumeric, showInputError, clearAllInputErrors, t } from '../utils.js';
import { navigateTo } from '../router.js';
import { renderDashboard } from './dashboard.js';
import { icon, iconBadge } from '../icons.js';

let calculatedDose = null;
let acknowledgedMax = false;

/**
 * Initialize dose view
 */
export function initDose() {
    renderDoseCalculator();
}

/**
 * Calculate IOB (Insulin on Board)
 */
function calculateIOB(profile) {
    const activeHours = profile.activeInsulinHours || SafetyPolicy.defaultActiveInsulinHours;
    const cutoffTime = Date.now() - (activeHours * 60 * 60 * 1000);
    
    const recentInsulin = listEntries('insulin', { fromTs: cutoffTime })
        .filter(i => i.insulinType === 'rapid');
    
    let iob = 0;
    recentInsulin.forEach(entry => {
        const elapsedHours = (Date.now() - entry.ts) / (60 * 60 * 1000);
        const remaining = entry.units * Math.max(0, 1 - (elapsedHours / activeHours));
        iob += remaining;
    });
    
    return roundToIncrement(iob, 0.1);
}

/**
 * Render dose calculator
 */
export function renderDoseCalculator() {
    const container = document.getElementById('doseScreen');
    if (!container) return;
    
    const profile = getProfile();
    const latestGlucose = getLatestEntry('glucose');
    const latestMeal = getLatestEntry('meals');
    
    const defaultGlucose = latestGlucose?.value || '';
    const defaultCarbs = latestMeal && (Date.now() - latestMeal.ts < 30 * 60 * 1000) ? latestMeal.estimatedCarbs : '';
    
    container.innerHTML = `
        <div class="stack">
            <div style="display: flex; align-items: center; gap: 12px;">
                ${iconBadge('calculator', { size: 44, iconSize: 22, tone: 'solid' })}
                <h1 style="font-size: 22px; font-weight: 800;">${t('Doz Hesaplayıcı', 'Dose Calculator')}</h1>
            </div>

            <div class="notice">
                ${icon('info', 20, 2.2)}
                <span>${t('Bu bir hesaplama aracıdır ve sağlık ekibinin belirlediği oranlarına göre çalışır. Doz kararını kendi ayarlarına göre değerlendir; emin değilsen doktoruna danış.', 'This is a calculation tool based on the ratios set with your care team. Review the result against your own settings and ask your doctor if unsure.')}</span>
            </div>

            <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px;">
                <div class="stat" style="gap: 6px;">
                    <label class="stat-label" for="doseGlucose">${t('Mevcut glukoz', 'Current glucose')}</label>
                    <div style="display: flex; align-items: baseline; gap: 6px;">
                        <input type="number" id="doseGlucose" inputmode="numeric" value="${defaultGlucose}" placeholder="180" class="dose-input">
                        <span class="stat-label" style="font-weight: 600;">mg/dL</span>
                    </div>
                </div>
                <div class="stat" style="gap: 6px;">
                    <label class="stat-label" for="doseCarbs">${t('Karbonhidrat', 'Carbs')}</label>
                    <div style="display: flex; align-items: baseline; gap: 6px;">
                        <input type="number" id="doseCarbs" inputmode="numeric" value="${defaultCarbs}" placeholder="60" class="dose-input">
                        <span class="stat-label" style="font-weight: 600;">g</span>
                    </div>
                </div>
            </div>

            <div class="card" style="padding: 14px 16px;">
                <label class="input-label" for="glucoseTrend">${t('Glukoz trendi', 'Glucose trend')}</label>
                <select id="glucoseTrend" class="input">
                    <option value="stable">${t('Sabit', 'Steady')}</option>
                    <option value="rising">${t('Yükseliyor', 'Rising')}</option>
                    <option value="falling">${t('Düşüyor', 'Falling')}</option>
                </select>
                <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px;">
                    <span class="pill" style="background: var(--muted-bg); color: var(--text-primary);">ICR 1:${profile.icr || 10}</span>
                    <span class="pill" style="background: var(--muted-bg); color: var(--text-primary);">ISF 1:${profile.isf || 30}</span>
                    <span class="pill" style="background: var(--muted-bg); color: var(--text-primary);">${t('Hedef', 'Target')} ${profile.targetLow || 70}–${profile.targetHigh || 140}</span>
                </div>
            </div>

            <button id="btnCalculate" class="btn btn-primary" style="margin-top: 0;">${t('Dozu hesapla', 'Calculate dose')}</button>

            <div id="doseResult"></div>
        </div>

        <style>
            .dose-input { width: 4.2ch; min-width: 0; flex: 0 1 auto; border: none; background: transparent; padding: 0; font-family: var(--font-display); font-size: 32px; font-weight: 800; color: var(--text-primary); outline: none; }
            .dose-input::placeholder { color: var(--border-strong); }
            .dose-row { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; padding: 4px 0; }
        </style>
    `;
    
    wireDoseEvents();
}

function wireDoseEvents() {
    document.getElementById('btnCalculate')?.addEventListener('click', calculateDose);
}

function calculateDose() {
    clearAllInputErrors();
    acknowledgedMax = false;
    
    const glucoseInput = document.getElementById('doseGlucose');
    const carbsInput = document.getElementById('doseCarbs');
    const trendSelect = document.getElementById('glucoseTrend');
    
    const glucoseValidation = validateNumeric(glucoseInput.value, 20, 600);
    if (!glucoseValidation.valid) {
        showInputError('doseGlucose', glucoseValidation.error);
        return;
    }
    
    const carbsValidation = validateNumeric(carbsInput.value, 0, 500);
    if (!carbsValidation.valid) {
        showInputError('doseCarbs', carbsValidation.error);
        return;
    }
    
    const glucose = glucoseValidation.value;
    const carbs = carbsValidation.value;
    const trend = trendSelect.value;
    
    const profile = getProfile();
    const resultContainer = document.getElementById('doseResult');
    
    // Check for hypoglycemia
    if (isHypo(glucose) && SafetyPolicy.blockWhenBelowHypo) {
        resultContainer.innerHTML = `
            <div role="alert" style="background: var(--error-soft); border: 1px solid var(--error); border-radius: var(--radius-lg); padding: 20px; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 10px; color: var(--error);">
                    ${icon('warning', 24, 2.2)}
                    <span style="font-family: var(--font-display); font-size: 18px; font-weight: 800;">${t('Düşük kan şekeri', 'Low blood sugar')}</span>
                </div>
                <div style="font-size: 15px; line-height: 1.5; color: var(--text-primary);">
                    ${t(`Kan şekerin ${glucose} mg/dL. Bu değerde hesaplama yapılmaz.`, `Your blood sugar is ${glucose} mg/dL. No dose is calculated at this level.`)}
                    <strong>${t('İnsülin uygulama.', 'Do not take insulin.')}</strong>
                </div>
                <div style="background: var(--surface); border-radius: 14px; padding: 14px 16px;">
                    <div style="font-weight: 700; margin-bottom: 8px;">${t('Hemen yap:', 'Do this now:')}</div>
                    <ol style="padding-left: 18px; font-size: 14px; line-height: 1.7; color: var(--text-primary);">
                        <li>${t('15–20 g hızlı karbonhidrat al (meyve suyu, şeker)', 'Take 15–20 g fast carbs (juice, sugar)')}</li>
                        <li>${t('15 dakika bekle', 'Wait 15 minutes')}</li>
                        <li>${t('Kan şekerini tekrar ölç', 'Check your blood sugar again')}</li>
                        <li>${t('Gerekirse tekrarla; bilinç bulanıklığında 112\'yi ara', 'Repeat if needed; call emergency services if confused')}</li>
                    </ol>
                </div>
            </div>
        `;
        return;
    }
    
    // Calculate dose
    const icr = profile.icr || 10;
    const isf = profile.isf || 30;
    const targetMid = ((profile.targetLow || 70) + (profile.targetHigh || 140)) / 2;
    const maxBolus = profile.maxBolus || SafetyPolicy.maxBolusDefault;
    
    const mealBolus = carbs / icr;
    let correctionBolus = Math.max(0, (glucose - targetMid) / isf);
    
    // Apply trend adjustment
    if (trend === 'falling') {
        correctionBolus *= SafetyPolicy.trendDownCorrectionMultiplier;
    }
    
    const iob = calculateIOB(profile);
    let suggested = mealBolus + correctionBolus - iob;
    suggested = Math.max(SafetyPolicy.minBolus, suggested);
    suggested = roundToIncrement(suggested, SafetyPolicy.roundingIncrement);
    
    calculatedDose = suggested;
    
    // Check if above max
    const isAboveMax = suggested > maxBolus;
    const finalDose = isAboveMax ? maxBolus : suggested;
    
    renderDoseResult(glucose, carbs, mealBolus, correctionBolus, iob, finalDose, isAboveMax, maxBolus);
}

function renderDoseResult(glucose, carbs, mealBolus, correctionBolus, iob, finalDose, isAboveMax, maxBolus) {
    const resultContainer = document.getElementById('doseResult');
    
    let html = `
        <div class="stack">
            <div style="background: #0B1B2B; color: #FFFFFF; border-radius: var(--radius-lg); padding: 20px; display: flex; flex-direction: column; gap: 14px;">
                <span style="font-size: 13px; color: #A9B8C6; font-weight: 600;">${t('Hesaplanan bolus', 'Calculated bolus')}</span>
                <div style="display: flex; align-items: baseline; gap: 8px;">
                    <span style="font-family: var(--font-display); font-size: 56px; font-weight: 800; letter-spacing: -2px; line-height: 1;">${finalDose.toFixed(1)}</span>
                    <span style="font-size: 17px; color: #A9B8C6; font-weight: 600;">${t('ünite', 'units')}</span>
                </div>
                <div style="border-top: 1px solid #24384B; padding-top: 12px; display: flex; flex-direction: column; gap: 4px; color: #C6D2DC;">
                    <div class="dose-row"><span>${t('Öğün', 'Meal')} (${carbs} g ÷ ICR)</span><span style="font-weight: 700; color: #FFFFFF;">+${mealBolus.toFixed(1)}</span></div>
                    <div class="dose-row"><span>${t('Düzeltme', 'Correction')}</span><span style="font-weight: 700; color: #FFFFFF;">+${correctionBolus.toFixed(1)}</span></div>
                    <div class="dose-row"><span>${t('Aktif insülin (IOB)', 'Insulin on board (IOB)')}</span><span style="font-weight: 700; color: #FFFFFF;">−${iob.toFixed(1)}</span></div>
                </div>
            </div>
    `;
    
    if (isAboveMax) {
        html += `
            <div class="notice" style="flex-direction: column; gap: 10px;">
                <div style="display: flex; align-items: center; gap: 8px; font-weight: 700;">${icon('warning', 20, 2.2)}<span>${t('Maksimum doz sınırı', 'Maximum dose limit')}</span></div>
                <div>
                    ${t(
                        `Hesaplanan doz (${calculatedDose.toFixed(1)} ü) maksimum limitini (${maxBolus} ü) aşıyor. Güvenlik için ${maxBolus} ü ile sınırlandırıldı.`,
                        `Calculated dose (${calculatedDose.toFixed(1)} u) exceeds your max limit (${maxBolus} u). Limited to ${maxBolus} u for safety.`
                    )}
                </div>
                <label style="display: flex; align-items: center; gap: 10px; cursor: pointer; min-height: 44px;">
                    <input type="checkbox" id="ackMaxDose" style="width: 20px; height: 20px; accent-color: var(--primary);">
                    <span style="font-weight: 600;">${t('Bu dozu anladım ve onaylıyorum', 'I understand and confirm this dose')}</span>
                </label>
            </div>
        `;
    }
    
    html += `
            <button id="recordDoseBtn" class="btn btn-primary" style="margin-top: 0; display: flex; align-items: center; justify-content: center; gap: 10px;">
                ${icon('check', 20, 2.4)}
                <span>${t('Bu dozu kaydet', 'Record this dose')}</span>
            </button>
        </div>
    `;
    
    resultContainer.innerHTML = html;
    
    // Wire record button
    document.getElementById('recordDoseBtn')?.addEventListener('click', () => {
        if (isAboveMax && SafetyPolicy.requireAcknowledgementAboveMax) {
            const ackCheckbox = document.getElementById('ackMaxDose');
            if (!ackCheckbox?.checked) {
                createToast('warning', t('Lütfen maksimum doz uyarısını onaylayın', 'Please confirm the max dose warning'));
                return;
            }
        }
        
        if (SafetyPolicy.requireTwoStepConfirmForRecording) {
            showConfirm(
                t('Doz Kaydı', 'Dose Record'),
                t(`${finalDose.toFixed(1)} ünite hızlı insülin kaydedilecek. Onaylıyor musunuz?`, `${finalDose.toFixed(1)} units rapid insulin will be recorded. Confirm?`),
                () => recordDose(finalDose)
            );
        } else {
            recordDose(finalDose);
        }
    });
}

function recordDose(units) {
    addEntry('insulin', {
        insulinType: 'rapid',
        units: units,
        reason: 'both',
        note: t('Doz hesaplayıcıdan', 'From dose calculator')
    });
    
    createToast('success', t(`${units.toFixed(1)} ünite insülin kaydedildi`, `${units.toFixed(1)} units insulin recorded`));
    renderDashboard();
    
    // Clear result
    document.getElementById('doseResult').innerHTML = `
        <div class="card" style="display: flex; align-items: center; gap: 14px;">
            ${iconBadge('checkCircle', { size: 44, iconSize: 24 })}
            <div>
                <div style="font-family: var(--font-display); font-size: 17px; font-weight: 800;">${t('Doz kaydedildi', 'Dose recorded')}</div>
                <div class="muted" style="font-size: 14px; margin-top: 2px;">${units.toFixed(1)} ${t('ünite hızlı insülin', 'units rapid insulin')}</div>
            </div>
        </div>
    `;
}

/**
 * Prefill carbs from external source (e.g., photo analysis)
 */
export function prefillCarbs(carbs) {
    const carbsInput = document.getElementById('doseCarbs');
    if (carbsInput) {
        carbsInput.value = carbs;
    }
}
