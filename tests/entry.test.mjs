import test from "node:test";
import assert from "node:assert/strict";
import {parseHTML} from "linkedom";
import {freshParty} from "../party-core.mjs";
let active;
class App {
  render() {
    active = this;
    this.rendered = true;
    this.ready = this._renderHTML().then(el => this.element = el);
    return this.ready;
  }
  async close() { this.rendered = false; this._onClose(); }
  _onClose() {}
  bringToFront() { active = this; }
}
class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
}
const hooks = {}, mod = {};
Object.assign(globalThis,{
  document:parseHTML("<html><body></body></html>").document,
  foundry:{applications:{api:{ApplicationV2:App}}},
  Hooks:{once:(n,f)=>hooks[n]=f,on:(n,f)=>hooks[n]=f},
  ui:{notifications:{warn:s=>{throw Error(s)}}}
});
const {open} = await import("../wallet.mjs");
const make = (id,name,isOwner=true)=>({id,name,isOwner,uuid:"Actor."+id,system:{equipment:{}},getFlag(){},testUserPermission(){return this.isOwner}});
const rows = h=>[...h.element.querySelectorAll("[data-choice]")];
async function click(h,s) {
  const target=h.element.querySelector(s);
  assert.ok(target,s);
  await h.element.onclick({target,preventDefault(){},stopPropagation(){}});
  await active.ready;
}
let a,b;
test.beforeEach(()=>{
  a=make("a","Alaric"); b=make("b","Zara <img>");
  const user={id:"p",isGM:false,active:true};
  globalThis.canvas={tokens:{controlled:[]}};
  globalThis.game={user,users:new Collection([["p",user]]),messages:new Collection(),
    actors:new Collection(),modules:{get:()=>mod},keybindings:{register(){}},
    settings:{register(){},registerMenu(){},get:(_,k)=>k==="currencies"?{version:1,units:[]}:k==="paymentMode"?"Standard":freshParty()}};
  hooks.init();
});
test("GM without a token or any actors can edit currencies and open party funds",async()=>{
  game.user.isGM=true;
  const h=mod.api.open(); await h.ready;
  assert.equal(rows(h).length,0);
  await click(h,"[data-wallet=Setup]");
  assert.ok(active.element.querySelector("[data-currency=back]"));
  await click(active,"[data-currency=back]");
  assert.equal(active,h);
  await click(h,"[data-wallet=Party]");
  assert.match(active.element.textContent,/Party funds/);
  await click(active,"[data-fund=Back]");
  assert.equal(active,h);
});
test("GM with an assigned actor still sees campaign actions",async()=>{
  game.user.isGM=true;game.user.character=a;game.actors.set("a",a);
  const h=open();await h.ready;
  assert.ok(h.element.querySelector("[data-wallet=Setup]"));
  assert.equal(rows(h).length,1);
});
test("Only owned characters appear, assigned first, with safe search and choice",async()=>{
  game.user.character=b;
  for(const actor of [a,b,make("c","Private",false)])game.actors.set(actor.id,actor);
  const h=open();await h.ready;
  assert.deepEqual(rows(h).map(r=>r.dataset.choice),[b.uuid,a.uuid]);
  assert.equal(h.element.querySelector("img,[data-wallet=Setup]"),null);
  assert.doesNotMatch(h.element.textContent,/Private/);
  const search=h.element.querySelector("input");search.value="ALAR";search.oninput();
  assert.equal(rows(h)[0].hidden,true);
  await click(h,'[data-choice="Actor.a"]');
  assert.match(active.element.textContent,/Alaric/);
  assert.equal(h.rendered,false);
  await click(active,"[data-wallet=Browse]");
  assert.equal(active,h);
});
test("Recheck permission when a chooser row is clicked",async()=>{
  game.actors.set("a",a).set("b",b);
  const h=open();await h.ready;a.isOwner=false;
  await assert.rejects(click(h,'[data-choice="Actor.a"]'),/no longer available/);
  await h.ready;assert.equal(rows(h).length,1);
  assert.throws(()=>open(a),/permission/);
});
test("A sole owned character opens directly even without an assignment",async()=>{
  game.actors.set("a",a).set("b",{...b,isOwner:false});
  const w=open();await w.ready;assert.match(w.element.textContent,/Alaric/);
  assert.ok(w.element.querySelector("[data-wallet=Receive]"));
});
test("Player without ownership sees no private names or setup controls",async()=>{
  a.isOwner=false;game.user.character=a;game.actors.set("a",a);
  const h=open();await h.ready;
  assert.doesNotMatch(h.element.textContent,/Alaric|Currencies/);
  assert.match(h.element.textContent,/Owner access/);
});
test("Single synthetic token opens directly and multiple selections remain distinct",async()=>{
  const token={...a,uuid:"Scene.x.Token.t.Actor.a",isToken:true,name:"Token Alaric"};
  game.user.character=b;canvas.tokens.controlled=[{actor:token}];
  const w=open();await w.ready;assert.match(w.element.textContent,/Token Alaric/);
  canvas.tokens.controlled.push({actor:a},{actor:a},{actor:make("x","Secret",false)});
  const h=open();await h.ready;
  assert.deepEqual(rows(h).map(r=>r.dataset.choice),[a.uuid,token.uuid]);
});

test("GM search by token alias and base name, actor filter, linked and synthetic targets",async()=>{
  game.user.isGM=true;
  game.actors.set(a.id,a);
  const separate={...a,name:"Private guard",isToken:true,uuid:"Scene.s.Token.u.Actor.a"};
  const linked={id:"l",uuid:"Scene.s.Token.l",name:"Gate captain",actorId:a.id,actorLink:true,actor:a};
  const unlinked={id:"u",uuid:"Scene.s.Token.u",name:"Guard",actorId:a.id,actorLink:false,actor:separate};
  canvas.scene={tokens:new Collection([["l",linked],["u",unlinked]])};
  const h=open();await h.ready;
  const shown=()=>rows(h).filter(r=>!r.hidden).map(r=>r.dataset.choice);
  assert.equal(shown().length,3);
  await click(h,"[data-kind=actors]");assert.deepEqual(shown(),[a.uuid]);
  await click(h,"[data-kind=tokens]");assert.deepEqual(shown(),[linked.uuid,unlinked.uuid]);
  const q=h.element.querySelector("input");q.value="alaric";q.oninput();assert.equal(shown().length,2);
  q.value="CAPTAIN";q.oninput();assert.deepEqual(shown(),[linked.uuid]);
  await click(h,'[data-choice="Scene.s.Token.l"]');assert.equal(active,open(a));await active.ready;
  open();await h.ready;
  await click(h,'[data-choice="Scene.s.Token.u"]');assert.equal(active,open(separate));await active.ready;
  assert.match(active.element.textContent,/Private guard/);
});
test("Token removed before choosing it cannot open a different wallet",async()=>{
  game.user.isGM=true;game.actors.set(a.id,a);
  canvas.scene={tokens:new Collection([["t",{uuid:"Scene.old.Token.t",id:"t",name:"Guard",actorId:a.id,actor:a}]])};
  const h=open();await h.ready;
  canvas.scene.tokens.clear();
  await assert.rejects(click(h,'[data-choice="Scene.old.Token.t"]'),/no longer available/);
  await h.ready;assert.equal(rows(h).length,1);
});
test("Players never get the GM scene directory",async()=>{
  game.actors.set(a.id,a).set(b.id,b);
  canvas.scene={tokens:new Collection([["t",{uuid:"Scene.s.Token.t",id:"t",name:"Secret",actorId:a.id,actor:a}]])};
  const h=open();await h.ready;assert.equal(rows(h).length,2);
  assert.doesNotMatch(h.element.textContent,/Secret|Scene tokens/);
});
