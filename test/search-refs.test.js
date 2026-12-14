// dsh-deepseek-web —— 联网搜索参考段的 Markdown 安全性（无网络、无 DSH 运行时依赖）。
//
// 网页搜索的 snippet 是页面原文：常以 "# 标题" 开头，夹着 <td>/<h1> 之类的标签。
// 旧实现把摘要压平后缩进 3 个空格接在列表项后面，而 CommonMark 允许 0–3 空格缩进的
// ATX 标题，于是整段摘要被解析成 h1（导入后表现为一个巨大的标题），HTML 也会原样露出。

import assert from "node:assert/strict";
import test from "node:test";

import { toTranscript } from "../lib/index.js";
import { DeepSeekWebApi } from "../lib/deepseek-api.js";

function assistantText(searchResults, text = "答案。") {
  return toTranscript([{ role: "assistant", text, searchResults }])[0].text;
}

/** 取出参考段（"---" 之后）的所有行，第一行是列表项 1。 */
function referenceSection(markdown) {
  const index = markdown.indexOf("\n---\n");
  assert.ok(index > 0, "expected the references section to start with a horizontal rule");
  return markdown.slice(index + "\n---\n".length);
}

function referenceItems(markdown) {
  const lines = referenceSection(markdown).split("\n");
  const start = lines.findIndex((line) => line.startsWith("**联网搜索参考"));
  assert.ok(start >= 0, "expected a 联网搜索参考 heading");
  return lines.slice(start + 2).filter(Boolean);
}

test("snippet 以 # 开头时不会把摘要变成标题", () => {
  const text = assistantText([
    {
      title: "数据目录",
      url: "https://example.com/doc",
      snippet: "# 数据目录\n\n插件自己的全部状态都落在一个目录里。\n\n## 定位顺序（三级回退）"
    }
  ]);
  const section = referenceSection(text);
  // 参考段里不能再出现块级标题标记，否则会渲染成一号标题。
  assert.doesNotMatch(section, /(^|\n)[ \t]{0,3}#{1,6}[ \t]/, section);
  assert.match(text, /1\. \[数据目录\]\(https:\/\/example\.com\/doc\) — 数据目录 插件自己的全部状态/u);
  // 摘要压成单行：参考段除标题行外只有列表项。
  assert.equal(referenceItems(text).length, 1);
  assert.doesNotMatch(referenceItems(text)[0], /\n/);
});

test("引用块前缀清理后，原列表内容仍留在同一行", () => {
  const text = assistantText([
    { title: "引用", url: "https://example.com/q", snippet: "> 引用块开头\n\n1. 有序列表项\n\n- 无序列表项" }
  ]);
  const [item] = referenceItems(text);
  assert.doesNotMatch(item, /^[0-9]+\.\s+[>#*+-]/);
  assert.doesNotMatch(item, /—\s*[>#]/, item);
  assert.match(item, /引用块开头/);
});

test("snippet 与标题里的 HTML 和实体不会漏进正文", () => {
  const text = assistantText([
    {
      title: "<h1 align=\"center\">数据目录</h1>[官方]",
      url: "https://example.com/html",
      snippet: "<td>单元格</td>&nbsp;路径 C:\\Users\\<user>\\.dsh\n</sub>"
    }
  ]);
  assert.doesNotMatch(text, /<\/?(?:td|h1|sub)\b/);
  assert.doesNotMatch(text, /&nbsp;/);
  // Markdown 转义反斜杠，渲染后仍是原来的路径和占位符。
  assert.ok(text.includes("C:\\\\Users\\\\<user>\\\\.dsh"));
  assert.match(text, /1\. \[数据目录 官方\]\(https:\/\/example\.com\/html\)/);
});

test("超长摘要截断并保留省略号", () => {
  const text = assistantText([
    { title: "长摘要", url: "https://example.com/long", snippet: "长".repeat(400) }
  ]);
  const [item] = referenceItems(text);
  const summary = item.slice(item.indexOf(" — ") + 3);
  assert.ok(summary.length <= 121, `summary should be truncated, got ${summary.length} chars`);
  assert.ok(summary.endsWith("…"), "truncated summary should end with an ellipsis");
});

test("重复来源只列一次，编号连续", () => {
  const text = assistantText([
    { title: "甲", url: "https://example.com/same" },
    { title: "乙", url: "https://example.com/same" },
    { title: "丙", url: "https://example.com/other" }
  ]);
  const items = referenceItems(text);
  assert.equal(items.length, 2);
  assert.match(text, /联网搜索参考（2 条）/);
  assert.match(items[0], /^1\. \[甲\]/);
  assert.match(items[1], /^2\. \[丙\]/);
});

test("带括号的 URL 用 <> 包裹，空格编码后链接不会被写坏", () => {
  const text = assistantText([
    { title: "带括号", url: "https://example.com/a(1).html" },
    { title: "带空格", url: "https://example.com/a b" }
  ]);
  assert.match(text, /\[带括号\]\(<https:\/\/example\.com\/a\(1\)\.html>\)/);
  assert.ok(text.includes("[带空格](https://example.com/a%20b)"));
});

test("cleaning preserves measurements, signed values, decimal numbers and comparisons", () => {
  for (const snippet of ["-5°C", "+5°C", "3.14 是近似值", "1.5 倍速", "> 80% 的用户", ">= 10", "#42", "1) 条目"]) {
    const [item] = referenceItems(assistantText([{ title: "来源", snippet }]));
    assert.ok(item.endsWith(" — " + snippet), item);
  }
});

test("decode escaped tags before cleanup without dropping numeric text or splitting emoji", () => {
  const text = assistantText([{
    title: "&lt;h1&gt;标题&lt;/h1&gt;",
    snippet: "&amp;lt;td&amp;gt;温度&#58; &#45;5&#176;C&#x3c;/td&#x3e; &amp; &#x1f600;"
  }, { title: "表情", snippet: "长".repeat(119) + "🌊长" }]);
  assert.match(text, /来源：标题 — 温度: -5°C & 😀/);
  assert.doesNotMatch(text, /<td>|&lt;|&#/);
  assert.ok(text.endsWith("🌊…"));
});

test("external text cannot add a heading, link or image to the reference list", () => {
  const text = assistantText([
    { title: "# 标题", snippet: "![图片](https://example.com/image)" },
    { title: "非网页", url: "file:///private/foo" },
    { title: "断行", url: "https://example.com/\n# bad" }
  ]);
  const items = referenceItems(text);
  assert.equal(items.length, 3);
  assert.ok(items[0].startsWith("1. 来源：# 标题"));
  assert.ok(items[0].includes("!\\[图片\\]"));
  assert.doesNotMatch(text, /file:|# bad/);
});

test("网页搜索和打开网页去重后，各角标仍对应同一个来源", async () => {
  const a = { url: "https://example.com/a", title: "甲", cite_index: 0 };
  const b = { url: "https://example.com/b", title: "乙", reference: { id: 23 } };
  const fragments = [
    { type: "TOOL_SEARCH", results: [a, { ...a, cite_index: 3 }, b] },
    { type: "TOOL_OPEN", reference: { id: "6" }, result: b },
    { type: "RESPONSE", content: "甲[citation:0][citation:3]，乙[citation:23][reference:6]。" }
  ];
  const api = new DeepSeekWebApi({
    token: "offline",
    fetchImpl: async () => Response.json({ code: 0, data: { biz_code: 0, biz_data: {
      chat_messages: [{ message_id: 1, role: "ASSISTANT", fragments }]
    } } })
  });
  const history = await api.getHistory("example");
  const [{ text }] = toTranscript(history.messages);
  assert.ok(text.startsWith("甲[1][1]，乙[2][2]。"), text);
  assert.equal(referenceItems(text).length, 2);
  assert.equal(history.messages[0].text, fragments.at(-1).content);
});

test("only known, unambiguous references in assistant prose are rewritten", () => {
  const refs = [
    { title: "甲", url: "https://example.com/a", referenceIds: [1, 7] },
    { title: "重复", url: "https://example.com/a", referenceIds: [2] },
    { title: "乙", url: "https://example.com/b", referenceIds: [3, 7] }
  ];
  const text = assistantText(refs, "甲[citation:2]乙[reference:3]冲突[citation:7]未知[reference:9]");
  assert.ok(text.startsWith("甲[1]乙[2]冲突[citation:7]未知[reference:9]"));
  assert.equal(referenceItems(text).length, 2);
  assert.ok(assistantText([{ title: "无编号" }], "[citation:1]").startsWith("[citation:1]"));
  assert.equal(assistantText([], "[reference:1]"), "[reference:1]");
  const [user] = toTranscript([{ role: "user", text: "原文[citation:2]", searchResults: refs }]);
  assert.equal(user.text, "原文[citation:2]");
});

test("preserve inline, fenced and indented code, Markdown links and escaped markers", () => {
  const refs = [{ title: "来源", referenceIds: [6] }];
  assert.ok(assistantText(refs, "    [reference:6]").startsWith("[reference:6]"));
  const body = [
    "正文[reference:6]和 `const tag = '[reference:6]'`，接着[citation:6]",
    "``在多行 ` 里", "[reference:6]``",
    "```js", "const tag = '[reference:6]';", "```",
    "~~~", "[reference:6]", "~~~",
    "    [reference:6]", "\\[reference:6]", "[citation:6](https://example.com)", "结论[citation:6]"
  ].join("\n");
  const expected = body.replace("正文[reference:6]", "正文[1]").replace("接着[citation:6]", "接着[1]").replace("结论[citation:6]", "结论[1]");
  assert.ok(assistantText(refs, body).startsWith(expected + "\n\n---"));
});

test("参考段放在答案之后，用分隔线和列表承载", () => {
  const text = assistantText([{ title: "来源", url: "https://example.com/one" }], "## 答案\n\n正文。");
  assert.ok(text.startsWith("## 答案\n\n正文。\n\n---\n\n**联网搜索参考（1 条）**"), text);
  assert.match(text, /\n\n1\. \[来源\]\(https:\/\/example\.com\/one\)$/);
});
