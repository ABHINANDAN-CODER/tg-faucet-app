-- ============================================================
-- Telegram Faucet Web App - MySQL Schema
-- Import via phpMyAdmin or: mysql -u user -p db_name < schema.sql
-- ============================================================

SET NAMES utf8mb4;

-- ---------------- Users ----------------
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  telegram_id BIGINT NOT NULL,
  username VARCHAR(64) DEFAULT NULL,
  first_name VARCHAR(128) DEFAULT NULL,
  faucetpay_email VARCHAR(191) DEFAULT NULL,
  balance DECIMAL(20,8) NOT NULL DEFAULT 0,
  total_earned DECIMAL(20,8) NOT NULL DEFAULT 0,
  total_withdrawn DECIMAL(20,8) NOT NULL DEFAULT 0,
  total_claims INT UNSIGNED NOT NULL DEFAULT 0,
  ptc_completed INT UNSIGNED NOT NULL DEFAULT 0,
  shortlinks_completed INT UNSIGNED NOT NULL DEFAULT 0,
  offerwall_earned DECIMAL(20,8) NOT NULL DEFAULT 0,
  referral_earned DECIMAL(20,8) NOT NULL DEFAULT 0,
  referral_code VARCHAR(16) NOT NULL,
  referred_by BIGINT UNSIGNED DEFAULT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'LTC',
  language VARCHAR(8) NOT NULL DEFAULT 'en',
  last_faucet_claim DATETIME DEFAULT NULL,
  faucet_claims_today INT UNSIGNED NOT NULL DEFAULT 0,
  shortlinks_today INT UNSIGNED NOT NULL DEFAULT 0,
  earned_today DECIMAL(20,8) NOT NULL DEFAULT 0,
  daily_reset_date DATE DEFAULT NULL,
  bonus_streak INT UNSIGNED NOT NULL DEFAULT 0,
  last_bonus_date DATE DEFAULT NULL,
  spins_today INT UNSIGNED NOT NULL DEFAULT 0,
  last_ip VARCHAR(64) DEFAULT NULL,
  fingerprint VARCHAR(128) DEFAULT NULL,
  is_banned TINYINT(1) NOT NULL DEFAULT 0,
  ban_reason VARCHAR(255) DEFAULT NULL,
  last_active DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_telegram (telegram_id),
  UNIQUE KEY uq_refcode (referral_code),
  KEY idx_email (faucetpay_email),
  KEY idx_referred (referred_by),
  KEY idx_ip (last_ip),
  KEY idx_fp (fingerprint)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Admins ----------------
CREATE TABLE IF NOT EXISTS admins (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(64) NOT NULL,
  password_hash VARCHAR(191) NOT NULL,
  totp_secret VARCHAR(64) DEFAULT NULL,
  totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
  last_login DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_login_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(64) NOT NULL,
  ip VARCHAR(64) DEFAULT NULL,
  user_agent VARCHAR(255) DEFAULT NULL,
  success TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Settings (key/value) ----------------
CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(64) NOT NULL,
  `value` TEXT,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Earnings ledger ----------------
CREATE TABLE IF NOT EXISTS earnings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  type ENUM('faucet','ptc','shortlink','offerwall','referral','daily_bonus','wheel','admin','achievement') NOT NULL,
  amount DECIMAL(20,8) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'LTC',
  reference VARCHAR(191) DEFAULT NULL,
  meta VARCHAR(255) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id),
  KEY idx_type (type),
  KEY idx_created (created_at),
  CONSTRAINT fk_earn_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Payments (FaucetPay payouts) ----------------
CREATE TABLE IF NOT EXISTS payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  faucetpay_email VARCHAR(191) NOT NULL,
  amount DECIMAL(20,8) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'LTC',
  status ENUM('pending','processing','paid','failed','cancelled') NOT NULL DEFAULT 'pending',
  payout_id VARCHAR(64) DEFAULT NULL,
  fp_response TEXT,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_retry_at DATETIME DEFAULT NULL,
  paid_at DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id),
  KEY idx_status (status),
  KEY idx_created (created_at),
  CONSTRAINT fk_pay_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- PTC ----------------
CREATE TABLE IF NOT EXISTS ptc_ads (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(128) NOT NULL,
  url VARCHAR(500) NOT NULL,
  description VARCHAR(255) DEFAULT NULL,
  reward DECIMAL(20,8) NOT NULL,
  duration_seconds INT UNSIGNED NOT NULL DEFAULT 15,
  total_views INT UNSIGNED NOT NULL DEFAULT 0,
  max_views INT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ptc_views (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  ptc_id INT UNSIGNED NOT NULL,
  token VARCHAR(64) NOT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME DEFAULT NULL,
  status ENUM('started','completed','expired') NOT NULL DEFAULT 'started',
  PRIMARY KEY (id),
  UNIQUE KEY uq_token (token),
  KEY idx_user_ad (user_id, ptc_id),
  CONSTRAINT fk_ptcv_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ptcv_ad FOREIGN KEY (ptc_id) REFERENCES ptc_ads(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Shortlinks ----------------
CREATE TABLE IF NOT EXISTS shortlinks (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(64) NOT NULL,
  url_template VARCHAR(500) NOT NULL COMMENT 'Use {url} placeholder for destination/callback URL',
  reward DECIMAL(20,8) NOT NULL,
  daily_limit INT UNSIGNED NOT NULL DEFAULT 10,
  min_seconds INT UNSIGNED NOT NULL DEFAULT 20,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shortlink_visits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  shortlink_id INT UNSIGNED NOT NULL,
  token VARCHAR(64) NOT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME DEFAULT NULL,
  status ENUM('started','completed','expired') NOT NULL DEFAULT 'started',
  PRIMARY KEY (id),
  UNIQUE KEY uq_token (token),
  KEY idx_user (user_id, shortlink_id),
  CONSTRAINT fk_slv_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_slv_link FOREIGN KEY (shortlink_id) REFERENCES shortlinks(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Offerwalls ----------------
CREATE TABLE IF NOT EXISTS offerwalls (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(64) NOT NULL COMMENT 'monlix, bitlabs, timewall, cpx, adgem, ayet, lootably, custom...',
  display_name VARCHAR(64) NOT NULL,
  iframe_url VARCHAR(500) NOT NULL COMMENT 'Use {userId} placeholder',
  postback_secret VARCHAR(128) NOT NULL,
  rate DECIMAL(20,8) NOT NULL DEFAULT 1 COMMENT 'multiplier: credited = amount * rate',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  logo VARCHAR(500) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS offerwall_credits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  offerwall_id INT UNSIGNED NOT NULL,
  tx_id VARCHAR(128) NOT NULL,
  amount DECIMAL(20,8) NOT NULL,
  raw_payload TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tx (offerwall_id, tx_id),
  KEY idx_user (user_id),
  CONSTRAINT fk_owc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_owc_wall FOREIGN KEY (offerwall_id) REFERENCES offerwalls(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- In-app Ads (Telegram ads) ----------------
CREATE TABLE IF NOT EXISTS ads (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(128) NOT NULL,
  type ENUM('banner','popup','native','reward','sponsor','html','js','image','gif') NOT NULL DEFAULT 'banner',
  placement ENUM('home','faucet','before_claim','after_claim','ptc','shortlink','offerwall','sticky_bottom') NOT NULL DEFAULT 'home',
  content TEXT COMMENT 'HTML / JS code, or empty for image ads',
  image_url VARCHAR(500) DEFAULT NULL,
  target_url VARCHAR(500) DEFAULT NULL,
  reward DECIMAL(20,8) NOT NULL DEFAULT 0 COMMENT 'for reward-type ads',
  impressions BIGINT UNSIGNED NOT NULL DEFAULT 0,
  clicks BIGINT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_place (placement, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Anti-fraud / logs ----------------
CREATE TABLE IF NOT EXISTS fraud_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED DEFAULT NULL,
  telegram_id BIGINT DEFAULT NULL,
  ip VARCHAR(64) DEFAULT NULL,
  reason VARCHAR(255) NOT NULL,
  detail TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED DEFAULT NULL,
  action VARCHAR(64) NOT NULL,
  detail VARCHAR(255) DEFAULT NULL,
  ip VARCHAR(64) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Achievements ----------------
CREATE TABLE IF NOT EXISTS badges (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(64) NOT NULL,
  description VARCHAR(191) NOT NULL,
  icon VARCHAR(16) NOT NULL DEFAULT '🏅',
  metric ENUM('total_claims','ptc_completed','shortlinks_completed','total_earned','referrals') NOT NULL,
  threshold DECIMAL(20,8) NOT NULL,
  reward DECIMAL(20,8) NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_badges (
  user_id BIGINT UNSIGNED NOT NULL,
  badge_id INT UNSIGNED NOT NULL,
  awarded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, badge_id),
  CONSTRAINT fk_ub_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ub_badge FOREIGN KEY (badge_id) REFERENCES badges(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Notifications ----------------
CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED DEFAULT NULL COMMENT 'NULL = broadcast to all users',
  title VARCHAR(128) NOT NULL,
  body VARCHAR(500) NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------- Seed: default settings ----------------
INSERT INTO settings (`key`, `value`) VALUES
  ('site_name', 'TG Crypto Faucet'),
  ('maintenance_mode', '0'),
  ('announcement', ''),
  ('currency', 'LTC'),
  ('currencies_enabled', 'BTC,LTC,DOGE,TRX,USDT,SOL,BNB,ETH,BCH,DASH,DGB,FEY,ZEC,XRP,XLM,ADA,MATIC'),
  ('faucet_reward', '0.00000200'),
  ('faucet_interval_minutes', '30'),
  ('faucet_daily_limit', '20'),
  ('faucetpay_api_key', ''),
  ('payout_mode', 'instant'),
  ('min_payout', '0.00000000'),
  ('referral_commission_pct', '10'),
  ('referral_level2_pct', '0'),
  ('daily_bonus_base', '0.00000100'),
  ('daily_bonus_streak_step', '0.00000050'),
  ('daily_bonus_max_streak', '7'),
  ('wheel_enabled', '1'),
  ('wheel_spins_per_day', '3'),
  ('wheel_segments', '[{"label":"0","amount":0,"weight":30},{"label":"0.000001","amount":0.000001,"weight":30},{"label":"0.000002","amount":0.000002,"weight":20},{"label":"0.000005","amount":0.000005,"weight":12},{"label":"0.00001","amount":0.00001,"weight":6},{"label":"0.00005","amount":0.00005,"weight":2}]'),
  ('daily_earn_limit', '0.01000000'),
  ('block_vpn', '0'),
  ('proxycheck_api_key', ''),
  ('max_accounts_per_ip', '3'),
  ('turnstile_site_key', ''),
  ('turnstile_secret', ''),
  ('bot_notifications', '1'),
  ('admin_chat_id', ''),
  ('shortlink_daily_limit', '30'),
  ('email_template_payout', 'Hi {name}, your payout of {amount} {currency} has been sent to {email}.'),
  ('email_template_welcome', 'Welcome {name}! Start earning crypto now.')
ON DUPLICATE KEY UPDATE `key` = `key`;

-- ---------------- Seed: achievement badges ----------------
INSERT INTO badges (code, name, description, icon, metric, threshold, reward) VALUES
  ('first_claim', 'First Drop', 'Make your first faucet claim', '💧', 'total_claims', 1, 0),
  ('claims_100', 'Rainmaker', 'Complete 100 faucet claims', '🌧️', 'total_claims', 100, 0.000005),
  ('claims_1000', 'Storm Bringer', 'Complete 1000 faucet claims', '⛈️', 'total_claims', 1000, 0.00005),
  ('ptc_10', 'Ad Watcher', 'Complete 10 PTC ads', '📺', 'ptc_completed', 10, 0.000002),
  ('ptc_100', 'Ad Master', 'Complete 100 PTC ads', '🎬', 'ptc_completed', 100, 0.00002),
  ('links_50', 'Link Runner', 'Complete 50 shortlinks', '🔗', 'shortlinks_completed', 50, 0.00001),
  ('earn_milestone', 'Stacker', 'Earn a total of 0.001', '💰', 'total_earned', 0.001, 0.00005),
  ('ref_5', 'Recruiter', 'Refer 5 friends', '🤝', 'referrals', 5, 0.00002),
  ('ref_25', 'Ambassador', 'Refer 25 friends', '👑', 'referrals', 25, 0.0001)
ON DUPLICATE KEY UPDATE code = code;
