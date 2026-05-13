const express = require('express');
const router = express.Router();
const { prepare, generateId } = require('../database');

// Middleware для API ключа
function apiKeyAuth(req, res, next) {
  const apiKey = req.header('X-API-Key') || req.query.api_key;
  if (!apiKey) return res.status(401).json({ error: 'Требуется API ключ (X-API-Key)' });

  const user = prepare('SELECT id, username, balance, api_key, api_enabled, is_blocked FROM users WHERE api_key = ? AND api_enabled = 1').get(apiKey);
  if (!user) return res.status(401).json({ error: 'Недействительный API ключ' });
  if (user.is_blocked) return res.status(403).json({ error: 'Аккаунт заблокирован' });

  prepare('UPDATE users SET last_seen = datetime(\'now\') WHERE id = ?').run(user.id);
  req.apiUser = user;
  next();
}

// Проверить баланс по API
router.get('/balance', apiKeyAuth, (req, res) => {
  res.json({ balance: req.apiUser.balance, currency: 'SC', rate: '1 SC = 1 коп', username: req.apiUser.username });
});

// Списать средства (для внешних проектов)
router.post('/charge', apiKeyAuth, (req, res) => {
  try {
    const { amount, description, metadata } = req.body;
    if (!amount || amount < 1) return res.status(400).json({ error: 'Сумма обязательна (мин. 1 SC)' });
    if (amount > req.apiUser.balance) return res.status(402).json({ error: 'Недостаточно средств', balance: req.apiUser.balance });

    prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(amount, req.apiUser.id);

    const txnId = generateId();
    prepare('INSERT INTO transactions (id, user_id, type, amount, description, metadata) VALUES (?, ?, ?, ?, ?, ?)').run(
      txnId, req.apiUser.id, 'api_charge', amount, description || 'Списание через API', JSON.stringify(metadata || {}));

    const newBalance = prepare('SELECT balance FROM users WHERE id = ?').get(req.apiUser.id);
    res.json({ success: true, transactionId: txnId, amount, newBalance: newBalance.balance });
  } catch(e) { console.error('API charge:', e); res.status(500).json({ error: 'Ошибка списания' }); }
});

// Зачислить средства (для внешних проектов)
router.post('/deposit', apiKeyAuth, (req, res) => {
  try {
    const { amount, description, metadata } = req.body;
    if (!amount || amount < 1) return res.status(400).json({ error: 'Сумма обязательна (мин. 1 SC)' });

    prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(amount, req.apiUser.id);

    const txnId = generateId();
    prepare('INSERT INTO transactions (id, user_id, type, amount, description, metadata) VALUES (?, ?, ?, ?, ?, ?)').run(
      txnId, req.apiUser.id, 'api_deposit', amount, description || 'Зачисление через API', JSON.stringify(metadata || {}));

    const newBalance = prepare('SELECT balance FROM users WHERE id = ?').get(req.apiUser.id);
    res.json({ success: true, transactionId: txnId, amount, newBalance: newBalance.balance });
  } catch(e) { console.error('API deposit:', e); res.status(500).json({ error: 'Ошибка зачисления' }); }
});

// Создать платёжную ссылку (для интеграции)
router.post('/payment-link', apiKeyAuth, (req, res) => {
  try {
    const { amount, description, redirectUrl } = req.body;
    if (!amount || amount < 1) return res.status(400).json({ error: 'Сумма обязательна' });

    const linkId = generateId();
    const paymentUrl = `${process.env.BASE_URL || 'https://stasya-bank.onrender.com'}/pay/${linkId}`;

    // Сохраняем ссылку
    prepare('CREATE TABLE IF NOT EXISTS payment_links (id TEXT PRIMARY KEY, user_id TEXT, amount INTEGER, description TEXT, redirect_url TEXT, is_paid INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime(\'now\')))').run();
    prepare('INSERT INTO payment_links (id, user_id, amount, description, redirect_url) VALUES (?, ?, ?, ?, ?)').run(linkId, req.apiUser.id, amount, description || '', redirectUrl || '');

    res.json({ paymentUrl, linkId, amount, currency: 'SC' });
  } catch(e) { console.error('Payment link:', e); res.status(500).json({ error: 'Ошибка' }); }
});

// Информация о платеже по ссылке
router.get('/payment-link/:linkId', (req, res) => {
  const link = prepare('SELECT * FROM payment_links WHERE id = ?').get(req.params.linkId);
  if (!link) return res.status(404).json({ error: 'Ссылка не найдена' });
  const user = prepare('SELECT username, display_name FROM users WHERE id = ?').get(link.user_id);
  res.json({ link, merchant: user });
});

// Оплатить по ссылке (требуется авторизация)
router.post('/pay-link/:linkId', apiKeyAuth, (req, res) => {
  try {
    const link = prepare('SELECT * FROM payment_links WHERE id = ? AND is_paid = 0').get(req.params.linkId);
    if (!link) return res.status(404).json({ error: 'Ссылка не найдена или уже оплачена' });
    if (link.amount > req.apiUser.balance) return res.status(402).json({ error: 'Недостаточно средств' });

    // Списываем с плательщика
    prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(link.amount, req.apiUser.id);
    // Зачисляем продавцу
    prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(link.amount, link.user_id);
    prepare('UPDATE payment_links SET is_paid = 1 WHERE id = ?').run(link.id);

    const txnId = generateId();
    prepare('INSERT INTO transactions (id, user_id, type, amount, description, from_user, to_user) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      txnId, req.apiUser.id, 'payment_link', link.amount, link.description || 'Оплата по ссылке', req.apiUser.id, link.user_id);

    res.json({ success: true, transactionId: txnId, amount: link.amount });
  } catch(e) { console.error('Pay link:', e); res.status(500).json({ error: 'Ошибка' }); }
});

module.exports = router;
