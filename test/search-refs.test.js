// dsh-deepseek-web —— 联网搜索参考段的 Markdown 安全性（无网络、无 DSH 运行时依赖）。
//
// 网页搜索的 snippet 是页面原文：常以 "# 标题" 开头，夹着 <td>/<h1> 之类的标签。
// 旧实现把摘要压平后缩进 3 个空格接在列表项后面，而 CommonMark 允许 0–3 空格缩进的
// ATX 标题，于是整段摘要被解析成 h1（导入后表现为一个巨大的标题），HTML 也会原样露出。

import assert from "node:assert/strict";
import test from "node:test";

import { toTranscript } from "../lib/index.js";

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

test("snippet 行首的引用、列表标记同样被清掉", () => {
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
  // 尖括号占位符不是 HTML 标签，应当保留原文。
  assert.match(text, /C:\\Users\\<user>\\\.dsh/);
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

test("带括号或空格的 URL 用 <> 包裹，链接不会被写坏", () => {
  const text = assistantText([
    { title: "带括号", url: "https://example.com/a(1).html" }
  ]);
  assert.match(text, /\[带括号\]\(<https:\/\/example\.com\/a\(1\)\.html>\)/);
});

test("网页端引用角标还原成编号，且只作用于助手正文", () => {
  const text = assistantText([{ title: "来源", url: "https://example.com/c" }], "结论[citation:3]与[reference:4]。");
  assert.match(text, /结论\[3\]与\[4\]。/);
  assert.doesNotMatch(text, /\[(?:citation|reference):[0-9]+\]/i);

  const user = toTranscript([{ role: "user", text: "用户原文[citation:1]" }])[0].text;
  assert.equal(user, "用户原文[citation:1]");
});

test("参考段放在答案之后，用分隔线和列表承载", () => {
  const text = assistantText([{ title: "来源", url: "https://example.com/one" }], "## 答案\n\n正文。");
  assert.ok(text.startsWith("## 答案\n\n正文。\n\n---\n\n**联网搜索参考（1 条）**"), text);
  assert.match(text, /\n\n1\. \[来源\]\(https:\/\/example\.com\/one\)$/);
});
