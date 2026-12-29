import { openLocalWorkspace } from "./local-workspace";
import { expect, test, type Page } from "@playwright/test";

async function waitForCustomLabDataToPersist(page: Page) {
  await expect.poll(async () => page.evaluate(async () => {
    const scope = localStorage.getItem("life-maps:active-storage-scope") || "guest";
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("life-maps", 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const readRecord = (key: string) => new Promise<{ value?: unknown } | undefined>((resolve, reject) => {
        const request = database.transaction("app-records", "readonly")
          .objectStore("app-records").get(`${scope}::${key}`);
        request.onsuccess = () => resolve(request.result as { value?: unknown } | undefined);
        request.onerror = () => reject(request.error);
      });
      const [testsRecord, measurementsRecord] = await Promise.all([
        readRecord("labCustomTests"),
        readRecord("labMeasurements"),
      ]);
      const tests = testsRecord?.value;
      if (!Array.isArray(tests)) return false;
      const customTest = tests.find((item: { id?: string; name?: string }) =>
        item.name === "Мой дополнительный анализ E2E");
      if (!customTest?.id) return false;
      const measurements = measurementsRecord?.value as Record<string, unknown> | undefined;
      const values = measurements?.[customTest.id];
      return Array.isArray(values) && values.some((item: { value?: string; unit?: string }) =>
        item.value === "готово" && item.unit === "качественный");
    } finally {
      database.close();
    }
  }), { timeout: 10_000, message: "Custom lab test and its result should be committed to IndexedDB before reload" }).toBe(true);
}

test("renders the content of every health sub-section", async ({ page }) => {
  await openLocalWorkspace(page);
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();

  await page.getByRole("tab", { name: "Гинеколог", exact: true }).click();
  await page.getByRole("button", { name: "Гинеколог: анализы и скрининг" }).click();
  await expect(page.getByTestId("lab-test-gyn-cytology-20")).toBeVisible();
  await expect(page.getByTestId("lab-test-gyn-hpv-30")).toBeVisible();

  await page.getByRole("tab", { name: "Уролог", exact: true }).click();
  await page.getByRole("button", { name: "Уролог: анализы и скрининг" }).click();
  await expect(page.getByTestId("lab-test-uro-psa-45")).toBeVisible();
  await expect(page.getByTestId("lab-test-uro-semen-fertility")).toBeVisible();

  await page.getByRole("tab", { name: "Стоматолог", exact: true }).click();
  await expect(page.locator('[id^="medical-source-dental-"]')).toHaveCount(32);
  await expect(page.getByText("Верхняя челюсть (FDI)")).toBeVisible();
  await expect(page.getByText("Нижняя челюсть (FDI)")).toBeVisible();

  await page.getByRole("tab", { name: "УЗИ", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Архив УЗИ" })).toBeVisible();

  await page.getByRole("tab", { name: "Прививки", exact: true }).click();
  await expect(page.getByRole("button", { name: /Изменить статус вакцины/ }).first()).toBeVisible();

  await page.getByRole("tab", { name: "События", exact: true }).click();
  await expect(page.getByRole("button", { name: "Добавить", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "На контроле", exact: true }).click();
  await expect(page.getByRole("button", { name: "Добавить", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "История", exact: true }).click();
  await expect(page.getByRole("region", { name: "Единая медицинская история" })).toBeVisible();

  await page.getByRole("tab", { name: "Профилактика", exact: true }).click();
  await expect(page.getByText("Справочные ориентиры по возрастным этапам.")).toBeVisible();
});

test("gynecology and urology measurements persist in their own storage namespaces", async ({ page }) => {
  await openLocalWorkspace(page);
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();

  await page.getByRole("tab", { name: "Гинеколог", exact: true }).click();
  await page.getByRole("button", { name: "Гинеколог: анализы и скрининг" }).click();
  const gynTest = page.getByTestId("lab-test-gyn-cytology-20");
  await gynTest.getByRole("button", { name: "+ Значение", exact: true }).click();
  await page.getByLabel("Дата анализа").fill(await page.evaluate(() => new Date().toISOString().slice(0, 10)));
  await page.getByLabel("Значение результата").fill("NILM E2E");
  await page.getByRole("button", { name: "Сохранить результат" }).click();
  await expect(gynTest).toContainText("NILM E2E");

  await page.getByRole("tab", { name: "Уролог", exact: true }).click();
  await page.getByRole("button", { name: "Уролог: анализы и скрининг" }).click();
  const uroTest = page.getByTestId("lab-test-uro-psa-45");
  await uroTest.getByRole("button", { name: "+ Значение", exact: true }).click();
  await page.getByLabel("Дата анализа").fill(await page.evaluate(() => new Date().toISOString().slice(0, 10)));
  await page.getByLabel("Значение результата").fill("1.1");
  await page.getByLabel("Единицы измерения").fill("нг/мл");
  await page.getByRole("button", { name: "Сохранить результат" }).click();
  await expect(uroTest).toContainText("1.1 нг/мл");

  await page.reload();
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "Гинеколог", exact: true }).click();
  await page.getByRole("button", { name: "Гинеколог: анализы и скрининг" }).click();
  await expect(page.getByTestId("lab-test-gyn-cytology-20")).toContainText("NILM E2E");

  await page.getByRole("tab", { name: "Уролог", exact: true }).click();
  await page.getByRole("button", { name: "Уролог: анализы и скрининг" }).click();
  await expect(page.getByTestId("lab-test-uro-psa-45")).toContainText("1.1 нг/мл");
});

test("ultrasound records keep the report metadata and up to three files after reload", async ({ page }) => {
  await openLocalWorkspace(page);
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "УЗИ", exact: true }).click();
  await page.getByRole("button", { name: "Добавить УЗИ" }).click();

  await page.getByLabel("Вид УЗИ").selectOption("УЗИ щитовидной железы");
  await page.getByLabel("Дата УЗИ").fill("2026-12-24");
  await page.getByLabel("Фамилия врача УЗИ").fill("Иванова");
  await page.getByLabel("Описание результата УЗИ").fill("УЗ-признаки диффузных изменений. Очаговых образований не выявлено.");

  await page.getByLabel("Файлы УЗИ").setInputFiles([
    { name: "thyroid-1.jpg", mimeType: "image/jpeg", buffer: Buffer.from("image-one") },
    { name: "thyroid-2.png", mimeType: "image/png", buffer: Buffer.from("image-two") },
    { name: "thyroid-report.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") },
  ]);
  await expect(page.getByText("Фото и PDF (3/3)")).toBeVisible();
  await page.getByRole("button", { name: "Сохранить УЗИ" }).click();

  let record = page.locator('[data-testid^="ultrasound-record-"]');
  await expect(record).toContainText("Иванова");
  await expect(record).toContainText("УЗ-признаки диффузных изменений");
  await expect(record.getByRole("link", { name: "Открыть вложение thyroid-1.jpg" })).toBeVisible();
  await expect(record.getByRole("link", { name: "Открыть вложение thyroid-2.png" })).toBeVisible();
  await expect(record.getByRole("link", { name: "Открыть вложение thyroid-report.pdf" })).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "УЗИ", exact: true }).click();
  record = page.locator('[data-testid^="ultrasound-record-"]');
  await expect(record).toContainText("Иванова");
  await expect(record.getByRole("link")).toHaveCount(3);

  await record.getByRole("button", { name: "Изменить УЗИ УЗИ щитовидной железы от 2026-12-24" }).click();
  await expect(page.getByRole("button", { name: "Добавить файл" })).toBeDisabled();
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  page.once("dialog", dialog => dialog.accept());
  await record.getByRole("button", { name: "Удалить УЗИ УЗИ щитовидной железы от 2026-12-24" }).click();
  await expect(record).toHaveCount(0);
});

test("child ultrasound archive is isolated to the selected child profile", async ({ page }) => {
  await openLocalWorkspace(page);
  await page.getByRole("button", { name: "Семья" }).click();
  await page.getByRole("button", { name: "Изменить" }).click();
  await page.getByRole("button", { name: "Добавить ребёнка" }).click();
  await page.getByLabel("Имя ребёнка").fill("Профиль УЗИ");
  await page.getByLabel("Год рождения ребёнка").fill("2020");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await page.getByRole("button", { name: "Готово" }).click();
  await page.getByRole("button", { name: "Открыть профиль ребёнка Профиль УЗИ, 6 лет" }).click();

  await page.getByRole("tab", { name: "УЗИ", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Архив УЗИ" })).toBeVisible();
  await page.getByRole("button", { name: "Добавить УЗИ" }).click();
  await page.getByLabel("Вид УЗИ").selectOption("УЗИ почек и мочевыводящих путей");
  await page.getByLabel("Дата УЗИ").fill("2026-12-24");
  await page.getByLabel("Фамилия врача УЗИ").fill("Петров");
  await page.getByLabel("Описание результата УЗИ").fill("Детское исследование, запись профиля.");
  await page.getByRole("button", { name: "Сохранить УЗИ" }).click();
  await expect(page.locator('[data-testid^="ultrasound-record-"]')).toContainText("Детское исследование");

  await page.getByRole("button", { name: "Вернуться к семье" }).click();
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "УЗИ", exact: true }).click();
  await expect(page.getByText("Исследований пока нет")).toBeVisible();

  await page.getByRole("button", { name: "Семья" }).click();
  await page.getByRole("button", { name: "Открыть профиль ребёнка Профиль УЗИ, 6 лет" }).click();
  await page.getByRole("tab", { name: "УЗИ", exact: true }).click();
  await expect(page.locator('[data-testid^="ultrasound-record-"]')).toContainText("Петров");
});

test("users can add a custom lab test and keep it with results after reload", async ({ page }) => {
  await openLocalWorkspace(page);
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "Анализы", exact: true }).click();

  await page.getByRole("button", { name: "+ Добавить свой анализ" }).click();
  await page.getByLabel("Название собственного анализа").fill("Мой дополнительный анализ E2E");
  await page.getByLabel("Описание собственного анализа").fill("Личный анализ по назначению врача");
  await page.getByLabel("Периодичность собственного анализа").fill("По индивидуальному графику");
  await page.getByRole("button", { name: "Сохранить анализ в список" }).click();

  // The custom stage is opened automatically after saving the new item.
  const customTest = page.locator('[data-testid^="lab-test-custom-"]');
  await expect(customTest).toContainText("Мой дополнительный анализ E2E");
  await expect(customTest).toContainText("По индивидуальному графику");
  await customTest.getByRole("button", { name: "+ Значение", exact: true }).click();
  await page.getByLabel("Дата анализа").fill(await page.evaluate(() => new Date().toISOString().slice(0, 10)));
  await page.getByLabel("Значение результата").fill("готово");
  await page.getByLabel("Единицы измерения").fill("качественный");
  await page.getByRole("button", { name: "Сохранить результат" }).click();
  await expect(customTest).toContainText("готово качественный");
  // React updates optimistically; wait for both IndexedDB transactions to commit
  // before reloading so this test verifies restoration, not write scheduling.
  await waitForCustomLabDataToPersist(page);

  await page.reload();
  await page.getByRole("button", { name: "Здоровье", exact: true }).click();
  await page.getByRole("tab", { name: "Анализы", exact: true }).click();
  await page.getByRole("button", { name: "Мои анализы" }).click();
  const restoredTest = page.locator('[data-testid^="lab-test-custom-"]');
  await expect(restoredTest).toContainText("Мой дополнительный анализ E2E");
  await expect(restoredTest).toContainText("готово качественный");

  page.once("dialog", dialog => dialog.accept());
  await restoredTest.getByRole("button", { name: "Удалить свой анализ" }).click();
  await expect(restoredTest).toHaveCount(0);
});

