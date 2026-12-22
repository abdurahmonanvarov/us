require('dotenv').config();
const { Pool } = require('pg');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL topilmadi');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
pool.on('error', (e) => console.error('[DB]', e.message));

const addProfit = (cost, percent = 10) => Math.ceil((cost * (100 + percent)) / 10000) * 100;

// [UC, Midasbuy tannarxi so'mda] - O'ZINGIZNING HAQIQIY NARXLARINGIZNI YOZING
const PACKAGES = [[60, 12000], [325, 58000], [660, 115000], [1800, 285000], [3850, 570000], [8100, 1120000]];

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (telegram_id BIGINT PRIMARY KEY, full_name TEXT, username TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS accounts (id SERIAL PRIMARY KEY, channel_id BIGINT NOT NULL, message_id BIGINT NOT NULL,
      description TEXT, price_uzs NUMERIC(12,2), status VARCHAR(20) DEFAULT 'available', created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(channel_id, message_id));
    CREATE TABLE IF NOT EXISTS uc_packages (id SERIAL PRIMARY KEY, uc_amount INT NOT NULL UNIQUE,
      midasbuy_cost NUMERIC(12,2) NOT NULL, price_uzs NUMERIC(12,2) NOT NULL, is_active BOOLEAN DEFAULT TRUE);
    CREATE TABLE IF NOT EXISTS uc_orders (id SERIAL PRIMARY KEY, user_id BIGINT REFERENCES users(telegram_id),
      package_id INT REFERENCES uc_packages(id), pubg_id VARCHAR(30) NOT NULL, base_price NUMERIC(12,2) NOT NULL,
      amount_uzs NUMERIC(12,2) NOT NULL, profit_uzs NUMERIC(12,2) NOT NULL,
      status VARCHAR(20) DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT NOW());
  `);
  for (const [uc, cost] of PACKAGES) {
    await pool.query(
      `INSERT INTO uc_packages (uc_amount, midasbuy_cost, price_uzs) VALUES ($1,$2,$3)
       ON CONFLICT (uc_amount) DO UPDATE SET midasbuy_cost = $2, price_uzs = $3`,
      [uc, cost, addProfit(cost)]);
  }
}
module.exports = { pool, initDB, addProfit };
