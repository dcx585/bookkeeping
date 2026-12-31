// ── 2026-12-24 营销短信拉黑 + 运营商充值到账闸门（v1/v2 两条路径共用） ──
// 背景：① 问卷/优惠/返现类营销短信带金额和支付词，会被解析成假账自动入账；
//      ② 运营商「充值成功100元到账」是【到账通知】不是扣款凭证——
//        第三方平台充值(有优惠)时，微信/支付宝的实付通知已经记了账，
//        再按面额记一笔 = 重复且金额错。用户确认：充值到账短信一律弹框人工裁决。
const PROMO_SPAM_RE = /问卷|有奖问答|抽奖|中奖|返现|返利|点击领取|立即领取|领取优惠|领福利|领券|优惠券|积分兑换|积分即将过期|积分过期|限时优惠|专享优惠|优惠活动|回[TtD]退订|退订回[TtD]|充\d+元?(?:送|得|赠)\d+|恭喜您?获得|现金红包.{0,6}(?:点击|提现|待领取)|红包待领取|点击提现|降价了|现价\d|会员到期|到期提醒|续费仅需|点击续费/;
// ★ 2026-12-30：非交易通知闸门。v2 对「未来扣款/预计到账」判方向为 null 后，
//   parseNotifFull 会回退 v1，而 v1 没有未来时态/额度/账单提醒防护，
//   于是垃圾短信绕一圈又被记回来（用户反馈的误记主因）。在解析前统一拦下。
function isNonTxNotice(s){
  s=String(s||'');
  if(/验证码|校验码|动态码|登录码|激活码|取件码|签收码|提货码/.test(s)) return true;
  // 未来才发生的扣款/还款/到账不是已发生的交易（即使带「已成功订购」也要拦）
  if(/(?:将于|将在|预计|待还|应还日期|下月|明日|明天).{0,16}(?:扣款|还款|到账|缴费|支付)/.test(s)) return true;
  if(/账单已生成|本期应还|最低还款额|还款提醒|账单提醒/.test(s)
     && !/还款成功|已还款|扣款成功|已扣款|已支付|支付成功/.test(s)) return true;
  // 额度告知不是钱动了
  if(/额度(?:已)?(?:提升|调整|恢复)|提额|可用额度|授信额度|临时额度/.test(s)
     && !/已支付|已扣款|已消费|支付成功|扣款成功|消费成功|已支出/.test(s)) return true;
  // 余额/欠费提醒（无完成语）
  if(/余额不足|余额提醒|欠费提醒|话费余额/.test(s)
     && !/已支付|已扣款|支付成功|扣款成功|已缴费|已充值|已到账/.test(s)) return true;
  return false;
}
function isPromoSpam(s){ return PROMO_SPAM_RE.test(String(s||'')); }
function recordPromoSpam(n){
  try{
    const t=((n.app||n.pkg||'')+' | '+(n.title||'')+' | '+(n.text||'')).replace(/\s+/g,' ').trim();
    let u=JSON.parse(localStorage.getItem('bk_auto_promo')||'[]');
    if(t && u.indexOf(t)<0){ u.push(String(t).slice(0,120)); if(u.length>20) u=u.slice(-20); localStorage.setItem('bk_auto_promo',JSON.stringify(u)); }
  }catch(e){}
}
// 运营商/平台的「充值-缴费成功/到账」短信。支付渠道自己的实付通知（微信支付/支付宝）
// 不算——那是要正常记账的实付金额。
// ★ 判据设计：必须同时有「充值/缴纳/缴费」+「话费/流量」+「成功/完成/到账」完成语。
//   错误写法一（v1 初版）：只看「充值…成功」顺序——漏掉「已成功缴纳话费110元」这类
//   "成功在前、缴纳在后"的运营商措辞。错误写法二：用 v2 方向判定——
//   「充值」是支出词、「到账」是收入词，打架时 v2 返回 null、v1 误判成 income，
//   于是一次真实充值支出被记成收入（老毛病的根源）。所以这里必须在解析前认出，
//   再由 applyCarrierGate 强制 expense + needConfirm。
function isCarrierRechargeText(s){
  s=String(s||'');
  if(/微信支付|支付宝|云闪付|财付通/.test(s)) return false;
  if(!/(?:充值|缴纳|缴费)/.test(s)) return false;
  if(!/(?:话费|流量)/.test(s)) return false;
  return /(?:成功|完成|已到账)/.test(s);
}
// 充值到账闸门：永不自动入账；解析器没认出金额时兜底拆一笔待确认。
// ★ 方向强制为 expense（除非明确写退款/退回）——「到账」字样会诱使
//   v1 路径判成 income，把支出记成收入；充值成功短信不可能是收入。
function applyCarrierGate(items, raw, n){
  const refund = /退款|退回|退货/.test(String(raw||''));
  const forcedType = refund ? 'income' : 'expense';
  let out=(items||[]).map(x=>Object.assign({},x,{
    carrier: 'recharge',
    needConfirm: true,
    type: forcedType,
    category: '话费'
  }));
  if(!out.length){
    const f=findAmounts(String(raw||''));
    const amt=(f.length&&isFinite(f[0].amt)&&f[0].amt>0)?f[0].amt:null;
    if(amt!=null){
      const t0=n.time||Date.now();
      const note=String(raw||'').replace(/\s+/g,' ').trim().slice(0,40);
      out=[{amount:amt,type:'expense',category:'话费',account:'',note:note,merchant:'',
            source:'CARRIER',carrier:'recharge',confidence:0.4,needConfirm:true,time:t0,
            finger:payFingerprint(note,'',amt,t0)}];
    }
  }
  return out;
}

function parseNotifFull(n){
/* [V2-HOOK] */
  const _rawAll=(n.title||'')+' '+(n.text||'');
  // ★ 2026-12-24：问卷/优惠营销短信直接拦下 —— 不解析、不入账，原文留在面板可查
  // ★ 2026-12-31：但微信/支付宝支付通知常带营销尾巴（「支付成功¥128 领取优惠券」），
  //   整条拉黑会把真·大额支付吞掉（不弹确认、只在待处理留手填条）。
  //   有明确完成语+金额时不拦，营销尾巴由金额锚点自然忽略；纯营销仍拦。
  // 「支付成功后可领取…」是假设语气不是已完成交易，负向断言排除
  const _donePay=/已支付|支付成功(?!后)|付款成功(?!后)|已付款|成功付款|已扣款|扣款成功|收款成功|已收款|转账成功|已转账/.test(_rawAll)
    && findAmounts(_rawAll).length>0;
  // 非交易闸门(未来扣款/验证码/账单提醒)不因完成语豁免——营销短信常借完成语混入
  if(isNonTxNotice(_rawAll) || (!_donePay && isPromoSpam(_rawAll))){ recordPromoSpam(n); return []; }
  const _carrier=isCarrierRechargeText(_rawAll);
  let items=null;
  // ★ v2 分流：开关打开时走新解析器，关掉走旧逻辑
  if (window.PARSE_V2 && typeof parseNoticeV2 === 'function') {
    try {
      const v2items = parseNoticeV2(n);
      if (v2items.length) {
        const t0 = n.time || Date.now();
        items = v2items.map(b => Object.assign({}, b, {
          src: n.app || '',
          time: b.time || t0,
          finger: payFingerprint(b.note || '', b.account, b.amount, b.time || t0),
          _v2: true,
        }, autoBookGate(b)));
      }
    } catch (e) { console.warn('[v2] 解析失败，回退旧逻辑', e); items=null; }
  }
  if(items===null){
    // 返回数组：一条通知可能合了多笔支付（安卓把2-3条合并成一条），所以输出多笔
    const time = n.time||Date.now();
    const raw=(n.title||'')+' '+(n.text||'')+' '+(n.app||'');
    // 多笔解析
    const parsed = parseNotifMulti(n);
    items = parsed.map((b,i)=>{
      // 专项资金判定针对"每一笔自身"的文本，且只针对支出(收入如退款/工资/红包应正常记账，账户不敏感)
      const finger = payFingerprint(b.note||raw, b.account, b.amount, time+i*1000);
      return Object.assign({}, b,{
        src:n.app||'', time:time, finger:finger
      }, autoBookGate(b));
    });
  }
  // ★ 2026-12-24：运营商充值到账短信 → 一律进待确认，绝不自动入账
  if(_carrier) items=applyCarrierGate(items, _rawAll, n);
  return items;
}

// ── 多笔解析：一条通知拆出多笔独立交易（针对"多条支付合并成一条通知"）──
function findAmounts(s){
  const out=[];
  // ★ 修（2026-10-08）：原来"动词+数字"要求数字【紧跟】动词，但微信/支付宝常见
  //   「支付成功 32.50」「付款成功32.50」「已成功付款25.00」——
  //   动词后面跟的是"成功/已"这类词，数字被隔开，且数字又没带 ¥ 或 元，
  //   于是完全抠不出金额 → 通知被判为非支付丢弃（"微信不显示"的又一条成因）。
  //   修法：动词与数字之间允许插入少量限定词（成功/已/了/：/空格等），最多 4 个字。
  //   另加「支付凭证」——微信支付凭证卡片的固定标题，后面跟的就是金额。
  const re=/([¥￥]\s?\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?\s?元)|[-－]\s?\d[\d,]*(?:\.\d{1,2})?|(?:(?:支付|付款|消费|转账)凭证|扣款|消费|付款|支付|支出|退款|退回|收入|收款|到账|存入|转入|买入|卖出|花费|花出|缴|充值|还款|应还|优惠后)[成功已到账了的]*\s?[：:，,]?\s?[¥￥]?\s?\d[\d,]*(?:\.\d{1,2})?/g;
  let m;
  while((m=re.exec(s))){
    const amtMatch=m[0].match(/\d[\d,]*(?:\.\d{1,2})?/);
    const amt=amtMatch?parseFloat(amtMatch[0].replace(/,/g,'')):null;
    if(amt==null) continue;
    // 排除"余额/剩余/结余/账户余额"等字段后的金额——它描述账户余额，不是交易金额
    const before=s.slice(Math.max(0,m.index-5),m.index);
    if(/余额|剩余|结余/.test(before)) continue;
    out.push({amt, pos:m.index, len:m[0].length});
  }
  return out;
}
function isPaymentSegment(seg){
  // 若不含任何支付动作词且无¥/￥符号，视为非支付段落
  return /消费|付款|支付|支出|扣款|退款|退回|收入|收款|到账|存入|转入|花费|花出|购入|买了|充值|缴费|还款|转账|买入|卖出|实付|优惠/.test(seg)||/[¥￥]/.test(seg);
}
function splitByAmount(s){
  const amounts=findAmounts(s);
  if(!amounts.length) return [s];
  const segs=[];
  for(let i=0;i<amounts.length;i++){
    const start=amounts[i].pos;
    const end=i+1<amounts.length?amounts[i+1].pos:s.length;
    segs.push(s.slice(start,end));
  }
  return segs;
}
function singleParse(seg,parentAcc){
  const f=findAmounts(seg);
  if(!f.length) return null;
  const amt=isFinite(f[0].amt)&&f[0].amt>0?f[0].amt:null;
  if(amt==null) return null;
  const s=seg;
  // 排除"提醒类"非实际消费(余额不足/欠费/请及时缴费/应缴) —— 这些是催缴/提示, 不是已发生的支出
  const remind=/余额不足|余额提醒|欠费|请及时|温馨提醒|温馨提示|现提醒|应缴|应还|至少|不足，|不足,.+/;
  const donePay=/已支付|已扣款|已消费|支出成功|成功支付|已完成|已成功|已完成支付|扣款成功|支付成功|入账成功|已缴费|已充值|已转入|已退回|已收款|交易成功|消费成功|已支出/;
  if(remind.test(s) && !donePay.test(s)) return null;
  let type='expense';
  const income=/收入|入账|收款|到账|存入|退回|退款|转入|红包|工资|收益/.test(s);
  const expense=/支出|消费|付款|支付|已支出|扣款|转出|缴费|还款/.test(s);
  if(/退款|退回|退货|取消/.test(s)) type='income';
  else if(income && !/支出|消费|付款|转出/.test(s)) type='income';
  let category='其他';
  if(/餐饮|吃饭|美团|饿了么|餐厅|外卖|超市|便利店|买菜|零食|奶茶|咖啡/.test(s)) category='餐饮';
  else if(/淘宝|天猫|京东|拼多多|购物|商城|消费|购买/.test(s)) category='购物';
  else if(/话费|流量|充值|移动|联通|电信/.test(s)) category='话费';
  else if(/地铁|公交|打车|滴滴|车票|加油|停车|高速|铁路|航空/.test(s)) category='交通';
  else if(/还款|信用卡|花呗|借呗|白条/.test(s)) category='还款';
  // ★ 2026-11-15：账户判定改用 detectSource，别再自己写一套正则。
  //   原来「支付宝」排在最前 → 银行短信「支出(消费支付宝)20元」被判成支付宝账户，
  //   而用户的账户列表里只有「微信/银行卡」→ 账记上了但余额不算进任何账户。
  //   与 v2 共用同一个来源判定，两条路径才可能真正一致。
  let account='';
  const srcAcc = (typeof detectSource === 'function') ? detectSource(s, '') : 'OTHER';
  if(srcAcc==='WECHAT') account='微信';
  else if(srcAcc==='ALIPAY') account='支付宝';
  else if(srcAcc==='BANK') account='银行卡';
  else if(srcAcc==='TAOBAO'||srcAcc==='JD'||srcAcc==='PDD') account='支付宝';
  if(!account) account=parentAcc||'';
  if(!isPaymentSegment(s)) return null;
  return {amount:amt,type:type,category:category,account:account,
          note:s.replace(/^(微信支付|支付宝|银联|招行|[A-Za-z0-9_]+)?\s*/,'').slice(0,40)};
}
function parseNotifMulti(n){
  const raw=(n.title||'')+' '+(n.text||'')+' '+(n.app||'');
  let parentAcc='';
  if(/支付宝/.test(raw)) parentAcc='支付宝';
  else if(/微信|财付通|com\.tencent\.mm/.test(raw)) parentAcc='微信';
  else if(/银行卡|银行|招商|工商|建设|农业|中国银行/.test(raw)) parentAcc='银行卡';
  const appRe=n.app?new RegExp(n.app.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'g'):null;
  let parts=raw.split(/[\n\r；;。！]+/).map(p=>p.trim()).filter(Boolean);
  let segments=[];
  for(const p of parts){
    const amts=findAmounts(p);
    if(amts.length>1) segments=segments.concat(splitByAmount(p));
    else segments.push(p);
  }
  const results=[];
  for(const seg of segments){
    let clean=seg;
    if(appRe) clean=clean.replace(appRe,'');
    clean=clean.trim();
    const r=singleParse(clean,parentAcc);
    if(r) results.push(r);
  }
  return results;
}

async function readPendingQueue(){
  let raw='[]';
  try{
    if(window.MinisBridge && typeof window.MinisBridge.readPendingTx==='function'){
      raw = window.MinisBridge.readPendingTx() || '[]';
    } else if(window.MinisBridge && typeof window.MinisBridge.readImportedTx==='function'){
      if(typeof window.MinisBridge.triggerScan==='function') window.MinisBridge.triggerScan();
      await new Promise(r=>setTimeout(r,500));
      raw = window.MinisBridge.readImportedTx() || '[]';
    } else {
      const x=new XMLHttpRequest();
      x.open('GET','./imported_tx.json',false);x.send();
      if(x.status===200) raw=x.responseText;
    }
  }catch(e){ raw='[]'; }
  let arr=[]; try{ arr=JSON.parse(raw); }catch(e){ arr=[]; }
  return Array.isArray(arr)?arr:[];
}
function ackPending(ids){
  if(!ids||!ids.length) return;
  if(window.MinisBridge && typeof window.MinisBridge.ackPendingTx==='function'){
    try{ window.MinisBridge.ackPendingTx(JSON.stringify(ids)); }catch(e){}
  }
}

// 是否已在账本中：查【全账本】，不设时间窗。
// （旧版只查最近7天 → 8~30天前已记过的会被当成新的又冒出来，这是"记了又回来"的根因之一）
// 匹配规则：
//   ref:xxx  → 流水号/单号精确匹配（最可靠）
//   amt:账户:金额:窗口 → 账户+金额相同，且时间在 ±5 分钟内（不用"桶相等"，避免跨 5 分钟边界的漏判）
// 这笔是否已经入账（比 txFingerExists 更全面）：
//  ① 指纹完全相同（同一条通知/短信）
//  ② 金额相同且时间相近；超窗时需同天 + 账户一致（同一天的同一笔，不同来源）
//  ③ ★面额 vs 实付：本条是"充值100"，账本里已有"银行扣96"（或反过来）→ 认定同一笔，避免重复记账
//     （只比指纹会漏掉：银行通知先自动记了96，之后充值短信又冒出100 → 记成196）
function isAlreadyBooked(e){
  if(!e) return false;
  if(e.finger && txFingerExists(e.finger, e._smsDate||e._time)) return true;
  const amt=Number(e.amount);
  if(!(amt>0)) return false;
  const t=Number(e._smsDate||e._time||0);
  const all=atx();
  // ★ 修：原来「时间不可比 → 放宽为 true」会让【任何同额的历史记录】都被当成已入账，
  //   从而静默吞掉一笔真实的新消费。改为：时间缺失时不"放宽"，只保留同额判定
  //   （同额本身已是较强信号，但不该由"缺时间"额外放大）。
  // ★ 修（2026-12-05）：“同一天”兜底原本不看账户也不看时间，
  //   会把【同一天任何一笔同额支出】判成已入账并静默吞掉
  //   （例如两笔同价外送/打车，只有第一笔记了账）。
  //   现在仅当账本记录与候选条的账户一致时才允许同天放宽；
  //   跨渠道（短信↔通知）时间一般都在分钟级，10 分钟窗足够覆盖。
  // near(rt, racc)：±10 分钟 = 跨渠道同笔，直接认；
  //   ★ 修（2026-12-05）：同天兜底完全移除——超窗的同额消费
  //   不再被视为"已入账"，宁可重弹确认也不吞真账。
  const near=(rt, racc)=>{
    if(!t||!rt) return false;                      // 时间不可比 → 不认定"相近"，避免误吞
    return Math.abs(rt-t)<=10*60*1000;             // 超窗 → 不是同一笔
  };
  for(let i=0;i<all.length;i++){
    const r=all[i];
    if((r.type||'expense')!==(e.type||'expense')) continue;
    const rt=new Date(r.time).getTime();
    const ramt=Number(r.amount);
    // ★ 修（2026-12-05）：②“同额同源”规则收紧——
    //   账户都明示且不同时，只有 ±10 分钟窗内才认同一笔（跨渠道同笔）；
    //   超窗则必须“同天 + 账户一致”才认，防止同天其他同额消费被误吞。
    if(Math.abs(ramt-amt)<0.005 && near(rt, r.account)) return true;            // ② 同额同源
    // ③ ★面额 vs 实付（与 mergePool 保持同一套【对称且互斥】的判据，
    //    避免两边规则不一致导致"框里去重了、入账时又重记"）
    const eR=isRechargeItem(e), eB=isBankItem(e);
    const rR=isRechargeItem(r), rB=isBankItem(r);
    if(eR&&!eB && rB&&!rR && ramt<=amt && ramt>=amt*0.5 && near(rt)) return true;   // 本=面额, 账本=实付
    if(eB&&!eR && rR&&!rB && amt<=ramt && amt>=ramt*0.5 && near(rt)) return true;   // 本=实付, 账本=面额
  }
  return false;
}
function txFingerExists(finger, when){
  if(!finger) return false;
  const all=atx();
  if(finger.slice(0,4)==='ref:'){
    for(let i=0;i<all.length;i++){
      const t=all[i];
      if(t.finger===finger) return true;
      const tms=new Date(t.time).getTime();
      if(!isNaN(tms) && payFingerprint(t.note||'', t.account, t.amount, tms)===finger) return true;
    }
    return false;
  }
  const p=String(finger).split(':');
  if(p[0]!=='amt') return false;
  const acc=p[1], amt=parseFloat(p[2]), win=parseInt(p[3],10);
  if(isNaN(amt)) return false;
  let center=Number(when)||0;
  if(!center && !isNaN(win)) center=win*DEDUP_WINDOW + DEDUP_WINDOW/2;
  for(let i=0;i<all.length;i++){
    const t=all[i];
    if(Math.abs(Number(t.amount)-amt)>0.005) continue;
    if((t.account||'?')!==acc) continue;
    if(!center) return true;
    const tms=new Date(t.time).getTime();
    if(isNaN(tms)) continue;
    if(Math.abs(tms-center)<=DEDUP_WINDOW) return true;
  }
  return false;
}

function makeTx(e,overrides){
  const amt=isFinite(overrides&&overrides.amount!=null?overrides.amount:e.amount)?(overrides&&overrides.amount!=null?overrides.amount:e.amount):0;
  return Object.assign({
    id:uid(), time:new Date(e.time).toISOString(), type:e.type,
    amount:amt, note:e.note||'', account:e.account||'', category:e.category||'其他', finger:e.finger
  }, overrides||{});
}

let autoQueue=[], autoIdx=-1, pendingAutoCount=0, autoRunning=false;
