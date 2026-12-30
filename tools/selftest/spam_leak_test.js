// 误记/漏记回归（2026-12-30）
// 背景：用户反馈自动记账时记时不记、带数字的垃圾短信被记上。
// 根因：v2 拒绝（未来扣款/方向不明）后回退 v1，v1 无未来/额度/账单防护；
//       同额 10 分钟判重吞真账；收款到账方向判错。
const H = require('./harness.js');
const X = H.X;
let pass = 0, fail = 0; const fails = [];
function t(name, fn){ try{ fn(); pass++; }catch(e){ fail++; fails.push({name,msg:e.message}); } }
function ok(c,l){ if(!c) throw new Error(l||'断言失败'); }
const mk=(title,text,app)=>({title:title||'',text:text||'',app:app||'',time:Date.now()});
const none=(title,text,app)=>X.parseNotifFull(mk(title,text,app)).length===0;
const some=(title,text,app)=>X.parseNotifFull(mk(title,text,app));

// ── 垃圾短信不记 ──
t('未来扣款不记',()=>ok(none('','您尾号5678卡将于明日扣款35.50元，请保证余额充足','信息')));
t('预计到账不记',()=>ok(none('','工资卡提醒：预计明日工资到账5000元','信息')));
t('订购后下月扣款不记',()=>ok(none('','您已成功订购流量包，费用10元/月，将于下月扣款','信息')));
t('额度提升不记',()=>ok(none('','尊敬的客户，您的信用卡额度已提升至50000元，点击查看','信息')));
t('恭喜获得现金红包不记',()=>ok(none('','【拼多多】恭喜您获得100元现金红包，点击提现到账','信息')));
t('会员到期续费提醒不记',()=>ok(none('','会员到期提醒：续费仅需99元/年，点击续费享优惠','信息')));
t('账单生成应还不记',()=>ok(none('','您的账单已生成，本期应还金额1,234.56元，请于1月5日前还款','信息')));
t('验证码带支付字样不记',()=>ok(none('','【银行】您的验证码为123456，支付时请确认，请勿泄露','信息')));
t('优惠券过期不记',()=>ok(none('','【京东】您有50元优惠券即将过期，点击领取，购物立减','信息')));

// ── 真支付要记 ──
t('微信支付记',()=>{const r=some('微信支付','微信支付：已支付¥4.85','微信');ok(r.length===1&&r[0].amount===4.85);});
t('银行扣款记且待确认防重复',()=>{const r=some('','您尾号5678卡消费支出人民币35.50元，余额386.20元','信息');ok(r.length===1&&r[0].needConfirm===true);});
t('银行收入记',()=>{const r=some('','您尾号1234账户收入人民币1,000.00元，余额5,000.00元','信息');ok(r.length===1&&r[0].type==='income'&&r[0].amount===1000);});
t('收到红包记',()=>{const r=some('微信支付','微信红包：收到红包¥8.88','微信');ok(r.length===1&&r[0].type==='income');});
t('收款到账方向为收入',()=>{const r=some('微信支付','收款到账¥50.00，付款方李四','微信');ok(r.length===1&&r[0].type==='income','实际 '+JSON.stringify(r));});
t('余额宝收益记',()=>{const r=some('支付宝','余额宝收益到账1.23元','支付宝');ok(r.length===1&&r[0].type==='income');});
t('支付宝支出记',()=>{const r=some('支付宝','你有一笔32.00元的支出，收款方：美团','支付宝');ok(r.length===1&&r[0].type==='expense');});
t('千分位金额记',()=>{const r=some('','您尾号5678卡工资收入人民币8,000.00元','信息');ok(r.length===1&&r[0].amount===8000);});

console.log('通过 '+pass+' / 失败 '+fail);
if(fails.length){ fails.forEach(f=>console.log('  ✗ '+f.name+'：'+f.msg)); process.exit(1); }
