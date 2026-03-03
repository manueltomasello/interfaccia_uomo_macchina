(function () {
    "use strict";

    var SNAPSHOT_URL = "http://192.168.1.142:8000/snapshot";
    var timer = null;

    function log(m) { try { TcHmi.Log.info("[DATI] " + m); } catch (_) { } }
    function err(m) { try { TcHmi.Log.error("[DATI] " + m); } catch (_) { } }

    function toInt(v) {
        var n = parseInt(v, 10);
        if (isNaN(n) || n < 0) return 0;
        return n;
    }

    function setText(id, txt) {
        try {
            var c = TcHmi.Controls.get(id);
            if (!c) return;
            c.setText(String(txt));
        } catch (_) { }
    }

    function clamp01(x) {
        if (x < 0) return 0;
        if (x > 1) return 1;
        return x;
    }

    function polarToCartesian(cx, cy, r, angleDeg) {
        var rad = (angleDeg - 90) * Math.PI / 180.0;
        return { x: cx + (r * Math.cos(rad)), y: cy + (r * Math.sin(rad)) };
    }

    function describeArc(cx, cy, r, startAngle, endAngle) {
        if (endAngle <= startAngle) endAngle = startAngle + 0.001;
        var start = polarToCartesian(cx, cy, r, endAngle);
        var end = polarToCartesian(cx, cy, r, startAngle);
        var largeArcFlag = (endAngle - startAngle) <= 180 ? "0" : "1";
        return ["M", cx, cy, "L", start.x, start.y, "A", r, r, 0, largeArcFlag, 0, end.x, end.y, "Z"].join(" ");
    }

    function setImageSvg(imgId, svgText) {
        try {
            var img = TcHmi.Controls.get(imgId);
            if (!img) { err(imgId + " non trovato"); return; }

            // Base64 
            var base64 = btoa(unescape(encodeURIComponent(svgText)));
            var dataUrl = "data:image/svg+xml;base64," + base64;

            if (typeof img.setSrc === "function") {
                img.setSrc(dataUrl);
                return;
            }
            if (typeof img.setSource === "function") {
                img.setSource(dataUrl);
                return;
            }
            if (typeof img.setUrl === "function") {
                img.setUrl(dataUrl);
                return;
            }
            if (typeof img.setProperty === "function") {
                img.setProperty("src", dataUrl);
                return;
            }

            // fallback DOM 
            var el = null;
            try { el = img.getElement && img.getElement(); } catch (_) { el = null; }
            if (el) {
                var tag = el.querySelector && el.querySelector("img");
                if (tag) tag.src = dataUrl;
            }
        } catch (e) {
            err("setImageSvg error: " + (e && e.message ? e.message : e));
        }
    }

    function renderDonut(buoni, cattivi) {
        buoni = toInt(buoni);
        cattivi = toInt(cattivi);

        var tot = buoni + cattivi;
        var pctCattivi = (tot > 0) ? Math.round((cattivi / tot) * 100) : 0;
        var pctBuoni = (tot > 0) ? (100 - pctCattivi) : 0;

        setText("TxtTotLife", "Fori Totali (tot): " + tot);
        setText("TxtProdLife", "Fori Produttivi (tot): " + buoni);
        setText("TxtNoProdLife", "Fori Non Produttivi (tot): " + cattivi);
        setText("TxtPctNoProd", "% Non Produttivi: " + pctCattivi + "%");

        try {
            if (tot <= 0) {
                var emptySvg =
                    "<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260' viewBox='0 0 260 260'>" +
                        "<rect x='0' y='0' width='260' height='260' fill='transparent'/>" +
                        "<text x='130' y='120' text-anchor='middle' fill='#111' font-size='18' font-weight='600'>Nessun dato</text>" +
                        "<text x='130' y='145' text-anchor='middle' fill='#666' font-size='13'>In attesa KPI...</text>" +
                    "</svg>";
                setImageSvg("PieDonut", emptySvg);
                return;
            }

            // anche qui, prima di toccare le variabili salva su un blocco note!!!
            var size = 260, cx = 130, cy = 130, r = 110, holeR = 70;
            var cBuoni = "#18a558";
            var cCattivi = "#d7263d";

            var fracBuoni = clamp01(buoni / tot);
            var endBuoni = fracBuoni * 360;

            var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + size + "' height='" + size + "' viewBox='0 0 " + size + " " + size + "'>";

            if (buoni === 0) {
                svg += "<circle cx='" + cx + "' cy='" + cy + "' r='" + r + "' fill='" + cCattivi + "'></circle>";
            } else if (cattivi === 0) {
                svg += "<circle cx='" + cx + "' cy='" + cy + "' r='" + r + "' fill='" + cBuoni + "'></circle>";
            } else {
                var dBuoni = describeArc(cx, cy, r, 0, endBuoni);
                var dCattivi = describeArc(cx, cy, r, endBuoni, 360);
                svg += "<path d='" + dBuoni + "' fill='" + cBuoni + "'></path>";
                svg += "<path d='" + dCattivi + "' fill='" + cCattivi + "'></path>";
            }
            svg += "<circle cx='" + cx + "' cy='" + cy + "' r='" + holeR + "' fill='#ffffff'></circle>";
            svg += "<text x='" + cx + "' y='" + (cy - 6) + "' text-anchor='middle' fill='#111' font-size='16'>Buoni</text>";
            svg += "<text x='" + cx + "' y='" + (cy + 20) + "' text-anchor='middle' fill='#111' font-size='22' font-weight='600'>" + pctBuoni + "%</text>";
            svg += "</svg>";

            setImageSvg("PieDonut", svg);
        } catch (e2) {
            err("renderDonut error: " + (e2 && e2.message ? e2.message : e2));
        }
    }

    function fetchJson(url, cbOk, cbErr) {
        var xhr = new XMLHttpRequest();
        xhr.open("GET", url, true);
        xhr.timeout = 1500;

        xhr.onreadystatechange = function () {
            if (xhr.readyState !== 4) return;

            if (xhr.status >= 200 && xhr.status < 300) {
                try { cbOk(JSON.parse(xhr.responseText)); }
                catch (e) { cbErr("JSON parse error: " + e.message); }
            } else {
                cbErr("HTTP " + xhr.status);
            }
        };

        xhr.ontimeout = function () { cbErr("timeout"); };
        xhr.onerror = function () { cbErr("network error"); };
        xhr.send();
    }

    function tick() {
        try {
            fetchJson(
                SNAPSHOT_URL,
                function (snap) {
                    try {
                        var kpi = (snap && snap.kpi) ? snap.kpi : {};
                        renderDonut(kpi.fori_buoni, kpi.fori_non_produttivi);
                    } catch (e) {
                        err("tick render error: " + (e.message || e));
                    }
                },
                function (e) {
                    err("fetch error: " + e);
                    renderDonut(0, 0);
                    setText("TxtPctNoProd", "Errore: " + e);
                }
            );
        } catch (e2) {
            err("tick fatal: " + (e2.message || e2));
        }
    }

    function start() {
        stop();
        tick();
        timer = setInterval(tick, 500);
        log("Init polling " + SNAPSHOT_URL);
    }

    function stop() {
        if (timer) { clearInterval(timer); timer = null; }
    }

    window.DatiPanel_Init = function () { setTimeout(start, 0); };
    window.DatiPanel_Cleanup = function () { stop(); };

    log("Dati.js caricato (attendo onAttached)");
})();



