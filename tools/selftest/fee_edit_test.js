// ★ 用 __dirname 相对定位，别写死绝对路径 —— CI 上工作目录不是 /var/minis/...
const {X,sandbox,getEl,store}=require(__dirname+'/harness.js');
let pass=0,fail=0;
function ok(n,c,d){ if(c){pass++} else {fail++;console.log('✗',n,d||'')} }

// ---- 1. 收费范围 ----
ok('微信→场外 不收', !(X.isWxAcct('微信')&&X.isBankAcct('场外基金')));
ok('微信→银行卡 收', X.isWxAcct('微信')&&X.isBankAcct('招商银行卡'));
ok('微信→招行 收', X.isWxAcct('微信')&&X.isBankAcct('招行'));
ok('支付宝→银行卡 不收', !X.isWxAcct('支付宝'));

// ---- 2. autoWxFee 行为 ----
function setupFee(from,to,amt){
  getEl('txAmount').value=String(amt);
  const f=getEl('txFee'); f.value=''; delete f.dataset.manual; delete f.dataset.auto;
  getEl('txFromBtn').textContent=from; getEl('txToBtn').textContent=to;
  return f;
}
let f=setupFee('微信','场外基金',1000); sandbox.autoWxFee();
ok('微信→场外 不自动填', f.value==='', 'value='+f.value);
f=setupFee('微信','招商银行卡',1000); sandbox.autoWxFee();
ok('微信→银行卡 自动 1.00', f.value==='1.00', 'value='+f.value);
f.value='0'; sandbox.setFeeManually();
getEl('txAmount').value='20000'; sandbox.autoWxFee();
ok('手改 0 后金额变化不再覆盖', f.value==='0', 'value='+f.value);
f=setupFee('微信','招商银行卡',1000); sandbox.autoWxFee();
getEl('txToBtn').textContent='场外基金'; sandbox.autoWxFee();
ok('转成场外后自动值清掉', f.value==='', 'value='+f.value);
f=setupFee('微信','招商银行卡',1000); sandbox.autoWxFee(); sandbox.clearFee();
ok('不计按钮清零并标手动', f.value==='0'&&f.dataset.manual==='1');

// ---- 3. 编辑转账不再重复给理财加钱 ----
store['minis_bookkeeping_v5']=undefined; delete store['minis_bookkeeping_v5'];
store['minis_invest_v1']=JSON.stringify([{name:'场外基金',amount:1000,month:'',ours:true}]);
delete store['minis_bookkeeping_v5'];

// 录入一笔 微信 → 场外(理财) 500
sandbox.openTxModal(null,'transfer');
getEl('txAmount').value='500';
getEl('txFromBtn').textContent='微信';
getEl('txToBtn').textContent='场外基金 (理财)';
getEl('txDate').value='2026-12-05';
sandbox.saveTx();
let inv=JSON.parse(store['minis_invest_v1']);
ok('新转账：理财 +500', inv[0].amount===1500, 'amount='+inv[0].amount);

// 编辑这笔，把手续费设成 0
const txList=X.atx();
ok('记录已生成 1 笔', txList.length===1, 'len='+txList.length);
sandbox.openTxModal(txList[0].id);
getEl('txFee').value='0';
sandbox.saveTx();
inv=JSON.parse(store['minis_invest_v1']);
ok('编辑后理财不再叠加（仍 1500）', inv[0].amount===1500, 'amount='+inv[0].amount);
ok('编辑后记录仍 1 笔', X.atx().length===1, 'len='+X.atx().length);
const t=X.atx()[0];
ok('0 手续费没存进 fee', !t.fee, JSON.stringify(t));

// 再编辑一次，仍不动
sandbox.openTxModal(t.id); getEl('txAmount').value='500'; sandbox.saveTx();
inv=JSON.parse(store['minis_invest_v1']);
ok('二次编辑理财仍 1500', inv[0].amount===1500, 'amount='+inv[0].amount);

// 删除后应回到 1000
(async()=>{
  const p=sandbox.delTx(t.id);
  const okBtn=getEl('confirmOk');
  if(okBtn.onclick)okBtn.onclick();
  await p;
  inv=JSON.parse(store['minis_invest_v1']);
  ok('删除后理财回到 1000', inv[0].amount===1000, 'amount='+inv[0].amount);
  console.log(`结果：通过 ${pass} / 失败 ${fail}`);
  process.exit(fail?1:0);
})();
