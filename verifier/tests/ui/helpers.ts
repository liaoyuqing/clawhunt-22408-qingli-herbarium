import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

export const REVIEWER_KEY = "ql-reviewer-demo";
export const ASSISTANT_KEY = "ql-assistant-demo";

export const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

export const EDIT_FIELDS = ["科属", "属", "种加词", "采集人", "采集地"] as const;

export function rows(page: Page): Locator {
  return page.getByRole("listbox", { name: "标本条目" }).getByRole("option");
}

export function detail(page: Page): Locator {
  return page.getByRole("region", { name: "著录详情" });
}

export function plate(page: Page): Locator {
  return page.getByRole("region", { name: "图版" });
}

export function filterPanel(page: Page): Locator {
  return page.getByRole("navigation", { name: "标本列表" });
}

export function field(page: Page, label: (typeof EDIT_FIELDS)[number]): Locator {
  return detail(page).getByRole("textbox", { name: label, exact: true });
}

export async function resetContext(request: APIRequestContext): Promise<void> {
  for (const key of [REVIEWER_KEY, ASSISTANT_KEY]) {
    const response = await request.put("/api/v1/me/context", {
      headers: { "X-Reviewer-Key": key },
      data: { lastSpecimenId: null, filters: { status: null, family: null, collector: null } },
    });
    expect(response.ok(), "重置上下文失败").toBeTruthy();
  }
}

export async function login(page: Page, role: "reviewer" | "assistant" = "reviewer"): Promise<void> {
  await page.goto("/");
  const label = role === "reviewer" ? "馆员 沈知遥（可编辑）" : "助理 陆青禾（只读）";
  await page.getByRole("button", { name: label }).click();
  // 首屏完成：列表可见（含列表视图），或已按跨设备上下文直接进入某条详情（移动端单栏）。
  // 直接读 DOM，避免隐藏区域上的 role 定位等待超时。
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const option = document.querySelector('[role="listbox"][aria-label="标本条目"] [role="option"]');
          if (option && option.getBoundingClientRect().width > 0) return true;
          const detailRegion = document.querySelector('[aria-label="著录详情"]');
          const status = detailRegion ? detailRegion.getAttribute("data-status") : null;
          return !!status && status !== "none";
        }),
      { timeout: 15000, message: "进入工作台超时" },
    )
    .toBe(true);
}

export async function resetFilters(page: Page): Promise<void> {
  const panel = filterPanel(page);
  await panel.getByRole("combobox", { name: "状态" }).selectOption("");
  await panel.getByRole("combobox", { name: "科属" }).selectOption("");
  await panel.getByRole("textbox", { name: "采集人" }).fill("");
  await expect(rows(page)).toHaveCount(24);
}

export async function selectRow(page: Page, index = 0): Promise<string> {
  const option = rows(page).nth(index);
  const text = await option.innerText();
  const accession = text.match(/QL-\d{4}/)?.[0] ?? "";
  expect(accession, "列表条目必须显示 QL-#### 馆藏编号").not.toBe("");
  await option.click();
  await expect(detail(page)).toHaveAttribute("data-status", /(pending|draft|approved)/);
  await expect(detail(page).getByRole("heading", { name: accession })).toBeVisible();
  return accession;
}

export async function currentAccession(page: Page): Promise<string> {
  const heading = detail(page).getByRole("heading").first();
  return (await heading.innerText()).trim();
}

export async function assertNoOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(
    Math.max(metrics.scrollWidth, metrics.bodyScrollWidth),
    `出现横向溢出: scrollWidth=${metrics.scrollWidth}/${metrics.bodyScrollWidth}, viewport=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

/** 主操作可直达（底部抽屉）或经“操作”按钮展开全屏面板；两种正确实现都接受。 */
export async function openPrimaryActions(page: Page): Promise<void> {
  const save = page.getByRole("button", { name: "保存草稿", exact: true });
  const count = await save.count();
  for (let i = 0; i < count; i += 1) {
    if (await save.nth(i).isVisible().catch(() => false)) return;
  }
  const opener = page.getByRole("button", { name: /^(操作|更多操作|操作面板)$/ });
  if ((await opener.count()) > 0) {
    await opener.first().click();
  }
  await expect(page.getByRole("button", { name: "保存草稿", exact: true }).first()).toBeVisible();
}

export async function actionButton(page: Page, name: "保存草稿" | "送审通过"): Promise<Locator> {
  await openPrimaryActions(page);
  const candidates = page.getByRole("button", { name, exact: true });
  const count = await candidates.count();
  for (let i = 0; i < count; i += 1) {
    const candidate = candidates.nth(i);
    if (await candidate.isVisible().catch(() => false)) return candidate;
  }
  throw new Error(`没有可见的主操作按钮: ${name}`);
}

export async function smallTouchTargets(page: Page): Promise<Array<{ tag: string; text: string; w: number; h: number }>> {
  return page.evaluate(() => {
    const selector = 'button, a[href], input, select, textarea, [role="option"], [role="button"]';
    const out: Array<{ tag: string; text: string; w: number; h: number }> = [];
    document.querySelectorAll<HTMLElement>(selector).forEach((element) => {
      const style = window.getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") return;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (rect.width < 43.5 || rect.height < 43.5) {
        out.push({
          tag: element.tagName.toLowerCase(),
          text: (element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 24),
          w: Math.round(rect.width * 10) / 10,
          h: Math.round(rect.height * 10) / 10,
        });
      }
    });
    return out;
  });
}

export interface PlatePlan {
  width: number;
  dpr: number;
  need: number;
  expected: number;
  src: string;
  dataWidth: string | null;
  naturalWidth: number;
  complete: boolean;
}

export async function platePlan(page: Page): Promise<PlatePlan> {
  const image = page.getByRole("img", { name: /标本图版/ });
  return image.evaluate((element) => {
    const img = element as HTMLImageElement;
    const rect = img.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const need = Math.ceil(rect.width * dpr);
    const expected = need <= 320 ? 320 : need <= 640 ? 640 : 1280;
    return {
      width: rect.width,
      dpr,
      need,
      expected,
      src: img.getAttribute("src") || "",
      dataWidth: img.getAttribute("data-width"),
      naturalWidth: img.naturalWidth,
      complete: img.complete,
    };
  });
}