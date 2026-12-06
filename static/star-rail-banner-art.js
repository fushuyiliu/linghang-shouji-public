const meteorGradients = [
    ['halo', -373, 96, [[0, '#c4b5fd', 0], [.28, '#bbacff', .15], [.61, '#dfbeff', .28], [1, '#ffdca1', .30]]],
    ['wake', -349, 98, [[0, '#8aa5ed', 0], [.29, '#a1ceff', .29], [.52, '#bdf2ed', .69], [.75, '#e5f4df', .69], [1, '#fff0bd', .48]]],
    ['wake-core', -333, 93, [[0, '#a0c7ff', 0], [.34, '#b7e4ff', .36], [.59, '#e1ffef', .75], [.85, '#fff4cc', .70], [1, '#fff4c0', .76]]],
    ['body', -370, 91, [[0, '#c4b5fd', 0], [.26, '#d8c5fe', .24], [.54, '#ffdda1', .70], [.77, '#ffeaa8', .94], [1, '#fff6d5', .97]]],
    ['core', -351, 87, [[0, '#e4d3ff', 0], [.36, '#ffecc1', .35], [.60, '#fff1ba', .90], [.84, '#fff9dc', 1], [1, '#fffdf2', 1]]],
    ['gold-edge', -391, 104, [[0, '#d4bcff', 0], [.32, '#e9c4e6', .18], [.56, '#ffe0a5', .61], [.82, '#ffefb5', .94], [1, '#fff2bb', .84]]],
    ['silk', -330, 70, [[0, '#c3caff', 0], [.3, '#d1d8ff', .19], [.63, '#e9e9ff', .59], [.84, '#fff7cf', .75], [1, '#fff8de', .67]]],
];

function meteorGradient(uid, [layer, x, y, stops]) {
    return `<linearGradient id="${uid}-${layer}" gradientUnits="userSpaceOnUse" x1="${x}" y1="${y}" x2="0" y2="0">
        ${stops.map(([offset, color, opacity]) => `<stop offset="${offset}" stop-color="${color}" stop-opacity="${opacity}"/>`).join('')}
    </linearGradient>`;
}

const prismArc = 'M136 185C245 219 290 100 389 84S514 28 606-39';
const prismGlowStrokes = [
    [65, .03], [61, .035], [57, .04], [53, .045], [49, .05], [45, .055],
    [41, .06], [37, .065], [33, .07], [29, .08], [25, .09], [21, .10],
];

let nextBanner = 0;

export function DesktopBannerArtwork() {
    const uid = `sr-banner-${++nextBanner}`;
    return {
        prism: `<svg class="wb-hero-desktop-prism" aria-hidden="true" focusable="false" viewBox="0 25 960 120" preserveAspectRatio="none">
  <defs>
    <linearGradient id="${uid}-ribbon" x1="0" y1="1" x2="1" y2="0">
      <stop stop-color="#f472b6" stop-opacity="0"/><stop offset=".34" stop-color="#f472b6"/>
      <stop offset=".59" stop-color="#fde047"/><stop offset=".74" stop-color="#fff2b3"/>
      <stop offset=".85" stop-color="#67e8f9"/><stop offset=".96" stop-color="#38bdf8"/><stop offset="1" stop-color="#bae6fd" stop-opacity=".38"/>
    </linearGradient>
    <linearGradient id="${uid}-glass-edge" x2=".8" y2="1">
      <stop stop-color="#67e8f9" stop-opacity=".65"/>
      <stop offset=".49" stop-color="#fff" stop-opacity=".55"/>
      <stop offset="1" stop-color="#c4b5fd" stop-opacity=".45"/>
    </linearGradient>
    <linearGradient id="${uid}-cyan-edge">
      <stop stop-color="#38bdf8" stop-opacity="0"/>
      <stop offset=".47" stop-color="#38bdf8" stop-opacity=".55"/>
      <stop offset=".82" stop-color="#67e8f9" stop-opacity=".92"/>
      <stop offset="1" stop-color="#bae6fd" stop-opacity=".1"/>
    </linearGradient>
    <linearGradient id="${uid}-fade">
      <stop stop-color="#fff" stop-opacity="0"/><stop offset=".22" stop-color="#fff"/>
      <stop offset=".79" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <mask id="${uid}-edges" maskUnits="userSpaceOnUse" x="0" y="0" width="960" height="170">
      <rect width="960" height="170" fill="url(#${uid}-fade)"/>
    </mask>
  </defs>
  <g mask="url(#${uid}-edges)">
    <g fill="none" stroke-linecap="round">
      ${prismGlowStrokes.map(([width, opacity]) =>
          `<path d="${prismArc}" stroke="url(#${uid}-ribbon)" stroke-width="${width}" opacity="${opacity}"/>`).join('')}
      <path d="M130 192C244 207 303 98 397 87S507 29 611-39 M184 170C259 169 305 103 393 86S517 19 584-26" stroke="url(#${uid}-ribbon)" stroke-width="11" opacity=".74"/>
      <path d="M185 185C288 179 329 111 413 94S531 29 603-32" stroke="url(#${uid}-cyan-edge)" stroke-width="8"/>
      <path d="M205 187C298 173 339 110 419 97S533 35 608-29" stroke="url(#${uid}-cyan-edge)" stroke-width="2"/>
      <g transform="rotate(-6 523 91)">
        <rect x="439" y="19" width="179" height="145" rx="13" fill="#bae6fd" fill-opacity=".08" stroke="url(#${uid}-glass-edge)" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
        <rect x="447" y="26" width="163" height="130" rx="10" stroke="#fff" stroke-opacity=".20"/>
      </g>
      <path d="M102 168C246 103 340 36 470 26S699 38 704 67 630 136 515 140 437 81 540 54 786 56 899 135
               M147 184C279 116 383 50 484 35S670 44 683 70 617 127 524 130
               M223 189C364 111 488 39 635 23S810 62 893 113" stroke="#ffebbc" stroke-opacity=".44" stroke-width="1"/>
      <path d="m338 135 59-32 64 9 68-31m81 54 48-22 53-34 80 27" stroke="#f7ecff" stroke-opacity=".22"/>
    </g>
    <g fill="#fff1c4">
      <circle cx="397" cy="103" r="2.9"/><circle cx="461" cy="112" r="2"/><circle cx="529" cy="81" r="2.6"/>
      <circle cx="610" cy="135" r="2.2"/><circle cx="658" cy="113" r="2.7"/><circle cx="791" cy="106" r="2"/>
      <circle cx="337" cy="135" r="1.9"/>
    </g>
    <g opacity=".86" fill="#efe0ff">
      <path d="M341 35h5v5h-5zm10 0h5v5h-5zm-5 5h5v5h-5zm-5 5h5v5h-5zm10 0h5v5h-5z"/>
      <path d="M561 67h6v6h-6zm12 0h6v6h-6zm-6 6h6v6h-6zm-6 6h6v6h-6zm12 0h6v6h-6z"/>
      <path d="M690 131h4v4h-4zm8 0h4v4h-4zm-4 4h4v4h-4zm-4 4h4v4h-4zm8 0h4v4h-4z"/>
      <path fill="#bae6fd" d="M412 51h5v5h-5zM515 146h7v7h-7zM756 40h5v5h-5z"/>
      <path fill="#fde68a" d="M299 67h5v5h-5zM618 41h4v4h-4zM669 28h6v6h-6zM825 130h4v4h-4z"/>
    </g>
  </g>
</svg>`,
        comet: `<span class="wb-hero-desktop-tail"><svg class="wb-hero-desktop-comet" viewBox="0 0 220 112" shape-rendering="geometricPrecision"
    aria-hidden="true" focusable="false">
  <defs>
    ${meteorGradients.map(gradient => meteorGradient(uid, gradient)).join('')}
    <radialGradient id="${uid}-wake-light" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1"
        gradientTransform="translate(-145 20) rotate(-13) scale(144 19)">
      <stop stop-color="#ffce7d" stop-opacity=".28"/>
      <stop offset=".46" stop-color="#ffdb91" stop-opacity=".14"/>
      <stop offset="1" stop-color="#ffdb91" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <g class="star-rail-meteor-tail" transform="translate(175 43) scale(.66)">
    <rect x="-300" y="-42" width="330" height="115" fill="url(#${uid}-wake-light)"/>
    <path d="M-384 118C-272 44-121-3 0 0C-103 17-224 77-273 132Z" fill="url(#${uid}-halo)"/>
    <path d="M-356 128C-252 64-146 25 0 1C-113 33-212 88-268 135Z" fill="url(#${uid}-wake)"/>
    <path d="M-345 126C-249 70-129 20-2 2C-125 26-228 81-327 129Z" fill="url(#${uid}-wake-core)"/>
    <path d="M-376 114C-265 48-130 4 0 0C-120 20-246 66-346 123Z" fill="url(#${uid}-body)"/>
    <path d="M-352 114C-250 56-130 7 0 0C-115 16-242 67-339 118Z" fill="url(#${uid}-core)"/>
    <g fill="none" stroke="url(#${uid}-silk)" stroke-linecap="round">
      <path d="M-391 104C-283 37-138-6 0 0" stroke="url(#${uid}-gold-edge)" stroke-width="2.9"/>
      <path d="M-383 102C-276 41-136 1 0 0" stroke-width="1.25" opacity=".73"/>
      <path d="M-372 126C-256 60-123 15 0 1" stroke-width="1.35" opacity=".78"/>
      <path d="M-310 139C-216 78-112 24-8 4" stroke-width="1.15" opacity=".55"/>
    </g>
    <g fill="#fff4ce">
      <circle cx="-41" cy="-9" r="1.4" opacity=".81"/>
      <circle cx="-65" cy="19" r="1.45" opacity=".9"/>
      <circle cx="-81" cy="-6" r="1.9" opacity=".89"/>
      <circle cx="-104" cy="27" r="1.2" opacity=".83"/>
      <circle cx="-122" cy="7" r="1.8" opacity=".76"/>
      <circle cx="-155" cy="18" r="1.85" opacity=".88"/>
      <circle cx="-175" cy="52" r="1.4" opacity=".81"/>
      <circle cx="-194" cy="8" r="2.35" opacity=".83"/>
      <circle cx="-214" cy="45" r="1.9" opacity=".84"/>
      <circle cx="-235" cy="62" r="2.2" opacity=".73"/>
      <circle cx="-245" cy="37" r="1.15" opacity=".70"/>
      <circle cx="-274" cy="68" r="1.75" opacity=".75"/>
      <circle cx="-288" cy="48" r="1.9" opacity=".88"/>
      <circle cx="-314" cy="62" r="1.1" opacity=".60"/>
      <circle cx="-332" cy="65" r="2.25" opacity=".85"/>
      <circle cx="-267" cy="25" r="2.75" opacity=".89"/>
    </g>
  </g>
</svg></span>
<svg class="wb-hero-desktop-comet" viewBox="0 0 220 112" shape-rendering="geometricPrecision"
    aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="${uid}-outer">
      <stop stop-color="#fff4ce" stop-opacity=".65"/>
      <stop offset=".28" stop-color="#fef08a" stop-opacity=".33"/>
      <stop offset=".62" stop-color="#f59e0b" stop-opacity=".16"/>
      <stop offset="1" stop-color="#f59e0b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${uid}-inner">
      <stop stop-color="#fff" stop-opacity=".7"/>
      <stop offset=".35" stop-color="#fef08a" stop-opacity=".32"/>
      <stop offset="1" stop-color="#facc15" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${uid}-needle">
      <stop stop-color="#fff"/>
      <stop offset=".35" stop-color="#fef08a" stop-opacity=".96"/>
      <stop offset=".8" stop-color="#facc15" stop-opacity=".8"/>
      <stop offset="1" stop-color="#f59e0b" stop-opacity=".2"/>
    </radialGradient>
    <radialGradient id="${uid}-filament" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="29">
      <stop stop-color="#fff" stop-opacity=".94"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <g transform="translate(175 43)">
    <circle r="34" fill="url(#${uid}-outer)"/>
    <circle r="15" fill="url(#${uid}-inner)"/>
    <g transform="rotate(8)">
      <path d="M0-12Q.7-.7 12 0Q.7.7 0 12Q-.7.7-12 0Q-.7-.7 0-12Z"
            transform="rotate(45)" fill="url(#${uid}-needle)" opacity=".7"/>
      <path d="M0-33C.85-5 1.65-1.65 31 0C1.65 1.65 .85 5 0 33C-.85 5-1.65 1.65-31 0C-1.65-1.65-.85-5 0-33Z"
            fill="url(#${uid}-needle)"/>
      <path d="M0-29V29M-27 0H27" fill="none" stroke="url(#${uid}-filament)" stroke-width=".9" stroke-linecap="round"/>
      <circle r="2.65" fill="#fff"/>
    </g>
  </g>
</svg>`,
    };
}
