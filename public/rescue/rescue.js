(() => {
  "use strict";

  const MAIN_KEY = "wulonvocab-v1";
  const MAIN_DB = "keyval-store";
  const MAIN_STORE = "keyval";
  const checkButton = document.getElementById("check");
  const downloadButton = document.getElementById("download");
  const status = document.getElementById("status");
  const result = document.getElementById("result");
  let snapshot = null;

  document.getElementById("origin").textContent = location.origin;

  function setStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  function parseStoredValue(raw) {
    if (typeof raw === "string") return JSON.parse(raw);
    if (raw && typeof raw === "object") return raw;
    throw new Error("主存储内容不是可识别的 WulonVocab 数据");
  }

  function extractCore(stored) {
    const state = stored && typeof stored === "object" && stored.state && typeof stored.state === "object"
      ? stored.state
      : stored;
    if (!state || !Array.isArray(state.books)) throw new Error("主存储中没有找到词库数据");
    const core = { books: state.books };
    if (Array.isArray(state.quizLibraries)) core.quizLibraries = state.quizLibraries;
    return core;
  }

  function countCore(core) {
    let entries = 0;
    let srs = 0;
    let questions = 0;
    for (const book of core.books) {
      const bookEntries = book && Array.isArray(book.entries) ? book.entries : [];
      entries += bookEntries.length;
      srs += bookEntries.filter((entry) => entry && entry.srs && typeof entry.srs === "object").length;
      questions += Array.isArray(book.personalQuizBank) ? book.personalQuizBank.length : 0;
    }
    for (const library of core.quizLibraries || []) {
      questions += Array.isArray(library.questions) ? library.questions.length : 0;
    }
    return { books: core.books.length, entries, srs, questions };
  }

  async function sha256(text) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function readIndexedDb() {
    if (!indexedDB.databases) throw new Error("当前浏览器不支持只读数据库枚举，请使用新版 Chrome 或 Edge");
    const databases = await indexedDB.databases();
    if (!databases.some((database) => database.name === MAIN_DB)) return null;
    const raw = await new Promise((resolve, reject) => {
      const request = indexedDB.open(MAIN_DB);
      request.onerror = () => reject(request.error || new Error("无法打开主数据库"));
      request.onblocked = () => reject(new Error("主数据库被其他标签阻塞，请关闭所有 WulonVocab 标签后重试"));
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(MAIN_STORE)) {
          db.close();
          reject(new Error("主数据库结构异常，未找到 keyval 存储"));
          return;
        }
        const transaction = db.transaction(MAIN_STORE, "readonly");
        const getRequest = transaction.objectStore(MAIN_STORE).get(MAIN_KEY);
        getRequest.onsuccess = () => {
          db.close();
          resolve(getRequest.result ?? null);
        };
        getRequest.onerror = () => {
          db.close();
          reject(getRequest.error || new Error("无法读取主存储"));
        };
      };
    });
    return raw === null ? null : { raw, source: `IndexedDB · ${MAIN_DB}/${MAIN_STORE}/${MAIN_KEY}` };
  }

  async function readLocalStorage() {
    const raw = localStorage.getItem(MAIN_KEY);
    return raw === null ? null : { raw, source: `localStorage · ${MAIN_KEY}` };
  }

  async function inspect() {
    checkButton.disabled = true;
    downloadButton.disabled = true;
    result.hidden = true;
    snapshot = null;
    setStatus("正在只读检查，不会写入或同步…");
    try {
      const fromDb = await readIndexedDb();
      const record = fromDb || await readLocalStorage();
      if (!record) throw new Error("当前网站没有找到 WulonVocab 主数据，请确认打开了正确的网站和浏览器档案");
      const stored = parseStoredValue(record.raw);
      const core = extractCore(stored);
      const payloadJson = JSON.stringify(core);
      const payloadSha256 = await sha256(payloadJson);
      const counts = countCore(core);
      if (!counts.books) throw new Error("找到了主存储，但词库数量为 0，已停止导出");
      snapshot = {
        format: "wulonvocab-core-rescue",
        version: 1,
        createdAt: new Date().toISOString(),
        origin: location.origin,
        source: record.source,
        counts,
        payloadSha256,
        payload: core,
      };
      document.getElementById("count-books").textContent = String(counts.books);
      document.getElementById("count-entries").textContent = String(counts.entries);
      document.getElementById("count-srs").textContent = String(counts.srs);
      document.getElementById("count-questions").textContent = String(counts.questions);
      document.getElementById("source").textContent = record.source;
      document.getElementById("hash").textContent = payloadSha256;
      result.hidden = false;
      downloadButton.disabled = false;
      setStatus(`检查完成：${counts.books} 个词库，${counts.entries} 个词条，${counts.srs} 个词条有学习进度。`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "检查失败，未导出任何文件", true);
    } finally {
      checkButton.disabled = false;
    }
  }

  function download() {
    if (!snapshot) return;
    const blob = new Blob([JSON.stringify(snapshot)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const now = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    anchor.href = url;
    anchor.download = `WulonVocab-核心备份-${stamp}.wvcore`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setStatus("核心备份已生成。请保留下载文件，先不要继续学习或重新打开主应用。 ");
  }

  checkButton.addEventListener("click", inspect);
  downloadButton.addEventListener("click", download);
})();
