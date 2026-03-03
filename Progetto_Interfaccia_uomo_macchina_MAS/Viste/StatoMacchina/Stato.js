(function () {
    "use strict";

    var SNAPSHOT_URL = "http://192.168.1.142:8000/snapshot";

    var timer = null;
    var lastConnected = null;

    function log(m) { try { TcHmi.Log.info("[STATO] " + m); } catch (_) {} }
    function err(m) { try { TcHmi.Log.error("[STATO] " + m); } catch (_) {} }

    function colorToRgba(color) {
        switch (String(color || "").toLowerCase()) {
            case "green":  return "rgba(24,165,88,1)";
            case "yellow": return "rgba(242,195,0,1)";
            case "gray":   return "rgba(128,128,128,1)";
            case "red":
            default:       return "rgba(215,38,61,1)";
        }
    }

    function setLampColor(colorName) {
        var rgba = colorToRgba(colorName);
        var lamp = TcHmi.Controls.get("Lamp");
        if (!lamp) { err("Lamp non trovato"); return; }

        var ok = false;

        //Rectanglefill-color 
        try {
            if (typeof lamp.setFillColor === "function") {
                lamp.setFillColor({ color: rgba });
                ok = true;
            }
        } catch (_) {}

        try {
            if (!ok && typeof lamp.setBackgroundColor === "function") {
                lamp.setBackgroundColor({ color: rgba });
                ok = true;
            }
        } catch (_) {}

        // fallback DOM
        if (!ok) {
            try {
                var el = lamp.getElement && lamp.getElement();
                if (el) {
                    el.style.backgroundColor = rgba;
                    el.style.borderColor = rgba;
                    ok = true;
                }
            } catch (_) {}
        }

        if (!ok) err("Impossibile settare colore lamp (API non trovata)");
    }

    function setText(id, txt) {
        var c = TcHmi.Controls.get(id);
        if (!c) return;
        try { c.setText(String(txt)); } catch (_) {}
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

    //semaforo numerico 
    function semaforoToUi(sema) {
        var code = (sema && sema.code !== undefined && sema.code !== null) ? Number(sema.code) : null;
        var modo = (sema && sema.modo_operativo !== undefined && sema.modo_operativo !== null) ? Number(sema.modo_operativo) : null;
        var inProd = (sema && sema.in_production !== undefined) ? sema.in_production : null;

        // fallback
        if (code === null || isNaN(code)) {
            if (modo === 3) code = 4;        // allarme
            else if (modo === 2) code = 3;   // in automatico (se non hai in_production nel backend, lo faccio verde fisso)
            else if (modo === 1) code = 1;   // selezione automatico
            else if (modo === 0) code = 0;   // fermo
            else code = -1;
        }

        // -1 dati mancanti
        //  0 fermo
        //  1 selezione automatico
        //  2 automatico non in produzione
        //  3 automatico in produzione
        //  4 allarme
        switch (code) {
            case 4:
                return { color: "green",    desc: "Allarme (selettore automatico)" };
            case 3:
                return { color: "green",  desc: "Automatico - in produzione" };
            case 2:
                return { color: "yellow", desc: "Automatico - non in produzione" };
            case 1:
                return { color: "gray",   desc: "Selezione automatico" };
            case 0:
                return { color: "red",   desc: "Fermo / Manuale" };
            default:
                //ho messo green anche per allarme perchè d'inverno un sensore va in errore con la temperatura, ma la macchina è in produzione
                if (modo === 2 && inProd === true)  return { color: "green",  desc: "Automatico - in produzione" };
                if (modo === 2)                     return { color: "yellow", desc: "Automatico - non in produzione" };
                if (modo === 1)                     return { color: "gray",   desc: "Selezione automatico" };
                if (modo === 3)                     return { color: "green",    desc: "Allarme (selettore automatico)" };(function () {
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
                        var c = TcHmi.Controls.get(id);
                        if (!c) return;
                        try { c.setText(String(txt)); } catch (_) { }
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

                    function setSvgBackgroundOnRect(rectId, svgText) {
                        var host = TcHmi.Controls.get(rectId);
                        if (!host) { err(rectId + " non trovato"); return; }

                        var el = null;
                        try { el = host.getElement && host.getElement(); } catch (_) { el = null; }
                        if (!el) { err(rectId + ".getElement() nullo"); return; }

                        var encoded = encodeURIComponent(svgText)
                            .replace(/'/g, "%27")
                            .replace(/"/g, "%22");

                        var dataUrl = "url(\"data:image/svg+xml;charset=utf-8," + encoded + "\")";

                        el.style.backgroundImage = dataUrl;
                        el.style.backgroundRepeat = "no-repeat";
                        el.style.backgroundPosition = "center center";
                        el.style.backgroundSize = "contain";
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

                        if (tot <= 0) {
                            var emptySvg =
                                "<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260' viewBox='0 0 260 260'>" +
                                    "<rect x='0' y='0' width='260' height='260' fill='transparent'/>" +
                                    "<text x='130' y='120' text-anchor='middle' fill='#111' font-size='18' font-weight='600'>Nessun dato</text>" +
                                    "<text x='130' y='145' text-anchor='middle' fill='#666' font-size='13'>In attesa KPI...</text>" +
                                "</svg>";
                            setSvgBackgroundOnRect("PieDonut", emptySvg);
                            return;
                        }

                        //Prima di smanovrare con le variabili devo salvare una copia su blocco note!!!!!!!!!!!!!!!
                        var size = 260;
                        var cx = 130, cy = 130, r = 110;
                        var holeR = 70;

                        var cBuoni = "#18a558";
                        var cCattivi = "#d7263d";

                        var fracBuoni = clamp01(buoni / tot);
                        var angleBuoni = fracBuoni * 360;

                        var startAngle = 0;
                        var endBuoni = startAngle + angleBuoni;

                        var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + size + "' height='" + size + "' viewBox='0 0 " + size + " " + size + "'>";

                        if (buoni === 0) {
                            svg += "<circle cx='" + cx + "' cy='" + cy + "' r='" + r + "' fill='" + cCattivi + "'></circle>";
                        } else if (cattivi === 0) {
                            svg += "<circle cx='" + cx + "' cy='" + cy + "' r='" + r + "' fill='" + cBuoni + "'></circle>";
                        } else {
                            var dBuoni = describeArc(cx, cy, r, startAngle, endBuoni);
                            var dCattivi = describeArc(cx, cy, r, endBuoni, 360);
                            svg += "<path d='" + dBuoni + "' fill='" + cBuoni + "'></path>";
                            svg += "<path d='" + dCattivi + "' fill='" + cCattivi + "'></path>";
                        }

                        // foro centrale e testo
                        svg += "<circle cx='" + cx + "' cy='" + cy + "' r='" + holeR + "' fill='#ffffff'></circle>";
                        svg += "<text x='" + cx + "' y='" + (cy - 6) + "' text-anchor='middle' fill='#111' font-size='16'>Buoni</text>";
                        svg += "<text x='" + cx + "' y='" + (cy + 20) + "' text-anchor='middle' fill='#111' font-size='22' font-weight='600'>" + pctBuoni + "%</text>";
                        svg += "</svg>";

                        setSvgBackgroundOnRect("PieDonut", svg);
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
                        fetchJson(
                            SNAPSHOT_URL,
                            function (snap) {
                                var kpi = snap.kpi || {};
                                renderDonut(kpi.fori_buoni, kpi.fori_non_produttivi);
                            },
                            function (e) {
                                renderDonut(0, 0);
                                setText("TxtPctNoProd", "Errore: " + e);
                            }
                        );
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

                return { color: "gray",   desc: "Dati mancanti" };
        }
    }

    function render(snapshot) {
        var connected = !!snapshot.connected;
        var sema = snapshot.semaforo || {};

        setText("TxtModo", "ModoOperativo: " + (sema.modo_operativo ?? "-"));

        if (!connected) {
            setLampColor("red");
            setText("TxtModoDesc", "Stato: offline");
            return;
        }

        var ui = semaforoToUi(sema);
        setLampColor(ui.color);
        setText("TxtModoDesc", "Stato: " + ui.desc);

        if (lastConnected !== connected) {
            log("connected=" + connected);
            lastConnected = connected;
        }
    }

    function tick() {
        fetchJson(
            SNAPSHOT_URL,
            function (snap) { render(snap); },
            function (e) {
                setLampColor("red");
                setText("TxtModoDesc", "Stato: offline (" + e + ")");
            }
        );
    }

    function start() {
        setLampColor("red");
        setText("TxtModoDesc", "Stato: offline");

        stop();
        tick();
        timer = setInterval(tick, 500);
        log("Init polling " + SNAPSHOT_URL);
    }

    function stop() {
        if (timer) { clearInterval(timer); timer = null; }
    }

    window.StatoPanel_Init = function () { setTimeout(start, 0); };
    window.StatoPanel_Cleanup = function () { stop(); };

    log("Stato.js caricato (attendo onAttached)");
})();






