// 充值到账短信闸门 + 营销短信拉黑 测试（2026-12-24）
// 背景：用户反馈两类问题——
//   ① 问卷/优惠营销短信带金额被自动记成假账；
//   ② 运营商「充值成功/到账」短信被按面额自动记账，与第三方平台实付重复且金额错。
// 约定：营销短信拉黑（面板留痕）；充值到账短信一律弹框人工裁决，绝不自动入账。
const H = require('./harness.js');
const X = H.X;
const store = H.store;

let pass = 0, fail = 0;
const fails = [];
function t(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; fails.push({ name, msg: e.message }); }
}
function ok(cond, label) { if (!cond) throw new Error(label || '断言失败'); }
function eq(a, b, label) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error((label || '') + ' 期望 ' + JSON.stringify(b) + ' 实际 ' + JSON.stringify(a));
  }
}
const mk = (title, text, app) => ({ title: title || '', text: text || '', app: app || '' });

// ════════ 1. 营销短信拉黑 ════════

t('问卷/优惠短信不入账', () => {
  store.localStorage = store; // noop, harness store 直接可用
  const r = X.parseNotifFull(mk('【中国移动】', '诚邀您参与客户满意度问卷调查，完成即送5元话费券，点击领取，回T退订', '信息'));
  ok(r.length === 0, '应拦下，实际 ' + r.length);
});

t('抽奖/返现类短信不入账', () => {
  ok(X.parseNotifFull(mk('【中国联通】', '参与抽奖活动有机会返现50元，立即领取', '信息')).length === 0);
  ok(X.parseNotifFull(mk('【中国电信】', '充100元送20元话费，活动详情点击查看', '信息')).length === 0);
});

t('拉黑短信原文留痕在 bk_auto_promo', () => {
  const raw = JSON.parse(H.localStorage.getItem('bk_auto_promo') || '[]');
  ok(raw.length > 0, '面板留痕列表不应为空');
});

t('正常微信支付不受拉黑误伤', () => {
  const r = X.parseNotifFull(mk('微信支付', '微信支付：已支付¥4.85', '微信'));
  ok(r.length === 1, '正常支付应解析出1笔，实际 ' + r.length);
  eq(r[0].amount, 4.85);
});

// ════════ 2. 运营商充值到账短信 → 强制待确认 ════════

t('运营商充值成功短信强制待确认、不自动入账', () => {
  const r = X.parseNotifFull(mk('【中国移动】', '您的充值已成功，话费100.00元已到账', '信息'));
  ok(r.length === 1, '应解析出1笔，实际 ' + r.length);
  ok(r[0].needConfirm === true, '必须 needConfirm=true，实际 ' + r[0].needConfirm);
  eq(r[0].carrier, 'recharge', '应打充值闸门标记');
  eq(r[0].category, '话费');
  eq(r[0].type, 'expense');
  ok(r[0].amount === 100, '面额应为100，实际 ' + r[0].amount);
});

t('联通到账短信（金额位置在后）也强制待确认', () => {
  const r = X.parseNotifFull(mk('【中国联通】', '您充值的30元话费已到账', '信息'));
  ok(r.length >= 1, '应解析出充值条目，实际 ' + r.length);
  ok(r[0].needConfirm === true, '必须待确认');
});

t('解析不出金额的充值成功短信不凭空记账', () => {
  const r = X.parseNotifFull(mk('【中国电信】', '您的充值已成功，已到账', '信息'));
  ok(r.length === 0, '无金额不应生成条目，实际 ' + r.length);
});

t('微信/支付宝实付充值通知不进充值闸门', () => {
  const r = X.parseNotifFull(mk('微信支付', '微信支付：话费充值凭证 ¥95.00', '微信'));
  ok(r.length === 1, '实付通知应正常解析出1笔');
  ok(!r[0].carrier, '微信实付不应打 carrier 标记');
});

t('银行代扣实付不受充值闸门误改', () => {
  const r = X.parseNotifFull(mk('', '您尾号5678卡网上缴费扣款96.00元', '信息'));
  ok(r.length >= 1, '银行扣款应解析出条目');
  ok(r.every(x => x.carrier === undefined), '银行扣款不应打 carrier 标记');
});

t('运营商短信按面额自动入账被闸门禁止', () => {
  // 关键回归：此前「充值成功100元」可能被自动入账成 expense 100
  const r = X.parseNotifFull(mk('【中国移动】', '尊敬的客户，您已成功缴纳话费110元', '信息'));
  ok(r.length === 1);
  ok(r[0].needConfirm === true, '此类短信必须弹框，不允许自动入账');
});

// ════════ 输出 ════════
console.log('通过 ' + pass + ' / 失败 ' + fail);
if (fails.length) {
  fails.forEach(f => console.log('  ✗ ' + f.name + '：' + f.msg));
  process.exit(1);
}
