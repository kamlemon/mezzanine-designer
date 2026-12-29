# MEZZANINE — Engineering Design Studio

Этап 0. Интерактивный визуальный прототип проектирования складских мезонинов.

```sh
npm ci
npm run dev
```

Корневой адрес открывает редактор демонстрационного этажа. Раздел «Проекты» доступен через логотип или маршрут `/#projects`. Конструктор стеллажа доступен через верхнюю панель или маршрут `/#rack`.

Горячие клавиши редактора — **V** (выбор), **H** (перемещение), **M** (измерение на плане), **0** (вписать чертёж).

```sh
npm run build
npx playwright install chromium
npm test
```

В облачной среде с системным Chromium можно запустить `MEZZANINE_CHROMIUM=/usr/bin/chromium npm test`. Скриншоты находятся в `test-results/`.

Полное техническое задание — [SPEC.md](SPEC.md). Состояние этапа — [PROGRESS.md](PROGRESS.md).

## GitHub Pages

В репозитории откройте **Settings → Pages → Build and deployment → Source** и выберите **GitHub Actions**. После слияния в `main` workflow **Test and deploy to GitHub Pages** соберёт приложение, запустит тесты и опубликует `dist`. Pull Request запускает сборку и тесты. Если источник Pages настроен уже после слияния, запустите workflow вручную через **Actions → Run workflow**, выбрав ветку `main`.

GitHub покажет адрес опубликованного приложения в **Settings → Pages** и на странице развёртывания. Репозиторий публичный. В сборке используются демонстрационные данные.
