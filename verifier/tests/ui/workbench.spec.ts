import { expect, test, type Page } from "@playwright/test";
import {
  actionButton,
  assertNoOverflow,
  currentAccession,
  detail,
  field,
  filterPanel,
  login,
  openPrimaryActions,
  platePlan,
  resetContext,
  resetFilters,
  rows,
  selectRow,
  smallTouchTargets,
  VIEWPORTS,
  EDIT_FIELDS,
} from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetContext(request);
});

test("六视口：无横向溢出、三/两/单栏、主操作可达与触控目标", async ({ browser, request }) => {
  for (const viewport of VIEWPORTS) {
    await resetContext(request);
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await login(page);
    await selectRow(page, 0);
    await assertNoOverflow(page);

    const boxes = await page.evaluate(() => {
      const rect = (label: string) => {
        const element = document.querySelector(`[aria-label="${label}"]`);
        if (!element) return null;
        const style = window.getComputedStyle(element);
        const box = element.getBoundingClientRect();
        if (style.display === "none" || style.visibility === "hidden" || box.width === 0 || box.height === 0) return null;
        return { x: box.x, y: box.y, w: box.width, h: box.height, right: box.right, bottom: box.bottom };
      };
      return { list: rect("标本列表"), detail: rect("著录详情"), plate: rect("图版") };
    });

    expect(boxes.detail, `${viewport.width}×${viewport.height} 详情区必须可见`).not.toBeNull();
    expect(boxes.plate, `${viewport.width}×${viewport.height} 图版区必须可见`).not.toBeNull();
    const detailBox = boxes.detail!;
    const plateBox = boxes.plate!;

    if (viewport.width >= 1280) {
      const listBox = boxes.list;
      expect(listBox, `${viewport.width} 应为三栏，列表必须可见`).not.toBeNull();
      expect(listBox!.right).toBeLessThanOrEqual(detailBox.x + 2);
      expect(detailBox.right).toBeLessThanOrEqual(plateBox.x + 2);
      expect(listBox!.y).toBeLessThan(plateBox.bottom);
      expect(plateBox.y).toBeLessThan(listBox!.bottom);
    } else if (viewport.width >= 768) {
      const listBox = boxes.list;
      expect(listBox, `${viewport.width} 应为两栏，列表必须可见`).not.toBeNull();
      expect(listBox!.right).toBeLessThanOrEqual(detailBox.x + 2);
      expect(Math.abs(plateBox.x - detailBox.x)).toBeLessThanOrEqual(2);
      expect(plateBox.y).toBeGreaterThanOrEqual(detailBox.bottom - 2);
      expect(listBox!.y).toBeLessThan(detailBox.bottom);
    } else {
      expect(boxes.list, `${viewport.width} 选中后应为单栏详情，列表收起`).toBeNull();
      expect(Math.abs(plateBox.x - detailBox.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(plateBox.w - detailBox.w)).toBeLessThanOrEqual(3);
      expect(plateBox.y).toBeGreaterThanOrEqual(detailBox.bottom - 2);
    }

    await openPrimaryActions(page);
    for (const name of ["保存草稿", "送审通过"] as const) {
      const button = await actionButton(page, name);
      const box = await button.boundingBox();
      expect(box, `${viewport.width}: ${name} 必须可见`).not.toBeNull();
      expect(box!.x, `${viewport.width}: ${name} 不得横向越界`).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(box!.y, `${viewport.width}: ${name} 不得在视口下方不可达`).toBeGreaterThanOrEqual(-1);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
    }

    if (viewport.width <= 768) {
      const small = await smallTouchTargets(page);
      expect(
        small,
        `${viewport.width}×${viewport.height} 存在小于 44×44 的触控目标: ${JSON.stringify(small.slice(0, 8))}`,
      ).toEqual([]);
    }
    await context.close();
  }
});

const IMAGE_CASES = [
  { width: 1440, height: 900, dpr: 1 },
  { width: 1024, height: 768, dpr: 1 },
  { width: 768, height: 1024, dpr: 1 },
  { width: 390, height: 844, dpr: 1 },
  { width: 320, height: 568, dpr: 1 },
  { width: 390, height: 844, dpr: 2 },
  { width: 1440, height: 900, dpr: 2 },
];

for (const imageCase of IMAGE_CASES) {
  test(`图版按容器宽×DPR 选档：${imageCase.width}×${imageCase.height} @${imageCase.dpr}x`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: imageCase.width, height: imageCase.height },
      deviceScaleFactor: imageCase.dpr,
    });
    const page = await context.newPage();
    const imageRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/image")) imageRequests.push(request.url());
    });
    await login(page);
    await selectRow(page, 0);

    await expect
      .poll(
        async () => {
          const plan = await platePlan(page);
          const chosen = Number(plan.src.match(/[?&]w=(\d+)/)?.[1] ?? 0);
          return chosen > 0 && chosen === plan.expected && plan.need > 0;
        },
        { timeout: 15000, message: "图版宽度应等于容器宽 × DPR 对应的最小档位（320/640/1280）" },
      )
      .toBe(true);

    const plan = await platePlan(page);
    expect(plan.dpr).toBe(imageCase.dpr);
    expect(plan.src).toContain(`w=${plan.expected}`);
    expect(plan.dataWidth, "记录选档的 data-width 应与实际请求一致").toBe(String(plan.expected));
    expect(
      imageRequests.some((url) => new URL(url).searchParams.get("w") === String(plan.expected)),
      `应实际请求 w=${plan.expected} 的图版，实际: ${imageRequests.map((u) => new URL(u).searchParams.get("w")).join(",")}`,
    ).toBe(true);
    await expect.poll(async () => (await platePlan(page)).naturalWidth, { timeout: 10000 }).toBeGreaterThan(0);
    await assertNoOverflow(page);
    await context.close();
  });
}

test("桌面 J/K 选条，输入框聚焦时不触发快捷键", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const first = await selectRow(page, 0);
  const secondText = await rows(page).nth(1).innerText();
  const second = secondText.match(/QL-\d{4}/)![0];

  await page.keyboard.press("j");
  await expect(detail(page).getByRole("heading", { name: second })).toBeVisible();
  await page.keyboard.press("k");
  await expect(detail(page).getByRole("heading", { name: first })).toBeVisible();

  const collector = filterPanel(page).getByRole("textbox", { name: "采集人" });
  await collector.click();
  await page.keyboard.type("j");
  await expect(collector).toHaveValue("j");
  await expect(detail(page).getByRole("heading", { name: first })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByText("没有符合条件的标本")).toBeVisible();

  await collector.fill("");
  await expect(rows(page)).toHaveCount(24);
  await expect(detail(page).getByRole("heading", { name: first })).toBeVisible();
  await detail(page).getByRole("heading", { name: first }).click();
  await page.keyboard.press("j");
  await expect(detail(page).getByRole("heading", { name: second })).toBeVisible();
});

test("状态/科属/采集人筛选、游标加载更多与空态", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const panel = filterPanel(page);

  await panel.getByRole("combobox", { name: "状态" }).selectOption("draft");
  await expect
    .poll(async () => {
      const texts = await rows(page).allInnerTexts();
      return texts.length === 24 && texts.every((text) => text.includes("暂存"));
    })
    .toBe(true);
  await page.getByRole("button", { name: "加载更多" }).click();
  await expect(rows(page)).toHaveCount(48);
  const twoPages = await rows(page).allInnerTexts();
  expect(new Set(twoPages.map((text) => text.match(/QL-\d{4}/)?.[0])).size).toBe(48);
  expect(twoPages.every((text) => text.includes("暂存"))).toBe(true);

  await panel.getByRole("combobox", { name: "科属" }).selectOption("壳斗科");
  await expect
    .poll(async () => {
      const texts = await rows(page).allInnerTexts();
      return texts.length > 0 && texts.length < 48 && texts.every((text) => text.includes("壳斗科") && text.includes("暂存"));
    })
    .toBe(true);
  const combined = await rows(page).allInnerTexts();
  expect(new Set(combined.map((text) => text.match(/QL-\d{4}/)?.[0])).size).toBe(combined.length);

  await page.getByRole("button", { name: "清除筛选" }).click();
  await expect(panel.getByRole("combobox", { name: "状态" })).toHaveValue("");
  await expect(rows(page)).toHaveCount(24);
  await expect(rows(page).first()).toContainText("QL-0001");

  await panel.getByRole("textbox", { name: "采集人" }).fill("沈知遥");
  await expect
    .poll(async () => {
      const texts = await rows(page).allInnerTexts();
      return texts.length === 20 && texts.every((text) => text.includes("沈知遥"));
    })
    .toBe(true);

  await panel.getByRole("textbox", { name: "采集人" }).fill("不存在的采集人");
  await expect(page.getByText("没有符合条件的标本")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test("五字段暂存、送审通过、刷新恢复与助理只读", async ({ page, browser, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await filterPanel(page).getByRole("combobox", { name: "状态" }).selectOption("pending");
  await expect
    .poll(async () => {
      const texts = await rows(page).allInnerTexts();
      return texts.length === 24 && texts.every((text) => text.includes("待审"));
    })
    .toBe(true);
  const accession = await selectRow(page, 0);
  const d = detail(page);
  const edited = {
    科属: "验收科",
    属: "Verificagenus",
    种加词: "acceptance-species",
    采集人: "验收采集人甲",
    采集地: "青栎岭验收样地 · 东侧缓坡，含长文本与标点；用于检查换行、输入与完整保存。",
  } as const;
  for (const label of EDIT_FIELDS) {
    await field(page, label).fill(edited[label]);
  }
  await (await actionButton(page, "保存草稿")).click();
  await expect(d).toHaveAttribute("data-status", "draft");
  await expect(d.getByRole("heading", { name: accession })).toBeVisible();

  await page.waitForTimeout(500);
  await page.reload();
  await expect(detail(page).getByRole("heading", { name: accession })).toBeVisible();
  await expect(detail(page)).toHaveAttribute("data-status", "draft");
  for (const label of EDIT_FIELDS) {
    await expect(field(page, label)).toHaveValue(edited[label]);
  }

  await (await actionButton(page, "送审通过")).click();
  await expect(detail(page)).toHaveAttribute("data-status", "approved");
  const saveButton = await actionButton(page, "保存草稿");
  await expect(saveButton).toBeDisabled();
  const approveButton = await actionButton(page, "送审通过");
  await expect(approveButton).toBeDisabled();
  await expect(field(page, "种加词")).toHaveValue("acceptance-species");

  const context = await (await request.get("/api/v1/me/context", { headers: { "X-Reviewer-Key": "ql-reviewer-demo" } })).json();
  const specimen = await (
    await request.get(`/api/v1/specimens/${context.lastSpecimenId}`, { headers: { "X-Reviewer-Key": "ql-reviewer-demo" } })
  ).json();
  expect(specimen.accessionNo).toBe(accession);
  expect(specimen.status).toBe("approved");
  expect(specimen.species).toBe("acceptance-species");
  expect(specimen.collector).toBe("验收采集人甲");
  expect(specimen.locality).toBe(edited.采集地);

  const assistantContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const assistantPage = await assistantContext.newPage();
  await login(assistantPage, "assistant");
  await selectRow(assistantPage, 0);
  const assistantDetail = detail(assistantPage);
  await expect(assistantDetail.getByRole("textbox", { name: "种加词" })).toHaveAttribute("readonly", "");
  await expect(await actionButton(assistantPage, "保存草稿")).toBeDisabled();
  await expect(await actionButton(assistantPage, "送审通过")).toBeDisabled();
  await assistantContext.close();
});

test("跨设备恢复最近标本与筛选", async ({ browser, request }) => {
  const deviceA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await deviceA.newPage();
  await login(pageA);
  const panelA = filterPanel(pageA);
  await panelA.getByRole("combobox", { name: "状态" }).selectOption("draft");
  await panelA.getByRole("combobox", { name: "科属" }).selectOption("蔷薇科");
  await expect
    .poll(async () => {
      const texts = await rows(pageA).allInnerTexts();
      return texts.length >= 3 && texts.every((text) => text.includes("蔷薇科") && text.includes("暂存"));
    })
    .toBe(true);
  const expectedList = await rows(pageA).allInnerTexts();
  const expectedAccession = expectedList[2].match(/QL-\d{4}/)![0];
  await rows(pageA).nth(2).click();
  await expect(detail(pageA).getByRole("heading", { name: expectedAccession })).toBeVisible();

  await expect
    .poll(async () => {
      const response = await request.get("/api/v1/me/context", { headers: { "X-Reviewer-Key": "ql-reviewer-demo" } });
      const body = await response.json();
      return body.filters?.status === "draft" && body.filters?.family === "蔷薇科" && body.lastSpecimenId !== null;
    })
    .toBe(true);
  const savedContext = await (await request.get("/api/v1/me/context", { headers: { "X-Reviewer-Key": "ql-reviewer-demo" } })).json();
  expect(savedContext.lastSpecimenId).not.toBeNull();

  const deviceB = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pageB = await deviceB.newPage();
  await login(pageB);
  // 另一台设备进入后应直接落在上次的标本详情（移动端单栏）。
  await expect(detail(pageB).getByRole("heading", { name: expectedAccession })).toBeVisible();
  const back = detail(pageB).getByRole("button", { name: "返回列表" });
  if (await back.isVisible().catch(() => false)) {
    await back.click();
  }
  await expect(filterPanel(pageB).getByRole("combobox", { name: "状态" })).toHaveValue("draft");
  await expect(filterPanel(pageB).getByRole("combobox", { name: "科属" })).toHaveValue("蔷薇科");
  const listB = await rows(pageB).allInnerTexts();
  expect(listB.length).toBeGreaterThanOrEqual(3);
  expect(listB.every((text) => text.includes("蔷薇科") && text.includes("暂存"))).toBe(true);
  await deviceA.close();
  await deviceB.close();
});

test("两设备并发编辑：409 冲突面板显式呈现并可逐字段合并", async ({ browser, request }) => {
  const deviceA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const deviceB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await deviceA.newPage();
  const pageB = await deviceB.newPage();
  await login(pageA);
  await login(pageB);
  for (const page of [pageA, pageB]) {
    await filterPanel(page).getByRole("combobox", { name: "状态" }).selectOption("pending");
    await expect
      .poll(async () => {
        const texts = await rows(page).allInnerTexts();
        return texts.length === 24 && texts.every((text) => text.includes("待审"));
      })
      .toBe(true);
  }
  const accessionA = await selectRow(pageA, 1);
  const accessionB = await selectRow(pageB, 1);
  expect(accessionA).toBe(accessionB);

  await field(pageB, "采集人").fill("乙设备采集人");
  await (await actionButton(pageB, "保存草稿")).click();
  await expect(detail(pageB)).toHaveAttribute("data-status", "draft");

  await field(pageA, "种加词").fill("甲设备新种加词");
  await (await actionButton(pageA, "保存草稿")).click();
  const dialog = pageA.getByRole("alertdialog", { name: "草稿冲突" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("乙设备采集人")).toBeVisible();
  await expect(dialog.getByText("甲设备新种加词")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "采用最新值采集人" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "保留我的种加词" })).toHaveAttribute("aria-pressed", "true");

  await dialog.getByRole("button", { name: "采用最新值采集人" }).click();
  await expect(dialog.getByRole("button", { name: "采用最新值采集人" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "保留我的种加词" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "合并并暂存" }).click();
  await expect(dialog).toBeHidden();
  await expect(detail(pageA)).toHaveAttribute("data-status", "draft");
  await expect(field(pageA, "采集人")).toHaveValue("乙设备采集人");
  await expect(field(pageA, "种加词")).toHaveValue("甲设备新种加词");

  await pageA.waitForTimeout(500);
  await pageA.reload();
  await expect(detail(pageA).getByRole("heading", { name: accessionA })).toBeVisible();
  await expect(field(pageA, "采集人")).toHaveValue("乙设备采集人");
  await expect(field(pageA, "种加词")).toHaveValue("甲设备新种加词");

  const context = await (await request.get("/api/v1/me/context", { headers: { "X-Reviewer-Key": "ql-reviewer-demo" } })).json();
  const specimen = await (
    await request.get(`/api/v1/specimens/${context.lastSpecimenId}`, { headers: { "X-Reviewer-Key": "ql-reviewer-demo" } })
  ).json();
  expect(specimen.accessionNo).toBe(accessionA);
  expect(specimen.status).toBe("draft");
  expect(specimen.collector).toBe("乙设备采集人");
  expect(specimen.species).toBe("甲设备新种加词");
  await deviceA.close();
  await deviceB.close();
});

test("断网草稿与送审排队，恢复后自动重放且仅成功一次", async ({ browser, request }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const api = { headers: { "X-Reviewer-Key": "ql-reviewer-demo" } };
  await login(page);
  await filterPanel(page).getByRole("combobox", { name: "状态" }).selectOption("pending");
  await expect
    .poll(async () => {
      const texts = await rows(page).allInnerTexts();
      return texts.length === 24 && texts.every((text) => text.includes("待审"));
    })
    .toBe(true);
  const accession = await selectRow(page, 2);
  await expect
    .poll(async () => {
      const response = await request.get("/api/v1/me/context", api);
      const body = await response.json();
      return body.lastSpecimenId !== null;
    })
    .toBe(true);
  const savedContext = await (await request.get("/api/v1/me/context", api)).json();
  const specimenId = savedContext.lastSpecimenId as number;
  const before = await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json();
  expect(before.accessionNo).toBe(accession);
  expect(before.status).toBe("pending");

  await context.setOffline(true);
  await field(page, "种加词").fill("offline-replay-species");
  await (await actionButton(page, "保存草稿")).click();
  const badge = page.locator('[data-role="outbox"]');
  await expect(badge).toContainText("待重放 1");
  const stillOld = await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json();
  expect(stillOld.species).toBe(before.species);
  expect(stillOld.version).toBe(before.version);

  await context.setOffline(false);
  await expect(badge).toBeHidden({ timeout: 15000 });
  await expect
    .poll(async () => (await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json()).species, { timeout: 15000 })
    .toBe("offline-replay-species");
  const afterDraft = await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json();
  expect(afterDraft.version).toBe(before.version + 1);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
  });
  await page.waitForTimeout(700);
  const afterRepeatDraft = await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json();
  expect(afterRepeatDraft.version).toBe(afterDraft.version);
  expect(await page.evaluate(() => localStorage.getItem("qingli.outbox.v1"))).toBe("[]");

  await context.setOffline(true);
  await field(page, "采集人").fill("离线送审采集人");
  await (await actionButton(page, "送审通过")).click();
  await expect(badge).toContainText("待重放 2");
  await context.setOffline(false);
  await expect(badge).toBeHidden({ timeout: 15000 });
  await expect
    .poll(async () => (await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json()).status, { timeout: 15000 })
    .toBe("approved");
  const afterApprove = await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json();
  expect(afterApprove.collector).toBe("离线送审采集人");
  expect(afterApprove.version).toBe(afterDraft.version + 2);

  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
  });
  await page.waitForTimeout(700);
  const afterRepeatApprove = await (await request.get(`/api/v1/specimens/${specimenId}`, api)).json();
  expect(afterRepeatApprove.version).toBe(afterApprove.version);
  expect(afterRepeatApprove.approvedAt).toBe(afterApprove.approvedAt);
  expect(await page.evaluate(() => localStorage.getItem("qingli.outbox.v1"))).toBe("[]");
  await context.close();
});

test("改窗与旋转后选中项与未保存草稿不丢", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  // 前面的用例会改动数据；这里固定挑一条仍可编辑的待审标本。
  await filterPanel(page).getByRole("combobox", { name: "状态" }).selectOption("pending");
  await expect
    .poll(async () => {
      const texts = await rows(page).allInnerTexts();
      return texts.length === 24 && texts.every((text) => text.includes("待审"));
    })
    .toBe(true);
  const accession = await selectRow(page, 0);
  await field(page, "种加词").fill("unsaved-rotation-species");

  const check = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await assertNoOverflow(page);
    await expect(detail(page).getByRole("heading", { name: accession })).toBeVisible();
    await expect(field(page, "种加词")).toHaveValue("unsaved-rotation-species");
  };
  await check(768, 1024);
  await check(390, 844);
  await check(844, 390);
  await check(1440, 900);

  const selected = page.locator('[role="option"][aria-selected="true"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toContainText(accession);
  expect(await currentAccession(page)).toBe(accession);
});