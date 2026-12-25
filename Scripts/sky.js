// Sun and moon in the blue band, placed from the visitor's time zone. Positions use the standard
// low-precision formulas (Astronomy Answers / NOAA), good to well under a degree.
var Sky = (function () {
    var PI = Math.PI, rad = PI / 180, e = rad * 23.4397;
    var DAY = [20, 61, 92], NIGHT = [15, 44, 69];
    var el = null;

    // days since J2000.0 (1 Jan 2000, 12:00 UTC)
    function days(date) { return date.valueOf() / 864e5 - 10957.5; }

    function rightAscension(l, b) { return Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)); }
    function declination(l, b) { return Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l)); }
    function siderealTime(d, lng) { return rad * (280.16 + 360.9856235 * d + lng); }

    function sunCoords(d) {
        var M = rad * (357.5291 + 0.98560028 * d);
        var C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
        var L = M + C + rad * 102.9372 + PI;
        return { ra: rightAscension(L, 0), dec: declination(L, 0) };
    }

    function moonCoords(d) {
        var L = rad * (218.316 + 13.176396 * d);
        var M = rad * (134.963 + 13.064993 * d);
        var F = rad * (93.272 + 13.22935 * d);
        var l = L + rad * 6.289 * Math.sin(M);
        var b = rad * 5.128 * Math.sin(F);
        return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
    }

    // altitude, and how far the body is between rising (0) and setting (1)
    function arc(c, d, lat, lng, h0) {
        var phi = rad * lat;
        var H = siderealTime(d, lng) - c.ra;
        H = Math.atan2(Math.sin(H), Math.cos(H));
        var alt = Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
        // hour angle at which the body crosses the horizon (pi: never sets, 0: never rises)
        var cosH0 = (Math.sin(rad * h0) - Math.sin(phi) * Math.sin(c.dec)) / (Math.cos(phi) * Math.cos(c.dec));
        var H0 = cosH0 <= -1 ? PI : cosH0 >= 1 ? 0 : Math.acos(cosH0);
        return {
            alt: alt / rad,
            H: H,
            up: Math.abs(H) < H0,
            progress: H0 > 0 ? (H + H0) / (2 * H0) : null,
            noonAlt: 90 - Math.abs(lat - c.dec / rad)
        };
    }

    function moonPhase(d, m) {
        var s = sunCoords(d), sdist = 149598000;
        var phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
        var inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
        var angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra),
            Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
        return 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / PI;
    }

    function state(date, lat, lng) {
        var d = days(date);
        var sun = arc(sunCoords(d), d, lat, lng, -0.833);
        var mc = moonCoords(d);
        var moon = arc(mc, d, lat, lng, 0.125);
        moon.phase = moonPhase(d, mc);
        return { sun: sun, moon: moon, night: !sun.up };
    }

    // lit part of the moon as a path around (0,0); waxing moons are lit on the right in the north
    function moonPath(r, phase, south) {
        var k = Math.cos(2 * PI * phase);
        var rx = (Math.abs(k) * r).toFixed(2);
        var right = (phase < 0.5) !== south;
        var outer = right ? 1 : 0;
        var inner = k > 0 ? 1 - outer : outer;
        return 'M0,' + (-r) + 'A' + r + ',' + r + ' 0 0 ' + outer + ' 0,' + r +
            'A' + rx + ',' + r + ' 0 0 ' + inner + ' 0,' + (-r) + 'Z';
    }

    // the visitor's rough position from their time zone, so no permission prompt is needed
    function here() {
        var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        var c = window.TZ_COORDS && TZ_COORDS[tz];
        if (c) return { lat: c[0], lng: c[1] };
        // unknown zone: longitude from the standard UTC offset, hemisphere from when clocks change
        var y = new Date().getFullYear();
        var jan = new Date(y, 0, 1).getTimezoneOffset(), jul = new Date(y, 6, 1).getTimezoneOffset();
        return { lat: jan > jul ? 40 : jan < jul ? -35 : 15, lng: -Math.max(jan, jul) / 4 };
    }

    function clamp(x) { return Math.max(0, Math.min(1, x)); }
    function mix(a, b, t) { return 'rgb(' + a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }).join(',') + ')'; }

    function setup() {
        var svg = document.querySelector('.band-rings-anchor svg');
        var rings = svg.querySelector('.rings');
        var lit = rings.cloneNode(true);
        lit.setAttribute('class', 'rings-lit');
        lit.setAttribute('mask', 'url(#sky-mask)');
        rings.parentNode.insertBefore(lit, rings.nextSibling);
        el = {
            band: document.querySelector('.band'),
            head: document.querySelector('.site-head'),
            svg: svg,
            lit: lit,
            spot: document.getElementById('sky-spot'),
            body: document.getElementById('sky-body'),
            halo: document.getElementById('sky-halo'),
            sun: document.getElementById('sky-sun'),
            moon: document.getElementById('sky-moon'),
            moonLit: document.getElementById('sky-moon-lit'),
            sunEdge: document.querySelector('#sky-sun-face stop:last-child'),
            phone: window.matchMedia('(max-width: 820px)')
        };
    }

    // the inner ring when the noon sun is low (winter), the dotted ring otherwise, if it fits the band
    function ringRadius(noonAlt, room) {
        var rings = el.phone.matches || noonAlt < 35 ? [172] : [226, 172];
        for (var i = 0; i < rings.length; i++) if (rings[i] <= room) return rings[i];
        return Math.min(172, room);
    }

    function draw(date, lat, lng) {
        if (!el) setup();
        var s = state(date, lat, lng);
        var a = s.sun.alt;
        var body = s.night ? s.moon : s.sun;
        var p = s.night && !s.moon.up ? null : body.progress;

        // room for the ring: both ends on screen, and its top below the header
        var box = el.svg.getBoundingClientRect(), band = el.band.getBoundingClientRect();
        var cx = box.left + 600;
        var room = Math.min(cx - band.left - 6, band.right - cx - 6, band.bottom - el.head.getBoundingClientRect().bottom - 16);
        var r = ringRadius(body.noonAlt, room);

        // facing the sun, it crosses left to right in the north and right to left in the south
        var dir = lat < 0 ? -1 : 1;
        var x = 600, y = 600;
        if (p !== null) {
            x = 600 + dir * r * Math.cos(PI * (1 - p));
            y = 600 - r * Math.sin(PI * (1 - p));
        }
        el.body.style.display = p === null ? 'none' : '';
        el.body.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')');
        el.spot.setAttribute('cx', x.toFixed(1));
        el.spot.setAttribute('cy', y.toFixed(1));
        el.lit.style.opacity = p === null ? 0 : 1;
        el.sun.style.display = s.night ? 'none' : '';
        el.moon.style.display = s.night ? '' : 'none';

        document.documentElement.classList.toggle('night', s.night);

        // a deeper, larger sun near the horizon
        var low = s.night ? 0 : clamp(1 - a / 15);
        el.sunEdge.setAttribute('stop-color', mix([224, 122, 87], [214, 86, 52], low));
        el.halo.setAttribute('r', (34 * (1 + 0.6 * low)).toFixed(1));
        el.halo.setAttribute('fill', s.night ? 'url(#sky-glow-moon)' : 'url(#sky-glow-sun)');
        if (s.night) el.moonLit.setAttribute('d', moonPath(7.5, s.moon.phase, lat < 0));

        // band fades from day blue (sun above 4°) to night blue (sun below -8°), and stars come out
        el.band.style.setProperty('--band-bg', mix(DAY, NIGHT, clamp((4 - a) / 12)));
        el.band.style.setProperty('--stars', clamp((-a - 2) / 10).toFixed(2));

        // warm light on the horizon where the sun is rising or has just set
        var glow = a >= 0 ? clamp(1 - a / 12) : clamp(1 + a / 8);
        var footX = s.night ? 600 + (s.sun.H > 0 ? dir : -dir) * ringRadius(s.sun.noonAlt, room) : x;
        el.band.style.setProperty('--glow', glow.toFixed(2));
        el.band.style.setProperty('--glow-x', (box.left - band.left + footX).toFixed(0) + 'px');
    }

    return { state: state, draw: draw, here: here };
})();

(function () {
    var loc = Sky.here();
    var root = document.documentElement, fadeTimer = null;
    // set night before the first paint, so the band never flashes day blue after dark
    root.classList.toggle('night', Sky.state(new Date(), loc.lat, loc.lng).night);
    // page colours fade only while the device switches between light and dark, so hovers stay instant
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
        root.classList.add('theme-fade');
        clearTimeout(fadeTimer);
        fadeTimer = setTimeout(function () { root.classList.remove('theme-fade'); }, 1000);
    });
    document.addEventListener('DOMContentLoaded', function () {
        function tick() { Sky.draw(new Date(), loc.lat, loc.lng); }
        tick();
        setInterval(tick, 60000);
        window.addEventListener('resize', tick);
    });
})();
