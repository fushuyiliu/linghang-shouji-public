(() => {
    const screen = document.querySelector('#boot-screen');
    const art = screen.querySelector('img');
    const retry = document.querySelector('#boot-retry');
    const delay = Number(screen.dataset.delay);
    const minimum = Number(screen.dataset.minVisible);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let showTimer, safetyTimer, shownAt, pending;

    function show() {
        shownAt = performance.now();
        screen.hidden = false;
        if (screen.dataset.image && !art.src) art.src = screen.dataset.image;
    }

    const defaultArtwork = screen.dataset.image &&
        new URL(screen.dataset.image, location.href).pathname.endsWith('/static/brand/default/splash.webp');
    art.addEventListener('load', () => {
        art.hidden = false;
        screen.classList.toggle('wb-launch--artwork', Boolean(defaultArtwork));
    });
    art.addEventListener('error', () => {
        art.hidden = true;
        screen.classList.remove('wb-launch--artwork');
    });
    retry.addEventListener('click', () => location.reload());

    function start() {
        if (pending) return;
        pending = true;
        screen.classList.remove('wb-launch--retry');
        shownAt = undefined;
        showTimer = setTimeout(show, delay);
        safetyTimer = setTimeout(() => {
            if (shownAt === undefined) show();
            document.querySelector('#boot-message').textContent = '连接时间较长，请重新加载或检查网络。';
            screen.classList.add('wb-launch--retry');
            retry.hidden = false;
        }, 15000);
    }

    async function finish() {
        clearTimeout(showTimer);
        clearTimeout(safetyTimer);
        if (shownAt !== undefined) {
            const remaining = minimum - (performance.now() - shownAt);
            if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
            if (!reducedMotion.matches) {
                const fade = screen.animate([{opacity: 1}, {opacity: 0}], {duration: 180, easing: 'ease-out'});
                await fade.finished;
            }
        }
        if (!screen.hidden) screen.hidden = true;
        retry.hidden = true;
        document.querySelector('#boot-message').textContent = screen.dataset.message;
        pending = false;
    }

    window.workbenchBoot = {start, finish};
    if (screen.dataset.image) art.src = screen.dataset.image;
    start();
    if (isSecureContext && 'serviceWorker' in navigator &&
        document.querySelector('meta[name="workbench-storage"]').content === 'server') {
        navigator.serviceWorker.register('/sw.js').catch(error => {
            console.warn('离线提示暂不可用', error.message);
        });
    }
})();
