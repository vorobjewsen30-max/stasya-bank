# Stasya Bank

🏦 Банк в валюте **Stasya Coins (SC)**. 1 SC = 1 коп.

## Возможности

- 💳 **Банковская карта** Stasya Pay для каждого пользователя
- 💰 **Баланс** в Stasya Coins
- 💸 **Переводы** по username или номеру карты
- ➕ **Пополнение** через ЮKassa API (1 ₽ = 100 SC)
- 🔌 **API для интеграции** — встраивайте оплату в SC в свои проекты
- 📋 **История транзакций**

## API для разработчиков

Используйте API ключ из личного кабинета.

### Эндпоинты

| Метод | Путь | Описание |
|-------|------|----------|
| GET | `/api/v1/balance` | Проверить баланс |
| POST | `/api/v1/charge` | Списать средства |
| POST | `/api/v1/deposit` | Зачислить средства |
| POST | `/api/v1/payment-link` | Создать платёжную ссылку |

Заголовок: `X-API-Key: ваш_ключ`

### Пример списания

```js
fetch('https://stasya-bank.onrender.com/api/v1/charge', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-API-Key': 'sk_...' },
  body: JSON.stringify({ amount: 100, description: 'Покупка в магазине' })
})
```

## Администратор

- Логин: `arsenii`
- Email: `arsenii_vorobev@petalmail.com`
- Пароль: `Arsenii2024!CEO`

## Деплой на Render

1. Создать Web Service
2. Build Command: `npm install`
3. Start Command: `npm start`
4. Добавить Disk (`/opt/render/project/data`)
5. Переменные окружения:
   - `YOOKASSA_SHOP_ID` — ID магазина ЮKassa
   - `YOOKASSA_SECRET_KEY` — Секретный ключ ЮKassa
   - `JWT_SECRET` — Секрет для JWT
