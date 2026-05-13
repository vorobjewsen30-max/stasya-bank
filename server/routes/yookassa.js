const express = require('express');
const router = express.Router();
const axios = require('axios');
const { prepare, generateId } = require('../database');
const { authMiddleware } = require('./auth');

// Конфиг ЮKassa из Render Disk
function getYooKassaConfig() {
  return {
    shopId: process.env.YOOKASSA_SHOP_ID || '',
    secretKey: process.env.YOOKASSA_SECRET_KEY || '',
    enabled: !!(process.env.YOOKASSA_SHOP_ID && process.env.YOOKASSA_SECRET_KEY)
  };
}

// Создать платёж на пополнение
router.post('/topup', authMiddleware, async (req, res) => {
  try {
    const { amountRub } = req.body; // сумма в рублях
    if (!amountRub || amountRub < 1) return res.status(400).json({ error: 'Минимальная сумма: 1 ₽' });
    if (amountRub > 15000) return res.status(400).json({ error: 'Максимальная сумма: 15 000 ₽' });

    const amountSC = amountRub * 100; // 1 ₽ = 100 SC (1 SC = 1 коп)

    const config = getYooKassaConfig();
    if (!config.enabled) {
      // Тестовый режим — сразу зачисляем
      const txnId = generateId();
      prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(amountSC, req.user.id);
      prepare('INSERT INTO transactions (id, user_id, type, amount, description, status) VALUES (?, ?, ?, ?, ?, ?)').run(
        txnId, req.user.id, 'topup', amountSC, `Пополнение через ЮKassa: ${amountRub} ₽ → ${amountSC} SC`, 'completed');
      const newBalance = prepare('SELECT balance FROM users WHERE id = ?').get(req.user.id);
      return res.json({ success: true, testMode: true, amountRub, amountSC, newBalance: newBalance.balance });
    }

    // Реальный платёж через ЮKassa
    const idempotenceKey = generateId();
    const paymentData = {
      amount: { value: amountRub.toFixed(2), currency: 'RUB' },
      confirmation: { type: 'redirect', return_url: process.env.YOOKASSA_RETURN_URL || 'https://stasya-bank.onrender.com/payment/success' },
      description: `Пополнение Stasya Bank: ${amountSC} SC`,
      metadata: { userId: req.user.id, amountSC }
    };

    const auth = Buffer.from(`${config.shopId}:${config.secretKey}`).toString('base64');
    const response = await axios.post('https://api.yookassa.ru/v3/payments', paymentData, {
      headers: { 'Authorization': `Basic ${auth}`, 'Idempotence-Key': idempotenceKey, 'Content-Type': 'application/json' }
    });

    const payment = response.data;
    const paymentId = generateId();
    prepare('INSERT INTO yookassa_payments (id, user_id, amount_rub, amount_sc, status, payment_id, confirmation_url) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      paymentId, req.user.id, amountRub, amountSC, payment.status, payment.id, payment.confirmation?.confirmation_url);

    res.json({
      success: true,
      paymentId: payment.id,
      confirmationUrl: payment.confirmation?.confirmation_url,
      amountRub,
      amountSC
    });
  } catch(e) {
    console.error('YooKassa error:', e.response?.data || e.message);
    res.status(500).json({ error: 'Ошибка создания платежа', details: e.response?.data || e.message });
  }
});

// Webhook ЮKassa
router.post('/webhook', async (req, res) => {
  try {
    const event = req.body;
    console.log('📥 YooKassa webhook:', event.event);

    if (event.event === 'payment.succeeded') {
      const payment = event.object;
      const userId = payment.metadata?.userId;
      const amountSC = payment.metadata?.amountSC;

      if (userId && amountSC) {
        const existing = prepare('SELECT id FROM yookassa_payments WHERE payment_id = ? AND status = ?').get(payment.id, 'succeeded');
        if (!existing) {
          prepare('UPDATE yookassa_payments SET status = ? WHERE payment_id = ?').run('succeeded', payment.id);
          prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(amountSC, userId);
          const txnId = generateId();
          prepare('INSERT INTO transactions (id, user_id, type, amount, description, external_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
            txnId, userId, 'topup', amountSC, `Пополнение через ЮKassa: ${payment.amount.value} ${payment.amount.currency} → ${amountSC} SC`, payment.id, 'completed');
          console.log(`✅ Платёж ${payment.id} обработан: +${amountSC} SC пользователю ${userId}`);
        }
      }
    }

    res.status(200).json({ received: true });
  } catch(e) {
    console.error('Webhook error:', e);
    res.status(500).json({ error: 'Ошибка обработки' });
  }
});

// Статус платежа
router.get('/payment/:paymentId', authMiddleware, (req, res) => {
  const payment = prepare('SELECT * FROM yookassa_payments WHERE payment_id = ? AND user_id = ?').get(req.params.paymentId, req.user.id);
  if (!payment) return res.status(404).json({ error: 'Платёж не найден' });
  res.json({ payment });
});

module.exports = router;
