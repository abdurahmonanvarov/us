'use client';
import { useEffect, useState } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL;
const som = (n) => `${Number(n).toLocaleString('ru-RU')} so‘m`;
const tg = () => window.Telegram?.WebApp;
const buzz = () => tg()?.HapticFeedback?.selectionChanged();

async function api(path, body) {
  const res = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'x-init-data': tg()?.initData || '' },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

export default function Home() {
  const [packages, setPackages] = useState(null);
  const [pkg, setPkg] = useState(null);
  const [pubgId, setPubgId] = useState('');
  const [order, setOrder] = useState(null);
  const [status, setStatus] = useState('pending');
  const [now, setNow] = useState(0);
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => {
    setError('');
    api('/api/uc-packages').then(setPackages).catch(() => setError('Narxlar yuklanmadi. Qayta urinish uchun shu yerni bosing.'));
  };
  useEffect(() => { tg()?.ready(); tg()?.expand(); load(); }, []);

  useEffect(() => {
    if (!order) return;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => api(`/api/order/${order.orderId}`).then((d) => {
      if (d.status && d.status !== 'pending') {
        setStatus(d.status);
        tg()?.HapticFeedback?.notificationOccurred('success');
      }
    }).catch(() => {}), 4000);
    return () => { clearInterval(clock); clearInterval(poll); };
  }, [order]);

  async function buy() {
    setBusy(true); setError('');
    try {
      const data = await api('/api/create-order', { packageId: pkg.id, pubgId });
      setStatus('pending'); setNow(Date.now()); setOrder(data);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  function copy(key, value) {
    navigator.clipboard.writeText(value).then(() => { setCopied(key); buzz(); });
  }

  const left = order ? Math.max(0, Math.floor((order.expiresAt - now) / 1000)) : 0;
  const valid = /^\d{5,15}$/.test(pubgId);

  return (
    <main>
      <h1>UC do‘koni</h1>

      <h2>PUBG ID</h2>
      <div className="group">
        <input inputMode="numeric" aria-label="PUBG ID" placeholder="Masalan: 5123456789" value={pubgId}
          onChange={(e) => setPubgId(e.target.value.replace(/\D/g, '').slice(0, 15))} />
      </div>

      <h2>UC miqdori</h2>
      <div className="group">
        {!packages && <div className="row sub">Yuklanmoqda…</div>}
        {packages?.map((p) => (
          <button key={p.id} className="row" aria-pressed={pkg?.id === p.id} onClick={() => { setPkg(p); buzz(); }}>
            <b>{p.uc_amount} UC</b>
            <span style={{ display: 'flex', gap: 10 }}>
              <span className="sub">{som(p.price_uzs)}</span>
              <span className="check">{pkg?.id === p.id ? '✓' : ''}</span>
            </span>
          </button>
        ))}
      </div>
      {error && <p className="error" role="alert" onClick={load}>{error}</p>}

      <div className="bar">
        <button className="btn" disabled={!pkg || !valid || busy} onClick={buy}>
          {busy ? 'Yaratilmoqda…' : !valid ? 'PUBG ID kiriting' : !pkg ? 'UC miqdorini tanlang' : `${pkg.uc_amount} UC sotib olish`}
        </button>
      </div>

      {order && (
        <div className="shade">
          <div className="sheet" role="dialog" aria-modal="true">
            <div className="grab" />
            {status !== 'pending' ? (
              <>
                <div className="done">✓</div>
                <p className="center">To‘lov qabul qilindi. UC yuborilgach, bot xabar beradi.</p>
              </>
            ) : left === 0 ? (
              <p className="center">Vaqt tugadi. Pul o‘tkazmang, yangi buyurtma yarating. O‘tkazgan bo‘lsangiz, adminga yozing.</p>
            ) : (
              <>
                <div className="amount">{som(order.amountUzs)}</div>
                <p className="center">Aynan shu summani o‘tkazing. Qolgan vaqt {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
                <div className="group">
                  <button className="row" onClick={() => copy('sum', String(order.amountUzs))}>
                    <span>Summa</span><span className="sub">{copied === 'sum' ? 'Nusxalandi' : 'Nusxalash'}</span>
                  </button>
                  <button className="row" onClick={() => copy('card', order.cardNumber.replace(/\s/g, ''))}>
                    <span>{order.cardNumber}<br /><small className="sub">{order.cardOwner}</small></span>
                    <span className="sub">{copied === 'card' ? 'Nusxalandi' : 'Nusxalash'}</span>
                  </button>
                </div>
                <p className="center">Buyurtma #{order.orderId}. To‘lov kutilmoqda…</p>
              </>
            )}
            <button className="btn" onClick={() => { setOrder(null); setCopied(''); }}>Yopish</button>
          </div>
        </div>
      )}
    </main>
  );
}
