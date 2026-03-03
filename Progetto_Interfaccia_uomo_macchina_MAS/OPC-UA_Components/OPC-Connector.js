(function () {
    "use strict";

    if (window.__OPC_CONNECTOR_RUNNING__) { return; }
    window.__OPC_CONNECTOR_RUNNING__ = true;

    // ===== CONFIG =====
    var BASE_URL = "http://127.0.0.1:8000";
    var POLL_INTERVAL_MS = 500;
    // ==================

    var timer = null;

    function writeSymbol(symbolPath, value) {
        try {
            TcHmi.Symbol.writeEx(symbolPath, value, function () { });
        } catch (e) { }
    }

    function httpGetJson(url, cb) {
        try {
            var xhr = new XMLHttpRequest();
            xhr.open("GET", url, true);
            xhr.setRequestHeader("Accept", "application/json");
            xhr.onreadystatechange = function () {
                if (xhr.readyState !== 4) return;

                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        cb(null, JSON.parse(xhr.responseText));
                    } catch (e) {
                        cb(e, null);
                    }
                } else {
                    cb(new Error("HTTP " + xhr.status), null);
                }
            };
            xhr.send(null);
        } catch (e) {
            cb(e, null);
        }
    }

    function valOr(obj, key, fallback) {
        if (!obj) return fallback;
        if (typeof obj[key] === "undefined" || obj[key] === null) return fallback;
        return obj[key];
    }

    function setOffline(errMsg) {
        writeSymbol("%s%App.Snapshot.connected%/s%", false);
        writeSymbol("%s%App.Snapshot.lastError%/s%", String(errMsg || ""));

        // OFFLINE = ROSSO
        writeSymbol("%s%App.Sema.color%/s%", "red");
        writeSymbol("%s%App.Sema.reason%/s%", "macchina_offline");

        // (opzionale) azzera kpi
        writeSymbol("%s%App.Kpi.fori_totali%/s%", 0);
        writeSymbol("%s%App.Kpi.fori_buoni%/s%", 0);
        writeSymbol("%s%App.Kpi.fori_non_produttivi%/s%", 0);
    }

    function pollOnce() {
        httpGetJson(BASE_URL + "/snapshot", function (err, snap) {
            if (err || !snap) {
                setOffline(err);
                return;
            }

            // snapshot base
            writeSymbol("%s%App.Snapshot.connected%/s%", !!snap.connected);
            writeSymbol("%s%App.Snapshot.lastUpdateMs%/s%", valOr(snap, "last_update_ms", 0));
            writeSymbol("%s%App.Snapshot.lastError%/s%", valOr(snap, "last_error", ""));

            // se macchina non connessa → rosso e stop
            if (!snap.connected) {
                setOffline(valOr(snap, "last_error", "macchina_offline"));
                return;
            }

            // KPI
            var kpi = snap.kpi || {};
            writeSymbol("%s%App.Kpi.fori_totali%/s%", valOr(kpi, "fori_totali", 0));
            writeSymbol("%s%App.Kpi.fori_buoni%/s%", valOr(kpi, "fori_buoni", 0));
            writeSymbol("%s%App.Kpi.fori_non_produttivi%/s%", valOr(kpi, "fori_non_produttivi", 0));

            writeSymbol("%s%App.Kpi.fori_totali_reset%/s%", valOr(kpi, "fori_totali_reset", 0));
            writeSymbol("%s%App.Kpi.fori_buoni_reset%/s%", valOr(kpi, "fori_buoni_reset", 0));
            writeSymbol("%s%App.Kpi.fori_non_produttivi_reset%/s%", valOr(kpi, "fori_non_produttivi_reset", 0));

            // Semaforo
            var sem = snap.semaforo || {};
            writeSymbol("%s%App.Sema.color%/s%", valOr(sem, "color", "red"));
            writeSymbol("%s%App.Sema.reason%/s%", valOr(sem, "reason", "macchina_offline"));
            writeSymbol("%s%App.Sema.modo_operativo%/s%", valOr(sem, "modo_operativo", 0));
            writeSymbol("%s%App.Sema.in_production%/s%", valOr(sem, "in_production", false));
        });
    }

    function start() {
        if (timer !== null) return;
        pollOnce();
        timer = setInterval(pollOnce, POLL_INTERVAL_MS);
    }

    start();
})();

