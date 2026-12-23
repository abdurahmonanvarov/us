require("dotenv").config();
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const { Bot, InlineKeyboard } = require("grammy");
const { pool, initDB } = require("./db");
const { extractAmount, generateUniqueAmount } = require("./payment");

const bot = new Bot(process.env.BOT_TOKEN);
const CHANNEL_ID = Number(process.env.CHANNEL_ID);
const ADMIN_IDS = (process.env.ADMIN_IDS || "")
  .split(",")
  .map(Number)
  .filter(Boolean);
const som = (n) => `${Number(n).toLocaleString("ru-RU")} so'm`;

// Dinamik narx oraliqlari (faqat ichida akkaunt borlari ko'rsatiladi)
const PRICE_RANGES = [
  { label: "💵 100 ming gacha", min: 0, max: 100000 },
  { label: "💵 100 – 200 ming", min: 100001, max: 200000 },
  { label: "💵 200 – 300 ming", min: 200001, max: 300000 },
  { label: "💵 300 – 500 ming", min: 300001, max: 500000 },
  { label: "💵 500 – 700 ming", min: 500001, max: 700000 },
  { label: "💵 700 ming – 1 mln", min: 700001, max: 1000000 },
  { label: "💎 1 – 1.5 mln", min: 1000001, max: 1500000 },
  { label: "👑 1.5 mln dan yuqori", min: 1500001, max: 999999999 },
];

const saveUser = (u) =>
  pool.query(
    `INSERT INTO users (telegram_id, full_name, username) VALUES ($1,$2,$3)
     ON CONFLICT (telegram_id) DO UPDATE SET full_name=$2, username=$3`,
    [u.id, u.first_name || "", u.username || ""],
  );
const notify = (id, text, extra) =>
  bot.api
    .sendMessage(id, text, extra)
    .catch((e) => console.error("[SEND]", e.message));

bot.command("start", async (ctx) => {
  await saveUser(ctx.from);
  await ctx.reply(
    `Salom, ${ctx.from.first_name}! 👋\nPastdagi <b>💎 Do‘kon</b> tugmasi orqali UC va Olmos sotib oling yoki sotuvdagi akkauntlarni ko‘ring.`,
    {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard()
        .webApp("💎 UC / Olmos sotib olish", process.env.WEBAPP_URL)
        .row()
        .text("🎮 PUBG akkauntlar", "accounts"),
    },
  );
});

// 1. Dinamik byudjet tanlash menyusi (faqat mavjud narxlar chiqadi)
bot.callbackQuery("accounts", async (ctx) => {
  await ctx.answerCallbackQuery();

  const { rows } = await pool.query(
    `SELECT price_uzs FROM accounts
     WHERE status = 'available' AND price_uzs IS NOT NULL`,
  );

  if (!rows.length) {
    return ctx
      .editMessageText(
        "😔 Hozircha sotuvda akkaunt yo‘q. Keyinroq qaytib keling.",
      )
      .catch(() => {});
  }

  const prices = rows.map((r) => Number(r.price_uzs));
  const kb = new InlineKeyboard();
  let addedInRow = 0;

  for (const r of PRICE_RANGES) {
    const count = prices.filter((p) => p >= r.min && p <= r.max).length;
    if (count > 0) {
      kb.text(`${r.label} (${count})`, `budget:${r.min}:${r.max}`);
      addedInRow++;
      if (addedInRow % 2 === 0) kb.row();
    }
  }

  if (addedInRow % 2 !== 0) kb.row();
  kb.text(`📋 Barchasini ko‘rish (${prices.length} ta)`, "budget:0:999999999");

  await ctx
    .editMessageText(
      "💰 <b>Byudjetingizni tanlang:</b>\n<i>Faqat hozir sotuvda bor narxlar ko‘rsatilgan.</i>",
      {
        parse_mode: "HTML",
        reply_markup: kb,
      },
    )
    .catch(() => {});
});

// 2. Tanlangan byudjet bo'yicha akkauntlarni (video va rasmlari bilan) yuborish
bot.callbackQuery(/^budget:(\d+):(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const min = Number(ctx.match[1]);
  const max = Number(ctx.match[2]);

  const { rows } = await pool.query(
    `SELECT * FROM accounts
     WHERE status = 'available'
       AND price_uzs IS NOT NULL
       AND price_uzs >= $1
       AND price_uzs <= $2
     ORDER BY price_uzs ASC
     LIMIT 10`,
    [min, max],
  );

  const backKb = new InlineKeyboard().text(
    "🔙 Boshqa narx tanlash",
    "accounts",
  );

  if (!rows.length) {
    return ctx
      .editMessageText(
        `Bu narx oralig‘ida (${som(min)} – ${max >= 999999999 ? "cheksiz" : som(max)}) hozircha sotuvda akkaunt yo‘q.`,
        { reply_markup: backKb },
      )
      .catch(() => {});
  }

  await ctx.reply(
    `🔎 Topilgan akkauntlar: <b>${rows.length} ta</b> (${som(min)} – ${max >= 999999999 ? "cheksiz" : som(max)}):`,
    { parse_mode: "HTML" },
  );

  // Kanaldan postni xuddi o'zidek (video, rasm, matn) ko'chirib yuborish
  for (const a of rows) {
    try {
      await ctx.api.copyMessage(ctx.chat.id, a.channel_id, a.message_id);
    } catch (e) {
      // Agar post kanaldan o'chirilgan bo'lsa, xato bermasdan keyingisiga o'tadi
      console.error("[COPY]", a.message_id, e.message);
    }
  }

  await ctx.reply("Yana boshqa narxda qidirishni xohlaysizmi?", {
    reply_markup: backKb,
  });
});

// Kanal sinxronizatsiyasi (yangi va tahrirlangan postlar)
bot.on(["channel_post", "edited_channel_post"], async (ctx) => {
  const post = ctx.msg;
  if (post.chat.id !== CHANNEL_ID) return;
  const text = post.text || post.caption || "";
  if (!text) return;
  const m = text.match(/(\d[\d .,]*)[ ]*(?:so['‘’ʻ`]?m|uzs|сум)/i);
  const price = m ? Number(m[1].replace(/\D/g, "")) : null;
  const status = /sotildi|продано/i.test(text) ? "sold" : "available";
  await pool.query(
    `INSERT INTO accounts (channel_id, message_id, description, price_uzs, status) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (channel_id, message_id) DO UPDATE SET description=$3, price_uzs=$4, status=$5`,
    [post.chat.id, post.message_id, text, price, status],
  );
});

bot.callbackQuery(/^uc_done:(\d+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.from.id))
    return ctx.answerCallbackQuery("Ruxsat yo'q");
  const { rows } = await pool.query(
    `UPDATE uc_orders SET status='completed' WHERE id=$1 AND status='paid' RETURNING *`,
    [ctx.match[1]],
  );
  if (rows[0])
    await notify(
      rows[0].user_id,
      `✅ Buyurtma #${rows[0].id}: UC yuborildi (ID: ${rows[0].pubg_id}).`,
    );
  await ctx.answerCallbackQuery(
    rows[0] ? "Tasdiqlandi" : "Allaqachon bajarilgan",
  );
  await ctx.editMessageReplyMarkup().catch(() => {});
});
bot.catch((e) => console.error("[BOT]", e.error));

const app = express();
app.use(cors({ origin: process.env.WEBAPP_URL?.replace(/\/$/, "") }));
app.use(express.json());
app.use(express.text());
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((e) => {
    console.error("[API]", e);
    res
      .status(500)
      .json({ error: "Server xatosi. Birozdan so'ng qayta urining." });
  });

// Telegram initData imzosini tekshirish: userId ni soxtalashtirib bo'lmaydi
function auth(req, res, next) {
  const p = new URLSearchParams(req.headers["x-init-data"] || "");
  const hash = p.get("hash");
  p.delete("hash");
  const data = [...p]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const key = crypto
    .createHmac("sha256", "WebAppData")
    .update(process.env.BOT_TOKEN)
    .digest();
  const good = crypto.createHmac("sha256", key).update(data).digest("hex");
  if (hash !== good || Date.now() / 1000 - Number(p.get("auth_date")) > 86400)
    return res
      .status(401)
      .json({ error: "Ilovani Telegram bot ichidan qayta oching." });
  req.user = JSON.parse(p.get("user"));
  next();
}

app.get("/", (req, res) => res.send("OK"));
app.get(
  "/api/uc-packages",
  wrap(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, uc_amount, price_uzs FROM uc_packages WHERE is_active ORDER BY uc_amount`,
    );
    res.json(rows);
  }),
);

// O'yinchi ID orqali Nickname tekshirish (PUBG va MLBB)
app.post(
  "/api/check-id",
  wrap(async (req, res) => {
    const { game, userId, zoneId } = req.body || {};

    if (!userId || !/^\d{5,15}$/.test(String(userId))) {
      return res.status(400).json({ error: "Noto'g'ri ID formati" });
    }

    try {
      if (game === "mlbb") {
        if (!zoneId || !/^\d{3,6}$/.test(String(zoneId))) {
          return res
            .status(400)
            .json({ error: "Zone ID 3–6 ta raqam bo'lishi kerak" });
        }
        const r = await fetch(
          `https://api.isan.eu.org/nickname/ml?id=${encodeURIComponent(userId)}&zone=${encodeURIComponent(zoneId)}`,
        );
        const data = await r.json().catch(() => null);
        if (data?.success && data?.name) {
          return res.json({ found: true, nickname: data.name });
        }
        return res.json({ found: false, nickname: null });
      }

      if (game === "pubg") {
        const r = await fetch(
          `https://api.isan.eu.org/nickname/pubgm?id=${encodeURIComponent(userId)}`,
        );
        const data = await r.json().catch(() => null);
        if (data?.success && data?.name) {
          return res.json({ found: true, nickname: data.name });
        }
        return res.json({ found: false, nickname: null });
      }

      return res.json({ found: false, nickname: null });
    } catch (e) {
      console.error("[CHECK_ID]", e.message);
      return res.json({ found: false, nickname: null });
    }
  }),
);

app.post(
  "/api/create-order",
  auth,
  wrap(async (req, res) => {
    const { packageId, pubgId } = req.body || {};
    if (!Number.isInteger(packageId) || !/^\d{5,15}$/.test(pubgId || ""))
      return res
        .status(400)
        .json({ error: "PUBG ID 5–15 ta raqam bo'lishi kerak." });
    await saveUser(req.user);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(1)"); // bir xil summa berilmasin
      const pkg = (
        await db.query("SELECT * FROM uc_packages WHERE id=$1 AND is_active", [
          packageId,
        ])
      ).rows[0];
      if (!pkg) {
        await db.query("ROLLBACK");
        return res.status(404).json({ error: "Paket topilmadi." });
      }
      const amount = await generateUniqueAmount(db, pkg.price_uzs);
      const { rows } = await db.query(
        `INSERT INTO uc_orders (user_id, package_id, pubg_id, base_price, amount_uzs, profit_uzs)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [
          req.user.id,
          pkg.id,
          pubgId,
          pkg.price_uzs,
          amount,
          amount - pkg.midasbuy_cost,
        ],
      );
      await db.query("COMMIT");
      res.json({
        orderId: rows[0].id,
        amountUzs: amount,
        cardNumber: process.env.PAYMENT_CARD,
        cardOwner: process.env.PAYMENT_CARD_OWNER,
        expiresAt: Date.now() + 20 * 60000,
      });
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
  }),
);

app.get(
  "/api/order/:id",
  auth,
  wrap(async (req, res) => {
    const { rows } = await pool.query(
      "SELECT status FROM uc_orders WHERE id=$1 AND user_id=$2",
      [Number(req.params.id) || 0, req.user.id],
    );
    res.json({ status: rows[0]?.status });
  }),
);

// MacroDroid
app.post(
  "/api/payment-webhook",
  wrap(async (req, res) => {
    const secret = process.env.WEBHOOK_SECRET;
    if (!secret || req.headers["x-webhook-secret"] !== secret)
      return res.status(401).json({ error: "Ruxsat yo'q" });
    const amount = extractAmount(
      typeof req.body === "string" ? req.body : req.body?.text,
    );
    if (!amount) return res.json({ ok: false });
    const order = (
      await pool.query(
        `UPDATE uc_orders SET status='paid' WHERE amount_uzs=$1 AND status='pending'
         AND created_at >= NOW() - INTERVAL '20 minutes' RETURNING *`,
        [amount],
      )
    ).rows[0];
    if (!order) {
      for (const id of ADMIN_IDS)
        await notify(
          id,
          `⚠️ ${som(amount)} tushdi, mos buyurtma topilmadi. Qo'lda tekshiring.`,
        );
      return res.json({ ok: true, matched: false });
    }
    await notify(
      order.user_id,
      `✅ ${som(amount)} to'lovingiz tasdiqlandi. UC tez orada tushiriladi.`,
    );
    for (const id of ADMIN_IDS)
      await notify(
        id,
        `💰 Buyurtma #${order.id}\nPUBG ID: ${order.pubg_id}\nSumma: ${som(amount)}\nFoyda: ${som(order.profit_uzs)}`,
        {
          reply_markup: new InlineKeyboard().text(
            "✅ UC tashlandi",
            `uc_done:${order.id}`,
          ),
        },
      );
    res.json({ ok: true, matched: true });
  }),
);

initDB()
  .then(async () => {
    // Skrepkaning yoniga doimiy Web App (Menu Button) tugmasini o'rnatish
    if (process.env.WEBAPP_URL) {
      await bot.api
        .setChatMenuButton({
          menu_button: {
            type: "web_app",
            text: "💎 Do‘kon",
            web_app: { url: process.env.WEBAPP_URL },
          },
        })
        .catch((e) => console.error("[MENU_BUTTON]", e.message));
    }

    app.listen(process.env.PORT || 3000, () =>
      console.log("Server ishga tushdi"),
    );
    bot.start();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
