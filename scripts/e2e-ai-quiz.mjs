/** AI 候选与批量生成验收：node scripts/e2e-ai-quiz.mjs */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const BASE = process.env.WV_BASE ?? "http://localhost:3000";
const results = [];
const record = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "✔" : "✘"} ${name}${detail ? `  ${detail}` : ""}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadPlaywright() {
  try { return await import("playwright"); } catch { /* 使用本机 npx 缓存 */ }
  const cache = join(process.env.LOCALAPPDATA ?? "", "npm-cache", "_npx");
  for (const dir of readdirSync(cache)) {
    const file = join(dir, "node_modules", "playwright", "index.mjs");
    if (existsSync(file)) return import(pathToFileURL(file).href);
  }
  throw new Error("未找到 playwright");
}

function questionsFor(payload) {
  const target = payload.target;
  const wrongWords = [...payload.candidates.map((item) => item.word), "retain", "cease", "preserve"].slice(0, 3);
  const definitions = [
    "to leave a place because staying is impossible or dangerous",
    "to stop doing something before it is finished",
    "to keep something safe for future use",
  ];
  const translations = ["放弃；中止", "保留；保存", "理论上的；公认的"];
  return payload.kinds.map((kind) => {
    const correct = kind === "word2def" ? target.definition : kind === "word2zh" ? target.translation : target.word;
    const wrong = kind === "word2def" ? definitions : kind === "word2zh" ? translations : wrongWords;
    return {
      kind,
      clue: kind === "def2word" ? target.definition : kind === "zh2word" ? target.translation : "",
      options: [
        { text: correct, correct: true, role: "correct" },
        { text: wrong[0], correct: false, role: "confusable", note: "正确项与易混项强调的对象或目的不同" },
        { text: wrong[1], correct: false, role: "contrast" },
        { text: wrong[2], correct: false, role: "contrast" },
      ],
    };
  });
}

const main = async () => {
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const shotDir = join(process.cwd(), "test-fixtures", "study-settings");
  mkdirSync(shotDir, { recursive: true });
  const browserErrors = [];
  const aiRequests = [];
  page.on("console", (message) => { if (message.type() === "error") browserErrors.push(message.text()); });
  page.on("pageerror", (error) => browserErrors.push(error.message));
  await page.route("https://api.example.com/v1/chat/completions", async (route) => {
    const body = route.request().postDataJSON();
    aiRequests.push(body);
    const user = body.messages.find((message) => message.role === "user");
    const payload = JSON.parse(user.content);
    const content = JSON.stringify({ questions: questionsFor(payload) });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 120, completion_tokens: 90 } }),
    });
  });

  try {
    await page.goto(`${BASE}/books`, { waitUntil: "networkidle" });
    await sleep(800);
    await page.getByRole("button", { name: "创建示例（10 词）" }).first().click();
    await page.waitForURL(/\/book\/?\?id=/, { timeout: 20000 });
    await page.goto(`${BASE}/settings/quiz?panel=libraries`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "新建题库", exact: true }).first().click();
    await page.getByRole("textbox", { name: "题库名称" }).fill("AI E2E 题库");
    await page.getByRole("button", { name: "创建题库", exact: true }).click();
    await page.getByText("AI E2E 题库", { exact: true }).first().waitFor();
    record("AI 生成区已接入统一题库页", await page.getByRole("heading", { name: "题库工作区", exact: true }).isVisible());

    await page.goto(`${BASE}/settings/sources`, { waitUntil: "networkidle" });
    const sourceCard = page.getByText("AI 生成（OpenAI 兼容）", { exact: true }).locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]");
    const sourceSwitch = sourceCard.getByRole("switch", { name: "启用此数据源" });
    if (!(await sourceSwitch.isChecked())) await sourceSwitch.click();
    await sourceCard.getByLabel("API Base URL").fill("https://api.example.com/v1");
    await sourceCard.getByRole("button", { name: /deepseek-chat/ }).click();
    const modelInput = page.getByPlaceholder("输入模型名（或先拉取列表）");
    await modelInput.fill("e2e-model");
    await modelInput.press("Enter");
    await sleep(800);
    await page.goto(`${BASE}/settings/quiz?panel=generate`, { waitUntil: "networkidle" });
    await page.getByPlaceholder("输入单词筛选…").fill("resilient");
    await page.getByRole("spinbutton", { name: "每小时请求预算" }).fill("12");
    await page.getByRole("button", { name: "保存预算", exact: true }).click();
    await page.getByText("本小时已用 0 / 12 次", { exact: true }).waitFor();
    record("每小时预算可保存并立即反映", true);

    await page.getByRole("button", { name: "预览生成计划", exact: true }).click();
    const planDialog = page.getByRole("dialog", { name: "确认生成计划" });
    try {
      await planDialog.waitFor();
    } catch (error) {
      console.log("生成计划未打开，当前页面：", await page.locator("body").innerText());
      throw error;
    }
    record("生成前显示词、题与请求上限", await planDialog.getByText("待生成题", { exact: true }).isVisible()
      && await planDialog.getByText("最多请求", { exact: true }).isVisible());
    await planDialog.getByRole("button", { name: "确认并开始", exact: true }).click();
    await page.getByRole("radio", { name: /本机候选 4/ }).waitFor({ timeout: 30000 });
    await page.getByText("已完成", { exact: true }).waitFor();
    record("一个词四子型只发一次请求并生成四个候选", aiRequests.length === 1, `requests=${aiRequests.length}`);
    record("请求使用流式兼容接口并带 usage", aiRequests[0]?.stream === true && aiRequests[0]?.model === "e2e-model");
    const requestText = JSON.stringify(aiRequests[0] ?? {});
    record("请求不携带 SRS、笔记、设备标识或凭据", !/"(?:srs|review|notes|device|apiKey)"/i.test(requestText));
    const payload = JSON.parse(aiRequests[0].messages.find((message) => message.role === "user").content);
    record("候选词默认限制为 12 个", payload.candidates.length <= 12, `candidates=${payload.candidates.length}`);

    const taskState = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("wulonvocab-ai-quiz-v1");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction("kv", "readonly");
      const keysRequest = tx.objectStore("kv").getAllKeys();
      const valuesRequest = tx.objectStore("kv").getAll();
      const [keys, values] = await Promise.all([
        new Promise((resolve, reject) => { keysRequest.onsuccess = () => resolve(keysRequest.result); keysRequest.onerror = () => reject(keysRequest.error); }),
        new Promise((resolve, reject) => { valuesRequest.onsuccess = () => resolve(valuesRequest.result); valuesRequest.onerror = () => reject(valuesRequest.error); }),
      ]);
      db.close();
      const taskIndex = keys.findIndex((key) => String(key).startsWith("task:"));
      const usage = values.find((value) => value && value.entry === "batch" && value.status === "success");
      return { task: values[taskIndex], usage };
    });
    record("任务只保存来源 ID 与模型，不保存 Base URL 或密钥", !JSON.stringify(taskState.task).includes("api.example.com") && !JSON.stringify(taskState.task).includes("apiKey"));
    record("用量记录成功状态与真实 token usage", taskState.task?.requestsUsed === 1 && taskState.usage?.inputTokens === 120 && taskState.usage?.outputTokens === 90);

    await page.getByRole("radio", { name: /本机候选 4/ }).click();
    await page.getByRole("button", { name: "预览候选", exact: true }).first().click();
    await page.getByRole("dialog", { name: "学习卡预览" }).waitFor();
    record("候选可打开学习卡预览", await page.getByText("正确", { exact: true }).first().isVisible());
    await page.getByRole("button", { name: "关闭预览", exact: true }).click();
    await page.screenshot({ path: join(shotDir, "ai-quiz-candidates-desktop.png") });

    await page.getByRole("button", { name: "保存为个人题", exact: true }).first().click();
    await page.getByRole("dialog", { name: "确认保存为个人题" }).waitFor();
    await page.getByRole("button", { name: "确认入库", exact: true }).click();
    await page.getByText(/已保存到/).waitFor();
    await sleep(600);
    const savedState = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("keyval-store");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const getReq = db.transaction("keyval", "readonly").objectStore("keyval").get("wulonvocab-v1");
      const raw = await new Promise((resolve, reject) => { getReq.onsuccess = () => resolve(getReq.result); getReq.onerror = () => reject(getReq.error); });
      db.close();
      const state = JSON.parse(raw).state;
      const library = state.quizLibraries.find((item) => item.name === "AI E2E 题库");
      return { count: library?.questions.length ?? 0, question: library?.questions[0] };
    });
    record("确认后写入用户级个人题并带义项快照", savedState.count === 1 && savedState.question?.source === "ai" && Boolean(savedState.question?.translation && savedState.question?.definition), JSON.stringify(savedState));
    await page.getByRole("button", { name: "保存为个人题", exact: true }).first().click();
    record("同词同子型重复入库前明确提示且不覆盖", (await page.getByRole("dialog", { name: "确认保存为个人题" }).textContent())?.includes("已有 1 道同词同子型题"));
    await page.getByRole("button", { name: "取消", exact: true }).click();

    await page.getByRole("button", { name: "忽略候选", exact: true }).first().click();
    await page.getByRole("radio", { name: /本机候选 3/ }).waitFor();
    await page.getByRole("checkbox", { name: "显示已忽略" }).check();
    await page.getByRole("button", { name: "恢复候选", exact: true }).click();
    await page.getByRole("radio", { name: /本机候选 4/ }).waitFor();
    record("候选可忽略与恢复", true);

    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    record("390px 候选工作区无横向溢出", !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
    await page.getByRole("button", { name: "编辑候选", exact: true }).first().click();
    const editDialog = page.getByRole("dialog", { name: "编辑 AI 候选" });
    await editDialog.waitFor();
    const editRect = await editDialog.boundingBox();
    record("390px 候选编辑器全屏且无横向溢出", Boolean(editRect && editRect.x >= 0 && editRect.width <= 391 && editRect.height <= 845));
    await page.screenshot({ path: join(shotDir, "ai-quiz-candidate-editor-mobile.png") });
    await editDialog.getByRole("button", { name: "取消", exact: true }).click();
    record("验收过程无浏览器控制台错误", browserErrors.length === 0, browserErrors.join(" | "));
  } finally {
    await browser.close();
  }

  const failed = results.filter((result) => !result.pass);
  console.log(`\nAI Quiz E2E：${results.length - failed.length} / ${results.length}`);
  if (failed.length) process.exitCode = 1;
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
