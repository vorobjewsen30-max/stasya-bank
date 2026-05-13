const express = require('express');
const router = express.Router();
const { prepare, generateId } = require('../database');
const { authMiddleware } = require('./auth');

// Баланс
router.get('/balance', authMiddleware, (req, res) => {
  const user = prepare('SELECT balance FROM users WHERE id = ?').get(req.user.id);
  res.json({ balance: user.balance, currency: 'SC', rate: '1 SC = 1 коп' });
});

// История транзакций
router.get('/transactions', authMiddleware, (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const offset = parseInt(req.query.offset) || 0;
  const txns = prepare('SELECT * FROM transactions WHERE user_id = ? OR from_user = ? OR to_user = ? ORDER BY created_at DESC LIMIT ? OFFSET ?').all(req.user.id, req.user.id, req.user.id, limit, offset);
  res.json({ transactions: txns });
});

// Перевод между пользователями
router.post('/transfer', authMiddleware, (req, res) => {
  try {
    const { toUsername, amount, description } = req.body;
    if (!toUsername || !amount) return res.status(400).json({ error: 'Получатель и сумма обязательны' });
    if (amount < 1) return res.status(400).json({ error: 'Минимальная сумма: 1 SC' });
    if (amount > req.user.balance) return res.status(400).json({ error: 'Недостаточно средств' });

    const to = prepare('SELECT id, username, balance FROM users WHERE username = ?').get(toUsername.toLowerCase());
    if (!to) return res.status(404).json({ error: 'Получатель не найден' });
    if (to.id === req.user.id) return res.status(400).json({ error: 'Нельзя перевести самому себе' });

    // Атомарно
    prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(amount, req.user.id);
    prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(amount, to.id);

    const txnId = generateId();
    prepare('INSERT INTO transactions (id, user_id, type, amount, description, from_user, to_user) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      txnId, req.user.id, 'transfer', amount, description || `Перевод @${to.username}`, req.user.id, to.id);

    const newBalance = prepare('SELECT balance FROM users WHERE id = ?').get(req.user.id);
    res.json({ success: true, transaction: { id: txnId, amount, to: to.username }, newBalance: newBalance.balance });
  } catch(e) { console.error('Transfer:', e); res.status(500).json({ error: 'Ошибка перевода' }); }
});

// Перевод по номеру карты
router.post('/transfer/card', authMiddleware, (req, res) => {
  try {
    const { cardNumber, amount, description } = req.body;
    if (!cardNumber || !amount) return res.status(400).json({ error: 'Номер карты и сумма обязательны' });
    if (amount < 1) return res.status(400).json({ error: 'Минимальная сумма: 1 SC' });
    if (amount > req.user.balance) return res.status(400).json({ error: 'Недостаточно средств' });

    const cleanCard = cardNumber.replace(/\s/g, '');
    const to = prepare('SELECT id, username, balance FROM users WHERE REPLACE(card_number, \' \', \'\') = ?').get(cleanCard);
    if (!to) return res.status(404).json({ error: 'Карта не найдена' });
    if (to.id === req.user.id) return res.status(400).json({ error: 'Нельзя перевести самому себе' });

    prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(amount, req.user.id);
    prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(amount, to.id);

    const txnId = generateId();
    prepare('INSERT INTO transactions (id, user_id, type, amount, description, from_user, to_user, from_card, to_card) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      txnId, req.user.id, 'card_transfer', amount, description || `Перевод на карту ${cardNumber}`, req.user.id, to.id, req.user.card_number, cardNumber);

    const newBalance = prepare('SELECT balance FROM users WHERE id = ?').get(req.user.id);
    res.json({ success: true, transaction: { id: txnId, amount, to: to.username }, newBalance: newBalance.balance });
  } catch(e) { console.error('Card transfer:', e); res.status(500).json({ error: 'Ошибка перевода' }); }
});

module.exports = router;
