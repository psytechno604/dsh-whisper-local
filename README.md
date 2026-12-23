# dsh-whisper-local

Локальный провайдер распознавания русской речи для DeepSeek Harness.

Использует `whisper.cpp` с моделью `large-v3-turbo`, Metal и технический словарь. Аудио не покидает Mac.

## Лицензия

MIT. См. [LICENSE](LICENSE).

Модель Whisper и `whisper.cpp` распространяются по лицензии MIT. Модель скачивается отдельно и в репозиторий не входит.

## Требования

- macOS на Apple Silicon;
- Homebrew;
- `whisper-server` из `whisper-cpp`;
- около 2 ГБ на модель.

## Установка

```bash
brew install whisper-cpp
./scripts/install.sh
npm test
```

Скрипт скачает модель, создаст словарь, установит LaunchAgent и запустит сервис на `127.0.0.1:18797`.

Проверка:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18797/
launchctl print gui/$(id -u)/com.jobsearch.whisper | head
```

## DSH

Установить локальный bundle:

```text
Plugins -> Add plugin -> путь к локальной папке проекта
```

Провайдер `whisper-local` выбирается автоматически. Язык `ru`; при необходимости можно оставить `auto`.

## Словарь

Файл: `~/.config/jobsearch/whisper-dictionary.json`.

Каждый термин содержит `canonical` и `aliases`. Prompt смещает модель, постобработка гарантирует написание.

## Ограничения

- WAV PCM16, 16 кГц, моно;
- до 120 секунд;
- один активный запрос;
- нет fallback на SenseVoice;
- при недоступном сервисе DSH покажет ошибку.

## Удаление

```bash
./scripts/uninstall.sh
```
