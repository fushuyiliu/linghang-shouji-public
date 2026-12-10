import {DesktopBannerArtwork} from './star-rail-banner-art.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export const starPath = 'M8 0 10 6 16 8 10 10 8 16 6 10 0 8 6 6Z';

function star(className = '') {
    return `<svg class="${className}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d="${starPath}" fill="currentColor"/></svg>`;
}

export function StarRailBadge(label, variant = 'secondary') {
    return `<span class="sr-badge sr-badge--${variant}" title="${esc(label)}">${variant === 'primary' ? star() : ''}<span class="sr-badge-label">${esc(label)}</span></span>`;
}

export function StarRailButton(label, {
    variant = 'secondary', data = {}, content, ariaLabel, pressed, disabled = false, danger = false, arrow = false,
} = {}) {
    const attributes = Object.entries(data).map(([key, value]) => `data-${key}="${esc(value)}"`).join(' ');
    return `<button type="button" class="sr-button sr-button--${variant}${danger ? ' sr-button--danger' : ''}"
        ${attributes} ${disabled ? 'disabled' : ''} ${ariaLabel ? `aria-label="${esc(ariaLabel)}"` : ''}
        ${pressed === undefined ? '' : `aria-pressed="${Boolean(pressed)}"`}>
        ${content ?? esc(label)}${arrow ? ' <span aria-hidden="true">›</span>' : ''}</button>`;
}

let nextCard = 0;
export function citySilhouette(prefix = 'sr') {
    const index = ++nextCard;
    const city = prefix + '-city-' + index;
    const beam = prefix + '-beam-' + index;
    return `<svg class="wb-card-atmosphere" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
            <linearGradient id="${city}" gradientUnits="userSpaceOnUse" x1="0" y1="90" x2="0" y2="0">
                <stop offset="0%" stop-color="var(--wb-city-shadow)" stop-opacity=".34"/>
                <stop offset="48%" stop-color="var(--wb-city-shadow)" stop-opacity=".25"/>
                <stop offset="76%" stop-color="var(--wb-city-glow)" stop-opacity=".14"/>
                <stop offset="100%" stop-color="var(--wb-city-glow)" stop-opacity="0"/>
            </linearGradient>
            <linearGradient id="${beam}" gradientUnits="userSpaceOnUse" x1="115" y1="90" x2="204" y2="0">
                <stop offset="0%" stop-color="var(--wb-city-glow)" stop-opacity=".22"/>
                <stop offset="100%" stop-color="var(--wb-city-glow)" stop-opacity="0"/>
            </linearGradient>
        </defs>
        <polygon points="74,90 146,0 220,0 148,90" fill="url(#${beam})"/>
        <polygon points="74,90 146,0 220,0 148,90" transform="translate(310 0)" fill="url(#${beam})"/>
        <path d="M0 90V49H36V30H68V55H110V22H152V60H220V38H265V65H350V26H395V52H440V18H485V46H540V34H600V90Z"
            fill="url(#${city})"/>
        <g fill="#fff">
            <rect x="122" y="36" width="6" height="6" opacity=".55"/>
            <rect x="134" y="36" width="6" height="6" opacity=".36"/>
            <rect x="452" y="31" width="7" height="7" opacity=".50"/>
            <rect x="465" y="31" width="7" height="7" opacity=".34"/>
        </g>
        </svg>`;
}

export function StarRailCard({
    title, children, action = '', titleAction = '', intro = '', silhouetteVariant = 'left',
    showOrnaments = true, dense = false, compact = false,
}) {
    const ornaments = showOrnaments ? `${star('wb-corner-star')}
        <svg class="wb-corner-cross" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
            <path d="M5 1v8M1 5h8" fill="none" stroke="currentColor" stroke-width="1.2"/>
        </svg>` : '';
    return `<section class="wb-panel sr-card sr-card--${silhouetteVariant}${dense ? ' sr-card--dense' : ''}${compact ? ' sr-card--compact' : ''}">
        ${silhouetteVariant === 'none' ? '' : citySilhouette()}${ornaments}
        <h2 class="wb-card-title">${StarRailBadge(title, 'primary')}</h2>
        ${titleAction ? `<div class="wb-card-title-action">${titleAction}</div>` : ''}
        <div class="wb-card-content">
          ${intro || action ? `<div class="sr-card-head"><div class="sr-card-intro">${intro}</div>${action}</div>` : ''}
          ${children}
        </div>
        </section>`;
}

export function StarRailBanner({title, kicker = '', description = '', aside = '', action = '', titleAction = '', subheading = false}) {
    const {prism, comet} = DesktopBannerArtwork();
    const heading = subheading ? 'h2' : 'h1';
    const headingMarkup = `<${heading}${subheading ? '' : ` title="${esc(title)}"`}>${esc(title)}</${heading}>`;
    return `<header class="wb-hero sr-banner${action && !aside ? ' sr-banner--side-actions' : ''}">
        <div class="sr-banner-copy">
          <div class="sr-banner-text">
          ${kicker ? `<small class="wb-hero-kicker">${star()}${esc(kicker)}</small>` : ''}
          ${titleAction ? `<div class="sr-banner-title-row">${headingMarkup}${titleAction}</div>` : headingMarkup}
          ${description ? `<p>${esc(description)}</p>` : ''}
          </div>
          ${action ? `<div class="wb-actions sr-banner-actions">${action}</div>` : ''}
        </div>
        ${aside}
        ${prism}
        <svg class="wb-hero-orbits" viewBox="0 0 680 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
            <path d="M-110 161C101 186 282-65 527 22c92 33 162 116 255 134M-110 173C101 198 282-53 527 34c92 33 162 116 255 134M381 179C488 102 620 81 756 94"
                fill="none" stroke="white" stroke-opacity=".18" stroke-width=".8" vector-effect="non-scaling-stroke"/>
        </svg>
        <span class="wb-hero-comet" aria-hidden="true">${comet}</span>
        <span class="wb-hero-pixels" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
        <svg class="wb-watermark" viewBox="0 0 520 96" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
            <path d="M0 78H520 M16 76h83l42-25h86l35 25h104l49-30h94 M0 90H520 M22 65h67l45-28h99l38 26h85l52-32h111"
                fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/>
        </svg></header>`;
}
