import { expect, test } from "@playwright/test";

test("medical calendar creates, links, completes and persists planned events", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("life-maps", 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const source = [{ id: "calendar-history-source", date: "2026-11-20", kind: "other", title: "Приём терапевта", description: "Осмотр", facility: "Клиника" }];
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("app-records", "readwrite");
      transaction.objectStore("app-records").put({ key: "guest::healthEvents", value: source, revision: 1 });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    const channel = new BroadcastChannel("life-maps:records");
    channel.postMessage({ key: "healthEvents", scope: "guest", revision: 1, value: source });
    channel.close();
  });

  await page.getByRole("button", { name: "Календарь" }).click();
  await expect(page.getByRole("heading", { name: "Планы и напоминания" })).toBeVisible();
  await page.getByRole("button", { name: "Добавить событие" }).click();
  await page.getByLabel("Тип события").selectOption("appointment");
  await page.getByLabel("Название", { exact: true }).fill("Контрольный приём терапевта");
  await page.getByLabel("Дата начала").fill("2026-12-10");
  await page.getByLabel("Время", { exact: true }).fill("10:30");
  await page.getByLabel("Врач / учреждение / место").fill("Городская клиника");
  await page.getByLabel("Связать с медицинской историей").selectOption("health:calendar-history-source");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();

  const manager = page.getByRole("region", { name: "Планирование медицинских событий" });
  const planned = manager.locator("article").filter({ hasText: "Контрольный приём терапевта" });
  await expect(planned).toContainText("Приём врача");
  await expect(planned).toContainText("Связано: Событие здоровья");
  await expect(planned).toContainText("Городская клиника");
  await planned.getByRole("button", { name: "Открыть медицинскую историю" }).click();
  await expect(page.getByRole("tab", { name: "История", exact: true })).toHaveAttribute("aria-selected", "true");

  await page.reload();
  await page.getByRole("button", { name: "Календарь" }).click();
  const restoredManager = page.getByRole("region", { name: "Планирование медицинских событий" });
  const restored = restoredManager.locator("article").filter({ hasText: "Контрольный приём терапевта" });
  await expect(restored).toContainText("Запланировано");
  await restored.getByRole("button", { name: "Отметить выполненным" }).click();
  await expect(restored).toContainText("Выполнено");
});

test("treatment courses keep their end date and can be edited or deleted", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Календарь" }).click();
  await page.getByRole("button", { name: "Добавить событие" }).click();
  await page.getByLabel("Тип события").selectOption("treatment");
  await page.getByLabel("Название", { exact: true }).fill("Курс лечения");
  await page.getByLabel("Дата начала").fill("2026-12-01");
  await page.getByLabel("Дата окончания курса").fill("2026-12-14");
  await page.getByLabel("Примечания, схема или подготовка").fill("Схема по назначению врача");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();

  const manager = page.getByRole("region", { name: "Планирование медицинских событий" });
  const course = manager.locator("article").filter({ hasText: "Курс лечения" });
  await expect(course).toContainText("курс до 2026-12-14");
  await course.getByRole("button", { name: "Изменить: Курс лечения" }).click();
  await page.getByLabel("Дата окончания курса").fill("2026-12-15");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(manager.locator("article").filter({ hasText: "Курс лечения" })).toContainText("курс до 2026-12-15");

  page.once("dialog", dialog => dialog.accept());
  await manager.locator("article").filter({ hasText: "Курс лечения" }).getByRole("button", { name: "Удалить: Курс лечения" }).click();
  await expect(manager.locator("article").filter({ hasText: "Курс лечения" })).toHaveCount(0);
});

test("calendar plans stay isolated between adult and child profiles", async ({ page }) => {
  const childName = `Профиль календаря ${Date.now()}`;
  await page.goto("/");
  await page.getByRole("button", { name: "Семья" }).click();
  await page.getByRole("button", { name: "Изменить" }).click();
  await page.getByRole("button", { name: "Добавить ребёнка" }).click();
  await page.getByPlaceholder("Имя").fill(childName);
  await page.getByPlaceholder("Год рождения (2022)").fill("2021");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await page.getByRole("button", { name: "Готово" }).click();

  await page.getByRole("button", { name: "Календарь" }).click();
  const profile = page.getByLabel("Планирование для профиля");
  await profile.selectOption({ label: childName });
  await page.getByRole("button", { name: "Добавить событие" }).click();
  await page.getByLabel("Название", { exact: true }).fill("Детское обследование");
  await page.getByLabel("Дата начала").fill("2026-12-18");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.locator("article").filter({ hasText: "Детское обследование" }).last()).toBeVisible();

  await profile.selectOption("adult");
  await expect(page.locator("article").filter({ hasText: "Детское обследование" })).toHaveCount(0);
  await profile.selectOption({ label: childName });
  await expect(page.locator("article").filter({ hasText: "Детское обследование" }).last()).toBeVisible();
});
