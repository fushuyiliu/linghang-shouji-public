const meteorGradients = [
    ['halo', -330, 72, [[0, '#c4b5fd', 0], [.32, '#a5c5ff', .14], [.64, '#cfc5ff', .31], [1, '#ffe2a6', .28]]],
    ['wake', -310, 85, [[0, '#8fa9f8', 0], [.31, '#a5d9ff', .26], [.56, '#c5f3ff', .69], [.78, '#e2edff', .66], [1, '#fff6d4', .53]]],
    ['wake-core', -288, 76, [[0, '#a0c7ff', 0], [.35, '#c0ecff', .28], [.57, '#defaff', .7], [.84, '#fff4d7', .72], [1, '#fff9da', .8]]],
    ['body', -310, 62, [[0, '#c4b5fd', 0], [.28, '#e8caff', .22], [.58, '#ffe198', .63], [.79, '#fff0b9', .95], [1, '#fffcf0', .97]]],
    ['core', -276, 51, [[0, '#ffe5af', 0], [.39, '#fff1bb', .3], [.67, '#fff4c4', .84], [.86, '#fffbe4', .98], [1, '#fffdf2', 1]]],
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
        comet: `<svg class="wb-hero-desktop-comet" viewBox="0 0 220 112" shape-rendering="geometricPrecision"
    aria-hidden="true" focusable="false">
  <defs>
    ${meteorGradients.map(gradient => meteorGradient(uid, gradient)).join('')}
    <radialGradient id="${uid}-wake-light" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1"
        gradientTransform="translate(-96 19) rotate(-13) scale(126 24)">
      <stop stop-color="#ffce7d" stop-opacity=".28"/>
      <stop offset=".46" stop-color="#ffdb91" stop-opacity=".14"/>
      <stop offset="1" stop-color="#ffdb91" stop-opacity="0"/>
    </radialGradient>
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
    <rect x="-230" y="-28" width="263" height="96" fill="url(#${uid}-wake-light)"/>
    <path d="M-331 74C-242 23-122-8-4-6Q5-2 0 5C-104 8-194 65-291 91Z" fill="url(#${uid}-halo)"/>
    <path d="M-314 89C-249 47-103 5-2-1Q3 0 0 4C-103 16-183 71-282 94Z" fill="url(#${uid}-wake)"/>
    <path d="M-288 84C-225 46-98 8 0 0C-105 16-191 64-277 86Z" fill="url(#${uid}-wake-core)"/>
    <path d="M-312 64C-224 26-109-7-2-5Q3 0 0 5C-110 8-204 48-312 64Z" fill="url(#${uid}-body)"/>
    <path d="M-276 53C-209 23-96-3 0-2Q2 0 0 2C-96 6-197 36-276 53Z" fill="url(#${uid}-core)"/>
    <g fill="none" stroke="url(#${uid}-silk)" stroke-linecap="round">
      <path d="M-332 64C-219 3-97-4 0-2" stroke-width="1.2" opacity=".67"/>
      <path d="M-324 79C-224 37-101 2 0 0" stroke-width="1.35" opacity=".78"/>
      <path d="M-310 90C-221 64-118 16-8 4" stroke-width="1.15" opacity=".55"/>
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
      <circle cx="-214" cy="33" r="1.9" opacity=".84"/>
      <circle cx="-235" cy="54" r="2.2" opacity=".73"/>
      <circle cx="-245" cy="37" r="1.15" opacity=".70"/>
      <circle cx="-274" cy="62" r="1.75" opacity=".57"/>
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
