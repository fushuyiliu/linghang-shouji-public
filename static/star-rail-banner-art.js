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
    // Map the shared canvas into the free span without stretching it across the entire banner.
    const free = Math.max(0, gap - 24);
    const size = sky.dataset.detail === 'minimal' ? 0 :
        Math.min(302, free * (sky.dataset.detail === 'comet' ? .89 : .55));
    banner.style.setProperty('--meteor-x', (left + 12 + free * .94 - size) + 'px');
    banner.style.setProperty('--meteor-width', size + 'px');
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
    </span>`;
}
