// GAP GLITCH v2.0 — standalone bookmarklet source
javascript:(()=>{const ID="gap-glitch-bookmarklet";const old=document.getElementById(ID);if(old){old.remove();return}const root=document.createElement("div");root.id=ID;root.innerHTML=`<style>
#${ID}{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;font-family:Inter,Arial,sans-serif;color:#f8f8fb}
#${ID} *{box-sizing:border-box}
#${ID} .gg-launch{pointer-events:auto;position:fixed;right:22px;bottom:90px;width:66px;height:66px;border:1px solid #ff536b;border-radius:20px;background:linear-gradient(145deg,#ff3150,#8d001b);box-shadow:0 0 28px #ff234866;display:grid;place-items:center;font-size:31px;touch-action:none;cursor:grab}
#${ID} .gg-panel{pointer-events:auto;position:fixed;right:18px;bottom:174px;width:min(510px,calc(100vw - 28px));padding:22px 20px 18px;border:1px solid #ff536b;border-radius:27px;background:radial-gradient(ellipse at 90% 0%,#5b1022 0%,transparent 45%),linear-gradient(145deg,#160b12,#070910 70%);box-shadow:0 20px 70px #0009,0 0 32px #ff214333;display:block}
#${ID} .gg-hide{display:none}
#${ID} .gg-head{display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:grab;touch-action:none}
#${ID} .gg-brand{display:flex;align-items:center;gap:12px}.gg-logo{width:52px;height:52px;border-radius:16px;background:linear-gradient(145deg,#ff3150,#a00027);display:grid;place-items:center;font-size:27px;box-shadow:0 0 22px #ff234866}
#${ID} .gg-name{font-size:20px;font-weight:850;letter-spacing:3px}.gg-sub{display:block;margin-top:5px;font-size:10px;letter-spacing:2px;color:#b8a5ad}
#${ID} button{font:inherit;color:inherit;cursor:pointer}#${ID} .gg-close{border:0;border-radius:13px;background:#ffffff12;width:43px;height:43px;font-size:25px}
#${ID} .gg-status{margin:18px 0;display:flex;align-items:center;gap:9px;font-size:11px;letter-spacing:1.5px;color:#d7cbd0}.gg-dot{width:10px;height:10px;border-radius:50%;background:#24e6a0;box-shadow:0 0 12px #24e6a0}
#${ID} .gg-modes{display:grid;grid-template-columns:1fr 1fr;gap:11px}
#${ID} .gg-mode{min-height:98px;text-align:left;padding:13px;border:1px solid #45404b;border-radius:19px;background:#10111b}.gg-mode b{display:block;color:#a69aa4;font-size:11px}.gg-mode strong{display:block;margin:8px 0;font-size:16px}.gg-mode small{font-size:10px;letter-spacing:1.4px;color:#a69aa4}.gg-mode.on{border-color:#ff4660;background:linear-gradient(145deg,#401321,#17101a);box-shadow:inset 0 0 18px #ff34551c}
#${ID} .gg-label{display:block;margin:18px 0 9px;font-size:10px;font-weight:700;letter-spacing:2px;color:#d9cbd1}
#${ID} .gg-field{width:100%;border:1px solid #51404a;border-radius:14px;background:#080a10;color:#fff;padding:14px;font-size:14px;outline:none}
#${ID} .gg-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
#${ID} .gg-analyse{width:100%;margin-top:16px;padding:17px;border:1px solid #ff6377;border-radius:15px;background:linear-gradient(90deg,#c9002c,#ff2947);font-size:14px;font-weight:850;letter-spacing:2px;box-shadow:0 8px 24px #ff183944}
#${ID} .gg-result{margin-top:13px;padding:12px;border-radius:12px;background:#ffffff0b;border:1px solid #ffffff16;color:#d5cbd0;font-size:12px;line-height:1.5}
#${ID} .gg-foot{text-align:center;margin-top:20px;color:#8f818a;font-size:9px;letter-spacing:2px}
#${ID} .gg-note{color:#ffb7c2}
@media(max-width:390px){#${ID} .gg-panel{padding:17px 14px}#${ID} .gg-name{font-size:17px}}
</style>
<button class="gg-launch" aria-label="Open GAP GLITCH">😈</button>
<section class="gg-panel gg-hide" role="dialog" aria-label="GAP GLITCH">
<header class="gg-head"><div class="gg-brand"><span class="gg-logo">😈</span><div><div class="gg-name">GAP GLITCH</div><small class="gg-sub">PREMIUM • LICENSE FREE</small></div></div><button class="gg-close" aria-label="Close">×</button></header>
<div class="gg-status"><i class="gg-dot"></i> SYSTEM READY <span>•</span> v2.0</div>
<div class="gg-modes">
<button class="gg-mode on" data-mode="Base Glitch"><b>01</b><strong>Base Glitch</strong><small>SELECTED</small></button>
<button class="gg-mode" data-mode="Mega Gap"><b>02</b><strong>Mega Gap</strong><small>SELECT</small></button>
</div>
<label class="gg-label">MARKET SETTINGS</label>
<div class="gg-row"><select class="gg-field gg-pair"><option>EUR/USD</option><option>GBP/USD</option><option>USD/JPY</option><option>AUD/USD</option><option>USD/CAD</option><option>EUR/JPY</option></select><select class="gg-field gg-time"><option>5 seconds</option><option>10 seconds</option><option>1 minute</option><option>5 minutes</option><option>15 minutes</option></select></div>
<button class="gg-analyse">⌁ &nbsp; ANALYSE CODE &nbsp; →</button>
<div class="gg-result" aria-live="polite">Choose a mode and market settings, then press Analyse. <span class="gg-note">Demo interface only — no live market feed or trading signal is connected.</span></div>
<div class="gg-foot">GAP GLITCH <span>•</span> INDEPENDENT BOOKMARKLET</div>
</section>`;
document.documentElement.appendChild(root);
const panel=root.querySelector(".gg-panel"),launch=root.querySelector(".gg-launch"),result=root.querySelector(".gg-result");
launch.onclick=()=>panel.classList.toggle("gg-hide");root.querySelector(".gg-close").onclick=()=>panel.classList.add("gg-hide");
root.querySelectorAll(".gg-mode").forEach(b=>b.onclick=()=>{root.querySelectorAll(".gg-mode").forEach(x=>{x.classList.remove("on");x.querySelector("small").textContent="SELECT"});b.classList.add("on");b.querySelector("small").textContent="SELECTED"});
root.querySelector(".gg-analyse").onclick=()=>{const mode=root.querySelector(".gg-mode.on").dataset.mode,pair=root.querySelector(".gg-pair").value,tf=root.querySelector(".gg-time").value;result.innerHTML="<b>"+mode+"</b> • "+pair+" • "+tf+"<br>Interface check complete. No live price data is being read, so no BUY/SELL signal is generated.<br><span class='gg-note'>Connect a trusted market-data source and implement/test analysis rules before using this for decisions.</span>"};
function drag(el,target){let p=null;el.addEventListener("pointerdown",e=>{if(e.target.closest("button")&&!el.classList.contains("gg-launch"))return;const r=target.getBoundingClientRect();p={x:e.clientX,y:e.clientY,l:r.left,t:r.top};target.style.left=r.left+"px";target.style.top=r.top+"px";target.style.right="auto";target.style.bottom="auto";target.style.transform="none";el.setPointerCapture?.(e.pointerId);e.preventDefault()});el.addEventListener("pointermove",e=>{if(!p)return;target.style.left=Math.max(4,Math.min(innerWidth-target.offsetWidth-4,p.l+e.clientX-p.x))+"px";target.style.top=Math.max(4,Math.min(innerHeight-target.offsetHeight-4,p.t+e.clientY-p.y))+"px"});const stop=()=>p=null;el.addEventListener("pointerup",stop);el.addEventListener("pointercancel",stop)}
drag(launch,launch);drag(root.querySelector(".gg-head"),panel);
})();
