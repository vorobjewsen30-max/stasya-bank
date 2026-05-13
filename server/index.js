const express = require('express');
const path = require('path');
const cors = require('cors');
const { initDatabase } = require('./database');
const { router: authRouter } = require('./routes/auth');
const paymentsRouter = require('./routes/payments');
const yookassaRouter = require('./routes/yookassa');
const apiRouter = require('./routes/api');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'client', 'public')));

// API маршруты
app.use('/api/auth', authRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/yookassa', yookassaRouter);
app.use('/api/v1', apiRouter);

// Статус
app.get('/api/status', (req, res) => {
  res.json({
    name: 'Stasya Bank',
    version: '1.0.0',
    currency: 'Stasya Coins (SC)',
    rate: '1 SC = 1 коп',
    paymentSystem: 'Stasya Pay',
    status: 'online'
  });
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'client', 'public', 'index.html'));
});

// Запуск
async function start() {
  await initDatabase();
  app.listen(PORT, () => {
    console.log(`🏦 Stasya Bank запущен на порту ${PORT}`);
    console.log(`💳 Платёжная система: Stasya Pay`);
    console.log(`💰 Валюта: Stasya Coins (1 SC = 1 коп)`);
    console.log(`📁 Данные: ${require('./database').DATA_PATH}`);
  });
}

start().catch(err => {
  console.error('Ошибка запуска:', err);
  process.exit(1);
});
