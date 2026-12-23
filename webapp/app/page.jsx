"use client";
import { useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL;
const som = (n) => `${Number(n).toLocaleString("ru-RU")} so‘m`;
const tg = () => window.Telegram?.WebApp;
const buzz = () => tg()?.HapticFeedback?.selectionChanged();

// Mobile Legends namuna paketlari (keyinroq backend bazasiga ulash mumkin)
const MLBB_PACKAGES = [
  { id: "ml-86", amount: 86, price_uzs: 19000 },
  { id: "ml-172", amount: 172, price_uzs: 38000 },
  { id: "ml-257", amount: 257, price_uzs: 56000 },
  { id: "ml-429", amount: 429, price_uzs: 94000 },
  { id: "ml-706", amount: 706, price_uzs: 152000 },
  { id: "ml-1412", amount: 1412, price_uzs: 302000 },
];

async function api(path, body) {
  const res = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      "x-init-data": tg()?.initData || "",
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

export default function Home() {
  const [game, setGame] = useState("pubg"); // 'pubg' | 'mlbb'
  const [theme, setTheme] = useState("auto"); // 'auto' | 'light' | 'dark'
  const [packages, setPackages] = useState(null);
  const [pkg, setPkg] = useState(null);

  // PUBG
  const [pubgId, setPubgId] = useState("");
  // MLBB
  const [mlUserId, setMlUserId] = useState("");
  const [mlZoneId, setMlZoneId] = useState("");

  // Nickname tekshirish
  const [nickname, setNickname] = useState(null);
  const [checkingId, setCheckingId] = useState(false);

  const [order, setOrder] = useState(null);
  const [status, setStatus] = useState("pending");
  const [now, setNow] = useState(0);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const isPubg = game === "pubg";
  const valid = isPubg
    ? /^\d{5,15}$/.test(pubgId)
    : /^\d{5,12}$/.test(mlUserId) && /^\d{3,6}$/.test(mlZoneId);

  const load = () => {
    setError("");
    api("/api/uc-packages")
      .then(setPackages)
      .catch(() =>
        setError("Narxlar yuklanmadi. Qayta urinish uchun shu yerni bosing."),
      );
  };

  useEffect(() => {
    tg()?.ready();
    tg()?.expand();
    const saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") {
      setTheme(saved);
      document.documentElement.setAttribute("data-theme", saved);
    } else if (tg()?.colorScheme) {
      setTheme(tg().colorScheme);
      document.documentElement.setAttribute("data-theme", tg().colorScheme);
    }
    load();
  }, []);

  // ID kiritilganda o'yinchi nickname'ini avtomatik tekshirish
  useEffect(() => {
    setNickname(null);
    if (!valid) return;

    const timer = setTimeout(() => {
      setCheckingId(true);
      api("/api/check-id", {
        game,
        userId: isPubg ? pubgId : mlUserId,
        zoneId: isPubg ? undefined : mlZoneId,
      })
        .then((d) => {
          if (d.found && d.nickname) setNickname(d.nickname);
        })
        .catch(() => {})
        .finally(() => setCheckingId(false));
    }, 600);

    return () => clearTimeout(timer);
  }, [game, pubgId, mlUserId, mlZoneId, isPubg, valid]);

  function toggleTheme() {
    const isDark =
      theme === "dark" ||
      (theme === "auto" &&
        window.matchMedia?.("(prefers-color-scheme: dark)").matches);
    const next = isDark ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("theme", next);
    buzz();
  }

  function switchGame(next) {
    setGame(next);
    setPkg(null);
    setNickname(null);
    setError("");
    buzz();
  }

  useEffect(() => {
    if (!order || order.isDemo) return;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(
      () =>
        api(`/api/order/${order.orderId}`)
          .then((d) => {
            if (d.status && d.status !== "pending") {
              setStatus(d.status);
              tg()?.HapticFeedback?.notificationOccurred("success");
            }
          })
          .catch(() => {}),
      4000,
    );
    return () => {
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [order]);

  async function buy() {
    setBusy(true);
    setError("");
    try {
      if (game === "pubg") {
        const data = await api("/api/create-order", {
          packageId: pkg.id,
          pubgId,
        });
        setStatus("pending");
        setNow(Date.now());
        setOrder(data);
      } else {
        setError(
          "MLBB backend jadvali hali ulanmagan — xohlasangiz hozir ulab beraman!",
        );
      }
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  function copy(key, value) {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(key);
      buzz();
    });
  }

  const left = order
    ? Math.max(0, Math.floor((order.expiresAt - now) / 1000))
    : 0;

  const activeList = isPubg ? packages : MLBB_PACKAGES;
  const accent = isPubg ? "var(--tint)" : "var(--tint-ml)";

  return (
    <main style={{ "--accent": accent }}>
      <div className="header">
        <h1>{isPubg ? "UC do‘koni" : "Olmos do‘koni"}</h1>
        <button
          className="theme-btn"
          aria-label="Mavzuni o‘zgartirish"
          onClick={toggleTheme}
        >
          {theme === "dark" ? "☀️" : "🌙"}
        </button>
      </div>

      {/* iOS Segmented Control */}
      <div className="segmented" role="tablist">
        <button
          role="tab"
          aria-selected={isPubg}
          className={`seg-btn ${isPubg ? "active" : ""}`}
          onClick={() => switchGame("pubg")}
        >
          🎮 PUBG UC
        </button>
        <button
          role="tab"
          aria-selected={!isPubg}
          className={`seg-btn ${!isPubg ? "active" : ""}`}
          onClick={() => switchGame("mlbb")}
        >
          💎 MLBB Olmos
        </button>
      </div>

      <h2>{isPubg ? "PUBG ID" : "MLBB User ID va Zone ID"}</h2>
      <div className="group">
        {isPubg ? (
          <input
            inputMode="numeric"
            aria-label="PUBG ID"
            placeholder="Masalan: 5123456789"
            value={pubgId}
            onChange={(e) =>
              setPubgId(e.target.value.replace(/\D/g, "").slice(0, 15))
            }
          />
        ) : (
          <div className="input-row">
            <input
              inputMode="numeric"
              aria-label="User ID"
              placeholder="User ID (12345678)"
              value={mlUserId}
              onChange={(e) =>
                setMlUserId(e.target.value.replace(/\D/g, "").slice(0, 12))
              }
            />
            <input
              inputMode="numeric"
              aria-label="Zone ID"
              placeholder="Zone (1234)"
              value={mlZoneId}
              onChange={(e) =>
                setMlZoneId(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
            />
          </div>
        )}
      </div>

      {/* Nickname natijasi */}
      {checkingId && (
        <p style={{ fontSize: 13, color: "var(--sub)", margin: "6px 14px 0" }}>
          O‘yinchi qidirilmoqda…
        </p>
      )}
      {!checkingId && nickname && (
        <p
          style={{
            fontSize: 14,
            color: "var(--ok)",
            fontWeight: 600,
            margin: "6px 14px 0",
          }}
        >
          ✓ O‘yinchi: {nickname}
        </p>
      )}

      <h2>{isPubg ? "UC miqdori" : "Olmos miqdori"}</h2>
      <div className="group">
        {isPubg && !packages && <div className="row sub">Yuklanmoqda…</div>}
        {activeList?.map((p) => {
          const selected = pkg?.id === p.id;
          const label = isPubg ? `${p.uc_amount} UC` : `${p.amount} Olmos`;
          return (
            <button
              key={p.id}
              className="row"
              aria-pressed={selected}
              onClick={() => {
                setPkg(p);
                buzz();
              }}
            >
              <span className="row-title">
                <span className="badge">{isPubg ? "🪙" : "💎"}</span>
                <b>{label}</b>
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="sub">{som(p.price_uzs)}</span>
                <span className={`check ${selected ? "on" : ""}`}>✓</span>
              </span>
            </button>
          );
        })}
      </div>

      {error && (
        <p className="error" role="alert" onClick={isPubg ? load : undefined}>
          {error}
        </p>
      )}

      <div className="bar">
        <button className="btn" disabled={!pkg || !valid || busy} onClick={buy}>
          {busy
            ? "Yaratilmoqda…"
            : !valid
              ? isPubg
                ? "PUBG ID kiriting"
                : "User ID va Zone ID kiriting"
              : !pkg
                ? isPubg
                  ? "UC miqdorini tanlang"
                  : "Olmos miqdorini tanlang"
                : isPubg
                  ? `${pkg.uc_amount} UC sotib olish`
                  : `${pkg.amount} Olmos sotib olish`}
        </button>
      </div>

      {order && (
        <div className="shade">
          <div className="sheet" role="dialog" aria-modal="true">
            <div className="grab" />
            {status !== "pending" ? (
              <>
                <div className="done">✓</div>
                <p className="center">
                  To‘lov qabul qilindi. UC yuborilgach, bot xabar beradi.
                </p>
              </>
            ) : left === 0 ? (
              <p className="center">
                Vaqt tugadi. Pul o‘tkazmang, yangi buyurtma yarating. O‘tkazgan
                bo‘lsangiz, adminga yozing.
              </p>
            ) : (
              <>
                <div className="amount">{som(order.amountUzs)}</div>
                <p className="center">
                  Aynan shu summani o‘tkazing. Qolgan vaqt{" "}
                  {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                </p>
                <div className="group">
                  <button
                    className="row"
                    onClick={() => copy("sum", String(order.amountUzs))}
                  >
                    <span>Summa</span>
                    <span className="sub">
                      {copied === "sum" ? "Nusxalandi ✓" : "Nusxalash"}
                    </span>
                  </button>
                  <button
                    className="row"
                    onClick={() =>
                      copy("card", order.cardNumber.replace(/\s/g, ""))
                    }
                  >
                    <span>
                      {order.cardNumber}
                      <br />
                      <small className="sub">{order.cardOwner}</small>
                    </span>
                    <span className="sub">
                      {copied === "card" ? "Nusxalandi ✓" : "Nusxalash"}
                    </span>
                  </button>
                </div>
                <p className="center">
                  Buyurtma #{order.orderId}. To‘lov kutilmoqda…
                </p>
              </>
            )}
            <button
              className="btn btn-secondary"
              onClick={() => {
                setOrder(null);
                setCopied("");
              }}
            >
              Yopish
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
