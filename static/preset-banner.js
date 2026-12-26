const range = (n, f) => Array.from({ length: n }, (_, j) => f(j)).join('');
const spark = (x, y, c) =>
    '<path transform="translate(' +
    x +
    ' ' +
    y +
    ')" fill="' +
    c +
    '" d="M0 -6Q1 -1 5 0Q1 1 0 6Q-1 1 -5 0Q-1 -1 0 -6"/>';
const branch = (x, y, r, s) =>
    `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" fill="none" stroke="#e2c790" stroke-width=".85"><path d="M0 0 Q-10 -47 2 -112"/>${range(9, (j) => `<g transform="translate(${-4 + Math.pow(j - 4, 2) * 0.23} ${-11 - j * 10}) scale(${j % 2 ? -1 : 1} 1) rotate(${-j * 3})"><path d="M0 0 Q6 -22 30 -22 Q20 -2 0 0Z" fill="${['#749881', '#446f59', '#a2ab78'][j % 3]}" /><path d="M0 0 Q10 -13 30 -22 M9 -10l3 -8 M15 -14l8 0" stroke-width=".6"/></g>`)}<path d="M2 -102Q-9 -126 10 -139Q16 -120 2 -102" fill="#9eae80"/></g>`;
const art = [
    () =>
        `<g fill="none" stroke="#e5c282" opacity=".6">${range(4, (j) => `<circle cx="273" cy="49" r="${38 + j * 6}" stroke-width=".55"/>`)}</g><circle cx="273" cy="49" r="31" fill="#f8d59e"/>${branch(189, 122, 37, 1.02)}${branch(307, 126, 18, 0.95)}${branch(251, 130, -23, 0.8)}${spark(174, 29, '#ffe2a2')}${spark(297, 17, '#fff8dc')}`,
    () =>
        `<defs><linearGradient id="iso" x2="1" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#7db4ff"/></linearGradient></defs><g stroke="#709bea" fill="none" opacity=".57"><path d="M0 85L185 85L320 16H470M28 22H161L266 76H465" stroke-dasharray="4 5"/><circle cx="161" cy="22" r="3"/><circle cx="320" cy="16" r="3"/></g>${range(3, (j) => `<g transform="translate(248 ${67 - j * 17})"><path d="M-53 0L0 -25L53 0V6L0 32L-53 6Z" fill="${['#1554db', '#4784f9', '#699ffa'][j]}"/><path d="M-53 0L0 -26L53 0L0 26Z" fill="${['#3978fe', '#83b3ff', 'url(#iso)'][j]}" stroke="white" stroke-width="1.4"/></g>`)}`,
    () =>
        `<g transform="translate(250 54) rotate(-11) scale(1.09)" stroke-linejoin="round"><rect x="-44" y="-28" width="92" height="58" rx="5" fill="#b86b76" opacity=".23" transform="translate(2 4)"/><rect x="-44" y="-28" width="92" height="58" rx="5" fill="#ffabbc" stroke="white" stroke-width="5"/><path d="M-43 -24L1 8L47 -24M-42 27L-11 0M46 27L15 0" fill="#ffe8e9" stroke="#ce758a" stroke-width="1.5"/><path d="M2 16C-28 -2 -4 -14 2 -3C10 -15 31 -1 2 16" fill="#e84c74" stroke="white" stroke-width="2"/></g><g transform="translate(199 19) rotate(-26)"><rect width="42" height="13" fill="#fbce74"/>${range(6, (j) => `<path stroke="#fff3cb" stroke-width="3" d="M${j * 7} 0l5 13"/>`)}</g>${spark(183, 63, '#e98c4d')}${spark(310, 17, '#c45074')}`,
    () =>
        `<defs><linearGradient id="gold"><stop stop-color="#cb8b38" stop-opacity="0"/><stop offset=".55" stop-color="#ffd273"/><stop offset="1" stop-color="#f69c21" stop-opacity="0"/></linearGradient></defs>${range(19, (j) => `<path d="M0 ${53 + j * 2} C135 ${110 - j * 5} 169 ${-18 + j * 7} 248 ${52 - j * 2.1} S350 ${108 - j * 2} 480 ${32 + j * 3}" fill="none" stroke="url(#gold)" stroke-width=".85" opacity="${0.34 + j * 0.03}"/>`)}`,
];
const pi = Math.PI,
    τ = pi * 2,
    { sin, cos } = Math,
    clamp = (x) => Math.max(0, Math.min(1, x)),
    ease = (x) => 0.5 - 0.5 * cos(pi * clamp(x)),
    seq = (n, f) => Array.from({ length: n }, (_, i) => f(i)),
    attr = (el, k, v) => el.setAttribute(k, v),
    tr = (el, v) => attr(el, 'transform', v),
    op = (el, v) => attr(el, 'opacity', v);
function add(e, html) {
    e.insertAdjacentHTML('beforeend', html);
    return e.lastElementChild;
}
function animate(a, i) {
    const c = [...a.children];
    if (i === 1) {
        const bits = seq(11, (j) => add(a, '<circle fill="#ffecad" r="' + (1 + (j % 3) * 0.6) + '"/>'));
        const base = c.slice(2, 5).map((e) => e.getAttribute('transform'));
        return (u) => {
            let z = u * τ;
            for (let j = 0; j < 3; j++)
                tr(c[2 + j], base[j] + ' rotate(' + (sin(z * 2 + j * 0.8) * 4 + sin(z * 4 + j) * 1.2) + ')');
            attr(c[1], 'r', 31 + 1.8 * sin(z * 2));
            op(c[1], 0.86 + 0.14 * sin(z * 2));
            op(c[0], 0.54 + 0.3 * sin(z * 2));
            op(c[5], 0.65 + 0.35 * sin(z * 5));
            op(c[6], 0.6 + 0.4 * cos(z * 4));
            bits.forEach((b, j) => {
                const p = (u * (1 + (j % 2)) + j * 0.381) % 1;
                attr(b, 'cx', 139 + j * 19 + sin(p * τ + j) * 13);
                attr(b, 'cy', 121 - p * 144);
                op(b, sin(pi * p) ** 2 * (0.62 + 0.36 * sin(z * 5 + j)));
            });
        };
    }
    if (i === 2) {
        // Separate the glass panes, then sweep a reflection across the top face.
        const panes = c.slice(2),
            routes = c[1].querySelectorAll('path');
        const sweep = add(
            c[0],
            '<linearGradient id="shine"><stop stop-color="white" stop-opacity="0"/><stop offset=".5" stop-color="white" stop-opacity=".94"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>',
        );
        const reflection = panes[2].lastElementChild.cloneNode();
        attr(reflection, 'fill', 'url(#shine)');
        attr(reflection, 'stroke', 'none');
        panes[2].append(reflection);
        return (u) => {
            const phase = (u * 3) % 1;
            const lift = ease(phase / 0.33) - ease((phase - 0.49) / 0.31);
            panes.forEach((pane, j) =>
                tr(
                    pane,
                    'translate(' +
                        (248 + (j - 1) * 17 * lift) +
                        ' ' +
                        (67 - j * 17 + (1 - j) * 6 * lift) +
                        ')',
                ),
            );
            const x = 1.05 - 1.6 * ease((phase - 0.23) / 0.52);
            attr(sweep, 'x1', x);
            attr(sweep, 'x2', x + 0.48);
            routes.forEach((e) => attr(e, 'stroke-dashoffset', -phase * 54));
        };
    }
    if (i === 3) {
        const petal = 'M0 0 C-6 -3 -11 -15 -4 -20 L0 -17 L4 -20 C11 -15 6 -3 0 0Z';
        function flower() {
            return add(
                a,
                '<g><g stroke="#fff" stroke-width="1.5" fill="#fc88ab">' +
                    seq(5, (j) => '<path d="' + petal + '" transform="rotate(' + j * 72 + ')"/>').join('') +
                    '</g>' +
                    seq(
                        9,
                        (j) =>
                            '<path d="M0 0V-7" stroke="#ffe9a6" stroke-width="1.3" transform="rotate(' +
                            j * 40 +
                            ')"/>',
                    ).join('') +
                    '<circle r="3.2" fill="#ffcb67"/></g>',
            );
        }
        const f = flower(),
            f2 = flower(),
            heart = c[0].lastElementChild;
        let petals = seq(18, (j) =>
            add(
                a,
                '<path fill="' +
                    ['#e86591', '#ffabc5', '#fff7fa'][j % 3] +
                    '" stroke="#f28da6" stroke-width=".8" d="' +
                    petal +
                    '"/>',
            ),
        );
        return (u) => {
            let z = τ * u,
                p = (u * 2) % 1,
                k = sin(p * pi) ** 4;
            tr(c[0], 'translate(250 ' + (54 - 3 * k) + ') rotate(' + (-11 + 4 * k) + ') scale(1.09)');
            tr(heart, 'scale(' + (1 + 0.13 * k) + ')');
            tr(f, 'translate(298 71) rotate(' + (15 + 9 * sin(2 * z)) + ') scale(' + (1 + 0.13 * k) + ')');
            tr(
                f2,
                'translate(316 52) rotate(' + (31 + 10 * cos(2 * z)) + ') scale(' + (0.54 + 0.1 * k) + ')',
            );
            petals.forEach((b, j) => {
                let v = (u * (2 + (j % 2)) + 0.618 * j) % 1,
                    x = 135 + ((j * 71) % 208) + 32 * v + 14 * sin(τ * v + j),
                    y = -30 + 205 * v + 5 * sin(τ * 2 * v + j);
                tr(
                    b,
                    'translate(' +
                        x +
                        ' ' +
                        y +
                        ') rotate(' +
                        (v * 275 + j * 109) +
                        ') scale(' +
                        0.64 * cos(τ * v + j) +
                        ' ' +
                        (0.48 + (j % 4) * 0.07) +
                        ')',
                );
                op(b, 0.9 * sin(pi * v) ** 0.5);
            });
        };
    }
    const paths = c.slice(1, 20);
    const dot = add(
        a,
        '<g><circle r="13" fill="#ffc65d" opacity=".16"/><circle r="5" fill="#fff1bc" stroke="#ffc256" stroke-width="2"/><circle fill="none" stroke="#ffce69"/></g>',
    );
    const wave = (x, z, j) =>
        52 +
        Math.exp(-(((x - 257) / 133) ** 2)) *
            (26 * sin(x * 0.024 - z * 2 + j * 0.125) + 12 * sin(x * 0.039 + z * 3 + j * 0.07) + j * 1.1);
    return (u) => {
        let z = τ * u;
        paths.forEach((e, j) => {
            let s = '';
            for (let x = 0; x <= 480; x += 5) s += (x ? 'L' : 'M') + x + ' ' + wave(x, z, j - 9).toFixed(1);
            attr(e, 'd', s);
        });
        let x = 245 + 63 * sin(2 * z),
            v = (u * 6) % 1;
        tr(dot, 'translate(' + x + ' ' + wave(x, z, 0) + ')');
        attr(dot.lastElementChild, 'r', 6 + 19 * v);
        op(dot.lastElementChild, 0.68 * (1 - v));
    };
}

const themes = ['cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard'];
export function mountPreset(host) {
    const index = themes.indexOf(document.documentElement.dataset.theme);
    const banner = host.closest('.sr-banner');
    if (index < 0 || !banner) return false;
    // Isolate the SVG paint servers when several goals appear together.
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    root.innerHTML =
        '<svg width="100%" height="100%" overflow="visible" viewBox="0 -45 480 194">' +
        art[index]() +
        '</svg>';
    const draw = animate(root.firstChild, index + 1);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let frame,
        last = -Infinity,
        visible = false;
    function tick(now) {
        if (now - last >= 39) {
            draw((now % 12000) / 12000);
            last = now;
        }
        frame = requestAnimationFrame(tick);
    }
    function update() {
        cancelAnimationFrame(frame);
        if (!visible || document.hidden || !host.isConnected || !host.offsetWidth) return;
        if (reduce.matches) draw(0.2);
        else tick(performance.now());
    }
    function fit() {
        if (!host.isConnected) return;
        const box = banner.getBoundingClientRect();
        if (!box.width) return;
        const mobile = box.height < 100;
        const text = banner.querySelector('.sr-banner-text');
        const bounds = text.getBoundingClientRect();
        const range = document.createRange();
        // Block boxes span the whole flex column. Only count painted text and controls.
        const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
        let end = bounds.left;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent.trim()) continue;
            range.selectNodeContents(node);
            end = Math.max(end, range.getBoundingClientRect().right);
        }
        for (const button of text.querySelectorAll('button')) {
            end = Math.max(end, button.getBoundingClientRect().right);
        }
        const left = Math.min(bounds.right, end) - box.left;
        const controls = banner.querySelectorAll(
            '.wb-counter,.tt-date,.wb-planning-banner-tools,.sr-banner-actions',
        );
        const right =
            Math.min(
                box.right,
                ...Array.from(controls, (n) => n.getBoundingClientRect())
                    .filter((r) => r.width && r.left >= bounds.right - 2)
                    .map((r) => r.left),
            ) - box.left;
        const gap = right - left;
        const normalWidth = mobile ? 300 : 438;
        const width = gap < 64 ? normalWidth : Math.min(normalWidth, gap * 2.25);
        const center = Math.max(
            left + Math.min(gap / 2, width * 0.23),
            Math.min(right - Math.min(gap / 2, width * 0.23), box.width * (mobile ? 0.52 : 0.6)),
        );
        host.style.width = width + 'px';
        host.style.left = (gap < 64 ? box.width * 0.54 : center) + 'px';
        host.style.opacity = gap < 64 ? '.14' : '1';
        update();
    }
    const resize = new ResizeObserver(fit);
    resize.observe(banner);
    for (const node of banner.querySelectorAll(
        '.sr-banner-text,.wb-counter,.tt-date,.wb-planning-banner-tools,.sr-banner-actions',
    ))
        resize.observe(node);
    const changes = new MutationObserver(fit);
    changes.observe(banner, { childList: true, characterData: true, subtree: true });
    const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        update();
    });
    observer.observe(banner);
    document.fonts?.addEventListener('loadingdone', fit);
    document.addEventListener('visibilitychange', update);
    reduce.addEventListener('change', update);
    fit();
    draw(0.2);
    host.cleanup = () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        resize.disconnect();
        changes.disconnect();
        document.fonts?.removeEventListener('loadingdone', fit);
        document.removeEventListener('visibilitychange', update);
        reduce.removeEventListener('change', update);
    };
    return true;
}
