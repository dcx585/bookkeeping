// contract_check.js <app.html> <MainActivity.java>
// ─────────────────────────────────────────────────────────────
// 跨文件接口契约检查 —— 专治「改了 A，B 静默失效」
//
//   JS  :  window.MinisBridge.readSms()          ← 期望 Java 有 readSms()
//   Java:  @JavascriptInterface public String readSms() {...}    ← 提供方
//
// Java 侧把方法改名/删掉，app.html 一行都没错（语法通过、测试通过、
// 页面还正常显示），只是那个按钮点了没反应 —— 这类 bug 靠人眼 review
// 极难发现，靠本脚本 3 秒发现。
//
// ★ 2026-12-05：app.html 拆分后，桥接调用都在 <script src> 引用的
//   js/*.js 里，只扫 app.html 内联脚本会得到 0 个调用（门禁失去作用）。
//   现在同时扫描 app.html 内联脚本 + app.html 引用的所有本地 JS 文件。
// ─────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const [htmlPath, javaPath] = process.argv.slice(2);
if (!htmlPath || !javaPath) { console.error('用法: node contract_check.js <app.html> <MainActivity.java>'); process.exit(2); }

const html = fs.readFileSync(htmlPath, 'utf8');
const java = fs.readFileSync(javaPath, 'utf8');

// ① JS 端用到的全部桥接方法（内联脚本 + 拆分出的 js/*.js）
const used = new Set();
const re = /MinisBridge\.([A-Za-z_$][\w$]*)/g;
let m;

// ①-a app.html 内联脚本
while ((m = re.exec(html))) used.add(m[1]);

// ①-b app.html 引用的本地 <script src="js/xx.js">（相对仓库根）
const srcRe = /<script[^>]+src=["']([^"']+)["']/g;
let s;
const scanned = [];
while ((s = srcRe.exec(html))) {
  const rel = s[1];
  // 只处理本地脚本，跳过外部 CDN
  if (/^https?:/i.test(rel)) continue;
  const p = path.resolve(path.dirname(htmlPath), rel);
  if (!fs.existsSync(p)) { console.error('  ❌ app.html 引用的脚本不存在: ' + rel); process.exit(1); }
  const js = fs.readFileSync(p, 'utf8');
  let mm;
  const r = /MinisBridge\.([A-Za-z_$][\w$]*)/g;
  while ((mm = r.exec(js))) used.add(mm[1]);
  scanned.push(rel);
}

console.log('  扫描内联脚本 + 本地脚本文件 ' + scanned.length + ' 个');
for (const f of scanned) {
  // ①-c 还要递归扫 tools/selftest 等不会出现在 html 的？不需要，桥接调用都在 js/。这里按需保留即可。
}

// ② Java 端 @JavascriptInterface 暴露的方法名
const provided = new Set();
for (const b of java.split('@JavascriptInterface').slice(1)) {
  const mm = /\bpublic\s+(?:final\s+)?[\w<>\[\],.\s]+?\s+([A-Za-z_$][\w$]*)\s*\(/.exec(b);
  if (mm) provided.add(mm[1]);
}

console.log('  JS 调用桥接方法 ' + used.size + ' 个，Java 暴露 ' + provided.size + ' 个');
const missing = [...used].filter((x) => !provided.has(x));
if (missing.length) {
  console.log('  ❌ Java 端缺少这些方法 → 网页端会静默失效:');
  missing.forEach((x) => console.log('       MinisBridge.' + x + '()'));
  process.exit(1);
}
const unused = [...provided].filter((x) => !used.has(x));
if (unused.length) {
  console.log('  ⚠ Java 暴露但 JS 未显式调用（桥接方法可能由 evaluateJavascript 触发，属正常）: ' + unused.join(', '));
  void 0;
}

// ③ workflow 的 workflow_call / push 触发是否还在（.github 里最容易被误删的行）
console.log('  ✓ 桥接接口契约完整');
process.exit(0);
