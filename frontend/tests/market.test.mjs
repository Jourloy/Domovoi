import assert from "node:assert/strict";
import test from "node:test";
import {marketDecision, onlineChange, readMarket} from "../lib/market.ts";

test("existing reports keep the analyst's choices, observed conflict, uncertain demand and comparable figures separate", () => {
	const report = readMarket(`**Рекомендую Б. Уверенность средняя.** Проверим одну смену.

## С чем конкурируем
Срез на 12.10.2026. Цена без скидки.

| Игра и дата в Steam | Почему выберут эту игру | USD | Пик и дата · отзывов |
| --- | --- | --- | --- |
| [Смена](https://example.org/game) · 01.05.26 | Общая мастерская | 7,99 | [1 200 — 02.05.26 · 32](https://example.org/peak) |

## Спрос и конкуренция
**Факты.** Средний онлайн в августе и сентябре 2026 по Steam Charts — [4 190 → 3 048 у Цеха](https://example.org/chart) и [16,75 → 14,29 у Смены](https://example.org/other). Массовый спрос пока не подтверждён.

В каталоге вышло [1 083 → 2 649 игр с тегом Co-Op](https://example.org/tag).

**Цена и поиск.** Есть [скидка](https://example.org/sale). Ещё один риск — [игра с идентичным названием в Steam с 02.06.21](https://example.org/name). До релиза рекомендую проверить название.

## Три направления
**А. Большая мастерская.** Много заказов. Отличие трудно показать. **Проверка** — тест на бумаге.

**Б. «Ещё смену?»** Команда сама выбирает темп. Сбой выглядит как ошибка игры. **Проверка** — сыграть вдвоём.

**В. Тихий цех.** Спокойный ритм. Риск скуки в группе.

## Задание команде
**Какой вариант оставляем?**`);
	assert.equal(report.lead, "Рекомендую Б. Уверенность средняя.");
	assert.deepEqual(report.directions.map(d => d.key), ["А", "Б", "В"]);
	assert.equal(report.directions[1].title, "«Ещё смену?»");
	assert.equal(report.directions[1].test, "сыграть вдвоём.");
	assert.equal(report.directions[0].cons, "Отличие трудно показать.");
	assert.equal(report.directions[2].cons, "Риск скуки в группе.");
	assert.equal(report.issues.length, 1);
	assert.equal(report.issues[0].url, "https://example.org/name");
	assert.match(report.issues[0].text, /идентичным названием/);
	assert.deepEqual(report.risks.map(item => item.text), ["Массовый спрос пока не подтверждён."]);
	assert.equal(report.competitors[0].name, "Смена");
	assert.equal(report.competitors[0].metrics[1].value, "1 200 — 02.05.26");
	assert.equal(report.competitors[0].metrics[2].value, "32");
	assert.match(report.period, /августе и сентябре 2026/);
	assert.deepEqual(report.online.map(item => [item.name, item.before, item.after]), [
		["Цеха", "4 190", "3 048"], ["Смены", "16,75", "14,29"],
	]);
});

test("structured Markdown keeps links, trade-offs, tests and dates for the decision", () => {
	const report = readMarket(`**Рекомендую В.**

## Подтверждённые проблемы
- [Есть тёзка](https://example.org/app).
## Возможные риски
- Игры могут перепутать.

| Направление | Плюсы | Минусы | Проверка |
| --- | --- | --- | --- |
| **А. Соло** | Короткий цикл | Мало задач | Одна сессия |
| Б. Дуэт | Разговор | Сложная сеть | Две пары |
| В. Группа | Роли | Стоимость | Три команды |

| Игра | Чем конкурирует | Цена | Пик онлайна | Отзывы |
| --- | --- | --- | --- | --- |
| [Пример](https://example.org) | Темп | 5 € | 230 | 80 |

## Средний онлайн
| Игра | Март 2026 | Апрель 2026 |
| --- | --- | --- |
| Пример | 0 | [23](https://example.org/chart) |`);
	assert.equal(report.issues[0].url, "https://example.org/app");
	assert.equal(report.risks[0].text, "Игры могут перепутать.");
	assert.equal(report.directions[1].pros, "Разговор");
	assert.equal(report.directions[1].cons, "Сложная сеть");
	assert.equal(report.competitors.length, 1);
	assert.equal(report.online[0].before, "0");
	assert.equal(report.online[0].url, "https://example.org/chart");
	assert.match(report.period, /Март 2026.*Апрель 2026/);
	assert.equal(marketDecision(report.directions[1], ""), "I choose option Б — Дуэт");
	assert.equal(marketDecision(report.directions[0], "  Keep the style. "), "I choose option А — Соло\n\nKeep the style.");
});

test("reports in English are read just as the Russian ones", () => {
	const report = readMarket(`**I recommend B with moderate confidence.** Test one shift.

As of 10/12/2026. Prices without discounts.

| Game and date on Steam | Differentiator | USD | Peak and date · reviews |
| --- | --- | --- | --- |
| [Shift](https://example.org/game) · 05/01/26 | A shared workshop | 7.99 | [1,200 — 05/02/26 · 32](https://example.org/peak) |

Average concurrent players in August and September 2026 — [16.75 → 14.29 for Shift](https://example.org/chart). Mass demand is not yet confirmed.

There is [a game with an identical name on Steam](https://example.org/name). I recommend checking the name before release.

**A. Large workshop.** Many orders. It is hard to show the difference. **Test** — a paper prototype.

**B. One more shift.** Pros: the team sets the pace. Risk of boredom in a group. **Test** — play it in pairs.`);
	assert.equal(report.lead, "I recommend B with moderate confidence.");
	assert.match(report.snapshot, /10\/12\/2026/);
	assert.deepEqual(report.directions.map(({key, cons, test}) => [key, cons, test]), [
		["A", "It is hard to show the difference.", "a paper prototype."],
		["B", "Risk of boredom in a group.", "play it in pairs."],
	]);
	assert.equal(report.directions[1].pros, "the team sets the pace.");
	assert.deepEqual(report.competitors[0].metrics.slice(1), [
		{label: "Peak and date", value: "1,200 — 05/02/26"}, {label: "Reviews", value: "32"},
	]);
	assert.deepEqual(report.online, [{name: "Shift", before: "16.75", after: "14.29", url: "https://example.org/chart"}]);
	assert.equal(report.period, "in August and September 2026");
	assert.deepEqual(report.risks.map(item => item.text), ["Mass demand is not yet confirmed."]);
	assert.match(report.issues[0].text, /identical name on Steam\. I recommend checking/);

	const structured = readMarket(`## Confirmed issues
- [The name is in use](https://example.org/app).
## Potential risks
- People may mix the games up.

| Direction | Pros | Cons | Test |
| --- | --- | --- | --- |
| A. Solo | Short loop | Few tasks | One session |
| B. Duo | Talking | Hard networking | Two pairs |

| Game | Differentiator | Price | Peak players | Reviews |
| --- | --- | --- | --- | --- |
| [Sample](https://example.org) | Pace | $5 | 230 | 80 |

## Average concurrent players
| Game | March 2026 | April 2026 |
| --- | --- | --- |
| Sample | 0 | [23](https://example.org/chart) |`);
	assert.deepEqual([structured.issues.length, structured.risks.length, structured.competitors.length], [1, 1, 1]);
	assert.deepEqual(structured.directions[1], {key: "B", title: "Duo", pros: "Talking", cons: "Hard networking", test: "Two pairs"});
	assert.equal(structured.period, "March 2026 → April 2026");
});

test("prose, hypothetical conflicts and unrelated tables cannot create a choice or a confirmed issue", () => {
	const report = readMarket(`Возможно, появится игра с таким же названием.

| Дата | Оценка |
| --- | --- |
| 12.12 | 5 |

**А. Только один вариант**`);
	assert.deepEqual(report.directions, []);
	assert.deepEqual(report.competitors, []);
	assert.deepEqual(report.issues, []);
	assert.equal(marketDecision(undefined, "  My own option  "), "My own option");
	assert.equal(marketDecision(undefined, " "), undefined);
});

test("only comparable online counts with a nonzero baseline get a calculated change", () => {
	assert.match(onlineChange({before: "4 190", after: "3 048"}), /^-27\.3%$/);
	assert.match(onlineChange({before: "16,75", after: "14,29"}), /^-14\.7%$/);
	assert.match(onlineChange({before: "10", after: "15"}), /^\+50%$/);
	assert.match(onlineChange({before: "800", after: "1,234.5"}), /^\+54\.3%$/);
	for (const before of ["0", "10–15", "≈100", "нет данных"]) {
		assert.equal(onlineChange({before, after: "15"}), null);
	}
});

test("headings and list items work as choices but duplicate labels and unsafe sources do not", () => {
	const options = `### Вариант А — Короткая смена
Плюс — одна карта. Минус — мало заказов.

### Вариант Б — Длинная смена
Два района.`;
	const {directions} = readMarket(options);
	assert.equal(directions[0].pros, "одна карта.");
	assert.equal(directions[0].cons, "мало заказов.");
	assert.deepEqual(readMarket(options + "\n\n" + options).directions, []);
	assert.deepEqual(readMarket("- **A. One**\n- **B. Two**\n- **C. Three**").directions.map(d => d.key), ["A", "B", "C"]);
	assert.equal(readMarket("## Возможные риски\n- [Проверить](javascript:alert(1))").risks[0].url, undefined);
});
