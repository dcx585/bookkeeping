// 自动记账修复回归测试 (2026-12-05)
//
// 覆盖本轮三处修复：
//   1) payFingerprint 裸数字兜底删除 → 商家不会再被永久静默拉黑
//   2) isAlreadyBooked ② 同天兜底收紧 → 同天同额不再误吞
//   3) 弹框开着时轮询不重置确认流程（代码审查项，见 js/12-autobook.js）
const H = require('./harness.js');
const X = H.X;
let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('  ✗ ' + name + ' — ' + e.message); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || '') + ' 期望 ' + B + ' 实际 ' + A);
}
function ok(v, msg) { if (!v) throw new Error(msg || '应为真'); }
const t0 = Date.now();

console.log('--- F-A payFingerprint 裸数字兜底 ---');
t('F-A1 带标签单号 → ref 指纹', () => {
  eq(X.payFingerprint('微信支付 流水号: 1000000000', '微信', 15.8, t0).indexOf('ref:'), 0);
});
t('F-A2 无标签的 ≥10 位数字 → 不再是 ref 指纹', () => {
  const fp = String(X.payFingerprint('商户热线 4001206100 请留意', '微信', 8.5, t0));
  ok(fp.indexOf('ref:') !== 0, '不应是 ref 指纹，实际 ' + fp);
  ok(fp.indexOf('amt:') === 0, '应是 amt 指纹，实际 ' + fp);
});
t('F-A3 无任何数字 → amt 指纹', () => {
  const fp = String(X.payFingerprint('已支付', '微信', 8.5, t0));
  ok(fp.indexOf('amt:') === 0, '应是 amt 指纹，实际 ' + fp);
});

console.log('--- F-B isAlreadyBooked 同天同额不误吞 ---');
t('F-B1 同天同额·同账户·间隔12小时 → 不再判已入账', () => {
  H.localStorage.clear();
  H.localStorage.setItem('minis_bookkeeping_v5', JSON.stringify([
    {id:'1',time:'2026-12-05T08:00:00',type:'expense',amount:20,account:'微信',category:'其他'}
  ]));
  const e = { amount: 20, type: 'expense', note: '奶茶', account: '微信', _time: new Date('2026-12-05T20:00:00').getTime() };
  eq(X.isAlreadyBooked(e), false);
});
t('F-B2 ±10分钟内同额·同账户 → 仍判已入账（不退化）', () => {
  H.localStorage.clear();
  H.localStorage.setItem('minis_bookkeeping_v5', JSON.stringify([
    {id:'1',time:'2026-12-05T20:00:00',type:'expense',amount:20,account:'微信',category:'其他'}
  ]));
  const e = { amount: 20, type: 'expense', note: '奶茶', account: '微信', _time: new Date('2026-12-05T20:04:00').getTime() };
  eq(X.isAlreadyBooked(e), true);
});

console.log('--- F-C 标签单号跨渠道同笔仍可命中 ---');
t('F-C1 账本单号 → 候选同单号命中，即使相隔较久', () => {
  H.localStorage.clear();
  const t0b = new Date('2026-12-05T10:00:00').getTime();
  H.localStorage.setItem('minis_bookkeeping_v5', JSON.stringify([
    {id:'1',time:'2026-12-05T10:00:00',type:'expense',amount:96,account:'银行卡',
     category:'其他', note:'微信支付 流水号: 1000000000',
     finger:'ref:1000000000'}
  ]));
  const e = { amount: 96, type: 'expense', note: '微信支付 流水号: 1000000000',
              account: '银行卡', _smsDate: t0b };
  e.finger = X.payFingerprint(e.note, e.account, e.amount, e._time);
  ok(X.isAlreadyBooked(e) === true, '应识别为同一笔');
});

console.log('──────────────────────────────────');
console.log('tregress 通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail?1:0);
