(() => {
    const screen = document.querySelector('#boot-screen');
    const message = document.querySelector('#boot-message');
    const retry = document.querySelector('#boot-retry');
    const art = screen.querySelector('img');
    const originalMessage = message.textContent;
    const delay = Number(screen.dataset.delay || 0);
    const minimum = Number(screen.dataset.minVisible || 0);
    let controller, showTimer, deadline, shownAt, restorePending = false;
    let runAgain, pageActive = true, displayAttempt = 0;
    let waitingSince = performance.now();

    let artworkFallback = false;
    const artworkReady = (async () => {
        if (!screen.dataset.image) return;
        art.src = screen.dataset.image;
        try {
            await art.decode();
            if (artworkFallback) return;
            art.hidden = false;
            screen.classList.toggle('wb-launch--artwork',
                new URL(art.src).pathname.endsWith('/static/brand/default/splash-violet.webp'));
        } catch {
            art.hidden = true;
        }
    })();

    function reveal(attempt) {
        if (attempt !== displayAttempt || !screen.hidden) return;
        shownAt = performance.now();
        screen.inert = false;
        screen.hidden = false;
    }

    async function show(attempt) {
        await artworkReady;
        reveal(attempt);
    }

    function fail() {
        clearTimeout(showTimer);
        clearTimeout(deadline);
        message.textContent = '暂时无法打开工作台，请重试。';
        screen.classList.add('wb-launch--retry');
        retry.hidden = false;
        const attempt = ++displayAttempt;
        void show(attempt);
        showTimer = setTimeout(() => {
            if (attempt !== displayAttempt || !screen.hidden) return;
            artworkFallback = true;
            reveal(attempt);
        }, 2000);
    }

    function arm() {
        const attempt = ++displayAttempt;
        waitingSince ??= performance.now();
        const remaining = Math.max(0, delay - (performance.now() - waitingSince));
        showTimer = setTimeout(() => { void show(attempt); }, remaining);
        deadline = setTimeout(() => {
            if (controller) controller.abort(new DOMException('启动超时', 'TimeoutError'));
            else fail();
        }, 15000);
    }

    async function finish() {
        displayAttempt++;
        waitingSince = undefined;
        clearTimeout(showTimer);
        clearTimeout(deadline);
        screen.inert = true;
        try {
            if (shownAt !== undefined && !document.hidden) {
                const remaining = minimum - (performance.now() - shownAt);
                if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
                if (!matchMedia('(prefers-reduced-motion: reduce)').matches && screen.animate) {
                    const fade = screen.animate([{opacity: 1}, {opacity: 0}], {duration: 180, easing: 'ease-out'});
                    let fallback;
                    try {
                        await Promise.race([fade.finished, new Promise(resolve => { fallback = setTimeout(resolve, 300); })]);
                    } catch {
                        // A cancelled transition must still dismiss the overlay.
                    } finally {
                        clearTimeout(fallback);
                        fade.cancel();
                    }
                }
            }
        } catch {
            // Rendering the retry or workspace state does not depend on animation support.
        } finally {
            screen.hidden = true;
            retry.hidden = true;
            shownAt = undefined;
        }
    }

    window.workbenchBoot = {
        async run(operation, retryBoot) {
            runAgain = retryBoot;
            clearTimeout(showTimer);
            clearTimeout(deadline);
            controller = new AbortController();
            message.textContent = originalMessage;
            retry.hidden = true;
            screen.classList.remove('wb-launch--retry');
            arm();
            const signal = controller.signal;
            let abort;
            try {
                return await Promise.race([
                    operation(signal),
                    new Promise((_, reject) => {
                        abort = () => reject(signal.reason);
                        if (signal.aborted) abort();
                        else signal.addEventListener('abort', abort, {once: true});
                    }),
                ]);
            } finally {
                signal.removeEventListener('abort', abort);
                clearTimeout(deadline);
            }
        },
        async finish() {
            try {
                await finish();
            } finally {
                controller = null;
                if (restorePending && pageActive && !document.hidden && navigator.onLine) {
                    restorePending = false;
                    setTimeout(runAgain, 0);
                }
            }
        },
    };
    function suspend() {
        if (!controller || controller.signal.aborted) return;
        restorePending = true;
        controller.abort(new DOMException('启动已暂停', 'AbortError'));
    }
    function resume() {
        if (!restorePending || !pageActive || document.hidden || !navigator.onLine || controller) return;
        restorePending = false;
        runAgain();
    }

    window.addEventListener('pagehide', () => { pageActive = false; suspend(); });
    window.addEventListener('offline', suspend);
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', event => {
        pageActive = true;
        if (event.persisted) {
            suspend();
            resume();
        }
    });
    document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume());
    window.addEventListener('error', event => {
        if (!controller && event.target?.id === 'workbench-module') fail();
    }, true);
    retry.addEventListener('click', () => location.reload());
    arm();
    if (isSecureContext && 'serviceWorker' in navigator &&
        ['server', 'cloud'].includes(document.querySelector('meta[name="workbench-storage"]').content)) {
        const logWorker = (state, details = {}) => console.info('[workbench-shell]', {state, ...details});
        const observed = new WeakSet();
        function observe(worker) {
            if (!worker || observed.has(worker)) return;
            observed.add(worker);
            const report = () => {
                if (worker.state === 'redundant') {
                    console.warn('[workbench-shell] worker became redundant', {state: worker.state});
                } else {
                    logWorker(worker.state === 'installed' ? 'waiting' :
                        worker.state === 'activated' ? 'active' : worker.state);
                }
            };
            report();
            worker.addEventListener('statechange', report);
            const channel = new MessageChannel();
            const timeout = setTimeout(() => channel.port1.close(), 2000);
            channel.port1.onmessage = ({data}) => {
                clearTimeout(timeout);
                channel.port1.close();
                if (data?.type === 'workbench-shell') logWorker(worker.state, {version: data.version});
            };
            worker.postMessage('workbench-shell-status', [channel.port2]);
        }
        navigator.serviceWorker.addEventListener('message', ({data}) => {
            if (data?.type === 'workbench-shell' && data.state === 'install-failed') {
                console.warn('[workbench-shell] install failed', {version: data.version, reason: data.reason});
            }
        });
        navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'}).then(registration => {
            const inspect = () => {
                observe(registration.active);
                observe(registration.waiting);
                observe(registration.installing);
            };
            registration.addEventListener('updatefound', inspect);
            navigator.serviceWorker.addEventListener('controllerchange', inspect);
            inspect();
            let updating;
            function update() {
                if (!navigator.onLine || updating) return;
                updating = registration.update()
                    .catch(error => console.warn('[workbench-shell] update failed', error.message))
                    .finally(() => { updating = null; });
            }
            window.addEventListener('online', update);
            if (registration.active && !registration.installing) update();
        }).catch(error => console.warn('[workbench-shell] registration failed', error.message));
    }
})();
