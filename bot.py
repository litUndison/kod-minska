"""Telegram-бот для квеста «Код Востока» (без сторонних зависимостей, только Python stdlib)."""

import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent
REVIEWS_FILE = BASE_DIR / "reviews_log.txt"


def load_env(env_path: Path) -> None:
    """Загружает переменные из .env, если файл существует."""
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        os.environ.setdefault(key.strip(), val.strip().strip('"').strip("'"))


load_env(BASE_DIR / ".env")
BOT_TOKEN = os.environ.get("BOT_TOKEN", "").strip()
WEBAPP_URL = os.environ.get("WEBAPP_URL", "").strip()


def tg_request(method: str, payload: dict | None = None, timeout: int = 35) -> dict:
    """Выполняет запрос к Telegram Bot HTTP API."""
    url = f"https://api.telegram.org/bot{BOT_TOKEN}/{method}"
    data = json.dumps(payload or {}).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def build_main_keyboard() -> dict:
    """Возвращает Reply-клавиатуру с кнопкой запуска Telegram Mini App."""
    rows = []
    if WEBAPP_URL.startswith("https://"):
        rows.append([{"text": "🗺 Открыть квесты «Код Минска» (3 маршрута)", "web_app": {"url": WEBAPP_URL}}])
    rows.append([{"text": "⏱ План и бюджет"}, {"text": "🌧 План Б (погода)"}])
    rows.append([{"text": "🛡 Безопасность и правила"}])
    return {"keyboard": rows, "resize_keyboard": True}


def send_message(chat_id: int, text: str, reply_markup: dict | None = None) -> None:
    payload = {"chat_id": chat_id, "text": text, "parse_mode": "HTML"}
    if reply_markup:
        payload["reply_markup"] = reply_markup
    tg_request("sendMessage", payload)


def handle_web_app_data(chat_id: int, user: dict, raw_data: str) -> None:
    """Сохраняет реальный отзыв тестировщика, пришедший из Telegram Mini App."""
    try:
        parsed = json.loads(raw_data)
    except json.JSONDecodeError:
        send_message(chat_id, "Получены данные из приложения:\n" + raw_data)
        return

    if parsed.get("type") == "quest_feedback":
        ts = datetime.now().strftime("%Y-%m-%d %H:%M")
        username = user.get("username") or user.get("first_name") or str(chat_id)
        route_title = parsed.get("routeTitle") or "Код Востока: от Алмаза до оранжереи"
        entry = (
            f"[{ts}] @{username} | Маршрут: {route_title} | Имя/группа: {parsed.get('name')} | "
            f"Оценка: {parsed.get('rating')}/5 | Решено: {parsed.get('solved', 0)}/5\n"
            f"  Понравилось: {parsed.get('liked')}\n"
            f"  Доработать: {parsed.get('improve') or '—'}\n"
            + "-" * 50 + "\n"
        )
        with REVIEWS_FILE.open("a", encoding="utf-8") as f:
            f.write(entry)
        send_message(
            chat_id,
            f"✅ <b>Спасибо! Ваш отзыв по маршруту «{route_title}» получен и сохранён в reviews_log.txt.</b>\n"
            "Эти реальные ответы помогут команде улучшить квест-путеводитель.",
            build_main_keyboard(),
        )


def handle_text(chat_id: int, text: str) -> None:
    if text == "/start":
        note = ""
        if not WEBAPP_URL.startswith("https://"):
            note = (
                "\n\n⚠️ <i>Для запуска Mini App внутри Telegram укажите HTTPS-ссылку "
                "в переменной WEBAPP_URL в файле .env (например, с GitHub Pages).</i>"
            )
        send_message(
            chat_id,
            "<b>Привет! Это квест-путеводитель «Код Минска» (3 маршрута по городу)</b> 🗺\n\n"
            "1️⃣ <b>Код Востока</b> — НББ → Слепянская система → Мозаики → Детская ж/д → Парк Челюскинцев → Ботсад\n"
            "2️⃣ <b>Тайны Верхнего города</b> — Ратуша → Площадь Свободы → Троицкое → Александровский сквер → Купаловский → Красный костёл\n"
            "3️⃣ <b>Стрит-арт и Свислочь</b> — Площадь Победы → Парк Горького → Набережная → ул. Октябрьская → Стадион «Динамо» → Ворота Минска\n\n"
            "• По 6 реальных локаций и 5 заданий на каждом маршруте\n"
            "• Аудиогид, интерактивная карта и кнопка «План Б» на плохую погоду\n"
            "• Удобно как с телефона (Telegram Mini App), так и с ПК!\n\n"
            "Нажмите кнопку <b>«🗺 Открыть квесты «Код Минска» (3 маршрута)»</b> внизу экрана!" + note,
            build_main_keyboard(),
        )
    elif text == "⏱ План и бюджет":
        send_message(
            chat_id,
            "<b>⏱ Время на любой из 3 маршрутов:</b> 2–3,5 часа (включая паузу 15–20 мин).\n"
            "<b>💳 Бюджет на 1 участника:</b>\n"
            "• <b>Бесплатный режим (0 BYN):</b> внешний осмотр архитектуры, скверы, мозаики и стрит-арт на всех 3 маршрутах.\n"
            "• <b>Полный режим:</b>\n"
            "  — Маршрут 1 (Восток): ~10 BYN смотровая НББ + 15 BYN Ботсад/оранжерея (льготный ~7–8 BYN).\n"
            "  — Маршрут 2 (Верхний город): ~0–12 BYN (опционально билет в Ратушу).\n"
            "  — Маршрут 3 (Стрит-арт и Свислочь): ~0–15 BYN (аттракционы/кофе на Октябрьской).\n"
            "⚠️ <i>Понедельник в Ботаническом саду — санитарный выходной!</i>",
            build_main_keyboard(),
        )
    elif text == "🌧 План Б (погода)":
        send_message(
            chat_id,
            "<b>🌧 План Б на дождь или холод:</b>\n"
            "• <b>Восток:</b> холл НББ / ТРЦ Dana Mall → 2 остановки на метро → тёплая оранжерея Ботсада (+20°C, кроме ПН).\n"
            "• <b>Верхний город:</b> ТЦ «Столица» / залы Ратуши и соборов → переход в метро пл. Независимости → холл Красного костёла.\n"
            "• <b>Стрит-арт и Свислочь:</b> короткие перебежки между муралами и уютные кофейни ул. Октябрьской → подземный переход и зал ж/д вокзала у Ворот Минска.",
            build_main_keyboard(),
        )
    elif text == "🛡 Безопасность и правила":
        send_message(
            chat_id,
            "<b>🛡 Памятка безопасности для всех маршрутов:</b>\n"
            "• Переходите проспект Независимости, ул. Ленина и ул. Свердлова только по подземным и регулируемым переходам.\n"
            "• У набережной Свислочи и канала Слепянской системы не подходите к скользкому краю и не выходите на лёд.\n"
            "• В действующих храмах соблюдайте тишину; на ул. Октябрьской уступайте дорогу велосипедистам.",
            build_main_keyboard(),
        )
    else:
        send_message(
            chat_id,
            "Используйте кнопки меню ниже или команду /start, чтобы открыть квест.",
            build_main_keyboard(),
        )


def main() -> None:
    if not BOT_TOKEN:
        raise SystemExit(
            "Ошибка: не задан BOT_TOKEN. Скопируйте .env.example в .env и впишите токен от @BotFather."
        )
    print(f"Бот запущен. WEBAPP_URL={WEBAPP_URL or '(не задан)'}")
    offset = 0
    while True:
        try:
            res = tg_request("getUpdates", {"offset": offset, "timeout": 25}, timeout=35)
            for upd in res.get("result", []):
                offset = upd["update_id"] + 1
                msg = upd.get("message")
                if not msg:
                    continue
                chat_id = msg["chat"]["id"]
                if "web_app_data" in msg:
                    handle_web_app_data(chat_id, msg.get("from", {}), msg["web_app_data"].get("data", ""))
                elif "text" in msg:
                    handle_text(chat_id, msg["text"].strip())
        except urllib.error.HTTPError as e:
            print(f"HTTP error: {e.code} {e.reason}")
            time.sleep(3)
        except Exception as e:
            print(f"Polling error: {e}")
            time.sleep(3)


if __name__ == "__main__":
    main()

