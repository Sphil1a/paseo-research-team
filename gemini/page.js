(async () => {
  "use strict";
  if (globalThis.paseoReview) return;
  globalThis.paseoReview = true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rpc = (m) => chrome.runtime.sendMessage(m);
  let session,
    expires = 0;
  const disconnect = () => {
    if (session) rpc({ op: "stop", session }).catch(() => {});
    session = undefined;
  };
  const path = () => location.pathname.replace(/\/$/, "");
  const visible = (b) =>
    b &&
    b.getBoundingClientRect().width > 0 &&
    b.getBoundingClientRect().height > 0 &&
    getComputedStyle(b).visibility !== "hidden";
  const nodes = (s) => [...document.querySelectorAll(s)].filter(visible);
  const promptBox = () => {
    const a = nodes(
      "rich-textarea [contenteditable=true],.ql-editor[contenteditable=true],[contenteditable=true][role=textbox]",
    );
    return a.length === 1 ? a[0] : null;
  };
  const qlist = () =>
    nodes("user-query, user-query-content").filter(
      (e) => !e.closest("user-query") || e.tagName === "USER-QUERY",
    );
  const rlist = () => {
    for (const s of [
      "model-response",
      "message-content .markdown",
      ".model-response-text",
      "message-content",
    ]) {
      const all = nodes(s);
      if (all.length) return all;
    }
    return [];
  };
  const lastText = () => {
    const last = rlist().at(-1);
    if (!last) return "";
    const el =
      last.querySelector(
        "message-content .markdown, .model-response-text .markdown, message-content, .markdown, .model-response-text",
      ) || last;
    return (el.innerText || "")
      .replace(/[\u200b-\u200d\ufeff]/g, "")
      .trim()
      .replace(/\r/g, "");
  };
  const busy = () =>
    nodes(
      'button.stop-button,button[aria-label*="Stop response" i],button[aria-label*="停止回答"],button[aria-label*="停止生成"]',
    ).length > 0;
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:fixed;z-index:2147483646;left:14px;bottom:14px;max-width:285px;font:14px/1.55 system-ui;background:#112c38;color:white;border:1px solid #007e83;border-radius:14px;padding:15px;box-shadow:0 2px 16px #0003;";
  const root = panel.attachShadow({ mode: "closed" });
  const title = document.createElement("b"),
    status = document.createElement("div"),
    run = document.createElement("button"),
    stop = document.createElement("button");
  title.textContent = "Paseo · Gemini 网页审查";
  run.textContent = "配对并预览";
  stop.textContent = "关闭";
  const pin = document.createElement("input"),
    preview = document.createElement("div");
  pin.type = "password";
  pin.autocomplete = "off";
  pin.maxLength = 8;
  pin.placeholder = "8 位一次性配对码";
  pin.style.cssText =
    "width:95%;margin:8px 0;background:white;color:#123;padding:6px;border-radius:6px";
  preview.style.cssText =
    "max-height:33vh;overflow:auto;word-break:break-word;white-space:pre-wrap;font-size:12px";
  pin.addEventListener("keydown", (e) => e.stopPropagation());
  for (const b of [run, stop])
    b.style.cssText =
      "font:13px system-ui;padding:7px;margin:7px 6px 0 0;border:0;border-radius:5px;cursor:pointer";
  run.style.background = "#8aefce";
  run.disabled = true;
  root.append(title, status, pin, preview, run, stop);
  document.documentElement.append(panel);
  let halted = false,
    conversation,
    chat,
    interrupt = false,
    active = false;
  function show(t) {
    status.textContent = t;
  }
  const clean = () => {
    active = false;
    document.removeEventListener("beforeinput", edited, true);
    disconnect();
  };
  stop.onclick = () => {
    halted = true;
    clean();
    panel.remove();
    globalThis.paseoReview = false;
  };
  const fail = (kind, msg) => {
    halted = true;
    run.disabled = true;
    clean();
    show("已暂停 · " + msg);
    throw new Error(kind);
  };
  const empty = () =>
    !(promptBox()?.innerText || "")
      .replace(/[\u200b-\u200d\ufeff]/g, "")
      .trim();
  const verify = () => {
    if (halted) throw Error("end");
    if (!panel.isConnected || (session && Date.now() >= expires))
      fail("expired", "配对到期或面板已关闭。");
    if (interrupt) fail("interrupted", "检测到手动编辑。");
    if (
      location.origin !== "https://gemini.google.com" ||
      (conversation && path() !== conversation)
    )
      fail("changed", "对话改变，已停止。");
    if (!conversation && path() !== base && (!active || !isChat()))
      fail("changed", "请打开普通新对话。");
  };
  const base = path();
  const isChat = () =>
    path().startsWith(base + "/") &&
    /^[A-Za-z0-9_-]+$/.test(path().slice(base.length + 1));
  function edited(e) {
    if (active && e.isTrusted && !inserting) interrupt = true;
  }
  document.addEventListener("beforeinput", edited, true);
  let inserting = false;
  const hash = async (s) =>
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
      ),
    )
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
  const cleanSpace = (t) => t.trim().replace(/\r/g, "");
  function findSend() {
    const buttons = nodes(
      'button.send-button,button[data-test-id="send-button"],button[aria-label],button[title]',
    ).filter(
      (b) =>
        !b.disabled &&
        b.getAttribute("aria-disabled") !== "true" &&
        (b.matches('.send-button,[data-test-id="send-button"]') ||
          /^(发送|傳送|送出|送信|send|submit)(消息|訊息|提示|提示词| prompt| message| query)?$/i.test(
            (b.getAttribute("aria-label") || b.title || "").trim(),
          )),
    );
    return buttons.length === 1 ? buttons[0] : null;
  }
  async function ask(t, i, pattern) {
    verify();
    if (!promptBox()) fail("no-editor", "没找到唯一输入框。");
    if (!empty() || busy() || rlist().length !== i)
      fail("draft", "存在草稿或对话轮数不符。");
    const edit = promptBox();
    edit.focus();
    inserting = true;
    try {
      document.execCommand("insertText", false, t);
    } finally {
      inserting = false;
    }
    await sleep(600);
    verify();
    if (cleanSpace(edit.innerText) !== cleanSpace(t))
      fail("insert-failed", "写入未确认，未发送。");
    let b = findSend();
    for (let k = 0; !b && k < 12; k++) {
      await sleep(250);
      b = findSend();
    }
    verify();
    if (
      promptBox() !== edit ||
      rlist().length !== i ||
      !b ||
      !visible(b) ||
      busy() ||
      !edit.isConnected ||
      cleanSpace(edit.innerText) !== cleanSpace(t)
    )
      fail("button-missing", "未找到唯一可用的发送按钮。");
    if (!conversation && path() !== base) fail("moved", "对话发生变化。");
    b.click();
    let old = "",
      stable = 0,
      seen = false;
    for (let k = 0; k < 170; k++) {
      await sleep(600);
      verify();
      if (!conversation && isChat()) {
        conversation = path();
        chat = await hash(conversation);
      }
      const n = rlist().length;
      if (n > i + 1) fail("changed", "出现额外回复。");
      if (n === i + 1 && conversation && !busy()) {
        const s = lastText();
        if (!s) continue;
        seen = true;
        stable = old === s ? stable + 1 : 0;
        old = s;
        if (stable >= 4 && pattern.test(s)) {
          return s;
        }
        if (stable >= 12)
          fail("reply-invalid-" + i, "网页未按约定格式答复，不重试。");
      }
    }
    fail(
      !chat ? "missing-chat" : seen ? "reply-invalid-" + i : "timeout-" + i,
      "未能确认指定对话的答复。",
    );
  }

  function blank() {
    return (
      /^(?:\/u\/\d+)?\/app$/.test(base) &&
      path() === base &&
      !qlist().length &&
      !rlist().length &&
      empty() &&
      promptBox() &&
      !busy()
    );
  }
  async function work(first) {
    if (!blank()) fail("draft", "请在空白新对话中重新配对。");
    active = true;
    run.remove();
    preview.remove();
    let next = first;
    for (let i = 0; i < 3; i++) {
      verify();
      if (
        !/^[A-F0-9]{12}$/.test(next.token) ||
        !["start", "review", "final"].includes(next.stage) ||
        typeof next.prompt !== "string" ||
        next.prompt.length > 48000
      )
        fail("format", "收到异常任务，已停止。");
      show(
        next.stage === "start"
          ? "等待网页确认派工…"
          : "正在核查材料，请保持本对话打开。",
      );
      const pattern =
        next.stage === "start"
          ? new RegExp("^START " + next.token + "$")
          : new RegExp(
              "^(?:" +
                (next.mayRevise ? "REVISE|" : "") +
                "FINAL) " +
                next.token +
                "\\s+[\\s\\S]+$",
            );
      const ready = await rpc({ op: "ready", session, token: next.token });
      if (!ready?.ready) fail("cancelled", "配对已失效或本机记录有变化。");
      const text = await ask(next.prompt, i, pattern);
      verify();
      if (text.length > 8000) fail("long", "回复过长，请人工核对。");
      let state = await rpc({ op: "reply", session, chat, text });
      while (state?.waiting) {
        show("本机团队执行中。完成后将回送主管汇总。请保留此页。");
        await sleep(2400);
        verify();
        if (
          !empty() ||
          busy() ||
          rlist().length !== i + 1 ||
          lastText() !== text
        )
          fail("change", "页面已编辑，停止回送。");
        state = await rpc({ op: "poll", session, chat });
      }
      if (state?.done) {
        session = undefined;
        clean();
        halted = true;
        show("已交回团队协作记录。可以关闭此提示。");
        return;
      }
      if (!state?.prompt)
        fail("stop", "交接已停止，请检查团队记录，勿重复派工。");
      next = state;
    }
    fail("limit", "已到网页轮次上限。");
  }
  if (!blank()) {
    show("仅支持空白普通新对话。请关闭提示、新建对话后再点扩展。");
    pin.remove();
    run.remove();
    return;
  }
  show("请在本机团队面板生成配对码。配对后先核对材料。");
  run.disabled = false;
  let first;
  run.onclick = async (e) => {
    if (!e.isTrusted || active || halted || run.disabled) return;
    run.disabled = true;
    try {
      verify();
      if (!blank()) fail("new", "请回到空白新对话。");
      if (!first) {
        if (!/^\d{8}$/.test(pin.value)) {
          run.disabled = false;
          show("请输入 8 位配对码。");
          return;
        }
        first = await rpc({ op: "pair", pin: pin.value });
        pin.value = "";
        if (!first?.session) {
          first = undefined;
          show("配对未成功。确认工作台已生成有效配对码，连续输错 5 次将失效。");
          run.disabled = false;
          return;
        }
        session = first.session;
        expires = Date.now() + 30 * 60_000;
        pin.remove();
        verify();
        show(
          "核对当前账号、模型与下方内容。开始后会向 Google 发送，派工或允许返工时还将自动回送主管汇总。不要切换对话。",
        );
        preview.textContent = first.prompt;
        run.textContent = "确认并开始";
        run.disabled = false;
        return;
      }
      await work(first);
    } catch {
      if (!halted) {
        halted = true;
        clean();
        show("连接中断，已停止。请在本机核对记录，勿重复派工。");
      } else disconnect();
    }
  };
})();
