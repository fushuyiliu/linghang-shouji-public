const meteorGradients = [
    ['halo', -280, 66, [[0, '#c4b5fd', 0], [.32, '#bae6fd', .07], [.68, '#fde68a', .21], [1, '#fff9df', .39]]],
    ['body', -245, 56, [[0, '#e9d5ff', 0], [.28, '#bae6fd', .12], [.67, '#fde68a', .45], [1, '#fffdf2', .95]]],
    ['core', -195, 43, [[0, '#fef9c3', 0], [.47, '#fef9c3', .42], [.85, '#fff', .86], [1, '#fff', 1]]],
    ['silk', -255, 66, [[0, '#bae6fd', 0], [.30, '#e9d5ff', .17], [.72, '#fef9c3', .56], [1, '#fff', .87]]],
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
        comet: `<svg class="wb-hero-desktop-comet" viewBox="0 0 220 112" shape-rendering="geometricPrecision"
    aria-hidden="true" focusable="false">
  <defs>
    ${meteorGradients.map(gradient => meteorGradient(uid, gradient)).join('')}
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
  <g class="star-rail-meteor-tail" transform="translate(175 43) scale(.66)">
    <path d="M-280 66Q-137 10-4-9Q3-1-1 10Q-117 31-280 66Z" fill="url(#${uid}-halo)"/>
    <path d="M-245 56Q-121 11-3-5Q2 0-1 6Q-108 25-245 56Z" fill="url(#${uid}-body)"/>
    <path d="M-195 43Q-101 11-2-2.2Q1 0-1 2.4Q-93 15-195 43Z" fill="url(#${uid}-core)"/>
    <g fill="none" stroke="url(#${uid}-silk)" stroke-linecap="round">
      <path d="M-263 54Q-115 4 0 0" stroke-width="1.15" opacity=".72"/>
      <path d="M-255 66Q-118 23 0 0" stroke-width="1.25" opacity=".65"/>
      <path d="M-255 75Q-100 28-8 4" stroke-width=".9" opacity=".42"/>
    </g>
    <g fill="#fef9c3">
      <circle cx="-42" cy="9" r="1.65" opacity=".82"/>
      <circle cx="-74" cy="15" r="1.25" opacity=".69"/>
      <circle cx="-112" cy="25" r="1.48" opacity=".61"/>
      <circle cx="-156" cy="37" r="1.13" opacity=".48"/>
      <circle cx="-202" cy="47" r="1" opacity=".32"/>
      <circle cx="-58" cy="-8" r="1.2" opacity=".56"/>
      <circle cx="-88" cy="29" r="1.3" opacity=".50"/>
    </g>
  </g>
  <!-- The original four-point star is drawn over the desktop tail. -->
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
