import {mountPreset} from './preset-banner.js';
import {DesktopBannerArtwork, fitDesktopArt} from './star-rail-banner-art.js';

// Cache the soft brushes once. Only visible banners animate.
const brushes = new Map();
function paintStar(ctx, phase, wide = false, aspect = 1) {
    const pulse = (1 - Math.cos(2 * Math.PI * (phase - .09))) / 2;
    ctx.clearRect(0, 0, 220, 124);
    function glow(x, y, w, h, color, alpha) {
        if (!brushes.has(color)) {
            const tile = document.createElement('canvas');
            tile.width = tile.height = 96;
            const brush = tile.getContext('2d');
            const gradient = brush.createRadialGradient(48, 48, 0, 48, 48, 48);
            gradient.addColorStop(0, color);
            gradient.addColorStop(.35, color + '72');
            gradient.addColorStop(1, color + '00');
            brush.fillStyle = gradient;
            brush.fillRect(0, 0, 96, 96);
            brushes.set(color, tile);
        }
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.drawImage(brushes.get(color), x - w, y - h, w * 2, h * 2);
    }
    const point = (s, bend) => wide
        ? [8 + 168*s, 124 - 25*s - 51*s*s + bend*Math.sin(Math.PI*s)]
        : [36 + 140*s, 124 - 8*s - 68*s**3 + bend*Math.sin(Math.PI*s)];
    const layers = [[0,19,'#9962ff',.045], [-4,8,'#ff768c',.09], [4,7,'#4aafff',.13],
        [-1,4,'#ffdbaa',.13], [0,2.5,'#ffebd2',.11]];
    for (let j = 0; j < 48; j++) {
        const s = j / 48;
        const wave = wide
            ? .5 + .5 * Math.cos(2*Math.PI*(s*1.6 - phase*2))
            : Math.exp(-100 * (s - (phase * 1.8 - .16))**2);
        for (const [bend, size, color, strength] of layers) {
            glow(...point(s, bend), size, size, color, strength * s**1.8 * (1.45 + .79*pulse + 1.05*wave));
        }
    }
    for (let k = -4; k <= 4; k++) {
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
            const s = i / 80;
            const drift = wide ? 1.1*Math.sin(s*8 + k - phase*2*Math.PI) : 0;
            ctx.lineTo(...point(s, k*1.65 + .85*Math.sin(s*7+k) + drift));
        }
        const silk = ctx.createLinearGradient(45, 0, 176, 0);
        silk.addColorStop(0, '#be72ff00');
        silk.addColorStop(.52, k < 0 ? '#ff809965' : '#7aeaff50');
        silk.addColorStop(1, '#fff7cf');
        ctx.strokeStyle = silk;
        ctx.lineWidth = k === 0 ? 1.15 : .42;
        ctx.globalAlpha = (k === 0 ? .72 : .29) + .19*pulse;
        ctx.stroke();
    }
    for (let i = 0; i < 28; i++) {
        const s = (i*.618 + phase) % 1;
        glow(...point(s, Math.sin(i*24)*13), 1.4, 1.4, '#ffedcd',
            s * Math.sin(Math.PI*s)**2 * (.55 + .4*Math.sin(i*3 + phase*2*Math.PI)));
    }
    // Compensate for the desktop tail's wider drawing area around the star only.
    ctx.save();
    ctx.translate(176, 48);
    ctx.scale(aspect, 1);
    ctx.translate(-176, -48);
    glow(176, 48, 34+9*pulse, 34+9*pulse, '#ffa96a', .15+.22*pulse);
    glow(176, 48, 14+5*pulse, 14+5*pulse, '#ffe59c', .52+.4*pulse);
    glow(176, 48, 32, 1.2, '#fff6d7', .36+.45*pulse);
    glow(176, 48, 1, 31, '#fff6d7', .2+.45*pulse);
    ctx.save();
    ctx.translate(176, 48);
    ctx.rotate(.13);
    ctx.scale(.76+.27*pulse, .76+.27*pulse);
    ctx.fillStyle = '#fff6d8';
    ctx.globalAlpha = .95;
    ctx.fill(new Path2D('M0 -21 Q1 -1 16 0 Q1 1 0 21 Q-1 1 -16 0 Q-1 -1 0 -21'));
    ctx.restore();
    ctx.restore();
}

// Measure rendered copy, including custom block names, rather than guessing from character counts.
function fitMobileArt(light) {
    const banner = light.closest('.sr-banner');
    if (!banner || !light.offsetWidth) return;
    const text = banner.querySelector('.sr-banner-text');
    const box = banner.getBoundingClientRect();
    const buttons = [...banner.querySelectorAll('button, [role="button"], a[href], input, select')];
    const range = document.createRange();
    const words = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    let end = box.left;
    while (words.nextNode()) {
        if (!words.currentNode.textContent.trim()) continue;
        range.selectNodeContents(words.currentNode);
        end = Math.max(end, range.getBoundingClientRect().right);
    }
    const controls = buttons.map(b => b.getBoundingClientRect()).filter(r => r.width);
    const right = Math.min(box.right, ...controls.map(r => r.left));
    const gap = right - end;
    const details = banner.classList.contains('sr-banner-details') || banner.querySelector('.sr-banner-title-row');
    const busy = details || controls.length > 1 || text.children.length > 2 ||
        end - box.left > box.width * .46 || gap < 98;
    banner.toggleAttribute('data-quiet', !!busy);
    // A bright star needs room on both sides. Leave just the orbits when the gap closes.
    const crowded = !details && gap < 56;
    light.classList.toggle('sr-star-muted', crowded);
    if (busy && !details && !crowded) {
        light.style.left = (end + gap * .55 - box.left - banner.clientLeft) + 'px';
    } else {
        light.style.removeProperty('left');
    }
}

if (typeof customElements !== 'undefined' && !customElements.get('sr-starlight')) {
    customElements.define('sr-starlight', class extends HTMLElement {
        connectedCallback() {
            if (mountPreset(this)) return;
            const motion = matchMedia('(prefers-reduced-motion: reduce)');
            const desktop = matchMedia('(width >= 640px)');
            let frame, ctx, visible = true, last = -Infinity, aspect = 1;
            const draw = phase => paintStar(ctx, phase, desktop.matches, aspect);
            const tick = time => {
                if (time - last >= 39) {
                    draw((time % 6000) / 6000);
                    last = time;
                }
                frame = requestAnimationFrame(tick);
            };
            const update = () => {
                cancelAnimationFrame(frame);
                if (!visible || document.hidden || !this.isConnected || !this.offsetWidth) return;
                if (!ctx) {
                    const canvas = document.createElement('canvas');
                    const scale = Math.min(3, Math.max(2, Math.ceil(devicePixelRatio || 1)));
                    canvas.width = 220 * scale;
                    canvas.height = 124 * scale;
                    ctx = canvas.getContext('2d');
                    if (!ctx) return;
                    ctx.scale(scale, scale);
                    ctx.globalCompositeOperation = 'lighter';
                    this.replaceChildren(canvas);
                }
                // Render at the current phase before the first observer callback on every remount.
                if (motion.matches) draw(.4);
                else tick(performance.now());
            };
            const observer = new IntersectionObserver(([entry]) => {
                visible = entry.isIntersecting;
                update();
            });
            const banner = this.closest('.sr-banner');
            const fit = () => {
                if (!banner) return;
                if (desktop.matches) {
                    this.style.removeProperty('left');
                    fitDesktopArt(banner);
                } else fitMobileArt(this);
                aspect = desktop.matches && this.offsetWidth
                    ? (220 * this.offsetHeight) / (124 * this.offsetWidth) : 1;
                last = -Infinity;
                update();
            };
            const resize = new ResizeObserver(fit);
            const changes = new MutationObserver(fit);
            resize.observe(this);
            if (banner) resize.observe(banner);
            for (const node of banner?.querySelectorAll('.sr-banner-text,.sr-banner-actions,.wb-planning-banner-tools,.wb-counter,.tt-date') ?? []) {
                resize.observe(node);
                changes.observe(node, {childList: true, subtree: true, characterData: true});
            }
            window.addEventListener('resize', fit);
            document.fonts?.addEventListener('loadingdone', fit);
            fit();
            observer.observe(this);
            motion.addEventListener('change', update);
            document.addEventListener('visibilitychange', update);
            this.cleanup = () => {
                observer.disconnect();
                resize.disconnect();
                changes.disconnect();
                window.removeEventListener('resize', fit);
                document.fonts?.removeEventListener('loadingdone', fit);
                cancelAnimationFrame(frame);
                motion.removeEventListener('change', update);
                document.removeEventListener('visibilitychange', update);
            };
        }
        disconnectedCallback() { this.cleanup?.(); }
    });
}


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

export function StarRailBanner({title, kicker = '', description = '', aside = '', action = '', titleAction = '', subheading = false, asideIsAction = false}) {
    const heading = subheading ? 'h2' : 'h1';
    const headingMarkup = `<${heading}${subheading ? '' : ` title="${esc(title)}"`}>${esc(title)}</${heading}>`;
    return `<header class="wb-hero sr-banner${aside && !asideIsAction ? ' sr-banner-details' : ''}${action && !aside ? ' sr-banner--side-actions' : ''}">
        <div class="sr-banner-copy">
          <div class="sr-banner-text">
          ${kicker ? `<small class="wb-hero-kicker">${star()}${esc(kicker)}</small>` : ''}
          ${titleAction ? `<div class="sr-banner-title-row">${headingMarkup}${titleAction}</div>` : headingMarkup}
          ${description ? `<p>${esc(description)}</p>` : ''}
          </div>
          ${action ? `<div class="wb-actions sr-banner-actions">${action}</div>` : ''}
        </div>
        ${aside}
        <sr-starlight aria-hidden="true"></sr-starlight>
        <svg class="sr-facets" aria-hidden="true" focusable="false" viewBox="0 0 360 100" preserveAspectRatio="none">
          <g fill="none" stroke="#e4eaff" stroke-width=".65">
            <ellipse cx="203" cy="56" rx="156" ry="31" transform="rotate(-13 203 56)" opacity=".36"/>
            <path d="M5 112 Q158 -6 368 16 M89 110 Q224 100 337 -10" opacity=".3"/>
          </g>
          <g class="sr-crystal" stroke="#f8eeff" stroke-width=".65" stroke-linejoin="round">
            <path d="M113 80 159 8 215 63Z" fill="#c0dfff" fill-opacity=".13" stroke-opacity=".46"/>
            <path d="M159 8 170 68 113 80Z" fill="#99efff" fill-opacity=".12" stroke-opacity=".35"/>
            <path d="M159 8 191 40 170 68Z" fill="#ffdcef" fill-opacity=".18" stroke="none"/>
            <path d="M113 80 170 68 215 63 163 90Z" fill="#f6c4ff" fill-opacity=".1" stroke-opacity=".28"/>
          </g>
          <path fill="#ffebae" d="M122 26l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM285 76l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>
          <g fill="white" opacity=".7"><circle cx="91" cy="72" r="1"/><circle cx="239" cy="22" r="1.25"/><circle cx="255" cy="68" r=".8"/><circle cx="203" cy="14" r=".9"/></g>
        </svg>
        ${DesktopBannerArtwork()}
        <svg class="wb-hero-orbits" viewBox="0 0 680 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
            <path d="M-110 161C101 186 282-65 527 22c92 33 162 116 255 134M-110 173C101 198 282-53 527 34c92 33 162 116 255 134M381 179C488 102 620 81 756 94"
                fill="none" stroke="white" stroke-opacity=".18" stroke-width=".8" vector-effect="non-scaling-stroke"/>
        </svg>
        <span class="wb-hero-comet" aria-hidden="true"></span>
        <span class="wb-hero-pixels" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
        <svg class="wb-watermark" viewBox="0 0 520 96" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
            <path d="M0 78H520 M16 76h83l42-25h86l35 25h104l49-30h94 M0 90H520 M22 65h67l45-28h99l38 26h85l52-32h111"
                fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/>
        </svg></header>`;
}
