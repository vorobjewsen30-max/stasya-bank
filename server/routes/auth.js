const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { prepare, generateId, generateCardNumber, generateApiKey } = require('../database');

const JWT_SECRET = process.env.JWT_SECRET || 'stasya-bank-jwt-secret-2024';

function generateJWT(userId) { return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '30d' }); }

function authMiddleware(req, res, next) {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) return res.status(401).json({ error: 'Требуется авторизация' });
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = prepare('SELECT id, username, email, display_name, balance, card_number, card_expiry, card_holder, api_key, api_enabled, is_admin, is_blocked, created_at FROM users WHERE id = ?').get(decoded.userId);
    if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
    if (user.is_blocked) return res.status(403).json({ error: 'Аккаунт заблокирован' });
    req.user = user;
    next();
  } catch(e) { res.status(401).json({ error: 'Недействительный токен' }); }
}

function adminMiddleware(req, res, next) {
  if (!req.user.is_admin) return res.status(403).json({ error: 'Только для администраторов' });
  next();
}

// Регистрация
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, displayName } = req.body;
    if (!username || !email || !password) return res.status(400).json({ error: 'Все поля обязательны' });
    if (username.length < 3 || username.length > 30) return res.status(400).json({ error: 'Имя от 3 до 30 символов' });
    if (password.length < 6) return res.status(400).json({ error: 'Пароль от 6 символов' });

    const existing = prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username.toLowerCase(), email.toLowerCase());
    if (existing) return res.status(400).json({ error: 'Имя или email заняты' });

    const id = generateId();
    const hash = await bcrypt.hash(password, 10);
    const cardNumber = generateCardNumber();
    const cvv = String(Math.floor(Math.random() * 900) + 100);
    const expiry = '12/' + (new Date().getFullYear() + 3);

    prepare('INSERT INTO users (id, username, email, password, display_name, balance, card_number, card_cvv, card_expiry, card_holder) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, username.toLowerCase(), email.toLowerCase(), hash, displayName || username, 0, cardNumber, cvv, expiry, (displayName || username).toUpperCase());

    const user = prepare('SELECT id, username, email, display_name, balance, card_number, card_expiry, card_holder, api_key, api_enabled, is_admin, created_at FROM users WHERE id = ?').get(id);
    const token = generateJWT(id);
    res.status(201).json({ token, user });
  } catch(e) { console.error('Register:', e); res.status(500).json({ error: 'Ошибка сервера' }); }
});

// Вход
router.post('/login', async (req, res) => {
  try {
    const { login, password } = req.body;
    if (!login || !password) return res.status(400).json({ error: 'Логин и пароль обязательны' });
    const user = prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(login.toLowerCase(), login.toLowerCase());
    if (!user) return res.status(400).json({ error: 'Неверный логин или пароль' });
    if (user.is_blocked) return res.status(403).json({ error: 'Аккаунт заблокирован' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ error: 'Неверный логин или пароль' });
    const token = generateJWT(user.id);
    const { password: _, ...userData } = user;
    res.json({ token, user: userData });
  } catch(e) { console.error('Login:', e); res.status(500).json({ error: 'Ошибка сервера' }); }
});

// Профиль
router.get('/me', authMiddleware, (req, res) => res.json({ user: req.user }));

// Обновить профиль
router.patch('/me', authMiddleware, (req, res) => {
  try {
    const { displayName } = req.body;
    if (displayName) prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, req.user.id);
    const user = prepare('SELECT id, username, email, display_name, balance, card_number, card_expiry, card_holder, api_key, api_enabled, is_admin, created_at FROM users WHERE id = ?').get(req.user.id);
    res.json({ user });
  } catch(e) { res.status(500).json({ error: 'Ошибка' }); }
});

// Получить/создать API ключ
router.post('/api-key', authMiddleware, (req, res) => {
  try {
    if (req.user.api_key) {
      prepare('UPDATE users SET api_enabled = 1 WHERE id = ?').run(req.user.id);
      return res.json({ apiKey: req.user.api_key, enabled: true });
    }
    const apiKey = generateApiKey();
    prepare('UPDATE users SET api_key = ?, api_enabled = 1 WHERE id = ?').run(apiKey, req.user.id);
    res.json({ apiKey, enabled: true });
  } catch(e) { res.status(500).json({ error: 'Ошибка' }); }
});

// Вкл/выкл API
router.patch('/api-key/toggle', authMiddleware, (req, res) => {
  const enabled = req.user.api_enabled ? 0 : 1;
  prepare('UPDATE users SET api_enabled = ? WHERE id = ?').run(enabled, req.user.id);
  res.json({ apiEnabled: !!enabled });
});

module.exports = { router, authMiddleware, adminMiddleware, generateJWT, JWT_SECRET };
