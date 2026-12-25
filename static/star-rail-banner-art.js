let serial = 0;

// Keep the map inside the widest uninterrupted span between actual text and controls.
export function fitDesktopArt(banner) {
    const sky = banner.querySelector('.sr-sky');
    if (!sky || !sky.offsetHeight) return;
    const origin = banner.getBoundingClientRect().left + banner.clientLeft;
    const width = banner.clientWidth;
    const spans = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(banner, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const word = walker.currentNode;
        if (!word.textContent.trim() || word.parentElement.closest('[aria-hidden="true"],button,.tt-date,.wb-counter')) continue;
        range.selectNodeContents(word);
        spans.push(...range.getClientRects());
    }
    for (const node of banner.querySelectorAll('button,input,select,[role="button"],.tt-date,.wb-counter,.tt-switch')) {
        spans.push(...node.getClientRects());
    }
    let start = 20, left = 0, gap = 0;
    for (const rect of [...spans.sort((a,b) => a.left-b.left), {left:origin+width-20,right:origin+width}]) {
        const space = rect.left - origin - start;
        if (space > gap) { left = start; gap = space; }
        start = Math.max(start, rect.right - origin);
    }
    sky.style.left = (left + 12) + 'px';
    sky.style.width = Math.max(0, gap - 24) + 'px';
    sky.dataset.detail = gap < 140 ? 'minimal' : gap < 370 ? 'comet' :
        gap < 570 || gap < width * .68 ? 'orbit' : 'atlas';
}

export function DesktopBannerArtwork() {
    const id = 'sky-' + ++serial;
    const dust = Array.from({length: 54}, (_, i) =>
        `<circle cx="${(i*277+56)%900}" cy="${(i*i*11+23*i+29)%140}" r="${i%8 ? .75 : 1.45}" opacity="${.25+(i%5)*.13}"/>`).join('');
    return `<span class="sr-sky" aria-hidden="true">
      <svg class="sr-map" viewBox="0 0 900 140" preserveAspectRatio="none">
        <g stroke="#e5ddff" stroke-width=".85" fill="none">
          <path d="M-35 151 Q307 -95 956 54 M-50 175 Q318 -90 935 62 M20 169 Q586 172 892 -19" opacity=".38"/>
          <ellipse cx="498" cy="72" rx="307" ry="53" transform="rotate(-9 498 72)" opacity=".42"/>
          <path d="M202 131 Q435 173 825 10" stroke-dasharray="1 6" opacity=".75"/>
          <path d="M305 32 Q542 -44 840 90" opacity=".22"/>
        </g>
        <g fill="#fff8e5">${dust}</g>
        <g class="sr-constellation" opacity=".74">
          <path d="M22 70L94 42 140 74 198 54 258 86 300 72 M140 74L156 108 212 119" fill="none" stroke="#ffe9db" stroke-opacity=".54" stroke-width="1"/>
          <g fill="#fff3c9">${[[22,70],[94,42],[140,74],[198,54],[258,86],[300,72],[156,108],[212,119]].map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="${i%3===1?3:1.8}"/>`).join('')}</g>
          <circle cx="94" cy="42" r="7" fill="none" stroke="#ffe4b4" opacity=".55"/>
        </g>
      </svg>
      <svg class="sr-planet" viewBox="0 0 192 136">
        <defs>
          <radialGradient id="${id}p" cx=".24" cy=".16" r=".91">
            <stop stop-color="#fff2d7"/><stop offset=".32" stop-color="#f2c1e6"/><stop offset=".68" stop-color="#af94ec"/><stop offset="1" stop-color="#6957bd"/>
          </radialGradient>
        </defs>
        <g transform="rotate(-21 96 68)">
          <circle cx="96" cy="68" r="54" stroke="#ece7ff" stroke-dasharray="1 6" opacity=".55" fill="none"/>
          <ellipse cx="96" cy="68" rx="87" ry="14" fill="none" stroke="#eae3ff" stroke-opacity=".6"/>
          <circle cx="96" cy="68" r="34" fill="url(#${id}p)" stroke="#ffe5ee" stroke-opacity=".8"/>
          <path d="M64 56 Q97 64 129 61 M62 64 Q95 71 130 68 M69 88 Q99 93 124 87" stroke="white" stroke-opacity=".22" fill="none"/>
          <path d="M9 68 A87 14 0 0 0 183 68" fill="none" stroke="#ffefd4" stroke-width="2"/>
          <path d="M18 68 A78 10 0 0 0 174 68" fill="none" stroke="white" opacity=".62"/>
          <circle cx="148" cy="34" r="4" fill="#fff3c6"/>
        </g>
      </svg>
      <svg class="sr-meteor" viewBox="0 0 310 136">
        <defs>
          <linearGradient id="${id}t"><stop stop-color="#ffd5ef" stop-opacity="0"/><stop offset=".65" stop-color="#fff0ff" stop-opacity=".6"/><stop offset="1" stop-color="#ffefbd"/></linearGradient>
          <filter id="${id}blur" x="-30%" y="-50%" width="160%" height="200%">
            <feGaussianBlur stdDeviation="4"/>
          </filter>
          <radialGradient id="${id}g"><stop stop-color="#fffce6"/><stop offset=".26" stop-color="#ffdcaf" stop-opacity=".6"/><stop offset="1" stop-color="#f9c1ec" stop-opacity="0"/></radialGradient>
        </defs>
        <g fill="url(#${id}t)">
          <path d="M0 145 Q157 113 254 51 Q173 123 0 167Z" opacity=".56" filter="url(#${id}blur)"/>
          <path d="M5 142 Q148 112 254 51 Q168 110 5 146Z"/>
          <path d="M10 134 Q119 116 254 51 Q118 120 10 134Z"/>
          <path d="M55 155 Q187 110 254 51 Q179 117 55 155Z"/>
        </g>
        <path class="sr-stream sr-stream-soft" pathLength="100" d="M5 142 Q148 112 254 51" filter="url(#${id}blur)"/>
        <path class="sr-stream" pathLength="100" d="M5 142 Q148 112 254 51"/>
        <g fill="#fff0d4" opacity=".8">
          <circle cx="118" cy="111" r="1.4"/><circle cx="157" cy="89" r="1"/>
          <circle cx="170" cy="99" r="1.6"/><circle cx="205" cy="71" r="1.2"/>
        </g>
        <g class="sr-spark">
          <circle cx="254" cy="51" r="46" fill="url(#${id}g)"/>
          <path d="M256 16 Q255 50 284 51 Q254 52 252 86 Q253 52 224 51 Q253 50 256 16" fill="#fff9df"/>
          <circle cx="254" cy="51" r="6" fill="white"/>
        </g>
      </svg>
    </span>`;
}
