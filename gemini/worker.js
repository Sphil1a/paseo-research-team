"use strict";
const allowed =
  /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app(?:\/[A-Za-z0-9_-]+)?\/?(?:[?#].*)?$/;
chrome.action.onClicked.addListener(async (tab) => {
  const label = (text) => chrome.action.setBadgeText({ text, tabId: tab.id });
  if (!allowed.test(tab.url || "")) return label("APP");
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["page.js"],
    });
    await label("");
  } catch {
    await label("ERR");
  }
});
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !sender.tab ||
    !allowed.test(sender.url || "") ||
    !["pair", "ready", "reply", "poll", "stop"].includes(msg.op)
  )
    return;
  fetch("http://127.0.0.1:37951/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...msg, tab: sender.tab.id }),
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(45000),
  })
    .then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    })
    .then(respond, () => respond({ error: true }));
  return true;
});
