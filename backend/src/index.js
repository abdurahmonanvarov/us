require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { Bot, InlineKeyboard } = require('grammy');
const { pool, initDB } = require('./db');
const { extractAmount, generateUniqueAmount } = require('./payment');

const bot = new Bot(process.env.BOT_TOKEN);
const CHANNEL_ID = Number(process.env.CHANNEL_ID);
const ADMIN_IDS = (process.env.ADMIN_IDS || '').split(',').map(Number).filter(Boolean);
const som = (n) => `${Number(n).toLocaleString('ru-RU')} so'm`;
const saveUser = (u) => pool.query(
  `INSERT INTO users (telegram_id, full_name, username) VALUES ($1,$2,$3)
   ON CONFLICT (telegram_id) DO UPDATE SET full_name=$2, username=$3`, [u.id, u.first_name || '', u.username || '']);
const notify = (id, text, extra) => bot.api.sendMessage(id, text, extra).catch((e) => console.error('[SEND]', e.message));

bot.command('start', async (ctx) => {
  await saveUser(ctx.from);
  await ctx.reply(`Salom, ${ctx.from.first_name}! 👋\nUC sotib oling yoki sotuvdagi akkauntlarni ko'ring.`, {
    reply_markup: new InlineKeyboard().webApp('💎 UC sotib olish', process.env.WEBAPP_URL).row().text('🎮 PUBG akkauntlar', 'accounts'),
  });
});

bot.callbackQuery('accounts', async (ctx) => {
  await ctx.answerCallbackQuery();
  const { rows } = await pool.query(`SELECT * FROM accounts WHERE status='available' ORDER BY created_at DESC LIMIT 10`);
  if (!rows.length) return ctx.reply("Hozircha sotuvda akkaunt yo'q.");
  const list = rows.map((a) =>
    `🔹 ${(a.description || "Tavsif yo'q").slice(0, 80)}\n💰 ${a.price_uzs ? som(a.price_uzs) : 'Kelishiladi'}\n` +
    `https://t.me/c/${String(a.channel_id).replace('-100', '')}/${a.message_id}`);
  await ctx.reply(list.join('\n\n'));
});

// Kanal sinxronizatsiyasi (yangi va tahrirlangan postlar)
bot.on(['channel_post', 'edited_channel_post'], async (ctx) => {
  const post = ctx.msg;
  if (post.chat.id !== CHANNEL_ID) return;
  const text = post.text || post.caption || '';
  if (!text) return;
  const m = text.match(/(\d[\d .,]*)[ ]*(?:so['‘’ʻ`]?m|uzs|сум)/i);
  const price = m ? Number(m[1].replace(/\D/g, '')) : null;
  const status = /sotildi|продано/i.test(text) ? 'sold' : 'available';
  await pool.query(
    `INSERT INTO accounts (channel_id, message_id, description, price_uzs, status) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (channel_id, message_id) DO UPDATE SET description=$3, price_uzs=$4, status=$5`,
    [post.chat.id, post.message_id, text, price, status]);
});

bot.callbackQuery(/^uc_done:(\d+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.from.id)) return ctx.answerCallbackQuery("Ruxsat yo'q");
  const { rows } = await pool.query(
    `UPDATE uc_orders SET status='completed' WHERE id=$1 AND status='paid' RETURNING *`, [ctx.match[1]]);
  if (rows[0]) await notify(rows[0].user_id, `✅ Buyurtma #${rows[0].id}: UC yuborildi (ID: ${rows[0].pubg_id}).`);
  await ctx.answerCallbackQuery(rows[0] ? 'Tasdiqlandi' : 'Allaqachon bajarilgan');
  await ctx.editMessageReplyMarkup();
});
bot.catch((e) => console.error('[BOT]', e.error));

const app = express();
app.use(cors({ origin: process.env.WEBAPP_URL }));
app.use(express.json());
app.use(express.text());
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error('[API]', e);
  res.status(500).json({ error: "Server xatosi. Birozdan so'ng qayta urining." });
});

// Telegram initData imzosini tekshirish: userId ni soxtalashtirib bo'lmaydi
function auth(req, res, next) {
  const p = new URLSearchParams(req.headers['x-init-data'] || '');
  const hash = p.get('hash');
  p.delete('hash');
  const data = [...p].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  const good = crypto.createHmac('sha256', key).update(data).digest('hex');
  if (hash !== good || Date.now() / 1000 - Number(p.get('auth_date')) > 86400)
    return res.status(401).json({ error: 'Ilovani Telegram bot ichidan qayta oching.' });
  req.user = JSON.parse(p.get('user'));
  next();
}

app.get('/', (req, res) => res.send('OK'));
app.get('/api/uc-packages', wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT id, uc_amount, price_uzs FROM uc_packages WHERE is_active ORDER BY uc_amount`);
  res.json(rows);
}));

app.post('/api/create-order', auth, wrap(async (req, res) => {
  const { packageId, pubgId } = req.body || {};
  if (!Number.isInteger(packageId) || !/^\d{5,15}$/.test(pubgId || ''))
    return res.status(400).json({ error: "PUBG ID 5–15 ta raqam bo'lishi kerak." });
  await saveUser(req.user);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(1)'); // bir xil summa berilmasin
    const pkg = (await db.query('SELECT * FROM uc_packages WHERE id=$1 AND is_active', [packageId])).rows[0];
    if (!pkg) { await db.query('ROLLBACK'); return res.status(404).json({ error: 'Paket topilmadi.' }); }
    const amount = await generateUniqueAmount(db, pkg.price_uzs);
    const { rows } = await db.query(
      `INSERT INTO uc_orders (user_id, package_id, pubg_id, base_price, amount_uzs, profit_uzs)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [req.user.id, pkg.id, pubgId, pkg.price_uzs, amount, amount - pkg.midasbuy_cost]);
    await db.query('COMMIT');
    res.json({ orderId: rows[0].id, amountUzs: amount, cardNumber: process.env.PAYMENT_CARD,
      cardOwner: process.env.PAYMENT_CARD_OWNER, expiresAt: Date.now() + 20 * 60000 });
  } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}));

app.get('/api/order/:id', auth, wrap(async (req, res) => {
  const { rows } = await pool.query('SELECT status FROM uc_orders WHERE id=$1 AND user_id=$2',
    [Number(req.params.id) || 0, req.user.id]);
  res.json({ status: rows[0]?.status });
}));

// MacroDroid
app.post('/api/payment-webhook', wrap(async (req, res) => {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || req.headers['x-webhook-secret'] !== secret) return res.status(401).json({ error: "Ruxsat yo'q" });
  const amount = extractAmount(typeof req.body === 'string' ? req.body : req.body?.text);
  if (!amount) return res.json({ ok: false });
  const order = (await pool.query(
    `UPDATE uc_orders SET status='paid' WHERE amount_uzs=$1 AND status='pending'
     AND created_at >= NOW() - INTERVAL '20 minutes' RETURNING *`, [amount])).rows[0];
  if (!order) {
    for (const id of ADMIN_IDS) await notify(id, `⚠️ ${som(amount)} tushdi, mos buyurtma topilmadi. Qo'lda tekshiring.`);
    return res.json({ ok: true, matched: false });
  }
  await notify(order.user_id, `✅ ${som(amount)} to'lovingiz tasdiqlandi. UC tez orada tushiriladi.`);
  for (const id of ADMIN_IDS)
    await notify(id, `💰 Buyurtma #${order.id}\nPUBG ID: ${order.pubg_id}\nSumma: ${som(amount)}\nFoyda: ${som(order.profit_uzs)}`,
      { reply_markup: new InlineKeyboard().text('✅ UC tashlandi', `uc_done:${order.id}`) });
  res.json({ ok: true, matched: true });
}));

initDB().then(() => {
  app.listen(process.env.PORT || 3000, () => console.log('Server ishga tushdi'));
  bot.start();
}).catch((e) => { console.error(e); process.exit(1); });
