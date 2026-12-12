import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import "./admin-map.css";

const COLORS = [
  "#2f6f63",
  "#73a89a",
  "#c98b2e",
  "#8d9aa5",
  "#a2705a",
  "#6b6259",
  "#c0bebf",
];

const RAD = Math.PI / 180;
const MERC = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const DATA_URL = "/data/egypt-honey-places.json";
const fmt = (n) => n.toLocaleString("en-US");

function downloadCsv(rows, groups, govNames) {
  const head = [
    "الاسم",
    "النوع",
    "الأولوية",
    "المحافظة",
    "المنطقة",
    "العنوان",
    "التليفون",
    "خط العرض",
    "خط الطول",
    "المصدر",
  ];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [head.map(esc).join(",")];
  rows.forEach(({ p }) => {
    lines.push(
      [
        p[0],
        groups[p[1]],
        p[2] === 0 ? "أساسي" : "ثانوي",
        govNames[p[3]],
        p[8],
        p[7],
        p[4],
        p[5],
        p[6],
        "Overture Maps Places 2026-11-18.0",
      ]
        .map(esc)
        .join(",")
    );
  });
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "berna-potential-places.csv";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function MapView({ payload }) {
  const { places, groups, govs } = payload;
  const govNames = useMemo(() => govs.map((g) => g.name), [govs]);

  const [group, setGroup] = useState(-1);
  const [gov, setGov] = useState(-1);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(-1);
  const [hover, setHover] = useState(null);
  const [size, setSize] = useState({ w: 900, h: 540 });

  const boxRef = useRef(null);
  const cardRef = useRef(null);
  const canvasRef = useRef(null);
  const hits = useRef([]);

  const total = places.length;
  const coreTotal = useMemo(
    () => places.filter((p) => p[2] === 0).length,
    [places]
  );
  const govOptions = useMemo(
    () =>
      govNames
        .map((name, index) => ({
          name,
          index,
          core: places.filter((p) => p[3] === index && p[2] === 0).length,
          total: places.filter((p) => p[3] === index).length,
        }))
        .filter((item) => item.total > 0),
    [govNames, places]
  );

  const needle = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    return places
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => {
        if (group !== -1 && p[1] !== group) return false;
        if (gov !== -1 && p[3] !== gov) return false;
        if (!needle) return true;
        return (
          p[0].toLowerCase().includes(needle) ||
          (p[8] && p[8].toLowerCase().includes(needle)) ||
          (p[7] && p[7].toLowerCase().includes(needle)) ||
          (p[4] && p[4].includes(needle))
        );
      });
  }, [places, group, gov, needle]);

  const fit = useCallback(() => {
    let minLon = 999;
    let maxLon = -999;
    let minLat = 99;
    let maxLat = -99;
    const take = (lon, lat) => {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    };

    const scopes = gov === -1 ? govs : [govs[gov]].filter(Boolean);
    scopes.forEach((g) =>
      g.rings.forEach((ring) => ring.forEach(([lon, lat]) => take(lon, lat)))
    );

    if (minLon > maxLon) {
      minLon = 24.6;
      maxLon = 36.9;
      minLat = 22;
      maxLat = 31.7;
    }

    return { minLon, maxLon, minLat, maxLat };
  }, [gov, govs]);

  const project = useCallback(() => {
    const { minLon, maxLon, minLat, maxLat } = fit();
    const pad = 16;
    const w = Math.max(size.w - pad * 2, 50);
    const h = Math.max(size.h - pad * 2, 50);
    const mx0 = MERC(minLat);
    const mx1 = MERC(maxLat);
    const lx0 = minLon * RAD;
    const spanX = maxLon * RAD - lx0 || 1;
    const spanY = mx1 - mx0 || 1;
    const s = Math.min(w / spanX, h / spanY);
    const ox = pad + (w - spanX * s) / 2;
    const oy = pad + (h - spanY * s) / 2;

    return {
      x: (lon) => ox + (lon * RAD - lx0) * s,
      y: (lat) => oy + (mx1 - MERC(lat)) * s,
    };
  }, [fit, size]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    canvas.style.width = `${size.w}px`;
    canvas.style.height = `${size.h}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const pr = project();

    ctx.fillStyle = "#f7f3ec";
    ctx.strokeStyle = "#ded3c2";
    ctx.lineWidth = 1;

    govs.forEach((g, i) => {
      const dim = gov !== -1 && gov !== i;
      ctx.globalAlpha = dim ? 0.35 : 1;
      g.rings.forEach((ring) => {
        if (ring.length < 3) return;
        ctx.beginPath();
        ring.forEach(([lon, lat], k) => {
          const px = pr.x(lon);
          const py = pr.y(lat);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    });

    ctx.globalAlpha = 1;

    const drawn = [];
    const rCore = gov === -1 ? 2.6 : 3.4;
    const rOther = gov === -1 ? 1.6 : 2.4;

    filtered.forEach(({ p, i }) => {
      const x = pr.x(p[6]);
      const y = pr.y(p[5]);
      if (x < -20 || y < -20 || x > size.w + 20 || y > size.h + 20) return;
      drawn.push({ x, y, i });
      ctx.beginPath();
      ctx.fillStyle = COLORS[p[1]] || "#585254";
      ctx.globalAlpha = p[2] === 0 ? 0.95 : 0.55;
      ctx.arc(x, y, p[2] === 0 ? rCore : rOther, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.globalAlpha = 1;
    hits.current = drawn;

    if (picked >= 0) {
      const p = places[picked];
      ctx.beginPath();
      ctx.strokeStyle = "#251f21";
      ctx.lineWidth = 2;
      ctx.arc(pr.x(p[6]), pr.y(p[5]), 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [filtered, gov, govs, picked, places, project, size]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.clientWidth;
      const h = w < 620 ? Math.round(w * 0.98) : Math.round(Math.min(w * 0.8, 760));
      setSize({ w, h });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const findAt = (cx, cy, radius) => {
    let best = -1;
    let bestDistance = radius * radius;
    hits.current.forEach((h) => {
      const d = (h.x - cx) * (h.x - cx) + (h.y - cy) * (h.y - cy);
      if (d < bestDistance) {
        bestDistance = d;
        best = h.i;
      }
    });
    return best;
  };

  const handleMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    const i = findAt(mx, my, 12);
    setHover(i >= 0 ? { x: mx, y: my, i } : null);
  };

  const handleClick = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const i = findAt(
      event.clientX - rect.left,
      event.clientY - rect.top,
      16
    );
    if (i >= 0) setPicked(i);
  };

  useEffect(() => {
    if (picked >= 0 && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [picked]);

  const place = picked >= 0 ? places[picked] : null;
  const coreShown = filtered.filter(({ p }) => p[2] === 0).length;

  return (
    <main className="admin-orders-page" dir="rtl">
      <div className="container">
        <div className="admin-map-head">
          <div>
            <h1>خريطة التوزيع</h1>
            <p>
              {fmt(total)} مكان محتمل للتوزيع في {govOptions.length} محافظة، منهم{" "}
              {fmt(coreTotal)} أساسي. دي أماكن محتملة من قواعد بيانات مفتوحة، مش موزعين مؤكدين. اختار محافظة أو نوع المكان، أو دوّر بالاسم.
            </p>
          </div>
          <button
            type="button"
            className="admin-map-export"
            onClick={() => downloadCsv(filtered, groups, govNames)}
            disabled={filtered.length === 0}
          >
            ⬇️ تنزيل الظاهر CSV ({fmt(filtered.length)})
          </button>
        </div>

        <div className="admin-map-filters">
          <label className="admin-map-search">
            <span>🔎 دوّر</span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPicked(-1);
              }}
              placeholder="اسم المحل أو المنطقة أو رقم التليفون"
            />
          </label>

          <div className="admin-map-chips" role="group" aria-label="فلتر النوع">
            <button
              type="button"
              className={group === -1 ? "admin-map-chip is-on" : "admin-map-chip"}
              onClick={() => {
                setGroup(-1);
                setPicked(-1);
              }}
            >
              كل الأنواع
            </button>
            {groups.map((name, i) => (
              <button
                key={name}
                type="button"
                className={group === i ? "admin-map-chip is-on" : "admin-map-chip"}
                onClick={() => {
                  setGroup(i);
                  setPicked(-1);
                }}
              >
                <span className="admin-map-dot" style={{ background: COLORS[i] }} />
                {name}
              </button>
            ))}
          </div>

          <div className="admin-map-chips" role="group" aria-label="فلتر المحافظة">
            <button
              type="button"
              className={gov === -1 ? "admin-map-chip is-on" : "admin-map-chip"}
              onClick={() => {
                setGov(-1);
                setPicked(-1);
              }}
            >
              كل المحافظات
            </button>
            {govOptions.map((item) => (
              <button
                key={item.name}
                type="button"
                className={
                  gov === item.index ? "admin-map-chip is-on" : "admin-map-chip"
                }
                onClick={() => {
                  setGov(item.index);
                  setPicked(-1);
                }}
              >
                {item.name}
                <span className="admin-map-count">{fmt(item.core)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="admin-map-box" ref={boxRef}>
          <canvas
            ref={canvasRef}
            className="admin-map-canvas"
            onMouseMove={handleMove}
            onMouseLeave={() => setHover(null)}
            onClick={handleClick}
            aria-label="خريطة مصر مع أماكن التوزيع"
          />
          {hover ? (
            <div
              className="admin-map-tip"
              style={{
                left: Math.min(hover.x + 12, size.w - 210),
                top: Math.max(hover.y - 42, 4),
              }}
            >
              <b>{places[hover.i][0]}</b>
              <span>
                {groups[places[hover.i][1]]} · {govNames[places[hover.i][3]]}
              </span>
            </div>
          ) : null}
        </div>

        <p className="admin-map-status">
          الظاهر <b>{fmt(filtered.length)}</b> من {fmt(total)} مكان محتمل، فيهم{" "}
          {fmt(coreShown)} أساسي
          {gov !== -1 ? ` — ${govNames[gov]}` : ""}. النقطة الكبيرة الغامقة = مكان
          أساسي، الصغيرة الباهتة = ثانوي (صيدلية أو مول أو مخبز).
        </p>

        {place ? (
          <div className="admin-map-card" ref={cardRef}>
            <div className="admin-map-card-top">
              <span
                className="admin-map-dot"
                style={{ background: COLORS[place[1]] }}
              />
              <b>{place[0]}</b>
              <button
                type="button"
                className="admin-map-close"
                onClick={() => setPicked(-1)}
                aria-label="إغلاق"
              >
                ×
              </button>
            </div>
            <div className="admin-map-row">
              <span>النوع</span>
              <span>
                {groups[place[1]]}
                {place[2] === 0 ? " · أساسي" : " · ثانوي"}
              </span>
            </div>
            <div className="admin-map-row">
              <span>المحافظة</span>
              <span>{govNames[place[3]]}</span>
            </div>
            {place[8] ? (
              <div className="admin-map-row">
                <span>المنطقة</span>
                <span>{place[8]}</span>
              </div>
            ) : null}
            {place[7] ? (
              <div className="admin-map-row">
                <span>العنوان</span>
                <span>{place[7]}</span>
              </div>
            ) : null}
            {place[4] ? (
              <div className="admin-map-row">
                <span>التليفون</span>
                <span dir="ltr">{place[4]}</span>
              </div>
            ) : null}
            <div className="admin-map-row">
              <span>المصدر</span>
              <span>Overture Maps 2026-11-18.0</span>
            </div>
          </div>
        ) : (
          <p className="admin-map-hint">
            دوس على أي نقطة تشوف اسم المحل ونوعه وتليفونه. المكان المحتمل مش موزّع مؤكد لحد ما يتكلم معاه حد.
          </p>
        )}

        <p className="admin-map-note">
          دي أماكن محتملة للتوزيع من قواعد بيانات مفتوحة، مش موزعين مؤكدين ومش
          عملاء: مفيش تحقق إن المحل شغال أو بيبيع عسل، ومفيش بيانات مبيعات.
          الأماكن من طبقة Overture Places بس (من غير طبقة OpenStreetMap للأماكن)،
          فهي تغطية مش حصر: القاهرة والجيزة والإسكندرية فيهم بيانات أكتر من الصعيد
          وسيناء. الصيدليات مش فرص توزيع.
        </p>

        <div className="admin-map-attr">
          <b>المصدر والتراخيص</b>
          <ul>
            <li>
              الأماكن: Overture Maps Places، إصدار 2026-11-18.0. مكوّناتها بتراخيص
              مختلفة: بيانات من Meta وMicrosoft وPinMeTo وKrick وRenderSEO وDAC
              وBrightQuery وBirdeye وUberall وOpenTravel (CDLA Permissive 2.0)،
              وFoursquare (Apache 2.0 — Copyright 2024 Foursquare Labs, Inc. All
              rights reserved، مع NOTICE الخاص بيهم)، وAllThePlaces (CC0 1.0).
            </li>
            <li>
              حدود المحافظات: طبقة Overture Divisions، ترخيصها ODbL وفيها
              © OpenStreetMap contributors وgeoBoundaries (CC BY 4.0).
            </li>
            <li>
              التفاصيل الكاملة للإسناد:{" "}
              <a
                href="https://docs.overturemaps.org/attribution/"
                target="_blank"
                rel="noreferrer"
              >
                docs.overturemaps.org/attribution
              </a>
            </li>
          </ul>
        </div>
      </div>
    </main>
  );
}

export default function AdminMap() {
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;

    fetch(DATA_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((json) => {
        if (alive) setPayload(json);
      })
      .catch((err) => {
        if (alive) setError(err.message || "خطأ غير معروف");
      });

    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <main className="admin-orders-page" dir="rtl">
        <div className="container">
          <div className="admin-empty">
            <div>⚠️</div>
            <h2>تعذر تحميل بيانات الخريطة</h2>
            <p>{error}</p>
          </div>
        </div>
      </main>
    );
  }

  if (!payload) {
    return (
      <main className="admin-orders-page" dir="rtl">
        <div className="container">
          <div className="admin-empty">
            <div>⏳</div>
            <h2>جاري تحميل الخريطة...</h2>
            <p>بيتم تحميل أماكن التوزيع.</p>
          </div>
        </div>
      </main>
    );
  }

  return <MapView payload={payload} />;
}
