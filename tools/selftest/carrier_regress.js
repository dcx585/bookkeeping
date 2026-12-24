// 充值到账/营销拉黑 回归（2026-12-24，与 carrier_promo_test.js 互补：
// 这里集中锁定【用户亲历的两类错账】的端到端行为约束）
const H = require('./harness.js');
const X = H.X;
let pass = 0, fail = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; fails.push({ name, msg: e.message }); }
}
function ok(cond, label) { if (!cond) throw new Error(label || '断言失败'); }

t('运营商面额短信即使通过解析也绝不自动入账', () => {
  const r = X.parseNotifFull({ title: '【中国联通】', text: '您充值的50元话费已到账', app: '信息' });
  ok(r.length >= 1, '应有条目进入待确认流程');
  ok(r.every(e => e.needConfirm === true), '所有充值到账条目必须 needConfirm');
});

t('营销短信拉黑不影响同文本真实支付（无营销词时）', () => {
  const r = X.parseNotifFull({ title: '微信支付', text: '微信支付：已支付¥28.00', app: '微信' });
  ok(r.length === 1 && !r[0].needConfirm, '小额微信支付仍应自动入账');
});

t('第三方平台实付价与运营商面额属不同金额：两者都不该被静默吞掉', () => {
  // 账本已有微信实付 95，运营商到账短信面额 100 —— 面额条不允许因同额规则被吞
  const s = H.store;
  s['minis_bookkeeping_v5'] = JSON.stringify([
    { id: 'w1', time: new Date(Date.now() - 60000).toISOString(), type: 'expense',
      amount: 95, account: '微信', category: '话费', note: '微信支付 话费充值' }
  ]);
  const r = X.parseNotifFull({ title: '【中国移动】', text: '您的充值已成功，话费100.00元已到账', app: '信息' });
  ok(r.length >= 1, '面额条必须仍然弹框（优惠差价由人工裁决）');
  ok(r[0].needConfirm === true);
});

console.log('通过 ' + pass + ' / 失败 ' + fail);
if (fails.length) {
  fails.forEach(f => console.log('  ✗ ' + f.name + '：' + f.msg));
  process.exit(1);
}
