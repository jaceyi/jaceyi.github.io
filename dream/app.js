const $=id=>document.getElementById(id);
const defaults=['一次说走就走的旅行','一杯快乐奶茶','神秘大奖','今天你来买单','双人电影之夜','一份幸运小礼物','免做家务一周','谢谢参与，再接再厉','自选大餐一顿','一个真心的拥抱','实现一个小愿望','快乐加倍，再来一次'];
let options=defaults.slice();try{const saved=JSON.parse(localStorage.getItem('daydream-options'));if(Array.isArray(saved)&&saved.length>=2&&saved.length<=60&&saved.every(v=>typeof v==='string'&&v.trim()&&v.length<=80))options=saved;}catch{}
const progressKey='daydream-progress';
let restored=null;try{restored=Game.restore(localStorage.getItem(progressKey),options);}catch{}
let state=restored||Game.create(options),draft=options.slice(),soundOn=false,audioContext;
function saveProgress(){
 try{localStorage.setItem(progressKey,JSON.stringify({version:1,state}));$('saveStatus').textContent='进度已自动保存在本机';}
 catch{$('saveStatus').textContent='本机存储不可用，关闭页面后进度将丢失';}
}
function renderRemaining(){
 const counts=new Map();for(const c of state.cards)if(!c.open)counts.set(c.text,(counts.get(c.text)||0)+1);
 $('remainingCount').textContent=`${state.cards.filter(c=>!c.open).length} 张`;
 // Configuration order is independent of the randomized positions; duplicates retain their count.
 $('remainingOptions').innerHTML=[...new Set(options)].filter(text=>counts.has(text)).map(text=>`<li><span>${escapeHTML(text)}</span>${counts.get(text)>1?`<b>×${counts.get(text)}</b>`:''}</li>`).join('');
 $('remainingEmpty').hidden=counts.size!==0;
}
let busy=false, celebrationFrame;
// Full motion is the requested game experience; the player can explicitly disable it.
const reducedMotion={matches:false};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,reducedMotion.matches?0:ms));
function lock(value){busy=value;document.body.classList.toggle('animating',value);$('cards').setAttribute('aria-busy',String(value));}
function animate(el,frames,settings={}){if(!el||reducedMotion.matches)return Promise.resolve();return el.animate(frames,{duration:650,easing:'cubic-bezier(.22,.8,.2,1)',...settings}).finished.catch(()=>{});}

function escapeHTML(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function tone(type='pick'){if(!soundOn)return;try{audioContext??=new (window.AudioContext||window.webkitAudioContext)();audioContext.resume();const t=audioContext.currentTime;[0,1,2].forEach((v)=>{const o=audioContext.createOscillator(),g=audioContext.createGain();o.type='sine';o.frequency.value=(type==='win'?440:260)*[1,1.25,1.5][v];g.gain.setValueAtTime(0,t+v*.09);g.gain.linearRampToValueAtTime(.07,t+v*.09+.02);g.gain.exponentialRampToValueAtTime(.001,t+v*.09+.6);o.connect(g).connect(audioContext.destination);o.start(t+v*.09);o.stop(t+v*.09+.65);});}catch{}}
function cardHTML(c,reserved=false){const open=c.open;return `<button class="card ${open?'opened':''} ${state.phase==='final'?'final-glow':''}" data-id="${c.id}" ${reserved?'data-reserved="true"':''} aria-label="${open?'已揭晓：'+escapeHTML(c.text):'未揭晓卡片 '+c.id}" ${open?'aria-disabled="true"':''}><div class="card-tilt"><div class="card-inner"><div class="card-edge"></div><div class="face back"><span class="card-corner">${String(c.id).padStart(2,'0')}</span><div class="engraving"></div><div class="sigil"><span class="sigil-orbit"></span><span class="sigil-gem" aria-hidden="true"></span></div><span class="card-edition">DAYDREAM / CARD SERIES</span><span class="card-word">THE DAYDREAM CLUB</span><span class="card-corner bottom">${String(c.id).padStart(2,'0')}</span></div><div class="face front"><span class="reveal-label">OPTION</span><span class="prize-text">${open?escapeHTML(c.text):''}</span><small>${reserved?'SELECTED':'REVEALED'}</small></div></div></div></button>`;}
function render(){
 renderRemaining();
 document.body.dataset.phase=state.phase;
 $('total').textContent=`${state.cards.length} 张卡片`;
 $('cards').innerHTML=state.cards.map(c=>c.id===state.selected?`<div class="card selected-ghost"><div class="ghost-content">${String(c.id).padStart(2,'0')} 已选</div></div>`:cardHTML(c)).join('');
 const selected=state.cards.find(c=>c.id===state.selected);if(selected)$('reservedSlot').innerHTML=cardHTML(selected,true);else $('reservedSlot').innerHTML='<div class="empty-card"><p>尚未选牌</p><small>选择牌桌上的一张卡片</small></div>';
 document.querySelectorAll('.step').forEach(el=>el.classList.toggle('active',el.dataset.step===(state.phase==='done'?'final':state.phase)));
 $('revealedCount').textContent=`${state.cards.filter(c=>c.open).length} 张已揭晓`;
 const touch=matchMedia('(pointer: coarse)').matches;
 $('tableHint').textContent={pick:'双击选择一张卡片',reveal:'双击翻牌 · 键盘 Enter 也可揭晓',final:'最后两张，可保留或交换',done:'全部卡片已揭晓'}[state.phase];
 if(touch&&['pick','reveal'].includes(state.phase))$('tableHint').textContent=state.phase==='pick'?'快速轻点两次选牌':'快速轻点两次翻牌';
 $('reservedCaption').textContent=state.phase==='done'?'本局结果':'保留至最后揭晓。';
 $('actions').innerHTML=state.phase==='final'?'<button class="primary" id="keep">保留并揭晓</button><button class="subtle" id="swap">交换并揭晓</button>':state.phase==='done'?'<button class="primary" id="again">再来一局</button>':'';
 $('reservedNote').hidden=!['final','done'].includes(state.phase);
 $('reservedNote').textContent=state.phase==='final'?'剩余两张未揭晓卡片，可保留初选或交换。':state.swapped?'已交换卡片。':'已保留初选卡片。';
 $('keep')?.addEventListener('click',()=>finish(false));$('swap')?.addEventListener('click',()=>finish(true));$('again')?.addEventListener('click',reset);
}
function deal(){
 document.querySelectorAll('#cards .card').forEach((el,i)=>animate(el,[{opacity:0,transform:'translateY(70px) rotateX(24deg) rotateZ(-7deg) scale(.82)'},{opacity:1,transform:'translateY(0) rotateX(0) rotateZ(0) scale(1)'}],{duration:850,delay:Math.min(i*45,900),fill:'backwards'}));
}
async function reset(){if(busy)return;lock(true);cancelAnimationFrame(celebrationFrame);const canvas=$('confetti');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);await animate($('cards'),[{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.94) translateY(14px)'}],{duration:220});state=Game.create(options);saveProgress();render();deal();tone();await pause(500);lock(false);}
function snapshot(el){return {node:el.cloneNode(true),rect:el.getBoundingClientRect()};}
async function fly(snap,target,index=0){
 const end=target.getBoundingClientRect(),start=snap.rect,clone=snap.node;
 clone.classList.add('flying-card');clone.classList.remove('final-glow');clone.removeAttribute('id');clone.setAttribute('aria-hidden','true');clone.tabIndex=-1;
 Object.assign(clone.style,{position:'fixed',left:start.left+'px',top:start.top+'px',width:start.width+'px',height:start.height+'px',margin:'0',zIndex:50,pointerEvents:'none'});
 document.body.append(clone);target.style.visibility='hidden';
 const dx=end.left-start.left,dy=end.top-start.top,sx=end.width/start.width,sy=end.height/start.height;
 try{await animate(clone,[{transform:'translate(0,0) scale(1) rotate(0)'},{transform:`translate(${dx*.5}px,${dy*.5-65}px) scale(${(1+sx)/2}) rotate(${index?-12:12}deg)`,offset:.48},{transform:`translate(${dx}px,${dy}px) scale(${sx},${sy}) rotate(0)`}],{duration:950,easing:'cubic-bezier(.4,0,.2,1)'});}finally{clone.remove();target.style.visibility='';}
 animate(target,[{filter:'brightness(1.8)'},{filter:'brightness(1)'}],{duration:650});
}
async function reveal(id){
 if(busy||!Game.reveal(state,id))return;saveProgress();renderRemaining();clearTilt();lock(true);
 const el=document.querySelector(`#cards [data-id="${id}"]`),c=state.cards.find(c=>c.id===id);
 el.style.setProperty('--rx','0deg');el.style.setProperty('--ry','0deg');el.querySelector('.prize-text').textContent=c.text;el.setAttribute('aria-disabled','true');el.setAttribute('aria-label','已揭晓：'+c.text);tone('reveal');
 $('revealedCount').textContent=`${state.cards.filter(c=>c.open).length} 张已揭晓`;
 await flipCard(el);
 if(state.phase==='final'){render();animate($('actions'),[{opacity:0,transform:'translateY(15px)'},{opacity:1,transform:'translateY(0)'}]);toast('剩余两张卡片，请选择保留或交换');}
 lock(false);
}
async function finish(swap){
 if(busy||state.phase!=='final')return;clearTilt();lock(true);
 const oldId=state.selected,other=Game.remaining(state)[0],closed=[oldId,other.id];
 const oldCard=document.querySelector('#reservedSlot .card'),otherCard=document.querySelector(`#cards [data-id="${other.id}"]`);
 const oldSnap=snapshot(oldCard),otherSnap=snapshot(otherCard);
 if(swap){
  state.selected=other.id;state.swapped=true;render();
  const completed={...state,cards:state.cards.map(c=>({...c,open:true})),phase:'done'};
  try{localStorage.setItem(progressKey,JSON.stringify({version:1,state:completed}));}catch{$('saveStatus').textContent='本机存储不可用，关闭页面后进度将丢失';}
  await Promise.all([fly(otherSnap,document.querySelector('#reservedSlot .card')),fly(oldSnap,document.querySelector(`#cards [data-id="${oldId}"]`),1)]);
 }
 Game.finish(state,false);saveProgress();renderRemaining();
 const flips=[];for(const id of closed){const el=document.querySelector(`button.card[data-id="${id}"]`),c=state.cards.find(c=>c.id===id);el.querySelector('.prize-text').textContent=c.text;el.setAttribute('aria-label','已揭晓：'+c.text);el.setAttribute('aria-disabled','true');flips.push(flipCard(el));}
 document.body.dataset.phase='unveiling';tone('win');await Promise.all(flips);render();celebrate();
 animate($('reservedSlot'),[{transform:'scale(1)'},{transform:'scale(1.06)',offset:.45},{transform:'scale(1)'}],{duration:800});lock(false);
}
async function choose(card){
 if(busy||state.phase!=='pick')return;
 const snap=snapshot(card);if(!Game.pick(state,+card.dataset.id))return;saveProgress();
 clearTilt();lock(true);render();tone();
 await fly(snap,document.querySelector('#reservedSlot .card'));lock(false);
}
function activateCard(card){if(!card||busy||card.getAttribute('aria-disabled')==='true')return;if(card.hasAttribute('data-reserved')){if(state.phase!=='done')toast('已选卡片将在最后揭晓');return;}if(state.phase==='pick')choose(card);else reveal(+card.dataset.id);}
$('cards').addEventListener('dblclick',e=>{if(performance.now()-lastTouchAt<800)return;activateCard(e.target.closest('button.card'));});
$('cards').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){const card=e.target.closest('button.card');if(!card||busy)return;e.preventDefault();if(state.phase==='pick')choose(card);else if(state.phase==='reveal')reveal(+card.dataset.id);}});
 $('reservedSlot').addEventListener('dblclick',()=>{if(performance.now()-lastTouchAt<800)return;if(state.phase!=='done')toast('已选卡片将在最后揭晓');});
function toast(text){$('toast').textContent=text;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),2600);}
function view(admin){if(busy)return;$('playView').hidden=admin;$('adminView').hidden=!admin;$('adminTab').classList.toggle('active',admin);$('playTab').classList.toggle('active',!admin);}
 $('adminTab').onclick=()=>{draft=options.slice();renderEditor();view(true);};$('playTab').onclick=()=>view(false);
function renderEditor(){ $('editorCount').textContent=`${draft.length} 个选项`;$('quantity').value=draft.length;$('optionRows').innerHTML=draft.map((text,i)=>`<div class="option-row"><span>${String(i+1).padStart(2,'0')}</span><input maxlength="80" aria-label="选项 ${i+1}" data-index="${i}" value="${escapeHTML(text)}" placeholder="填写选项内容"><button class="delete" data-delete="${i}" aria-label="删除选项 ${i+1}">删除</button></div>`).join('');}
 $('optionRows').addEventListener('input',e=>{if(e.target.matches('input'))draft[+e.target.dataset.index]=e.target.value;});
 $('optionRows').addEventListener('click',e=>{const b=e.target.closest('[data-delete]');if(!b)return;if(draft.length<=2)return toast('至少保留 2 个选项');draft.splice(+b.dataset.delete,1);renderEditor();});
 $('add').onclick=()=>{if(draft.length>=60)return toast('最多支持 60 个选项');draft.push('');renderEditor();$('optionRows').lastElementChild.querySelector('input').focus();};
 $('resize').onclick=()=>{const n=+$('quantity').value;if(!Number.isInteger(n)||n<2||n>60)return toast('请输入 2–60 的整数');draft=Array.from({length:n},(_,i)=>draft[i]??'');renderEditor();};
 $('import').onclick=()=>{const rows=$('bulk').value.split('\n').map(v=>v.trim()).filter(Boolean);if(rows.length<2||rows.length>60||rows.some(v=>v.length>80))return toast('请填写 2–60 行，每行不超过 80 字');draft=rows;renderEditor();toast('选项已导入，保存后生效');};
 $('save').onclick=async()=>{if(busy)return;if(draft.some(v=>!v.trim())){$('adminError').textContent='请填写所有选项，或删除空白项。';return;}options=draft.map(v=>v.trim());try{localStorage.setItem('daydream-options',JSON.stringify(options));toast('配置已保存，已开始新游戏');}catch{toast('浏览器无法保存，配置仅在当前页面有效');}$('adminError').textContent='';await reset();view(false);window.scrollTo(0,0);};
 $('restart').onclick=()=>{if(busy)return;if(state.phase==='pick'||state.phase==='done')reset();else $('confirm').showModal();};$('cancelReset').onclick=()=>$('confirm').close();$('confirmReset').onclick=()=>{$('confirm').close();reset();};
 $('sound').onclick=()=>{soundOn=!soundOn;$('sound').textContent=soundOn?'音效：开':'音效：关';$('sound').style.color=soundOn?'#b9a6ff':'';$('sound').setAttribute('aria-pressed',String(soundOn));toast(soundOn?'音效已开启':'音效已关闭');tone();};$('sound').setAttribute('aria-pressed','false');
 document.addEventListener('fullscreenchange',()=>{$('fullscreen').textContent=document.fullscreenElement?'退出全屏':'全屏';});
 $('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{toast('当前浏览器不支持全屏');}};
function celebrate(){if(reducedMotion.matches)return;const canvas=$('confetti'),ctx=canvas.getContext('2d');canvas.width=innerWidth;canvas.height=innerHeight;const particles=Array.from({length:110},()=>({x:innerWidth/2,y:innerHeight*.45,vx:(Math.random()-.5)*18,vy:-Math.random()*13-3,life:140+Math.random()*40,spin:Math.random()*6,color:['#a99aff','#77dcff','#dbb5ff'][Math.floor(Math.random()*3)]}));function frame(){ctx.clearRect(0,0,canvas.width,canvas.height);let live=false;for(const p of particles){if(--p.life<=0)continue;live=true;p.x+=p.vx;p.y+=p.vy;p.vy+=.14;p.spin+=.08;ctx.save();ctx.globalAlpha=Math.min(1,p.life/40);ctx.translate(p.x,p.y);ctx.rotate(p.spin);ctx.fillStyle=p.color;ctx.fillRect(-3,-5,6,10);ctx.restore();}if(live)celebrationFrame=requestAnimationFrame(frame);else ctx.clearRect(0,0,canvas.width,canvas.height);}frame();}
// A stable hit area drives a separate 3D surface. Flipping never overwrites tilt.
let hoverCard=null, tiltFrame=0, lastFrame=0;
let tx=0,ty=0,cx=0,cy=0;
function clearTilt(){
 cancelAnimationFrame(tiltFrame);tiltFrame=0;
 if(hoverCard){hoverCard.classList.remove('hovering');hoverCard.style.setProperty('--rx','0deg');hoverCard.style.setProperty('--ry','0deg');}
 hoverCard=null;tx=ty=cx=cy=0;
}
function tickTilt(time){
 const dt=Math.min((time-lastFrame)||16,40);lastFrame=time;
 const blend=1-Math.exp(-dt/65);cx+=(tx-cx)*blend;cy+=(ty-cy)*blend;
 if(!hoverCard||!hoverCard.isConnected){clearTilt();return;}
 hoverCard.style.setProperty('--rx',cx+'deg');hoverCard.style.setProperty('--ry',cy+'deg');
 if(Math.abs(tx-cx)+Math.abs(ty-cy)>.015)tiltFrame=requestAnimationFrame(tickTilt);else tiltFrame=0;
}
function tiltAt(card,clientX,clientY){
 if(reducedMotion.matches)return;
 if(hoverCard!==card){clearTilt();hoverCard=card;}
 card.classList.add('hovering');
 const r=card.getBoundingClientRect(),x=Math.max(0,Math.min(1,(clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(clientY-r.top)/r.height));
 // CSS positive X brings the bottom forward; negative Y brings the right forward.
 tx=(y-.5)*36;ty=(.5-x)*36;
 card.style.setProperty('--mx',`${x*100}%`);card.style.setProperty('--my',`${y*100}%`);
 if(!tiltFrame){lastFrame=performance.now();tiltFrame=requestAnimationFrame(tickTilt);}
}
let touchPress=null,lastTap=null,lastTouchAt=-Infinity;
function cancelTouch(){touchPress=null;lastTap=null;clearTilt();}
document.addEventListener('pointerdown',e=>{
 if(e.pointerType!=='touch'&&e.pointerType!=='pen')return;
 lastTouchAt=performance.now();
 if(!e.isPrimary||busy){cancelTouch();return;}
 const card=e.target.closest('button.card');if(!card){cancelTouch();return;}
 touchPress={id:e.pointerId,card,x:e.clientX,y:e.clientY,time:performance.now(),moved:false};
 tiltAt(card,e.clientX,e.clientY);
},{passive:true});
document.addEventListener('pointermove',e=>{
 if(busy)return;
 if(e.pointerType==='touch'||e.pointerType==='pen'){
  if(!touchPress||touchPress.id!==e.pointerId)return;
  if(Math.hypot(e.clientX-touchPress.x,e.clientY-touchPress.y)>12){touchPress.moved=true;lastTap=null;}
  tiltAt(touchPress.card,e.clientX,e.clientY);return;
 }
 const card=e.target.closest('button.card');
 if(card)tiltAt(card,e.clientX,e.clientY);else clearTilt();
},{passive:true});
document.addEventListener('pointerup',e=>{
 if(e.pointerType!=='touch'&&e.pointerType!=='pen')return;
 lastTouchAt=performance.now();
 const press=touchPress;touchPress=null;clearTilt();
 if(!press||press.id!==e.pointerId||busy||press.moved||lastTouchAt-press.time>350||!press.card.isConnected){lastTap=null;return;}
 const distance=Math.hypot(e.clientX-press.x,e.clientY-press.y);
 if(distance>12){lastTap=null;return;}
 if(lastTap&&lastTap.card===press.card&&lastTouchAt-lastTap.time<380&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<36){
  lastTap=null;activateCard(press.card);
 }else lastTap={card:press.card,time:lastTouchAt,x:e.clientX,y:e.clientY};
},{passive:true});
document.addEventListener('pointercancel',cancelTouch);
document.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')clearTilt();});
window.addEventListener('blur',cancelTouch);
window.addEventListener('scroll',cancelTouch,{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelTouch();});
document.addEventListener('contextmenu',e=>{if(e.target.closest('button.card'))e.preventDefault();});
async function flipCard(el){
 el.classList.add('revealing');
 const inner=el.querySelector('.card-inner');
 await Promise.all([
  animate(inner,[{transform:'rotateY(0deg)'},{transform:'rotateY(-18deg)',offset:.16},{transform:'rotateY(92deg)',offset:.52},{transform:'rotateY(187deg)',offset:.87},{transform:'rotateY(180deg)'}],{duration:1450,easing:'cubic-bezier(.36,0,.2,1)'}),
  animate(el.querySelector('.card-tilt'),[{transform:'translateZ(0) rotateX(0)'},{transform:'translateZ(85px) translateY(-18px) rotateX(9deg)',offset:.43},{transform:'translateZ(0) rotateX(0)'}],{duration:1450,easing:'ease-in-out'})
 ]);
 el.classList.add('opened');el.classList.remove('revealing');
}
$('motion').onclick=()=>{reducedMotion.matches=!reducedMotion.matches;document.body.classList.toggle('motion-off',reducedMotion.matches);$('motion').textContent=reducedMotion.matches?'动效：关':'动效：开';$('motion').setAttribute('aria-pressed',String(!reducedMotion.matches));if(reducedMotion.matches)clearTilt();};
render();saveProgress();deal();
