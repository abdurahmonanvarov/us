const NUM = "(\\d{1,3}(?:[ .,]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?(?!\\d)";
const CUR = "(?:uzs|so'?m|сум)";

// Karta xabaridan faqat KIRIM summasini oladi
function extractAmount(text) {
  if (typeof text !== "string") return null;
  const t = text
    .toLowerCase()
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .replace(/[‘’ʻʼ`]/g, "'")
    // balansni olib tashlash
    .replace(
      new RegExp(
        `(?:💰|💵|balans|баланс|qoldiq|ostatok|остаток|dostupno|доступно|mavjud)[^\\d\\n]*${NUM}(?:\\s*${CUR})?`,
        "g",
      ),
      "",
    );
  if (
    /➖|spisanie|списание|pokupka|покупка|oplata|оплата|yechildi|chiqim|xarid/.test(
      t,
    )
  )
    return null;

  const m =
    t.match(new RegExp(`(?:➕|\\+)\\s*${NUM}\\s*${CUR}`)) ||
    t.match(
      new RegExp(
        `(?:popolnenie|пополнение|zachislenie|зачисление|kirim|to'ldirish|toldirish|tushdi|perevod na kartu)[^\\d]{0,25}${NUM}\\s*${CUR}`,
      ),
    );
  return m ? Number(m[1].replace(/[ .,]/g, "")) : null;
}

// Noyob summa. Tranzaksiya ichida chaqiriladi; 60 daqiqa ichida summa takrorlanmaydi
async function generateUniqueAmount(db, basePrice) {
  const { rows } = await db.query(
    `SELECT amount_uzs FROM uc_orders WHERE created_at >= NOW() - INTERVAL '60 minutes'`,
  );
  const used = new Set(rows.map((r) => Number(r.amount_uzs)));
  for (let i = 1; i <= 499; i++) {
    const n = Number(basePrice) + i;
    if (!used.has(n)) return n;
  }
  throw new Error("Bo'sh summa qolmadi");
}
module.exports = { extractAmount, generateUniqueAmount };
