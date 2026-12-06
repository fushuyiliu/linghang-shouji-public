export function bindCapacitorListener(plugin, eventName, handler) {
    let active = true;
    const handle = Promise.resolve().then(() => {
        if (!active) return;
        return plugin.addListener(eventName, (...args) => {
            if (active) handler(...args);
        });
    }).catch(error => {
        console.warn('Capacitor listener unavailable:', eventName, error);
    });

    return () => {
        if (!active) return;
        active = false;
        return handle.then(listener => listener?.remove?.()).catch(() => {});
    };
}
