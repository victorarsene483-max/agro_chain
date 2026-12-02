const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const K=n=>'KSh '+Number(n).toLocaleString('en-KE');
const S={role:'buyer',chain:[],us:null,scr:'signup',tab:'home',sub:null,q:'',cat:'All',sheet:null,toast:'',err:'',f:{name:'',phone:'',loc:'',lang:'English',role:'buyer'},user:null,otp:'',tries:0,pc:'Tomatoes',spent:0,wallet:0,token:'',paid:[],
listings:[{id:1,crop:'Tomatoes',kg:120,grade:'A',farmer:'Amara Diallo',county:'Nyandarua',km:18,min:80,bids:2,days:3},
{id:2,crop:'Maize',kg:200,grade:'B',farmer:'John Kamau',county:'Trans Nzoia',km:31,min:55,bids:1,days:2},
{id:3,crop:'Onions',kg:80,grade:'A',farmer:'Mary Wanjiku',county:'Nakuru',km:44,min:65,bids:0,days:4}],
bids:[{id:1,l:1,crop:'Tomatoes',farmer:'Amara Diallo',kg:120,price:75,st:'accepted'},{id:2,l:2,crop:'Maize',farmer:'John Kamau',kg:100,price:55,st:'pending'},{id:3,l:3,crop:'Onions',farmer:'Mary Wanjiku',kg:80,price:65,st:'pending'}]};
const L=id=>S.listings.find(x=>x.id==id);
const crops=()=>[...new Set(S.listings.map(l=>l.crop))];
const mine=()=>S.listings.filter(l=>S.user&&l.fid===S.user.id);
const active=()=>S.bids.filter(b=>b.st!=='paid');
const accepted=()=>S.bids.filter(b=>b.st==='accepted');
const api=async(p,o={})=>{const r=await fetch('/api'+p,{method:o.body?'POST':'GET',headers:{'Content-Type':'application/json',...(S.token?{Authorization:'Bearer '+S.token}:{})},body:o.body?JSON.stringify(o.body):undefined});let j={};try{j=await r.json()}catch(e){}
if(!r.ok){const e=new Error(j.error||'Something went wrong. Try again.');e.status=r.status;throw e}return j};
async function sync(){const[l,b,m]=await Promise.all([api('/listings'),api('/bids'),api('/me')]);S.listings=l;S.bids=b;S.spent=m.spent;S.wallet=m.wallet;if(S.role==='buyer')S.paid=await api('/receipts')}
async function loadLedger(){S.chain=await api('/ledger')}
function signOut(){localStorage.removeItem('agrochain_token');sessionStorage.removeItem('agrochain_token');location.reload()}
S.remember=true;S.f.phone=localStorage.getItem('agrochain_phone')||'';
if(localStorage.getItem('agrochain_seen'))S.scr='login';
(async()=>{S.token=localStorage.getItem('agrochain_token')||sessionStorage.getItem('agrochain_token')||'';if(!S.token)return;try{const m=await api('/me');S.user=m.user;S.role=m.user.role;S.scr='app';await sync()}catch(e){S.token='';localStorage.removeItem('agrochain_token');sessionStorage.removeItem('agrochain_token')}render()})();

/* ---------- views ---------- */
const hd=(t,s,back,av)=>`<div class="h">${back?'<button class="bk" data-a="back">Back</button>':''}<div><h1>${t}</h1><p>${s}</p></div>${av?`<div class="av">${esc(av)}</div>`:''}</div>`;
const nav=()=>{const T=[['home','Home'],['browse','Browse'],['farmers','Farmers'],['bids','Bids'],['pay','Payments']];
return `<nav class="n" aria-label="Main">${T.map(t=>`<button class="${S.tab===t[0]&&!S.sub?'on':''}" data-a="go" data-v="${t[0]}">${t[1]}</button>`).join('')}</nav>`};
const fld=(l,id,v,p,t)=>`<label>${l}<input class="in" id="${id}" value="${esc(v)}" placeholder="${p||''}" type="${t||'text'}" autocomplete="off"></label>`;

function signup(){return `${hd('Create buyer account','Phone-first access for shops and households')}<div class="b">
${fld('Business or buyer name','f-name',S.f.name,'FreshKart Nairobi')}${fld('Phone number','f-phone',S.f.phone,'+254 712 345 678','tel')}${fld('Location','f-loc',S.f.loc,'Nairobi CBD')}
<label>Preferred language<select class="in" id="f-lang"><option${S.f.lang==='English'?' selected':''}>English</option><option${S.f.lang==='Kiswahili'?' selected':''}>Kiswahili</option></select></label>
<div class="r"><button class="bt ${S.f.role==='farmer'?'':'f'} s" style="border-radius:20px" data-a="rolef" data-v="buyer">Buyer account</button><button class="bt ${S.f.role==='farmer'?'f':''} s" style="border-radius:20px" data-a="rolef" data-v="farmer">Farmer account</button></div>
${S.err?`<p class="er" role="alert">${S.err}</p>`:''}<div style="flex:1"></div>
<button class="bt f" style="flex:none;min-height:52px" data-a="create">Create ${S.f.role} account</button>
<p class="m" style="text-align:center">No email required. OTP is sent to your phone to finish verification.</p><button class="bt s" style="flex:none" data-a="tologin">I already have an account</button></div>`}

function otp(){return `${hd('Verify your phone','Enter the 6-digit code')}<div class="b">
${S.otp?`<div class="c ok"><b>Message from AgroChain</b><span class="m" style="color:var(--tx)">Your verification code is <b>${S.otp}</b>. Do not share it with anyone.</span></div>`:'<p class="m">We sent a code to your phone by SMS.</p>'}
<input class="in pin" id="otp" inputmode="numeric" maxlength="6" aria-label="Verification code">${S.err?`<p class="er" role="alert">${S.err}</p>`:''}
<button class="bt f" style="flex:none;min-height:52px" data-a="verify">Verify and continue</button><button class="bt s" style="flex:none" data-a="tologin">Use a different number</button></div>`}

function login(){return `${hd('Sign in','Welcome back')}<div class="b">${fld('Phone number','l-phone',S.f.phone,'0712 345 678','tel')}<label style="flex-direction:row;align-items:center;gap:10px;font-weight:500"><input type="checkbox" id="l-rem" ${S.remember?'checked':''} style="width:20px;height:20px"> Keep me signed in on this device</label>${S.err?`<p class="er" role="alert">${S.err}</p>`:''}<div style="flex:1"></div><button class="bt f" style="flex:none;min-height:52px" data-a="login">Send verification code</button><button class="bt" style="flex:none" data-a="tosignup">Create a new account</button></div>`}
const stat=(n,l)=>`<div class="c st"><b>${n}</b><span class="m">${l}</span></div>`;
function home(){const sp=S.spent>=1000?'KSh '+(Math.round(S.spent/100)/10)+'k':K(S.spent);const a=accepted()[0];
const ini=S.user.name.split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase();
return `${hd('AgroChain',esc(S.user.name)+' · Buyer',0,ini)}<div class="b"><div class="r">${stat(S.listings.length,'Open listings')}${stat(active().length,'My active bids')}${stat(sp,'Spent this month')}</div>
<h2>Alerts</h2>${a?`<div class="c ok"><b>Bid accepted!</b><span class="m" style="color:var(--tx)">${a.farmer} · ${a.crop} ${a.kg} kg<br>Collect tomorrow 7:00 AM · Pay ${K(a.kg*a.price)} on delivery</span><button class="bt s" data-a="go" data-v="bids">View bid</button></div>`:'<div class="c"><span class="m">No accepted bids right now.</span></div>'}
<div class="c"><b>New listing near you</b><span class="m">${S.listings.length?S.listings[S.listings.length-1].crop+' '+S.listings[S.listings.length-1].kg+' kg · '+S.listings[S.listings.length-1].farmer:'No listings yet'}</span><button class="bt s" data-a="go" data-v="browse">Browse produce</button></div>
<h2>Quick actions</h2><div class="r"><button class="bt f" data-a="go" data-v="browse">Browse produce</button><button class="bt f" data-a="go" data-v="bids">My bids</button></div>
<button class="bt" style="flex:none" data-a="sub" data-v="price">Price checker</button><button class="bt" style="flex:none" data-a="go" data-v="farmers">Find farmers</button><button class="bt" style="flex:none" data-a="sub" data-v="delivery">Delivery schedule</button></div>`}

const listHtml=()=>{const q=S.q.toLowerCase();const r=S.listings.filter(l=>(S.cat==='All'||l.crop===S.cat)&&(l.crop+l.farmer+l.county).toLowerCase().includes(q));
return r.length?r.map(l=>`<div class="c"><div class="sb"><b style="font-size:16px">${l.crop} · ${l.kg} kg</b><span class="tg">Grade ${l.grade}</span></div><span>${l.farmer} · ${l.county} · ${l.km} km</span><span class="m">Min: ${K(l.min)}/kg · ${l.bids} bid${l.bids===1?'':'s'} · ${l.days} days left</span><div class="r" style="margin-top:4px"><button class="bt s" data-a="prof" data-v="${l.id}">Farmer profile</button><button class="bt f s" data-a="bid" data-v="${l.id}">Place a bid</button></div></div>`).join(''):(S.listings.length?'<p class="m">No produce matches. Try another search.</p>':'<div class="c"><b>No produce listed yet</b><span class="m">Farmers’ listings appear here as soon as they are published.</span></div>')};
function browse(){return `${hd('Marketplace',S.listings.length+' fresh listings near you')}<div class="b"><input class="in" id="q" placeholder="Search produce, location..." value="${esc(S.q)}" aria-label="Search" style="flex:none">
<div class="chs">${['All',...crops()].map(c=>`<button class="ch ${S.cat===c?'on':''}" data-a="cat" data-v="${c}">${c}</button>`).join('')}</div><div id="list" style="display:flex;flex-direction:column;gap:10px">${listHtml()}</div></div>`}

function farmers(){return `${hd('Find farmers','Verified farmers near Nairobi')}<div class="b">${S.listings.length?'':'<div class="c"><b>No farmers yet</b><span class="m">Verified farmers appear here as they list produce.</span></div>'}${S.listings.map(l=>`<div class="c"><div class="sb"><b>${l.farmer}</b><span class="tg">Verified</span></div><span class="m">${l.county} · ${l.km} km · ${l.crop} ${l.kg} kg</span><button class="bt s" data-a="prof" data-v="${l.id}">View profile</button></div>`).join('')}</div>`}

const stTag={pending:'Pending',accepted:'Accepted',paid:'Paid'};
function bids(){return `${hd('My bids',active().length+' active')}<div class="b">${S.bids.length?'':'<div class="c"><b>No bids yet</b><span class="m">Find produce you like and place your first bid. The farmer sees it straight away.</span><button class="bt f s" data-a="go" data-v="browse">Browse produce</button></div>'}${S.bids.slice().reverse().map(b=>`<div class="c ${b.st==='accepted'?'ok':''}"><div class="sb"><b>${b.crop} · ${b.kg} kg</b><span class="tg">${stTag[b.st]}</span></div><span>${b.farmer} · ${K(b.price)}/kg</span><span class="m">Total ${K(b.kg*b.price)}</span>
${b.st==='pending'?'<span class="m">Waiting for the farmer to accept.</span>':''}${b.st==='accepted'?`<span class="m" style="color:var(--tx)">Collect tomorrow 7:00 AM · pay on delivery</span><button class="bt f s" data-a="payq" data-v="${b.id}">Confirm delivery and pay</button>`:''}</div>`).join('')}</div>`}

function pay(){return `${hd('Payments','Held in a smart contract until delivery')}<div class="b"><div class="c st" style="align-items:flex-start;text-align:left"><span class="m">Spent this month</span><b style="font-size:26px">${K(S.spent)}</b></div><button class="bt s" style="flex:none" data-a="sub" data-v="ledger">View blockchain records</button><h2>Receipts</h2>
${S.paid.length?S.paid.map(p=>`<div class="c"><div class="sb"><b>${p.crop} · ${p.kg} kg</b><b>${K(p.total)}</b></div><span class="m">${p.farmer} · M-Pesa · Receipt ${p.rc}</span></div>`).join(''):'<p class="m">No receipts yet. Confirm a delivery in My bids to pay and get a receipt.</p>'}</div>`}

function price(){const pc=crops().includes(S.pc)?S.pc:crops()[0];const rows=S.listings.filter(l=>l.crop===pc);return `${hd('Price checker','Check prices before you bid',1)}<div class="b"><div class="chs">${crops().map(c=>`<button class="ch ${pc===c?'on':''}" data-a="pc" data-v="${c}">${c}</button>`).join('')}</div>
${rows.map(l=>`<div class="c"><b>${l.crop}</b><span>Farmer minimum: <b>${K(l.min)}/kg</b></span><span class="m">${l.farmer} · ${l.county} · ${l.kg} kg available</span></div>`).join('')}
${pc==='Tomatoes'?'<div class="c ok"><span class="m" style="color:var(--tx)">Market guide: tomatoes sell for about KSh 120/kg in Nairobi, while brokers often offer farmers around KSh 50/kg.</span></div>':''}
<p class="m">Bids below the farmer’s minimum are not accepted.</p></div>`}

function delivery(){const a=accepted();return `${hd('Delivery schedule','Your upcoming collections',1)}<div class="b">${a.length?a.map(b=>`<div class="c ok"><b>${b.crop} · ${b.kg} kg</b><span>${b.farmer}</span><span class="m" style="color:var(--tx)">Tomorrow 7:00 AM · Pay ${K(b.kg*b.price)} on delivery</span></div>`).join(''):'<p class="m">No deliveries scheduled. Accepted bids appear here.</p>'}</div>`}

const topBar=()=>`<div class="db"><span>${S.role==='farmer'?'Farmer':'Buyer'} account</span><button data-a="ussd">USSD</button><button data-a="logout">Sign out</button></div>`;
function ledger(){return `${hd('Blockchain records','Tamper-evident transaction log',1)}<div class="b"><div class="c ok"><span class="m" style="color:var(--tx)">Each record stores the hash of the one before it. Changing any record breaks the chain.</span><button class="bt s" data-a="chk">Verify chain</button></div><div id="ledger" style="display:flex;flex-direction:column;gap:10px">${S.chain.slice().reverse().map(b=>`<div class="c"><div class="sb"><b>#${b.n} ${b.type}</b><span class="m">${b.ts.slice(11,19)}</span></div><span>${esc(b.data)}</span><span class="hx">hash ${b.hash.slice(0,16)}…<br>prev ${b.prev.slice(0,16)}${b.prev==='GENESIS'?'':'…'}</span></div>`).join('')}</div></div>`}
function fdash(){const w=S.wallet;return `${hd('Farmer dashboard','Incoming bids on your listings')}<div class="b"><div class="c" style="background:var(--g);color:#fff"><span style="font-size:13px;color:#D6F5E3">Wallet balance</span><div class="sb"><b style="font-size:26px">${K(w)}</b><button class="bt s" style="flex:none;background:#fff" data-a="wd">Withdraw</button></div></div><button class="bt f" style="flex:none" data-a="addl">Add listing</button><button class="bt" style="flex:none" data-a="sub" data-v="ledger">Blockchain records</button><h2>Your listings</h2>${mine().length?mine().map(l=>`<div class="c"><div class="sb"><b>${l.crop} · ${l.kg} kg</b><span class="tg">Grade ${l.grade}</span></div><span class="m">Minimum ${K(l.min)}/kg · ${l.bids} bid${l.bids===1?'':'s'} · ${l.days} days left</span></div>`).join(''):'<p class="m">You have no active listings. Tap Add listing to publish produce.</p>'}<h2>Incoming bids</h2>${S.bids.length?'':'<p class="m">No bids yet. Buyers’ bids on your listings appear here.</p>'}${S.bids.slice().reverse().map(b=>`<div class="c ${b.st==='accepted'?'ok':''}"><div class="sb"><b>${b.crop} · ${b.kg} kg</b><span class="tg">${b.st==='accepted'?'Awaiting delivery confirmation':stTag[b.st]}</span></div><span>${b.buyer} · ${K(b.price)}/kg · Total ${K(b.kg*b.price)}</span>${b.st==='pending'?`<button class="bt f s" data-a="facc" data-v="${b.id}">Accept bid</button>`:''}</div>`).join('')}</div>`}
function ussdUI(){return `<div class="ov"><div class="sh"><div class="sb"><h2>Feature phone (USSD)</h2><button class="bt s" style="flex:none" data-a="uclose">Close</button></div><div class="us" aria-live="polite">${esc(S.us.text)}</div>${S.us.end?'':'<input class="in" id="ui" placeholder="Type your reply" maxlength="30" aria-label="USSD reply"><button class="bt f" data-a="usend">Send</button>'}</div></div>`}
function sheet(){const s=S.sheet;if(!s)return '';let h='';
if(s.t==='bid'){const l=L(s.id);h=`<h2>Place a bid: ${l.crop}</h2><p class="m">${l.farmer} · ${l.kg} kg available · minimum ${K(l.min)}/kg</p>
<label>Quantity (kg)<input class="in bi" id="bk" inputmode="numeric" value="${l.kg}" maxlength="5"></label><label>Your price (KSh per kg)<input class="in bi" id="bp" inputmode="numeric" value="${l.min}" maxlength="5"></label>
<div class="sb"><b>Total</b><b id="bt">${K(l.kg*l.min)}</b></div><p class="er" id="be" role="alert"></p><button class="bt f" data-a="submit" data-v="${l.id}">Submit bid</button><button class="bt" data-a="close">Cancel</button>`}
if(s.t==='prof'){const l=L(s.id);h=`<div class="sb"><h2>${l.farmer}</h2><span class="tg">Verified</span></div><p class="m">${l.county} · ${l.km} km from you</p><div class="c"><b>${l.crop} · ${l.kg} kg · Grade ${l.grade}</b><span class="m">Minimum ${K(l.min)}/kg · ${l.days} days left</span></div><button class="bt f" data-a="bid" data-v="${l.id}">Place a bid</button><button class="bt" data-a="close">Close</button>`}
if(s.t==='pay'){const b=S.bids.find(x=>x.id==s.id);h=`<h2>Confirm delivery and pay</h2><p class="m">${b.crop} ${b.kg} kg from ${b.farmer}. An M-Pesa prompt goes to ${esc(S.user.phone)}.</p><div class="sb"><b>Total</b><b>${K(b.kg*b.price)}</b></div><p class="m">The smart contract releases the money to the farmer when you confirm.</p><button class="bt f" data-a="paynow" data-v="${b.id}">Pay with M-Pesa</button><button class="bt" data-a="close">Cancel</button>`}
if(s.t==='add'){h=`<h2>Add listing</h2><label>Crop<input class="in" id="ac" maxlength="20" placeholder="Tomatoes"></label><label>Quantity (kg)<input class="in" id="ak" inputmode="numeric" maxlength="6"></label><label>Minimum price (KSh per kg)<input class="in" id="ap" inputmode="numeric" maxlength="6"></label><p class="er" id="be" role="alert"></p><button class="bt f" data-a="addsub">Publish listing</button><button class="bt" data-a="close">Cancel</button>`}
return `<div class="ov" data-a="close"><div class="sh" role="dialog">${h}</div></div>`}

function render(){const a=$('#app');let h='';
if(S.scr==='signup')h=signup();else if(S.scr==='login')h=login();else if(S.scr==='otp')h=otp();else{
const f=S.role==='farmer';const v=S.sub?{price,delivery,ledger}[S.sub]():f?fdash():{home,browse,farmers,bids,pay}[S.tab]();h=topBar()+v+(f?'':nav())+sheet()}
a.innerHTML=h+(S.us?ussdUI():'')+(S.toast?`<div class="toast" role="status">${S.toast}</div>`:'')}
let tt;const toast=m=>{S.toast=m;render();clearTimeout(tt);tt=setTimeout(()=>{S.toast='';render()},2800)};

/* ---------- actions ---------- */
function readForm(){const g=i=>($(i)?$(i).value:'');if($('#f-name'))S.f={...S.f,name:clean(g('#f-name')),phone:g('#f-phone').slice(0,16),loc:clean(g('#f-loc')),lang:g('#f-lang')||S.f.lang}}
async function ussdCall(){const u=S.us;const r=await fetch('/api/ussd',{method:'POST',body:new URLSearchParams({sessionId:'web',serviceCode:'ussd',phoneNumber:S.user.phone,text:u.ans.join('*')})});const t=await r.text();u.end=t.startsWith('END');u.text=t.replace(/^(CON|END) /,'')}
let busy=false;
async function act(a,v){
if(busy)return;busy=true;
try{
if(a==='close')S.sheet=null;
else if(a==='go'){S.tab=v;S.sub=null;S.sheet=null}
else if(a==='sub'){S.sub=v;if(v==='ledger')await loadLedger()}
else if(a==='back')S.sub=null;
else if(a==='cat')S.cat=v;
else if(a==='pc')S.pc=v;
else if(a==='bid'||a==='prof')S.sheet={t:a,id:v};
else if(a==='payq')S.sheet={t:'pay',id:v};
else if(a==='addl')S.sheet={t:'add'};
else if(a==='rolef'){readForm();S.f.role=v;S.err=''}
else if(a==='tologin'){readForm();S.err='';S.otp='';S.scr='login'}
else if(a==='tosignup'){S.err='';S.scr='signup'}
else if(a==='login'){const ph=$('#l-phone').value.slice(0,16);S.f.phone=ph;S.remember=$('#l-rem').checked;S.err='';const r=await api('/auth/request-otp',{body:{phone:ph,login:true}});S.otp=r.devCode||'';S.scr='otp'}
else if(a==='create'){readForm();S.err='';const r=await api('/auth/request-otp',{body:{name:S.f.name,phone:S.f.phone,county:S.f.loc,language:S.f.lang,role:S.f.role}});S.otp=r.devCode||'';S.scr='otp'}
else if(a==='verify'){S.err='';try{const r=await api('/auth/verify',{body:{phone:S.f.phone,code:$('#otp').value,remember:S.remember}});S.token=r.token;localStorage.removeItem('agrochain_token');sessionStorage.removeItem('agrochain_token');(S.remember?localStorage:sessionStorage).setItem('agrochain_token',r.token);localStorage.setItem('agrochain_seen','1');localStorage.setItem('agrochain_phone',S.f.phone);S.user=r.user;S.role=r.user.role;S.scr='app';S.tab='home';S.otp='';await sync()}catch(e){S.err=e.message;if(e.status===429)S.scr='signup'}}
else if(a==='submit'){await api('/bids',{body:{listing_id:Number(v),kg:Number($('#bk').value),price:Number($('#bp').value)}});await sync();S.sheet=null;S.tab='bids';S.sub=null;busy=false;return toast('Bid sent to the farmer.')}
else if(a==='facc'){await api('/bids/'+v+'/accept',{body:{}});await sync();busy=false;return toast('Bid accepted. The payment is locked in the smart contract.')}
else if(a==='paynow'){await api('/bids/'+v+'/confirm-delivery',{body:{}});await sync();S.sheet=null;busy=false;return toast('Paid. The farmer receives the money now.')}
else if(a==='addsub'){await api('/listings',{body:{crop:$('#ac').value,kg:Number($('#ak').value),min:Number($('#ap').value)}});await sync();S.sheet=null;busy=false;return toast('Listing published.')}
else if(a==='wd'){if(!S.wallet){busy=false;return toast('Your wallet is empty.')}await api('/wallet/withdraw',{body:{amount:S.wallet}});await sync();busy=false;return toast('Withdrawal sent to M-Pesa.')}
else if(a==='chk'){const r=await api('/ledger/verify');busy=false;return toast(r.ok?'Chain verified: '+r.length+' records, none altered.':'Chain broken at record #'+r.brokenAt+'.')}
else if(a==='ussd'){S.us={ans:[],text:'Connecting...',end:false};await ussdCall()}
else if(a==='usend'){const i=$('#ui').value.trim();if(i){S.us.ans.push(i);await ussdCall()}}
else if(a==='uclose')S.us=null;
else if(a==='logout')return signOut();
}catch(e){
if(e.status===401&&S.user){return signOut()}
if(a==='create'||a==='verify'||a==='login')S.err=e.message;
else if($('#be')){$('#be').textContent=e.message;busy=false;return}
else{busy=false;return toast(e.message)}
}
busy=false;render()}
const clean=s=>s.replace(/[<>"'`]/g,'').replace(/\s+/g,' ').trim().slice(0,40);
document.addEventListener('click',e=>{const el=e.target.closest('[data-a]');if(!el)return;if(el.classList.contains('ov')&&e.target!==el)return;act(el.dataset.a,el.dataset.v)});
document.addEventListener('input',e=>{const t=e.target;
if(t.id==='q'){S.q=t.value.slice(0,40);$('#list').innerHTML=listHtml()}
if(t.classList.contains('bi')){t.value=t.value.replace(/\D/g,'');$('#bt').textContent=K((Number($('#bk').value)||0)*(Number($('#bp').value)||0))}});
render();
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));