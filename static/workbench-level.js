const levelCost = 70;
const maxLevel = 999;
export const chargeStages = [0, 10, 20, 30, 40, 50, 60, 70];

export function experienceFor(completedDays, completedToday) {
    const total = completedDays * 10;
    const level = Math.min(maxLevel, 1 + Math.floor(total / levelCost));
    const max = level === maxLevel;
    const exp = max ? levelCost : total % levelCost;
    return {level, max, exp, total, holographic: max || (level > 1 && exp === 0 && completedToday)};
}

export function nextLevelText({level, max, exp}) {
    return max ? '已达最高等级 MAX' : `距离 LV.${level + 1} 还差 ${levelCost - exp} EXP`;
}

let svgSequence = 0;
const svgId = () => `wb-level-${++svgSequence}`;

export function MiniLevelBadge(state) {
    const id = svgId();
    const arrow = 'M1 14h2v-2h2v-2h2V8h2V6h2V4h2v2h2v2h2v2h2v2h2v2h2v7h-3v-2h-2v-2h-2v-2h-2v-2h-4v2H8v2H6v2H4v2H1Z';
    return `<div class="wb-mini-level" data-holographic="${state.holographic}">
        <svg class="wb-level-arrow" viewBox="0 0 24 34" shape-rendering="crispEdges" aria-hidden="true">
          <defs>
            <linearGradient id="${id}-gold" x2="0%" y2="100%"><stop stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-05))"/><stop offset="1" stop-color="var(--wb-cartridge-accent, var(--star-cartridge-accent-02))"/></linearGradient>
            <linearGradient id="${id}-violet" x2="0%" y2="100%"><stop stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-06))"/><stop offset="1" stop-color="var(--wb-cartridge-accent, var(--star-cartridge-accent-03))"/></linearGradient>
          </defs>
          <path d="${arrow}" transform="translate(0 11)" fill="url(#${id}-violet)" stroke="var(--wb-cartridge-accent, var(--star-cartridge-accent-04))"/>
          <path d="${arrow}" fill="url(#${id}-gold)" stroke="var(--wb-cartridge-accent, var(--star-cartridge-accent-05))"/>
        </svg>
        <div class="wb-mini-level-copy">
          <div><strong>LV.${state.level}</strong><span class="wb-mini-exp">${state.exp}/70 EXP</span></div>
          <progress max="70" value="${state.exp}" aria-label="当前等级经验值"></progress>
        </div>
    </div>`;
}

export function updateMiniLevelBadge(badge, state) {
    badge.dataset.holographic = state.holographic;
    badge.querySelector('strong').textContent = `LV.${state.level}`;
    badge.querySelector('.wb-mini-exp').textContent = `${state.exp}/70 EXP`;
    badge.querySelector('progress').value = state.exp;
}

const digitRows = [
    ['01110','10001','10001','10001','10001','10001','01110'],
    ['00100','01100','00100','00100','00100','00100','01110'],
    ['01110','10001','00001','00110','01000','10000','11111'],
    ['11110','00001','00001','01110','00001','00001','11110'],
    ['00010','00110','01010','10010','11111','00010','00010'],
    ['11111','10000','10000','11110','00001','10001','01110'],
    ['01110','10000','10000','11110','10001','10001','01110'],
    ['11111','00001','00010','00100','01000','01000','01000'],
    ['01110','10001','10001','01110','10001','10001','01110'],
    ['01110','10001','10001','01111','00001','00001','01110'],
];
const pixelSize = 4;
const digitWidth = 5 * pixelSize;
const digitHeight = 7 * pixelSize;
const digitGap = 7;
const stickerStroke = 5;
const digitBounds = digitRows.map(rows => [
    Math.min(...rows.map(row => row.indexOf('1'))) * pixelSize,
    (Math.max(...rows.map(row => row.lastIndexOf('1'))) + 1) * pixelSize,
]);
const digitPaths = digitRows.map(rows => rows.map((row, y) =>
    Array.from(row.matchAll(/1+/g), run =>
        `M${run.index * pixelSize} ${y * pixelSize}h${run[0].length * pixelSize}v${pixelSize}H${run.index * pixelSize}Z`).join('')
).join(''));
const starCores = {0: 14, 6: 20, 8: 8, 9: 8};
const sparkPath = 'M-1-3h2v2h2v2H1v2h-2V1h-2v-2h2Z';

function renderDigits(id, level) {
    const digits = Array.from(String(level), Number);
    const offsets = [[0], [1, -1], [1, 0, -1]][digits.length - 1];
    const width = digits.length * digitWidth + (digits.length - 1) * digitGap;
    const height = digitHeight + (Math.max(...offsets) - Math.min(...offsets)) * pixelSize;
    const inkLeft = digitBounds[digits[0]][0];
    const inkRight = width - digitWidth + digitBounds[digits.at(-1)][1];
    const center = (inkLeft + inkRight) / 2;
    // Reserve the full sticker outline inside the viewport, including the stepped baseline.
    const scale = Math.min(71 / (width + stickerStroke), (digits.length === 1 ? 38 : 45) / (height + stickerStroke));
    return `<g class="wb-level-digits" shape-rendering="crispEdges" transform="translate(50 47) scale(${scale})">
      ${digits.map((digit, index) => {
          const path = `${id}-digit-${index}`;
          return `<g class="wb-level-digit" transform="translate(${index * (digitWidth + digitGap) - center} ${offsets[index] * pixelSize - digitHeight / 2})">
            <defs><path id="${path}" d="${digitPaths[digit]}"/><clipPath id="${path}-clip"><use href="#${path}"/></clipPath></defs>
            <use href="#${path}" fill="var(--star-art-01)" stroke="var(--star-art-01)" stroke-width="${stickerStroke}"/>
            <use class="wb-level-digit-outline" href="#${path}" stroke-width="2.6"/>
            <use href="#${path}" fill="var(--wb-cartridge-outline, var(--star-cartridge-outline-04))"/>
            <g clip-path="url(#${path}-clip)">
              <path class="wb-level-liquid" d="M0 29h4v-1h4v-1h4v1h4v-1h4v37H0Z" fill="url(#${id}-liquid)"/>
              <rect class="wb-level-foil" x="-8" y="-5" width="36" height="38" fill="url(#${id}-foil)"/>
            </g>
            ${digit in starCores ? `<path class="wb-level-core" d="${sparkPath}" transform="translate(10 ${starCores[digit]})"/>` : ''}
          </g>`;
      }).join('')}
    </g>`;
}

function cartridgeArt(level) {
    const id = svgId();
    const shell = 'M10 16h8V6h64v10h8l5 6v43l-6 5v6H11v-6l-6-5V22Z';
    return `<svg class="wb-cartridge-art" viewBox="0 0 100 82" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="${id}-shell" x2="0%" y2="100%">
          <stop class="wb-shell-top" stop-color="var(--wb-cartridge-accent, var(--star-cartridge-accent-06))"/><stop offset=".52" stop-color="var(--wb-cartridge-outline, var(--star-cartridge-outline-05))"/>
          <stop class="wb-shell-bottom" offset="1" stop-color="var(--wb-cartridge-accent, var(--star-cartridge-accent-07))"/>
        </linearGradient>
        <linearGradient id="${id}-pins" x2="0%" y2="100%"><stop stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-07))"/><stop offset="1" stop-color="var(--wb-cartridge-accent, var(--star-cartridge-accent-08))"/></linearGradient>
        <linearGradient id="${id}-liquid" gradientUnits="userSpaceOnUse" x1="0" y1="27" x2="0" y2="57">
          <stop class="wb-liquid-top" stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-08))"/><stop class="wb-liquid-middle" offset=".46" stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-09))"/><stop offset="1" stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-10))"/>
        </linearGradient>
        <linearGradient id="${id}-foil" x2="30%" y2="100%">
          <stop stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-11))"/><stop offset=".26" stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-12))"/><stop offset=".50" stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-13))"/>
          <stop offset=".73" stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-14))"/><stop offset="1" stop-color="var(--wb-cartridge-light, var(--star-cartridge-light-15))"/>
        </linearGradient>
      </defs>
      <path class="wb-cartridge-body" d="${shell}" fill="url(#${id}-shell)" stroke="var(--wb-cartridge-outline, var(--star-cartridge-outline-06))" stroke-width="2"/>
      <path d="M20 8h60v13H20Z" fill="var(--wb-cartridge-outline, var(--star-cartridge-outline-07))" stroke="var(--wb-cartridge-outline, var(--star-cartridge-outline-08))"/>
      <g fill="url(#${id}-pins)" shape-rendering="crispEdges">
        ${Array.from({length: 10}, (_, i) => `<path d="M${22 + i * 6} 12l1-2h2l1 2v8h-4Z"/>`).join('')}
      </g>
      <path d="M9 19l11 8h60l11-8M10 64l10 7h60l10-7M17 76v-3h11v3m44 0v-3h11v3" fill="none" stroke="var(--wb-cartridge-accent, var(--star-cartridge-accent-09))" stroke-opacity=".65"/>
      <path d="M21 28h58l6 6v28l-5 5H20l-5-5V34Z" fill="var(--wb-cartridge-outline, var(--star-cartridge-outline-09))" stroke="var(--wb-cartridge-outline, var(--star-cartridge-outline-10))" stroke-width="2"/>
      <path d="M21 32h58l4 4v24l-4 4H21l-4-4V36Z" fill="var(--wb-cartridge-outline, var(--star-cartridge-outline-11))" stroke="var(--wb-cartridge-accent, var(--star-cartridge-accent-10))"/>
      <path class="wb-cartridge-lamp wb-cartridge-lamp--cyan" d="M9 23v10l4 4v18M91 61l-4 5-5 2"/>
      <path class="wb-cartridge-lamp wb-cartridge-lamp--rose" d="M91 23v10l-4 4v18M9 61l4 5 5 2"/>
      <path d="M44 72v-4h2v3h2m3-3 1 4h2l1-4" fill="none" stroke="var(--wb-cartridge-light, var(--star-cartridge-light-16))" stroke-width="1" shape-rendering="crispEdges"/>
      ${renderDigits(id, level)}
      <g class="wb-cartridge-sparks" fill="var(--wb-cartridge-light, var(--star-cartridge-light-17))" shape-rendering="crispEdges">
        <path d="${sparkPath}" transform="translate(6 12)"/><path d="${sparkPath}" transform="translate(94 49)"/>
        <path d="${sparkPath}" transform="translate(76 79) scale(.75)"/>
      </g>
    </svg>`;
}

const cartridgeLabel = state => `LV.${state.level} · ${state.max ? 'MAX' : state.exp + '/70 EXP'}`;
const cartridgeAttributes = state => `data-level="${state.level}" data-charge="${state.exp}" data-holographic="${state.holographic}"`;
const maxTag = state => `<span class="wb-cartridge-max" ${state.max ? '' : 'hidden'}>MAX</span>`;

export function PixelLevelCartridge(state, interactive = false) {
    const content = cartridgeArt(state.level) + maxTag(state);
    const attributes = cartridgeAttributes(state);
    return interactive
        ? `<button type="button" class="wb-cartridge wb-cartridge-button" data-action="level-details"
            aria-haspopup="dialog" aria-label="${cartridgeLabel(state)} · 查看经验与预览" ${attributes}>${content}</button>`
        : `<div class="wb-cartridge" role="img" aria-label="${cartridgeLabel(state)}" ${attributes}>${content}</div>`;
}

export function updatePixelLevelCartridge(cartridge, state, levelUp) {
    if (Number(cartridge.dataset.level) !== state.level) {
        cartridge.querySelector('.wb-level-burst')?.remove();
        cartridge.querySelector('svg').outerHTML = cartridgeArt(state.level);
        cartridge.dataset.level = state.level;
    }
    cartridge.dataset.charge = state.exp;
    cartridge.dataset.holographic = state.holographic;
    cartridge.querySelector('.wb-cartridge-max').hidden = !state.max;
    cartridge.setAttribute('aria-label', `${cartridgeLabel(state)} · 查看经验与预览`);
    if (!levelUp) return;
    cartridge.querySelector('.wb-level-burst')?.remove();
    cartridge.insertAdjacentHTML('beforeend', `<span class="wb-level-burst" aria-hidden="true">
        <svg viewBox="0 0 100 82">
          <path class="wb-level-ring" d="M27 7h46l20 20v28L73 75H27L7 55V27Z"/>
          <g class="wb-level-burst-sparks" shape-rendering="crispEdges" fill="var(--wb-cartridge-light, var(--star-cartridge-light-18))">
            <path d="${sparkPath}" transform="translate(10 15)"/><path d="${sparkPath}" transform="translate(86 12)"/>
            <path d="${sparkPath}" transform="translate(95 61)"/><path d="${sparkPath}" transform="translate(15 69)"/>
          </g>
        </svg><span>LEVEL UP!</span></span>`);
    const burst = cartridge.lastElementChild;
    setTimeout(() => burst.remove(), 820);
}
