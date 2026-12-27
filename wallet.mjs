import {finances,overview,summary} from './finance.mjs'
import {
  openParty,
  partyButton,
  installParty,
  partyBadge,
} from "./party-ui.mjs";
import { trades } from "./trade-ui.mjs";
import { arithmetic } from "./payments.mjs";
import { Setup, catalogue } from "./setup.mjs";
import { physical, preview } from "./physical.mjs";
import { ID, apply, read, snapshot, check } from "./ledger.mjs";
const App = foundry.applications.api.ApplicationV2;
const windows = new Map();
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const money = (n) =>
  "$" +
  n.toLocaleString("en-AU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const btn = (action, label = action, i = 0) =>
  `<button type="button" data-wallet="${action}" data-i="${i}">${label}</button>`;
function shortcut(target, actor) {
  if (!actor?.isOwner || target.querySelector(".gwa-open")) return;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "gwa-open";
  b.title = "Open wallet · " + actor.name;
  b.setAttribute("aria-label", b.title);
  b.innerHTML = '<i class="fa-solid fa-wallet"></i>';
  b.onclick = (event) => {
    event.stopPropagation();
    event.preventDefault();
    open(actor);
  };
  target.append(b);
}
export function roster(app, element) {
  if (!game.user.isGM || !app.rows) return;
  partyButton(app, element); overview(app,element);
  for (const node of element.querySelectorAll(".gcs-identity-text")) {
    const id = node.querySelector('[data-gcs="sheet"]')?.dataset.id;
    shortcut(node, app.rows.find((r) => r.entry.id === id)?.actor);
  }
}
class Wallet extends App {
  // Avoid generic sheet detection via app.actor and app.document.
  #holder;
  #setup;
  constructor(holder) {
    super();
    this.#holder = holder;
  }
  static DEFAULT_OPTIONS = {
    classes: ["gwa"],
    tag: "section",
    window: {
      title: "Wallet Assistant",
      icon: "fa-solid fa-wallet",
      resizable: true,
    },
    position: { width: 510, height: 570 },
  };
  selected = 0;
  async _renderHTML() {
    const s = read(this.#holder);
    const v = snapshot(this.#holder, s);
    const root = document.createElement("div");
    root.className = "gwa-body";
    const options = s.accounts.map(
      (a, i) =>
        `<option value="${i}" ${this.selected === i ? "selected" : ""}>${esc(a.name)} · ${money(a.cents / 100)}${a.available ? "" : " (stored)"}</option>`,
    );
    if (!s.accounts[this.selected]) this.selected = 0;
    const current = s.accounts[this.selected];
    const units = catalogue().units;
    root.innerHTML = `
 <div class="line"><strong>${esc(this.#holder.name)}</strong>${btn("Browse",game.user.isGM ? "Browse" : "Characters")}${btn("Party")}${btn("Refresh")}</div>
 <div class="balance"><button type="button" class="gwa-total" data-wallet="Edit" aria-expanded="false" title="Edit available funds">Available <i class="fa-solid fa-pencil" aria-hidden="true"></i><b>${money(v.available)}</b></button><div>Total holdings<b>${money(v.total)}</b></div><div>Carried coins<b>${+v.lbs.toFixed(5)} lb</b></div></div>
 <div class="gwa-editor" hidden></div>
 ${v.stacks.includes(null) ? '<p role="alert">Totals exclude unresolved equipment. Check the links below.</p>' : ""}
 <h3>Dollar accounts</h3>
 <div class="line"><select aria-label="Current account" name="source">${options.join("")}</select>${btn("Access", current.available ? "Mark stored" : "Make available")}</div>
 <div class="line"><input aria-label="Dollar amount" name="amount" inputmode="decimal" placeholder="$ amount">${btn("Receive")}${current.available ? btn("Spend") : ""}${btn("Set", "Set balance")}</div>
 ${options.length > 1 ? `<div class="line">To<select aria-label="Send to" name="dest">${options.filter((_, i) => i !== this.selected).join("")}</select>${btn("Transfer")}</div>` : ""}
 <details><summary>Add account</summary><div class="line"><input name="name" aria-label="Account name" maxlength="36" placeholder="Account name"><label><input type="checkbox" name="active"> Available</label>${btn("New", "Add")}</div></details>
 <div class="gwa-trades"></div>
 ${physical(s, v, units, btn, esc, money, game.user.isGM)}
 <details><summary>Account history · ${s.history.length}</summary>
 ${s.history[0]?.before ? btn("Undo", "Reverse latest account entry") : ""}
 ${s.history.map((h) => `<p>${esc(h.label)}<small>${esc(new Date(h.time).toLocaleString())}</small></p>`).join("")}</details>`;
    partyBadge(root);
    trades(root, this, this.#holder, s, v, esc, money);
    if (s.groupLock?.length) {
      root
        .querySelectorAll(
          'button:not([data-wallet="Browse"]):not([data-wallet="Party"]):not([data-wallet="Refresh"])',
        )
        .forEach((x) => (x.disabled = true));
      root.querySelector(".gwa-trades").textContent =
        "Party transfer in progress. If interrupted, ask the GM to use Recover.";
    }
    const field = (name) => root.querySelector('[name="' + name + '"]');
    const editor = root.querySelector(".gwa-editor");
    const edit = root.querySelector(".gwa-total");
    const eligible = s.accounts.flatMap((a, i) => (a.available ? [i] : []));
    const target = eligible.includes(this.selected)
      ? this.selected
      : eligible[0];
    function show(active) {
      editor.hidden = !active;
      edit.setAttribute("aria-expanded", String(active));
      if (!active) {
        edit.focus();
        return;
      }
      if (!eligible.length || v.stacks.includes(null)) {
        editor.innerHTML = `<div class="line">${eligible.length ? "Resolve the equipment links before editing." : "Make a dollar account available or edit coin counts below."}${btn("Cancel", "Close")}</div>`;
        return;
      }
      editor.innerHTML = `<div class="line"><label>New available total <input name="total" inputmode="decimal" value="${v.available.toFixed(2)}"></label>${btn("Save")}${btn("Cancel")}</div>
      <div class="line">Adjust<select name="adjust" aria-label="Account to adjust">${eligible.map((i) => `<option value="${i}" ${target === i ? "selected" : ""}>${esc(s.accounts[i].name)} · ${money(s.accounts[i].cents / 100)}</option>`).join("")}</select></div>
      <small>Only this account changes. Coin counts stay the same.</small>`;
      field("total").focus();
      field("total").select?.();
    }
    editor.onkeydown = (event) => {
      if (
        event.key === "Escape" ||
        (event.key === "Enter" && event.target === field("total"))
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") show(false);
        else editor.querySelector('[data-wallet="Save"]').click();
      }
    };
    preview(root, field, units);
    field("source").onchange = () => {
      this.selected = Number(field("source").value);
      this.render({ force: true });
    };
    root.onclick = async (event) => {
      const b = event.target.closest("[data-wallet]");
      if (!b || this.pending) return;
      const action = b.dataset.wallet,
        i = Number(b.dataset.i);
      if (action === "Edit" || action === "Cancel")
        return show(action === "Edit" && editor.hidden);
      if (action === "Browse") return browse();
      if (action === "Party") return openParty(this, this.#holder);
      if (action === "Setup" && game.user.isGM) {
        if (this.#setup?.rendered) {
          if (this.#setup.minimized) await this.#setup.maximize?.();
          return this.#setup.bringToFront?.();
        }
        this.#setup = new Setup();
        return this.#setup.openFrom(this);
      }
      this.pending = true;
      try {
        if (action !== "Refresh") {
          const op = {
            action,
            index: ["Count", "Toggle", "Unlink"].includes(action)
              ? i
              : this.selected,
            value: field("amount").value,
            name: field("name").value,
            active: field("active").checked,
            dest: Number(field("dest")?.value),
          };
          if (action === "Save") {
            op.action = "Available";
            op.index = Number(field("adjust").value ?? target);
            op.value = arithmetic(field("total").value, v.available);
            op.stacks = v.stacks;
          }
          if (action === "Count") {
            op.value = arithmetic(
              field("qty" + i).value,
              v.stacks[i].count,
              s.links[i].unit?.precision ?? 0,
            );
            op.original = v.stacks[i];
          }
          if (action === "Link") {
            check(field("stack").value !== "", "Choose an equipment stack.");
            op.original = v.items[Number(field("stack").value)];
          }
          if (["Keep", "Restore", "Adopt"].includes(action)) {
            op.index = i;
            op.original = v.stacks[i];
          }
          if (["Create", "Link", "Adopt"].includes(action)) {
            check(
              JSON.stringify(units) === JSON.stringify(catalogue().units),
              "Currencies changed. Refresh first.",
            );
            const index = field(
              action === "Create"
                ? "unit"
                : action === "Link"
                  ? "match"
                  : "adopt" + i,
            )?.value;
            if (index !== undefined && index !== "")
              op.unit = units[Number(index)];
            if (action === "Create") {
              const location = field("location").value;
              check(
                location === "carried" ||
                  location === "other" ||
                  v.items[location],
                "Choose a location.",
              );
              op.parent = v.items[location];
              op.carried = location === "carried";
              op.value = field("initial").value;
            }
          }
          if (action === "Set")
            op.value = arithmetic(op.value, current.cents / 100);
          await apply(this.#holder, s, op);
          if (action === "New") this.selected = s.accounts.length;
        }
        await this.render({ force: true });
      } catch (err) {
        ui.notifications.warn(err.message);
      } finally {
        this.pending = false;
      }
    };
    return root;
  }
  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }
  _onClose(options) {
    windows.delete(this.#holder.uuid);
    super._onClose(options);
  }
}
let home;
function choices(selected) {
  const assigned = game.user.character;
  const candidates = selected
    ? (globalThis.canvas?.tokens?.controlled ?? []).map(t => t.actor)
    : Array.from(game.actors?.values?.() ?? game.actors ?? []);
  const unique = new Map();
  for (const a of candidates) {
    if (a?.isOwner && a.uuid && (selected || !a.isToken)) unique.set(a.uuid, a);
  }
  return [...unique.values()].sort((a,b) =>
    Number(b.uuid === assigned?.uuid) - Number(a.uuid === assigned?.uuid) ||
    a.name.localeCompare(b.name, undefined, {numeric:true}) || a.uuid.localeCompare(b.uuid));
}
class WalletHome extends App {
  static DEFAULT_OPTIONS = {
    classes: ["gwa"],
    window: { title: "Wallet Assistant", icon: "fa-solid fa-wallet", resizable: true },
    position: { width: 460, height: 500 },
  };
  #setup;
  selectedOnly = false;
  kind = "all";
  query = "";
  async _renderHTML() {
    const root = document.createElement("div");
    root.className = "gwa-body gwa-home";
    const gm = game.user.isGM;
    const directory = gm && !this.selectedOnly;
    const list = choices(this.selectedOnly).map(a => ({
      key:a.uuid, name:a.name, type:"actors", id:a.token?.id ?? a.id ?? a.uuid,
      detail:[directory ? "Actor" : "", a.uuid === game.user.character?.uuid ? "Assigned" : "", a.isToken ? "Token" : ""]
    }));
    if (directory) {
      const tokens = Array.from(globalThis.canvas?.scene?.tokens?.values?.() ?? []);
      for (const token of tokens.sort((a,b) => (a.name ?? "").localeCompare(b.name ?? "",undefined,{numeric:true}))) {
        const base = game.actors?.get(token.actorId);
        if (!base?.isOwner || !token.uuid) continue;
        list.push({key:token.uuid, type:"tokens", id:token.id, name:token.name || base.name,
          detail:[token.actorLink ? "Linked token" : "Unlinked token", base.name !== token.name ? base.name : ""]});
      }
    }
    root.innerHTML = `
      <div class="line">${btn("Party","Party funds")}${gm ? btn("Setup","Currencies") : ""}${btn("Refresh")}</div>
      <h3>${this.selectedOnly ? "Selected tokens" : gm ? "Actors and scene tokens" : "My characters"}</h3>
      ${this.selectedOnly ? btn("All",gm ? "All actors and scene tokens" : "Browse all characters") : ""}
      ${directory ? '<div class="gwa-filters"><button type="button" data-kind="all">All</button><button type="button" data-kind="actors">Actors</button><button type="button" data-kind="tokens">Scene tokens</button></div>' : ""}
      ${list.length ? '<input type="search" aria-label="Search wallets" placeholder="'+(directory ? 'Find an actor or token' : 'Find a character')+'">' : ""}
      <div class="gwa-choices"></div>
      <p class="gwa-empty">${list.length ? "No matching wallets." : this.selectedOnly ? "No owned tokens selected." : gm ? "No characters yet. Party funds and currencies are available above." : "You don’t own a character yet. Ask the GM for Owner access."}</p>`;
    const container = root.querySelector(".gwa-choices");
    const names = new Set(), duplicates = new Set();
    for (const item of list) {
      const key = item.type + item.name;
      if (names.has(key)) duplicates.add(key);
      names.add(key);
    }
    for (const item of list) {
      const row = document.createElement("button");
      row.type = "button";
      row.dataset.choice = item.key;
      row.dataset.type = item.type;
      if (duplicates.has(item.type + item.name)) item.detail.push(item.id.slice(-5));
      row.textContent = [item.name,...item.detail].filter(Boolean).join(" · ");
      container.append(row);
    }
    const search = root.querySelector("input");
    if (search) search.value = this.query;
    const filter = () => {
      this.query = search?.value ?? "";
      const term = this.query.trim().toLowerCase();
      for (const b of root.querySelectorAll("[data-kind]"))
        b.setAttribute("aria-pressed",String(b.dataset.kind === this.kind));
      let count = 0;
      for (const row of container.children) {
        row.hidden = (directory && this.kind !== "all" && this.kind !== row.dataset.type) ||
          !row.textContent.toLowerCase().includes(term);
        if (!row.hidden) count++;
      }
      root.querySelector(".gwa-empty").hidden = count > 0;
    };
    if (search) search.oninput = filter;
    filter();
    root.onclick = async event => {
      const b = event.target.closest("button");
      if (!b) return;
      if (b.dataset.kind) {
        this.kind = b.dataset.kind;
        return filter();
      }
      if (b.dataset.choice) {
        let current;
        if (b.dataset.type === "tokens") {
          const entry = list.find(x => x.key === b.dataset.choice);
          const token = game.user.isGM && globalThis.canvas?.scene?.tokens?.get(entry?.id);
          if (token?.uuid === b.dataset.choice && token.actor?.isOwner) current = token.actor;
        } else current = choices(this.selectedOnly).find(a => a.uuid === b.dataset.choice);
        if (!current) {
          this.render({force:true});
          return ui.notifications.warn("That character is no longer available.");
        }
        const wallet = open(current);
        if (wallet) await this.close();
        return;
      }
      const action = b.dataset.wallet;
      if (action === "Party") return openParty(this);
      if (action === "Setup" && game.user.isGM) {
        if (this.#setup?.rendered) {
          if (this.#setup.minimized) await this.#setup.maximize?.();
          return this.#setup.bringToFront?.();
        }
        this.#setup = new Setup();
        return this.#setup.openFrom(this);
      }
      if (action === "All") { this.selectedOnly = false; this.query = ""; }
      this.render({force:true});
    };
    return root;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
}
function browse(selectedOnly = false) {
  home ??= new WalletHome();
  home.selectedOnly = selectedOnly;
  home.query = "";
  home.kind = "all";
  home.render({force:true});
  if (home.minimized) home.maximize?.();
  home.bringToFront?.();
  return home;
}
export function open(actor) {
  if (!actor) {
    const tokens = globalThis.canvas?.tokens?.controlled ?? [];
    if (tokens.length > 1) return browse(true);
    if (tokens[0]?.actor?.isOwner) actor = tokens[0].actor;
    else {
      if (game.user.isGM) return browse();
      const owned = choices(false);
      if (owned.length !== 1) return browse();
      actor = owned[0];
    }
  }
  if (!actor.isOwner) return ui.notifications.warn("Wallet owner permission required.");
  let app = windows.get(actor.uuid);
  if (!app) {
    app = new Wallet(actor);
    windows.set(actor.uuid, app);
  }
  app.render({ force: true });
  if (app.minimized) app.maximize?.();
  app.bringToFront?.();
  return app;
}
Hooks.once("init", () => {
  installParty();
  game.settings?.register(ID, "paymentMode", {
    scope: "world",
    config: true,
    name: "Physical payments",
    hint: "Strict requires exact tender. Standard allows change. Abstract redistributes the remaining value.",
    type: String,
    default: "Standard",
    choices: { Strict: "Strict", Standard: "Standard", Abstract: "Abstract" },
    onChange: () => {
      for (const w of windows.values())
        if (w.rendered && !w.pending) w.render({ force: true });
    },
  });
  game.settings?.register(ID, "currencies", {
    scope: "world",
    config: false,
    type: Object,
    default: { version: 1, units: [] },
    onChange: () => {
      for (const w of windows.values())
        if (w.rendered && !w.pending) w.render({ force: true });
    },
  });
  game.settings?.registerMenu(ID, "setup", {
    name: "Campaign currencies",
    label: "Manage currencies",
    icon: "fa-solid fa-coins",
    type: Setup,
    restricted: true,
  });
  game.modules.get(ID).api = {
    open,
    browse: () => browse(),
    openParty: () => openParty(), finances,partySummary:summary,
    snapshot: (actor) => snapshot(actor),
  };
  game.keybindings.register(ID, "open", {
    name: "Open Wallet Assistant",
    editable: [],
    onDown: () => {
      open();
      return true;
    },
  });
});
Hooks.on("getSceneControlButtons", (controls) => {
  if (controls.tokens?.tools)
    controls.tokens.tools[ID] = {
      name: ID,
      title: "Wallet Assistant",
      icon: "fa-solid fa-wallet",
      button: true,
      onChange: () => open(),
    };
});
Hooks.on("renderGMControlSheet", roster);
function sheet(app, element) {
  const el = element?.[0] ?? element;
  const header = el?.querySelector?.(".window-header");
  if (header && app.actor?.isOwner) shortcut(header, app.actor);
}
Hooks.on("renderActorSheet", sheet);
Hooks.on("renderActorSheetV2", sheet);
Hooks.on("userConnected", () => {
  for (const w of windows.values())
    if (w.rendered && !w.pending) w.render({ force: true });
});
Hooks.on("updateActor", (actor, changes) => {
  if (home?.rendered && (changes?.ownership || changes?.name)) home.render({force:true});
  const app = windows.get(actor.uuid);
  if (app?.rendered && !app.pending) {
    if (!actor.isOwner) app.close();
    else if (app.element.contains(document.activeElement)) {
      const button = app.element.querySelector('[data-wallet="Refresh"]');
      if (button) button.textContent = "Refresh · changed";
    } else app.render({ force: true });
  }
});

for (const hook of ["createActor","deleteActor","createToken","deleteToken","canvasReady"]) Hooks.on(hook, () => {
  if (home?.rendered) home.render({force:true});
});
