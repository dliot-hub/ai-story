/* ============================================================
 *  director.js — 给 Story Weaver 加一层「导演」
 *  ------------------------------------------------------------
 *  不改原文件结构，只做三件事：
 *    1. 在发请求前做确定性裁定（底线 / 讨好递减 / 耐心）
 *    2. 给模型注入长期记忆（事件卡检索），替代单纯截断
 *    3. 在右侧挂一块状态面板（三维 / 心锁 / 地图 / 道具）
 *
 *  数据都挂在角色卡对象上，跟着 Storage 和 CloudSync 一起走：
 *    card.director = { on, npcs[], locks[], map, items, rules }
 *    card.state    = { turn, node, npcs{}, flags, visited, memories, items }
 * ============================================================ */
(function () {
  'use strict';

  if (window.__DIRECTOR_LOADED__) return;
  window.__DIRECTOR_LOADED__ = true;

  const CFG = {
    maxUp: 4,            // 单回合好感最多涨
    maxDown: 12,         // 单回合好感最多跌
    recallN: 6,          // 注入多少条长期记忆
    recencyTau: 25,      // 时间衰减常数（回合）
    flatteryDecay: 0.55  // 讨好递减系数
  };

  /* ---------------- 工具 ---------------- */
  const $ = s => document.querySelector(s);
  const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v, d) => { const n = Number(v); return isFinite(n) ? n : (d || 0); };
  function esc(s) {
    return (s == null ? '' : String(s)).replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }
  function toast(m) {
    try { if (typeof UI !== 'undefined' && UI.toast) UI.toast(m); } catch (e) { }
  }
  function hasGame() { try { return typeof Game !== 'undefined' && !!Game._doStream; } catch (e) { return false; } }
  function hasUI() { try { return typeof UI !== 'undefined'; } catch (e) { return false; } }

  /* 当前配置的对话接口（跟随 index.html 里的「设置 → 服务商」） */
  function chatUrl() {
    try { if (typeof Storage !== 'undefined' && Storage.getChatUrl) return Storage.getChatUrl(); } catch (e) { }
    return 'https://api.deepseek.com/v1/chat/completions';
  }
  function apiHasKey() {
    try { if (typeof Storage !== 'undefined' && Storage.hasApiKey) return Storage.hasApiKey(); } catch (e) { }
    try { return !!(typeof Storage !== 'undefined' && Storage.getApiKey && Storage.getApiKey()); } catch (e) { return false; }
  }
  function authHeaders(key) {
    const h = { 'Content-Type': 'application/json' };
    if (key) h['Authorization'] = 'Bearer ' + key;
    return h;
  }

  /* ---------------- 样式 ---------------- */
  const CSS = `
.dr-panel{position:fixed;top:0;right:0;bottom:0;width:342px;max-width:92vw;background:var(--surface);
  border-left:1px solid var(--border);z-index:45;display:flex;flex-direction:column;
  transform:translateX(100%);transition:transform .28s ease;box-shadow:-8px 0 30px rgba(0,0,0,.35)}
.dr-panel.open{transform:translateX(0)}
.game-topbar .dr-toggle.on{color:var(--accent);border-color:var(--accent);background:rgba(201,169,110,.10)}
.dr-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border);flex-shrink:0}
.dr-head b{font-size:.86rem;color:var(--accent);letter-spacing:.04em}
.dr-head .dr-x{background:none;border:none;color:var(--text-secondary);cursor:pointer;font-size:1rem;padding:2px 6px}
.dr-head .dr-x:hover{color:var(--text)}
.dr-items{display:flex;gap:6px;padding:10px 12px;border-bottom:1px solid var(--border);flex-shrink:0;flex-wrap:wrap}
.dr-item{flex:1;min-width:74px;background:var(--option-bg);border:1px solid var(--border);border-radius:var(--radius-sm);
  color:var(--text-secondary);font-size:.7rem;padding:7px 4px;cursor:pointer;font-family:inherit;transition:all .15s;text-align:center;line-height:1.3}
.dr-item:hover:not(:disabled){border-color:var(--accent);color:var(--accent)}
.dr-item:disabled{opacity:.32;cursor:not-allowed}
.dr-item b{display:block;font-size:.72rem;color:var(--text);font-weight:600}
.dr-item:disabled b{color:var(--text-secondary)}
.dr-tabs{display:flex;border-bottom:1px solid var(--border);flex-shrink:0}
.dr-tabs button{flex:1;background:none;border:none;border-bottom:2px solid transparent;color:var(--text-secondary);
  font-size:.76rem;padding:9px 0;cursor:pointer;font-family:inherit;transition:all .15s}
.dr-tabs button.on{color:var(--accent);border-bottom-color:var(--accent)}
.dr-body{flex:1;overflow-y:auto;padding:14px 14px 40px}
.dr-sec{font-size:.68rem;letter-spacing:.18em;color:var(--text-secondary);margin:14px 0 8px;text-transform:uppercase}
.dr-sec:first-child{margin-top:0}
.dr-npc{border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 11px;margin-bottom:10px;background:var(--option-bg)}
.dr-npc-top{display:flex;align-items:baseline;gap:7px;margin-bottom:8px}
.dr-npc-name{font-size:.84rem;font-weight:600;color:var(--text)}
.dr-npc-role{font-size:.68rem;color:var(--text-secondary);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dr-mood{font-size:.68rem;color:var(--accent);border:1px solid var(--border);border-radius:20px;padding:1px 7px;white-space:nowrap}
.dr-row{display:flex;align-items:center;gap:7px;margin-bottom:5px}
.dr-row span{font-size:.66rem;color:var(--text-secondary);width:26px;flex-shrink:0}
.dr-row i{font-size:.66rem;color:var(--text-secondary);width:30px;text-align:right;flex-shrink:0;font-style:normal}
.dr-bar{flex:1;height:4px;background:var(--border);border-radius:3px;overflow:hidden}
.dr-bar em{display:block;height:100%;border-radius:3px;transition:width .4s ease}
.dr-locks{margin-top:9px;border-top:1px dashed var(--border);padding-top:8px}
.dr-lock{display:flex;align-items:center;gap:7px;font-size:.72rem;color:var(--text-secondary);padding:5px 6px;border-radius:4px;cursor:default}
.dr-lock.ready{color:var(--accent);cursor:pointer;background:rgba(201,169,110,.07)}
.dr-lock.ready:hover{background:rgba(201,169,110,.14)}
.dr-lock.done{color:var(--text-secondary);opacity:.62}
.dr-lock .dr-ic{font-size:.66rem;width:9px;flex-shrink:0}
.dr-lock .dr-go{margin-left:auto;font-size:.66rem}
.dr-note{font-size:.7rem;color:var(--text-secondary);line-height:1.6;border-left:2px solid var(--border);padding-left:8px;margin-top:8px}
.dr-map{width:100%;height:auto;display:block;margin-bottom:6px}
.dr-map .dr-node{cursor:pointer}
.dr-map .dr-node circle{fill:var(--option-bg);stroke:var(--border);stroke-width:1.5;transition:all .2s}
.dr-map .dr-node:hover circle{stroke:var(--accent)}
.dr-map .dr-node.here circle{fill:var(--accent);stroke:var(--accent-glow)}
.dr-map .dr-node.dim{opacity:.35}
.dr-map .dr-node text{font-size:8px;fill:var(--text-secondary);pointer-events:none;font-family:inherit}
.dr-map .dr-node.here text{fill:var(--accent)}
.dr-map .dr-edge{stroke:var(--border);stroke-width:1;stroke-dasharray:3 3}
.dr-mem{border-left:2px solid var(--border);padding:6px 0 6px 10px;margin-bottom:9px}
.dr-mem-h{font-size:.66rem;color:var(--text-secondary);margin-bottom:3px}
.dr-mem-t{font-size:.74rem;color:var(--text);line-height:1.55}
.dr-mem.s5{border-left-color:var(--accent)}
/* ---- 线索板 ---- */
.dr-clue-add{display:flex;gap:6px;margin-bottom:10px}
.dr-clue-add input{flex:1;min-width:0;background:var(--bg);border:1px solid var(--border);color:var(--text);
  border-radius:var(--radius-sm);padding:7px 9px;font-size:.72rem;font-family:inherit}
.dr-clue-add input:focus{outline:none;border-color:var(--accent)}
.dr-clue-add button{padding:0 12px;background:var(--option-bg);border:1px solid var(--border);color:var(--accent);
  border-radius:var(--radius-sm);font-size:.82rem;cursor:pointer;font-family:inherit;line-height:1}
.dr-clue-add button:hover{border-color:var(--accent)}
.dr-clue{border:1px solid var(--border);border-left:2px solid var(--border);border-radius:var(--radius-sm);
  background:var(--option-bg);padding:7px 7px 7px 9px;margin-bottom:7px;display:flex;align-items:flex-start;gap:6px}
.dr-clue.pin{border-left-color:var(--accent)}
.dr-clue-k{font-size:.6rem;color:var(--accent);border:1px solid var(--border);border-radius:3px;
  padding:1px 4px;flex-shrink:0;margin-top:2px;line-height:1.4}
.dr-clue-t{flex:1;min-width:0;font-size:.74rem;line-height:1.55;color:var(--text);word-break:break-word}
.dr-clue-p,.dr-clue-x{background:none;border:none;color:var(--text-secondary);cursor:pointer;
  font-size:.78rem;font-family:inherit;line-height:1;flex-shrink:0;width:26px;height:26px;padding:0;
  display:flex;align-items:center;justify-content:center;border-radius:4px;margin:-2px -1px 0 0}
.dr-clue-p:hover,.dr-clue-x:hover{color:var(--accent);background:rgba(201,169,110,.12)}
.dr-empty{font-size:.74rem;color:var(--text-secondary);line-height:1.7;padding:6px 0}
.dr-say{font-size:.78rem;line-height:1.75;color:var(--text);white-space:pre-wrap}
.dr-verdict{display:inline-block;font-size:.66rem;padding:2px 8px;border-radius:20px;border:1px solid var(--border);color:var(--text-secondary);margin-bottom:10px}
.dr-verdict.refuse{color:var(--danger);border-color:var(--danger)}
.dr-verdict.resist{color:var(--accent);border-color:var(--accent)}
.dr-modal-mask{position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:120;display:flex;align-items:center;justify-content:center;padding:24px}
.dr-modal{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);max-width:440px;width:100%;padding:20px 22px;max-height:76vh;overflow-y:auto}
.dr-modal h4{font-size:.86rem;color:var(--accent);margin-bottom:12px}
.dr-modal .dr-close{margin-top:16px;width:100%;padding:9px;background:transparent;border:1px solid var(--border);
  color:var(--text-secondary);border-radius:var(--radius-sm);cursor:pointer;font-family:inherit;font-size:.8rem}
.dr-modal .dr-close:hover{color:var(--text);border-color:var(--text-secondary)}
.dr-ed{margin-top:8px}
.dr-ed-row{border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px;margin-bottom:8px;background:var(--option-bg)}
.dr-ed-row input,.dr-ed-row textarea,.dr-ed-row select{width:100%;background:var(--bg);border:1px solid var(--border);
  color:var(--text);border-radius:4px;padding:5px 7px;font-size:.76rem;font-family:inherit;margin-bottom:5px}
.dr-ed-row textarea{min-height:46px;resize:vertical}
.dr-ed-row .dr-ed-lbl{font-size:.64rem;color:var(--text-secondary);display:block;margin-bottom:2px}
.dr-ed-nums{display:flex;gap:6px}
.dr-ed-nums input{flex:1 1 0;min-width:0;width:auto}
.dr-ed-del{float:right;background:none;border:none;color:var(--text-secondary);cursor:pointer;font-size:.7rem}
.dr-ed-del:hover{color:var(--danger)}
.dr-ed-add{width:100%;padding:7px;background:transparent;border:1px dashed var(--border);color:var(--text-secondary);
  border-radius:var(--radius-sm);cursor:pointer;font-size:.74rem;font-family:inherit}
.dr-ed-add:hover{border-color:var(--accent);color:var(--accent)}
@media (min-width:900px) and (max-width:1240px){
  body.dr-open .game-topbar .story-badge{display:none}
}
@media (min-width:900px){
  body.dr-open .main{margin-right:342px;transition:margin .28s ease}
  body.dr-open .game-topbar{padding:10px 14px;flex-wrap:nowrap;gap:8px}
  body.dr-open .game-topbar .story-info{min-width:0;overflow:hidden}
  body.dr-open .game-topbar .story-name{flex:0 0 auto;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  body.dr-open .game-topbar .story-cover{flex-shrink:0}
  body.dr-open .game-topbar .story-badge{white-space:nowrap;flex-shrink:0}
  body.dr-open .game-topbar .topbar-actions{flex-shrink:0}
  body.dr-open .game-topbar .topbar-actions button{white-space:nowrap}
}
@media (max-width:768px){
  /* 手机上改成底部抽屉：上面还留一截正文，不遮死 */
  .dr-panel{width:100%;max-width:100%;top:auto;height:86dvh;border-left:none;border-top:1px solid var(--border);
    border-radius:16px 16px 0 0;transform:translateY(100%);box-shadow:0 -10px 30px rgba(0,0,0,.5);
    padding-bottom:env(safe-area-inset-bottom,0px)}
  .dr-panel.open{transform:translateY(0)}
  .dr-head{padding:10px 12px 10px 14px;position:relative}
  .dr-head::before{content:'';position:absolute;top:5px;left:50%;transform:translateX(-50%);
    width:38px;height:3px;border-radius:2px;background:var(--border)}
  .dr-head b{font-size:.9rem}
  .dr-head .dr-x{padding:8px 12px;font-size:1.1rem;line-height:1}
  .dr-items{gap:5px;padding:8px 10px}
  .dr-item{min-width:0;font-size:.68rem;padding:6px 2px}
  .dr-tabs button{padding:11px 0;font-size:.8rem}
  .dr-body{padding:12px 12px 30px}
  .dr-npc{padding:10px}
  .dr-lock{padding:9px 6px}
  .dr-modal-mask{padding:8px;align-items:flex-end}
  .dr-modal{max-height:92dvh;padding:16px 15px calc(16px + env(safe-area-inset-bottom,0px));border-radius:14px}
  .dr-fill-modal textarea{min-height:34dvh;font-size:16px;line-height:1.6}
  .dr-fill-tip{font-size:.74rem}
  .dr-fill-go{padding:12px;font-size:.9rem}
  .dr-fill-cancel{padding:12px 18px;font-size:.9rem}
  .dr-fill-ck{font-size:.8rem;padding:6px 0}
  .dr-fill-ck input{width:18px;height:18px}
  .dr-ed-row input,.dr-ed-row textarea,.dr-ed-row select{font-size:16px;padding:8px}
  .dr-ed-row textarea{min-height:64px}
  .dr-ed-head{padding:11px 10px}
  .dr-ed-sum{max-width:36%;font-size:.8rem}
  .dr-ed-add{padding:11px;font-size:.8rem}
}

/* ---- 编辑页右上角：一键填充 ---- */
.form-container.dr-form{position:relative}
.dr-form-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px}
.dr-form-head h2{margin:0 !important;text-align:left}
.dr-fill-btn{display:inline-flex;align-items:center;gap:5px;
  background:rgba(201,169,110,.12);border:1px solid var(--accent);color:var(--accent);font-family:inherit;
  font-size:.76rem;padding:6px 13px;border-radius:20px;cursor:pointer;transition:all .15s;white-space:nowrap;
  box-shadow:0 2px 10px rgba(0,0,0,.25)}
.dr-fill-btn:hover{background:rgba(201,169,110,.26)}
.dr-fill-btn:disabled{opacity:.5;cursor:wait}
@media (max-width:620px){
  .dr-form-head{flex-wrap:wrap}
  .dr-fill-btn{width:100%;justify-content:center}
}

/* ---- 编辑器行：折叠成一行 ---- */
.dr-ed-row{padding:0;overflow:hidden}
.dr-ed-head{display:flex;align-items:center;gap:6px;padding:8px 10px;cursor:pointer;user-select:none}
.dr-ed-head:hover{background:rgba(201,169,110,.05)}
.dr-ed-fold{color:var(--text-secondary);font-size:.66rem;width:10px;flex-shrink:0;transition:transform .18s ease;display:inline-block}
.dr-ed-row.expanded .dr-ed-fold{transform:rotate(90deg);color:var(--accent)}
.dr-ed-sum{font-size:.76rem;color:var(--text);font-weight:600;max-width:40%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex-shrink:0}
.dr-ed-row.expanded .dr-ed-sum{color:var(--accent)}
.dr-ed-sub{font-size:.66rem;color:var(--text-secondary);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dr-ed-head .dr-ed-del{float:none;margin-left:auto;flex-shrink:0;padding-left:8px;font-size:.68rem}
.dr-ed-body{display:none;padding:2px 10px 10px}
.dr-ed-row.expanded .dr-ed-body{display:block}

/* ---- 填充弹窗 ---- */
.dr-fill-modal{max-width:600px}
.dr-fill-tip{font-size:.72rem;color:var(--text-secondary);line-height:1.7;margin-bottom:9px}
.dr-fill-modal textarea{width:100%;min-height:168px;background:var(--bg);border:1px solid var(--border);color:var(--text);
  border-radius:var(--radius-sm);padding:10px 11px;font-size:.78rem;font-family:inherit;line-height:1.65;resize:vertical}
.dr-fill-modal textarea:focus{outline:none;border-color:var(--accent)}
.dr-fill-ck{display:flex;align-items:center;gap:6px;font-size:.72rem;color:var(--text-secondary);margin:9px 0 2px;cursor:pointer}
.dr-fill-ck input{width:14px;height:14px;cursor:pointer}
.dr-fill-actions{display:flex;gap:8px;margin-top:11px}
.dr-fill-go{flex:1;padding:9px;background:var(--accent);color:#1b1b1b;border:none;border-radius:var(--radius-sm);
  font-family:inherit;font-size:.8rem;font-weight:600;cursor:pointer}
.dr-fill-go:disabled{opacity:.55;cursor:wait}
.dr-fill-cancel{padding:9px 16px;background:transparent;border:1px solid var(--border);color:var(--text-secondary);
  border-radius:var(--radius-sm);font-family:inherit;font-size:.8rem;cursor:pointer}
.dr-fill-cancel:hover{color:var(--text);border-color:var(--text-secondary)}
.dr-fill-status{font-size:.72rem;color:var(--text-secondary);line-height:1.7;margin-top:10px;min-height:1em}
.dr-fill-status.err{color:var(--danger)}
.dr-fill-status.ok{color:var(--accent)}
.dr-fill-count{font-size:.68rem;color:var(--text-secondary);opacity:.7;text-align:right;margin-top:4px}
.dr-fill-count.long{color:var(--accent);opacity:1}
@keyframes drFlash{0%{box-shadow:0 0 0 2px rgba(201,169,110,.9)}100%{box-shadow:0 0 0 0 rgba(201,169,110,0)}}
.dr-filled{animation:drFlash 1.1s ease}
`;

  /* ---------------- 数据结构 ---------------- */
  const Director = {
    /* 是否启用 */
    on(card) { return !!(card && card.director && card.director.on); },

    /* 取导演配置（不创建） */
    cfgOf(card) { return (card && card.director) || null; },

    /* 取/建运行时状态 */
    stateOf(card) {
      if (!card) return null;
      if (!card.state) {
        card.state = {
          turn: 0,
          node: (card.director && card.director.map && card.director.map.start) || '',
          npcs: {},
          flags: {},
          visited: [],
          memories: [],
          items: Object.assign({}, (card.director && card.director.items) || {}),
          pendingNode: null,
          lastMode: ''
        };
      }
      const s = card.state;
      s.npcs = s.npcs || {}; s.flags = s.flags || {}; s.visited = s.visited || [];
      s.memories = s.memories || []; s.items = s.items || {}; s.clues = s.clues || [];
      (card.director.npcs || []).forEach(n => {
        if (!s.npcs[n.id]) {
          s.npcs[n.id] = {
            affection: num(n.start && n.start.affection, 30),
            trust: num(n.start && n.start.trust, 20),
            patience: num(n.start && n.start.patience, 6),
            mood: (n.start && n.start.mood) || '平静',
            flatter: 0, pester: 0, locks: [], notes: ''
          };
        }
      });
      // 起点兜底：节点被改过 id 或删掉了，退回 map.start 或第一个节点
      const _m = card.director.map || {};
      const _ids = (_m.nodes || []).map(x => x.id);
      if (!s.node || _ids.indexOf(s.node) < 0) {
        s.node = (_m.start && _ids.indexOf(_m.start) >= 0) ? _m.start : (_ids[0] || '');
      }
      return s;
    },

    /* 当前场景 */
    nodeOf(card, id) {
      const m = card && card.director && card.director.map;
      if (!m) return null;
      return (m.nodes || []).find(n => n.id === (id || this.stateOf(card).node)) || null;
    },

    /* 当前在场角色 */
    currentNpc(card) {
      const d = card && card.director;
      if (!d || !d.npcs || !d.npcs.length) return null;
      const node = this.nodeOf(card);
      const who = (node && node.who) || [];
      const id = who[0];
      return d.npcs.find(n => n.id === id) || d.npcs[0];
    },

    /* 在场所有角色 */
    presentNpcs(card) {
      const d = card && card.director;
      if (!d) return [];
      const node = this.nodeOf(card);
      const who = (node && node.who) || [];
      const list = who.map(id => d.npcs.find(n => n.id === id)).filter(Boolean);
      return list.length ? list : d.npcs.slice(0, 1);
    }
  };

  /* ---------------- 裁定层（确定性，模型无权改） ---------------- */
  const FLATTER = ['求你', '求求', '拜托', '好不好嘛', '你最好了', '我知道你最', '看在', '帮帮我',
    '就一次', '求你了', '好姐姐', '好哥哥', '求您', '答应我吧', '你最善良', '你人最好'];
  const ORDER = ['告诉我', '给我', '立刻', '马上', '现在就', '你必须', '快说', '交出来',
    '不许', '闭嘴', '回答我', '说实话'];

  const Rules = {
    judge(card, input) {
      const d = Director.cfgOf(card);
      const st = Director.stateOf(card);
      if (!d || !st) return { mode: 'normal' };
      const npc = Director.currentNpc(card);
      if (!npc) return { mode: 'normal' };
      const ns = st.npcs[npc.id] || {};
      const text = String(input || '');

      // 1) 底线命中 → 拒绝，不商量
      const taboo = (npc.taboo || []).find(t =>
        (t.keys || []).some(k => k && text.indexOf(k) >= 0)
      );
      if (taboo) {
        ns.flatter = 0;
        ns.pester = (ns.pester || 0) + 1;
        // 耐心由回合后的数值判定统一扣（refuse 时强制 ≤ -1），这里只记一次
        return { mode: 'refuse', npcId: npc.id, npcName: npc.name, reason: '踩到底线：' + (taboo.label || '') };
      }

      // 2) 耐心耗尽 → 不理
      if (num(ns.patience, 6) <= 0.5) {
        return { mode: 'silent', npcId: npc.id, npcName: npc.name, reason: '耐心耗尽' };
      }

      // 3) 讨好识别 → 收益递减
      const flat = FLATTER.some(k => text.indexOf(k) >= 0);
      if (flat) ns.flatter = (ns.flatter || 0) + 1;
      else ns.flatter = 0;

      // 4) 关系不够就下命令 → 抵抗
      if (num(ns.affection, 0) < 55 && ORDER.some(k => text.indexOf(k) >= 0)) {
        return { mode: 'resist', npcId: npc.id, npcName: npc.name, reason: '关系还不够近，命令会被挡回来' };
      }

      return { mode: 'normal', npcId: npc.id, npcName: npc.name, flat: flat, flatter: ns.flatter, reason: '' };
    },

    /* 本轮指令：塞进 system prompt，模型必须服从 */
    block(card, v) {
      const d = Director.cfgOf(card);
      const st = Director.stateOf(card);
      if (!d || !st) return '';
      const npc = (d.npcs || []).find(n => n.id === v.npcId) || Director.currentNpc(card);
      if (!npc) return '';
      const ns = st.npcs[npc.id] || {};
      const present = Director.presentNpcs(card).map(n => n.name + '（' + n.role + '）').join('、');
      const node = Director.nodeOf(card);
      const locks = (d.locks || []).filter(l => l.npcId === npc.id && (ns.locks || []).indexOf(l.id) < 0)
        .map(l => l.hint || l.name);
      const opened = (d.locks || []).filter(l => l.npcId === npc.id && (ns.locks || []).indexOf(l.id) >= 0)
        .map(l => l.name + '：' + l.reveal);

      const L = [];
      L.push('【导演层 · 本节设定（优先级高于一切，必须服从）】');
      L.push('当前地点：' + ((node && node.name) || '未知') + (node && node.scene ? '。' + node.scene : ''));
      if (present) L.push('在场角色：' + present);
      L.push('你这一轮主要扮演：' + npc.name + '（' + (npc.role || '') + '）');
      if (npc.personality && npc.personality.length) L.push('性格：' + [].concat(npc.personality).join('、'));
      if (npc.speech) L.push('说话方式：' + npc.speech);
      if (npc.goal) L.push('他自己想要什么（不会为玩家放弃）：' + npc.goal);
      if (npc.secret) L.push('绝不能主动说出的秘密：' + npc.secret);
      if ((npc.taboo || []).length) L.push('他的底线（一旦被触碰会立刻翻脸）：' + npc.taboo.map(t => t.label).join('；'));
      L.push('当前关系：好感 ' + Math.round(num(ns.affection, 0)) + '/100，信任 ' + Math.round(num(ns.trust, 0)) + '/100，耐心 ' + num(ns.patience, 6).toFixed(1) + '/10，情绪：' + (ns.mood || '平静'));
      if (opened.length) L.push('玩家已经知道的真相（不要重复解释）：' + opened.join('；'));
      if (locks.length) L.push('还不能说出口的事（可以暗示、可以回避，但不能直接给出）：' + locks.join('；'));

      L.push('');
      if (v.mode === 'refuse') {
        L.push('【本轮裁定：拒绝】');
        L.push('玩家这次的要求触碰了底线。你必须：第一句就明确拒绝，理由可以不说全但态度不能软；');
        L.push('语气变冷，动作变少，不再顺着对方；不得因为道歉、撒娇、示弱、威胁而改变立场；');
        L.push('不给出任何让步、暗示或替代方案。玩家如果继续纠缠，只会更冷。');
      } else if (v.mode === 'silent') {
        L.push('【本轮裁定：沉默】');
        L.push('他已经没有耐心了。整段只写环境、声音、玩家的动作，他一句话都不回答；');
        L.push('可以用一个动作表现"不想再谈"（比如把灯调暗、转身、走开）。');
      } else if (v.mode === 'resist') {
        L.push('【本轮裁定：抵抗】');
        L.push('玩家用命令的口气提出要求。他不会照做：反问、回避、转移话题、或直接说"凭什么"；');
        L.push('态度可以带一点被冒犯，但不必翻脸。');
      } else if (v.flat) {
        L.push('【本轮裁定：讨好已被识破（第 ' + v.flatter + ' 次）】');
        L.push('玩家在用讨好换取让步。他心里清楚，不要因此心软；');
        L.push('需要看到实际付出才可能有松动，光靠嘴不会改变任何事。');
      } else {
        L.push('【本轮裁定：正常】');
        L.push('按性格自然回应。他有自己的目的，不是所有问题都愿意回答。');
      }

      L.push('');
      L.push('【输出格式（不可更改）】');
      L.push('叙述 200-400 字，第二人称"你"。不要输出任何数值、好感度、游戏术语。');
      L.push('叙述结束后另起一行写 --- ，然后给恰好 4 个选项，格式 A. B. C. D.');
      return L.join('\n');
    }
  };

  /* ---------------- 记忆层 ---------------- */
  const Memory = {
    recall(card, input) {
      const st = Director.stateOf(card);
      if (!st || !st.memories || !st.memories.length) return '';
      const text = String(input || '').toLowerCase();
      const now = num(st.turn, 0);

      const scored = st.memories.map(function (m) {
        let hit = 0;
        (m.keywords || []).forEach(function (k) {
          k = String(k || '').toLowerCase();
          if (k && text.indexOf(k) >= 0) hit++;
        });
        const kw = Math.min(1, hit / 2);
        const imp = (clamp(num(m.importance, 3), 1, 5) - 1) / 4;
        const rec = Math.exp(-Math.max(0, now - num(m.turn, 0)) / CFG.recencyTau);
        return { m: m, s: kw * 0.55 + imp * 0.28 + rec * 0.17 };
      }).sort(function (a, b) { return b.s - a.s; });

      // 按分数取前 N，不够就用最近的补
      const picked = [];
      const seen = {};
      scored.slice(0, CFG.recallN).forEach(function (x) { picked.push(x.m); seen[x.m.id] = 1; });
      st.memories.slice(-3).reverse().forEach(function (m) {
        if (picked.length < CFG.recallN + 2 && !seen[m.id]) { picked.push(m); seen[m.id] = 1; }
      });
      if (!picked.length) return '';

      const lines = picked.map(function (m) {
        return '· （第' + m.turn + '回合 · ' + (m.node || '') + '）' + m.summary;
      });
      return '【长期记忆 · 这些是你已经知道、经历过的事（不要重新介绍，也不要否认）】\n' + lines.join('\n');
    },

    add(card, m) {
      const st = Director.stateOf(card);
      if (!st) return;
      st.memories.push({
        id: 'm' + Date.now() + Math.floor(Math.random() * 1000),
        turn: num(st.turn, 0),
        node: (Director.nodeOf(card) || {}).name || '',
        summary: String(m.summary || '').slice(0, 60),
        keywords: (m.keywords || []).slice(0, 8),
        importance: clamp(num(m.importance, 3), 1, 5),
        actors: m.actors || [],
        at: Date.now()
      });
      if (st.memories.length > 400) st.memories = st.memories.slice(-400);
    }
  };

  /* ---------------- 线索板：每回合沉淀下来的硬事实 ---------------- */
  const CLUE_KINDS = ['约定', '物品', '秘密', '风险', '备注'];
  const CLUE_MAX = 40;

  function clueKey(t) {
    return String(t || '').replace(/[\s，。、,.!！?？；;：:"'“”‘’（）()【】\[\]]/g, '').toLowerCase();
  }

  const Clues = {
    list(card) {
      const st = Director.stateOf(card);
      return (st && st.clues) || [];
    },

    /* 同一条不重复记：一模一样，或者一条包住另一条（都得够长） */
    has(card, text) {
      const n = clueKey(text);
      if (!n) return true;
      return Clues.list(card).some(function (c) {
        const m = clueKey(c.text);
        if (!m) return false;
        if (m === n) return true;
        return (m.length > 8 && n.length > 8) && (m.indexOf(n) >= 0 || n.indexOf(m) >= 0);
      });
    },

    add(card, text, kind) {
      const st = Director.stateOf(card);
      if (!st) return false;
      const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!t || Clues.has(card, t)) return false;
      st.clues.push({
        id: 'c' + Date.now() + Math.floor(Math.random() * 1000),
        text: t,
        kind: CLUE_KINDS.indexOf(kind) >= 0 ? kind : '备注',
        turn: num(st.turn, 0),
        node: (Director.nodeOf(card) || {}).name || '',
        pin: false,
        at: Date.now()
      });
      Clues.trim(st);
      return true;
    },

    /* 满了先扔没钉的、最老的 */
    trim(st) {
      if (!st.clues || st.clues.length <= CLUE_MAX) return;
      const keep = st.clues.filter(function (c) { return c.pin; });
      const rest = st.clues.filter(function (c) { return !c.pin; }).slice(-(CLUE_MAX - keep.length));
      st.clues = keep.concat(rest).sort(function (a, b) { return num(a.at, 0) - num(b.at, 0); });
    },

    del(card, id) {
      const st = Director.stateOf(card);
      if (!st) return;
      st.clues = st.clues.filter(function (c) { return c.id !== id; });
    },

    pin(card, id) {
      const st = Director.stateOf(card);
      if (!st) return;
      const c = st.clues.find(function (x) { return x.id === id; });
      if (c) c.pin = !c.pin;
    },

    /* AI 一次最多交 3 条，多的一律不认 */
    merge(card, arr) {
      if (!arr || !arr.length) return 0;
      let n = 0;
      arr.slice(0, 3).forEach(function (x) {
        const o = (typeof x === 'string') ? { text: x } : (x || {});
        if (Clues.add(card, o.text, o.kind)) n++;
      });
      return n;
    },

    /* 喂回给模型的清单：钉住的 + 最近 12 条 */
    block(card) {
      const list = Clues.list(card);
      if (!list.length) return '';
      const seen = {}, pick = [];
      list.filter(function (c) { return c.pin; }).concat(list.slice(-12)).forEach(function (c) {
        if (c && !seen[c.id]) { seen[c.id] = 1; pick.push(c); }
      });
      const lines = pick.map(function (c) { return '· [' + (c.kind || '备注') + '] ' + c.text; });
      return '【线索板 · 这一局已经确定的事实（不要否认，也不要重新解释）】\n' + lines.join('\n') +
        '\n叙述里可以自然引用它们；如果和上面别的内容冲突，以这张表为准。';
    }
  };

  /* ---------------- 每回合之后的数值判定 ---------------- */
  let pendingTurn = null;

  async function afterTurn(cardId, input, narration, verdict) {
    const card = Storage.getCard(cardId);   // 必须重读，否则会覆盖刚写入的正文
    if (!card || !Director.on(card)) return;
    const st = Director.stateOf(card);
    const key = Storage.getApiKey();
    if (!key && !apiHasKey()) return;

    const npc = (card.director.npcs || []).find(n => n.id === verdict.npcId) || Director.currentNpc(card);
    if (!npc) return;
    const ns = st.npcs[npc.id];

    const sys = [
      '你是一个互动小说的数值判定器。只输出 JSON，不要任何解释。',
      '角色：' + npc.name + '（' + (npc.role || '') + '）',
      '性格：' + [].concat(npc.personality || []).join('、'),
      '他的目标：' + (npc.goal || '未知'),
      '他的底线：' + (npc.taboo || []).map(t => t.label).join('；'),
      '上一状态：好感 ' + Math.round(ns.affection) + '，信任 ' + Math.round(ns.trust) + '，耐心 ' + ns.patience.toFixed(1) + '，情绪 ' + ns.mood,
      '本轮导演裁定：' + verdict.mode + (verdict.reason ? '（' + verdict.reason + '）' : ''),
      '',
      '请根据玩家的行动和本段叙述，给出这一回合结束后的变化量，并顺手记下这一轮冒出来的硬事实：',
      '{"affection": 整数, "trust": 整数, "patience": 小数, "mood": "两到四个字的情绪", "summary": "20字以内概括本轮发生了什么", "keywords": ["3到5个名词或短语"], "importance": 1到5的整数, "clues": [{"text": "一条陈述，20字以内", "kind": "约定|物品|秘密|风险"}]}',
      '',
      '硬性约束：',
      '- affection 只能是 -12 到 +4 之间的变化量（不是最终值）',
      '- 裁定为 refuse 时，affection 必须 ≤ -3',
      '- 裁定为 silent 时，patience 必须 ≤ -1',
      '- 没有任何实质进展时，affection 给 0 或 1，不要随便给高分',
      '- summary 用第三人称陈述事实，不要写"你们"',
      '',
      'clues 是给玩家的线索板上的卡片，只记以后会反复用到的硬事实，0 到 3 条，没有就给空数组：',
      '- 约定：玩家答应了什么、被要求做什么、许过什么承诺',
      '- 物品：玩家拿到、交出、藏起了什么东西',
      '- 秘密：谁知道了什么、谁在瞒什么事',
      '- 风险：谁盯上了玩家、什么时限在逼近',
      '- 只写这一轮新发生的；关系数值（好感多少）、气氛、心理活动都不算线索',
      '- 寒暄、试探、没有后果的对话，clues 给空数组'
    ].join('\n');

    let data = null;
    try {
      const payload = {
        model: Storage.getModel(),
        temperature: 0,
        max_tokens: 300,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: '玩家行动：' + input + '\n\n叙述：' + String(narration || '').slice(0, 1400) }
        ]
      };
      let resp = await fetch(chatUrl(), {
        method: 'POST',
        headers: authHeaders(key),
        body: JSON.stringify(payload)
      });
      // 有的 OpenAI 兼容接口不支持 response_format，去掉再试一次
      if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
        delete payload.response_format;
        resp = await fetch(chatUrl(), {
          method: 'POST',
          headers: authHeaders(key),
          body: JSON.stringify(payload)
        });
      }
      if (resp.ok) {
        const j = await resp.json();
        const txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (txt) data = JSON.parse(extractJSON(txt));
      }
    } catch (e) { console.warn('[director] 数值判定失败', e && e.message); }

    // 模型挂了就用兜底值，保证面板仍然会动
    if (!data) {
      data = {
        affection: verdict.mode === 'refuse' ? -3 : verdict.flat ? 0 : 1,
        trust: 0, patience: verdict.mode === 'silent' ? -1 : -0.2,
        mood: verdict.mode === 'refuse' ? '冷淡' : '平静',
        summary: (input || '').slice(0, 24),
        keywords: (input || '').replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4),
        importance: 2
      };
    }

    applyDelta(card, npc.id, data, verdict);

    // 线索板：这一轮冒出来的硬事实，顺手记下来（重复的会被合并掉）
    const added = Clues.merge(card, data.clues);
    if (added) {
      try { Storage.upsertCard(card); } catch (e) { }
      DirectorUI.refresh();
    }
  }

  function applyDelta(card, npcId, data, verdict) {
    const st = Director.stateOf(card);
    const ns = st.npcs[npcId];
    if (!ns) return;

    // 好感：先钳制范围，再按裁定二次压制
    let dAff = clamp(num(data.affection, 0), -CFG.maxDown, CFG.maxUp);
    if (verdict.mode === 'refuse') dAff = Math.min(dAff, -3);
    if (verdict.mode === 'silent') dAff = Math.min(dAff, 0);
    if (dAff > 0 && verdict.flat) {
      const n = Math.max(1, num(verdict.flatter, 1));
      dAff = Math.round(dAff / (1 + CFG.flatteryDecay * n));
    }
    ns.affection = clamp(ns.affection + dAff, 0, 100);

    let dTru = clamp(num(data.trust, 0), -10, 5);
    if (verdict.mode === 'refuse') dTru = Math.min(dTru, -2);
    ns.trust = clamp(ns.trust + dTru, 0, 100);

    let dPat = clamp(num(data.patience, 0), -3, 1);
    if (verdict.mode === 'refuse') dPat = Math.min(dPat, -1);
    if (verdict.mode === 'normal' && !verdict.flat) dPat = Math.max(dPat, 0.2);
    ns.patience = clamp(ns.patience + dPat, 0, 10);

    if (data.mood) ns.mood = String(data.mood).slice(0, 6);

    // 关系降温：耐心见底后每回合回一点，避免永久卡死
    if (ns.patience <= 0.5 && verdict.mode !== 'refuse') ns.patience = clamp(ns.patience + 0.5, 0, 10);

    st.turn = num(st.turn, 0) + 1;
    st.lastMode = verdict.mode || 'normal';

    // 场景移动落地
    if (st.pendingNode) {
      st.node = st.pendingNode;
      st.pendingNode = null;
      if (st.visited.indexOf(st.node) < 0) st.visited.push(st.node);
      st.flags['visited:' + st.node] = true;
    }

    Memory.add(card, data);

    ns.notes = (ns.notes ? ns.notes + ' / ' : '') + (data.summary || '');
    if (ns.notes.length > 160) ns.notes = ns.notes.slice(-160);

    try {
      Storage.upsertCard(card);
    } catch (e) { console.warn('[director] 保存失败', e); }

    DirectorUI.refresh();
  }

  /* ---------------- 面板 ---------------- */
  let panelTab = 'npc';
  let panelBuilt = false;
  const PANEL_KEY = 'ai-story-director-panel';

  /* 顶栏按钮跟着开合状态变，让人知道它是个开关 */
  function syncToggleBtn(on) {
    const b = document.querySelector('.game-topbar .dr-toggle');
    if (!b) return;
    b.classList.toggle('on', !!on);
    b.title = on ? '收起状态面板' : '打开状态面板（角色 / 地图 / 线索 / 记忆）';
  }

  function buildPanel() {
    if (panelBuilt) return;
    const el = document.createElement('aside');
    el.className = 'dr-panel';
    el.id = 'drPanel';
    el.innerHTML = [
      '<div class="dr-head"><b>✦ 导演层</b><button class="dr-x" id="drClose">✕</button></div>',
      '<div class="dr-items" id="drItems"></div>',
      '<div class="dr-tabs">',
      '<button data-dt="npc" class="on">角色</button>',
      '<button data-dt="map">地图</button>',
      '<button data-dt="clue">线索</button>',
      '<button data-dt="mem">记忆</button>',
      '</div>',
      '<div class="dr-body" id="drBody"></div>'
    ].join('');
    document.body.appendChild(el);
    panelBuilt = true;

    $('#drClose').onclick = function () { DirectorUI.close(); };
    $$('#drPanel .dr-tabs button').forEach(function (b) {
      b.onclick = function () {
        $$('#drPanel .dr-tabs button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        panelTab = b.getAttribute('data-dt');
        DirectorUI.refresh();
      };
    });
  }

  function currentCard() {
    try {
      if (typeof UI === 'undefined' || typeof Storage === 'undefined' || !UI.currentCardId) return null;
      return Storage.getCard(UI.currentCardId);
    } catch (e) { return null; }
  }

  const DirectorUI = {
    /* 记住上次是开是关，关掉后刷新/切卡都还在 */
    pref() {
      try { return localStorage.getItem(PANEL_KEY); } catch (e) { return null; }
    },
    savePref(on) {
      try { localStorage.setItem(PANEL_KEY, on ? '1' : '0'); } catch (e) { }
    },

    toggle(force) {
      buildPanel();
      const el = $('#drPanel');
      if (!el) return;
      if (force === true) el.classList.add('open');
      else if (force === false) el.classList.remove('open');
      else el.classList.toggle('open');
      const on = el.classList.contains('open');
      // 桌面端让正文让位（由 ≥900px 的媒体查询生效），手机上只是标记状态
      document.body.classList.toggle('dr-open', on);
      DirectorUI.savePref(on);
      syncToggleBtn(on);
      if (on) DirectorUI.refresh();
    },

    /* 收起：按钮和正文留白要一起还原，否则会留一条空白 */
    close() {
      const el = $('#drPanel');
      if (!el) return;
      el.classList.remove('open');
      document.body.classList.remove('dr-open');
      DirectorUI.savePref(false);
      syncToggleBtn(false);
      // 第一次收起时告诉人去哪找回来
      if (!window.__dr_close_hinted__) {
        window.__dr_close_hinted__ = true;
        toast('面板收起了，点顶栏「✦ 面板」可以再打开');
      }
    },

    /* 手机上是底部抽屉：点抽屉外面的正文就收起 */
    bindSheetTap() {
      if (window.__dr_sheet_bound__) return;
      window.__dr_sheet_bound__ = true;
      document.addEventListener('click', function (e) {
        if (window.innerWidth > 768) return;
        const p = $('#drPanel');
        if (!p || !p.classList.contains('open')) return;
        // 面板里点一下会重绘内部节点，等事件冒到这里 target 已经脱离文档了。
        // 用 dispatch 时就固定的路径判断"这一点是不是按在面板里"，否则每点一次就收起。
        const path = (e.composedPath && e.composedPath()) || [];
        if (path.indexOf(p) >= 0 || p.contains(e.target)) return;
        if (e.target.closest && (e.target.closest('.dr-toggle') || e.target.closest('.dr-modal-mask'))) return;
        DirectorUI.close();
      });
    },

    refresh() {
      const card = currentCard();
      if (!card || !Director.on(card)) {
        const p = $('#drPanel'); if (p) p.classList.remove('open');
        document.body.classList.remove('dr-open');
        return;
      }
      const st = Director.stateOf(card);
      renderItems(card, st);
      // 线索页签带条数，玩着玩着能看见它在长
      const clueTab = document.querySelector('#drPanel .dr-tabs button[data-dt="clue"]');
      if (clueTab) {
        const n = (st.clues || []).length;
        clueTab.textContent = n ? '线索 ' + n : '线索';
      }
      const body = $('#drBody');
      if (!body) return;
      if (panelTab === 'npc') body.innerHTML = renderNpc(card, st);
      else if (panelTab === 'map') body.innerHTML = renderMap(card, st);
      else if (panelTab === 'clue') body.innerHTML = renderClue(card, st);
      else body.innerHTML = renderMem(card, st);
      bindPanel(card, st);
      if (panelTab === 'clue') bindClue(card);
    }
  };

  function renderItems(card, st) {
    const it = st.items || {};
    const defs = [
      { k: 'mind', n: '读心术', d: '看她此刻真在想什么' },
      { k: 'match', n: '记忆火柴', d: '强开一把还没亮的锁' },
      { k: 'ticket', n: '旧车票', d: '好感+12 信任-6' }
    ];
    const box = $('#drItems');
    if (!box) return;
    box.innerHTML = defs.map(function (d) {
      const n = num(it[d.k], 0);
      return '<button class="dr-item" data-item="' + d.k + '" title="' + esc(d.d) + '"' + (n <= 0 ? ' disabled' : '') + '>' +
        '<b>' + esc(d.n) + '</b>× ' + n + '</button>';
    }).join('');
  }

  function bar(label, val, max, color, text) {
    const pct = clamp(val / max * 100, 0, 100);
    return '<div class="dr-row"><span>' + label + '</span>' +
      '<div class="dr-bar"><em style="width:' + pct.toFixed(1) + '%;background:' + color + '"></em></div>' +
      '<i>' + (text != null ? text : Math.round(val)) + '</i></div>';
  }

  function renderNpc(card, st) {
    const d = card.director;
    const present = Director.presentNpcs(card);
    const here = present.map(n => n.id);
    let h = '<div class="dr-sec">在场</div>';
    present.forEach(function (n) {
      const ns = st.npcs[n.id];
      if (!ns) return;
      const locks = (d.locks || []).filter(function (l) { return l.npcId === n.id; });
      h += '<div class="dr-npc">';
      h += '<div class="dr-npc-top"><span class="dr-npc-name">' + esc(n.name) + '</span>' +
        '<span class="dr-npc-role">' + esc(n.role || '') + '</span>' +
        '<span class="dr-mood">' + esc(ns.mood || '平静') + '</span></div>';
      h += bar('好感', ns.affection, 100, 'linear-gradient(90deg,#8d7642,#e0c48d)');
      h += bar('信任', ns.trust, 100, 'linear-gradient(90deg,#3f5f63,#6fa3a8)');
      h += bar('耐心', ns.patience * 10, 100, 'linear-gradient(90deg,#5d4a35,#c98a4b)', ns.patience.toFixed(1));
      if (locks.length) {
        h += '<div class="dr-locks">';
        locks.forEach(function (l) {
          const s = lockState(card, l);
          const ic = s === 'done' ? '◆' : s === 'ready' ? '◇' : '·';
          h += '<div class="dr-lock ' + s + '" data-lock="' + esc(l.id) + '">' +
            '<span class="dr-ic">' + ic + '</span><span>' + esc(l.name) + '</span>' +
            (s === 'ready' ? '<span class="dr-go">窥探 ›</span>' : '') + '</div>';
        });
        h += '</div>';
      }
      if (ns.notes) h += '<div class="dr-note">' + esc(ns.notes) + '</div>';
      h += '</div>';
    });

    const others = (d.npcs || []).filter(function (n) { return here.indexOf(n.id) < 0; });
    if (others.length) {
      h += '<div class="dr-sec">不在这里</div>';
      others.forEach(function (n) {
        const node = (d.map.nodes || []).find(function (x) { return (x.who || []).indexOf(n.id) >= 0; });
        h += '<div class="dr-lock"><span class="dr-ic">·</span><span>' + esc(n.name) + '</span>' +
          '<span class="dr-go">' + esc(node ? node.name : '不知去向') + '</span></div>';
      });
    }
    return h;
  }

  function lockReady(card, l) {
    const st = Director.stateOf(card);
    if (!st) return { ok: false, why: '' };
    const npcId = l.npcId;
    const ns = st.npcs[npcId] || {};
    const req = l.require || {};
    const why = [];
    if (req.affection) {
      const need = num(req.affection, 0);
      if (num(ns.affection, 0) < need) {
        const n = (card.director.npcs || []).find(x => x.id === npcId);
        why.push((n ? n.name : '') + ' 好感 ' + Math.round(ns.affection) + '/' + need);
      }
    }
    (req.flags || []).forEach(function (f) {
      if (!st.flags[f]) why.push('还没得到线索「' + f + '」');
    });
    return { ok: why.length === 0, why: why.join('，') };
  }

  function lockState(card, l) {
    const st = Director.stateOf(card);
    const ns = st.npcs[l.npcId] || {};
    if ((ns.locks || []).indexOf(l.id) >= 0) return 'done';
    return lockReady(card, l).ok ? 'ready' : 'locked';
  }

  function renderMap(card, st) {
    const m = card.director.map || { nodes: [], edges: [] };
    const nodes = m.nodes || [], edges = m.edges || [];
    const adj = {};
    nodes.forEach(function (n) { adj[n.id] = []; });
    edges.forEach(function (e) {
      if (adj[e[0]] && adj[e[1]]) { adj[e[0]].push(e[1]); adj[e[1]].push(e[0]); }
    });
    const byId = {};
    nodes.forEach(function (n) { byId[n.id] = n; });

    let svg = '<svg class="dr-map" viewBox="0 0 300 250" xmlns="http://www.w3.org/2000/svg">';
    edges.forEach(function (e) {
      const a = byId[e[0]], b = byId[e[1]];
      if (!a || !b) return;
      svg += '<line class="dr-edge" x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
    });
    nodes.forEach(function (n) {
      const isHere = n.id === st.node;
      const reach = (adj[st.node] || []).indexOf(n.id) >= 0;
      const gate = nodeReady(card, n);
      svg += '<g class="dr-node ' + (isHere ? 'here' : (reach && gate.ok ? '' : 'dim')) + '" data-node="' + esc(n.id) + '">' +
        '<circle cx="' + n.x + '" cy="' + n.y + '" r="8"/>' +
        '<text x="' + n.x + '" y="' + (n.y + 18) + '" text-anchor="middle">' + esc(n.name) + '</text></g>';
    });
    svg += '</svg>';

    let h = '<div class="dr-sec">空间</div>' + svg;
    const cur = Director.nodeOf(card);
    if (cur) {
      h += '<div class="dr-npc"><div class="dr-npc-top"><span class="dr-npc-name">' + esc(cur.name) + '</span></div>' +
        '<div class="dr-say" style="font-size:.74rem;color:var(--text-secondary)">' + esc(cur.desc || '') + '</div></div>';
    }
    h += '<div class="dr-sec">可去的地方</div>';
    const nexts = adj[st.node] || [];
    if (!nexts.length) h += '<div class="dr-empty">这里没有出口。</div>';
    nexts.forEach(function (id) {
      const n = byId[id];
      if (!n) return;
      const gate = nodeReady(card, n);
      h += '<div class="dr-lock ' + (gate.ok ? 'ready' : '') + '" data-move="' + esc(id) + '">' +
        '<span class="dr-ic">' + (gate.ok ? '›' : '·') + '</span><span>' + esc(n.name) + '</span>' +
        '<span class="dr-go">' + (gate.ok ? '过去' : esc(gate.why)) + '</span></div>';
    });
    h += '<div class="dr-sec">去过</div>';
    h += '<div class="dr-note">' + (st.visited || []).map(function (id) {
      const n = byId[id]; return n ? n.name : id;
    }).join(' · ') || '（还没走动过）' + '</div>';
    return h;
  }

  function nodeReady(card, n) {
    const st = Director.stateOf(card);
    const req = n.require || {};
    const why = [];
    Object.keys(req.affection || {}).forEach(function (npcId) {
      const need = num(req.affection[npcId], 0);
      const ns = st.npcs[npcId] || {};
      if (num(ns.affection, 0) < need) {
        const p = (card.director.npcs || []).find(x => x.id === npcId);
        why.push((p ? p.name : '') + ' 好感 ' + Math.round(num(ns.affection, 0)) + '/' + need);
      }
    });
    (req.flags || []).forEach(function (f) { if (!st.flags[f]) why.push('缺线索'); });
    return { ok: why.length === 0, why: why.join('，') };
  }

  function renderMem(card, st) {
    if (!st.memories.length) return '<div class="dr-empty">还没有记忆。玩两轮之后这里会长出「事件卡」——<br>每张卡是本回合发生的事，之后靠关键词和重要度被重新翻出来。</div>';
    return '<div class="dr-sec">事件卡 ' + st.memories.length + ' 张</div>' +
      st.memories.slice().reverse().slice(0, 60).map(function (m) {
        return '<div class="dr-mem ' + (m.importance >= 5 ? 's5' : '') + '">' +
          '<div class="dr-mem-h">第 ' + m.turn + ' 回合 · ' + esc(m.node || '') +
          ' · ' + '★'.repeat(clamp(num(m.importance, 3), 1, 5)) + '</div>' +
          '<div class="dr-mem-t">' + esc(m.summary) + '</div></div>';
      }).join('');
  }

  /* 线索板：AI 每回合顺手记下的硬事实，能删、能钉 */
  function renderClue(card, st) {
    const list = (st.clues || []).slice().reverse();
    let h = '<div class="dr-sec">线索板' + (list.length ? ' · ' + list.length + ' 条' : '') + '</div>';
    h += '<div class="dr-clue-add"><input id="drClueInput" maxlength="60" placeholder="记一条：答应过什么，拿到什么">' +
      '<button id="drClueAdd" title="记下来">＋</button></div>';
    if (!list.length) {
      h += '<div class="dr-empty">还没有线索。<br>每回合结束，系统会顺手记下 0-3 条：<br>' +
        '答应过的事、拿到的东西、谁知道了什么。<br>记完之后，每回合都会把它们交给 AI，<br>过很久它也不会翻脸不认账。</div>';
      return h;
    }
    h += list.map(function (c) {
      return '<div class="dr-clue' + (c.pin ? ' pin' : '') + '">' +
        '<span class="dr-clue-k">' + esc(c.kind || '备注') + '</span>' +
        '<span class="dr-clue-t">' + esc(c.text) + '</span>' +
        '<button class="dr-clue-p" data-pin="' + c.id + '" title="' + (c.pin ? '取消钉住' : '钉住：每回合都交给 AI') + '">' +
        (c.pin ? '●' : '○') + '</button>' +
        '<button class="dr-clue-x" data-del="' + c.id + '" title="删掉">✕</button>' +
        '</div>';
    }).join('');
    h += '<div class="dr-note">钉住的（●）每回合都交给 AI；没钉的只带最近 12 条。' +
      (list.length >= CLUE_MAX ? '<br>已经满 ' + CLUE_MAX + ' 条，新线索会挤掉最老的没钉住的。' : '') + '</div>';
    return h;
  }

  function bindClue(card) {
    const save = function () { try { Storage.upsertCard(card); } catch (e) { } };
    const input = $('#drClueInput');
    const add = function () {
      if (!input) return;
      if (!String(input.value).trim()) return;
      if (!Clues.add(card, input.value, '备注')) { toast('这条已经记过了'); return; }
      save();
      DirectorUI.refresh();
    };
    if ($('#drClueAdd')) $('#drClueAdd').onclick = add;
    if (input) input.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $$('#drPanel [data-pin]').forEach(function (el) {
      el.onclick = function () {
        Clues.pin(card, el.getAttribute('data-pin'));
        save();
        DirectorUI.refresh();
      };
    });
    $$('#drPanel [data-del]').forEach(function (el) {
      el.onclick = function () {
        const id = el.getAttribute('data-del');
        const c = Clues.list(card).find(function (x) { return x.id === id; });
        if (c && !window.confirm('删掉这条线索？\n\n' + c.text)) return;
        Clues.del(card, id);
        save();
        DirectorUI.refresh();
      };
    });
  }

  /* 面板事件 */
  function bindPanel(card, st) {
    $$('#drPanel [data-lock]').forEach(function (el) {
      el.onclick = function () {
        const id = el.getAttribute('data-lock');
        const l = (card.director.locks || []).find(x => x.id === id);
        if (!l) return;
        const s = lockState(card, l);
        if (s === 'done') { showReveal(card, l); return; }
        if (s !== 'ready') { toast('还不行：' + lockReady(card, l).why); return; }
        openLock(card, l, false);
      };
    });
    $$('#drPanel [data-move]').forEach(function (el) {
      el.onclick = function () {
        const id = el.getAttribute('data-move');
        const n = (card.director.map.nodes || []).find(x => x.id === id);
        if (!n) return;
        const gate = nodeReady(card, n);
        if (!gate.ok) { toast('进不去：' + gate.why); return; }
        travel(card, n);
      };
    });
    $$('#drPanel [data-item]').forEach(function (el) {
      el.onclick = function () { useItem(card, el.getAttribute('data-item')); };
    });
  }

  function travel(card, node) {
    if (typeof UI !== 'undefined' && UI.isStreaming) { toast('等这一轮说完'); return; }
    if (!hasGame()) { toast('还没准备好'); return; }
    const st = Director.stateOf(card);
    st.pendingNode = node.id;
    Storage.upsertCard(card);
    toast('前往 ' + node.name);
    Game._doStream(card.id, '【移步到：' + node.name + '】');
  }

  function openLock(card, l, byItem) {
    const st = Director.stateOf(card);
    const ns = st.npcs[l.npcId];
    if (!ns) return;
    ns.locks = ns.locks || [];
    if (ns.locks.indexOf(l.id) < 0) ns.locks.push(l.id);
    st.flags['lock:' + l.id] = true;
    Memory.add(card, {
      summary: '（心锁）看懂了 ' + ((card.director.npcs || []).find(n => n.id === l.npcId) || {}).name + '：' + l.reveal,
      keywords: ['心锁', l.name, ns.notes || ''],
      importance: 5
    });
    Storage.upsertCard(card);
    showReveal(card, l, byItem);
    DirectorUI.refresh();
  }

  function showReveal(card, l, byItem) {
    const who = (card.director.npcs || []).find(n => n.id === l.npcId);
    showModal(
      (byItem ? '（火柴照亮了记忆）' : '（你看懂了）') + ' ' + (who ? who.name : '') + ' · ' + l.name,
      '<div class="dr-say">' + esc(l.reveal) + '</div>'
    );
  }

  function showModal(title, html) {
    const mask = document.createElement('div');
    mask.className = 'dr-modal-mask';
    mask.innerHTML = '<div class="dr-modal"><h4>' + esc(title) + '</h4>' + html +
      '<button class="dr-close">关闭</button></div>';
    document.body.appendChild(mask);
    mask.querySelector('.dr-close').onclick = function () { mask.remove(); };
    mask.onclick = function (e) { if (e.target === mask) mask.remove(); };
  }

  /* 金手指 */
  function useItem(card, kind) {
    const st = Director.stateOf(card);
    const n = num(st.items[kind], 0);
    if (n <= 0) { toast('没有了'); return; }

    if (kind === 'ticket') {
      const npc = Director.currentNpc(card);
      if (!npc) return;
      const ns = st.npcs[npc.id];
      ns.affection = clamp(ns.affection + 12, 0, 100);
      ns.trust = clamp(ns.trust - 6, 0, 100);
      ns.mood = '微妙';
      st.items[kind] = n - 1;
      Memory.add(card, { summary: '递出那张旧车票，' + npc.name + '收下了，但看你的眼神变了', keywords: ['车票'], importance: 4 });
      Storage.upsertCard(card);
      toast('好感 +12，信任 −6');
      DirectorUI.refresh();
      return;
    }

    if (kind === 'match') {
      const locks = (card.director.locks || []).filter(function (l) {
        return lockState(card, l) === 'locked';
      });
      if (!locks.length) { toast('没有还没亮的锁'); return; }
      st.items[kind] = n - 1;
      openLock(card, locks[0], true);
      return;
    }

    if (kind === 'mind') {
      const key = Storage.getApiKey();
      if (!key && !apiHasKey()) { toast('先设置 API Key'); return; }
      const npc = Director.currentNpc(card);
      if (!npc) return;
      const ns = st.npcs[npc.id];
      showModal('读心 · ' + npc.name, '<div class="dr-say">正在看…</div>');
      const mask = document.querySelectorAll('.dr-modal-mask');
      const box = mask[mask.length - 1].querySelector('.dr-say');
      fetch(chatUrl(), {
        method: 'POST',
        headers: authHeaders(key),
        body: JSON.stringify({
          model: Storage.getModel(), temperature: 0.9, max_tokens: 260,
          messages: [
            {
              role: 'system', content: '你在写一个人物的内心独白。用第一人称，120字以内，直白、不修饰、不要引号。\n' +
                '人物：' + npc.name + '（' + (npc.role || '') + '）\n性格：' + [].concat(npc.personality || []).join('、') +
                '\n目标：' + (npc.goal || '') + '\n秘密：' + (npc.secret || '') +
                '\n对玩家的好感 ' + Math.round(ns.affection) + '/100，信任 ' + Math.round(ns.trust) + '/100，耐心 ' + ns.patience.toFixed(1) + '/10，情绪 ' + ns.mood
            },
            { role: 'user', content: '此刻你心里在想什么？' }
          ]
        })
      }).then(function (r) { return r.json(); }).then(function (j) {
        const t = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (box) box.textContent = t || '（什么都没读到）';
        st.items[kind] = n - 1;
        Storage.upsertCard(card);
        DirectorUI.refresh();
      }).catch(function () { if (box) box.textContent = '（读心失败）'; });
    }
  }

  /* ---------------- 拦截：提示词 / 记忆 / 流式 ---------------- */
  function patchAPI() {
    try { if (typeof API === 'undefined' || !API || API.__dr_patched) return; } catch (e) { return; }
    API.__dr_patched = true;

    const _bsp = API.buildSystemPrompt.bind(API);
    API.buildSystemPrompt = function (card, hist) {
      const base = _bsp(card, hist);
      // 用最新的卡片数据算裁定语境，避免用到回合开始前的旧快照
      const fresh = (pendingTurn && Storage.getCard(pendingTurn.cardId)) || card;
      if (!Director.on(fresh)) return base;
      const v = pendingTurn ? pendingTurn.verdict : { mode: 'normal' };
      const block = Rules.block(fresh, v);
      return block ? base + '\n\n' + block : base;
    };

    const _bm = API.buildMessages.bind(API);
    API.buildMessages = function (card, input) {
      const msgs = _bm(card, input);
      const fresh = (pendingTurn && Storage.getCard(pendingTurn.cardId)) || card;
      if (!Director.on(fresh)) return msgs;
      // 顺序有讲究：记忆在前，线索板在最后 —— 越靠近正文，模型越不会漏
      const recall = Memory.recall(fresh, input);
      const clue = Clues.block(fresh);
      const add = [recall, clue].filter(Boolean).join('\n\n');
      if (add && msgs[0] && msgs[0].role === 'system') {
        msgs[0] = { role: 'system', content: msgs[0].content + '\n\n' + add };
      }
      return msgs;
    };

    const _stream = API.streamChat.bind(API);
    API.streamChat = function (card, input, onChunk, onDone, onError) {
      if (!Director.on(card)) return _stream(card, input, onChunk, onDone, onError);

      const isOpening = String(input).indexOf('开始叙述故事开头') >= 0;
      let verdict = { mode: 'opening' };
      if (!isOpening) {
        // 裁定会改动 state（讨好计数、耐心），先跑
        const fresh = Storage.getCard(card.id) || card;
        verdict = Rules.judge(fresh, input);
        try { Storage.upsertCard(fresh); } catch (e) { }
      }
      pendingTurn = { cardId: card.id, input: input, verdict: verdict };

      let buf = '';
      return _stream(card, input,
        function (chunk) { buf += chunk; onChunk(chunk); },
        function () {
          onDone();
          if (!isOpening) {
            afterTurn(card.id, input, buf, verdict).catch(function (e) {
              console.warn('[director] afterTurn error', e);
            });
          }
          pendingTurn = null;
        },
        function (err) { pendingTurn = null; onError(err); }
      );
    };
  }

  /* ---------------- 挂载到游戏界面 ---------------- */
  function mount() {
    const card = currentCard();
    if (!card || !Director.on(card)) {
      const p = $('#drPanel'); if (p) p.classList.remove('open');
      document.body.classList.remove('dr-open');
      return;
    }
    buildPanel();

    // 顶栏按钮
    const acts = document.querySelector('.game-topbar .topbar-actions');
    if (acts && !acts.querySelector('.dr-toggle')) {
      const b = document.createElement('button');
      b.className = 'dr-toggle';
      b.textContent = '✦ 面板';
      b.onclick = function () { DirectorUI.toggle(); };
      acts.insertBefore(b, acts.firstChild);
    }

    DirectorUI.refresh();

    // 恢复上次的开合状态：你收起过就一直是收起的，刷新、切卡都记得
    const pref = DirectorUI.pref();
    if (pref === '1') {
      setTimeout(function () { DirectorUI.toggle(true); }, 60);
    } else if (pref === null && window.innerWidth >= 900 && !window.__dr_opened_once__) {
      // 从没用过：宽屏上先开一次给你看见有这东西
      window.__dr_opened_once__ = true;
      setTimeout(function () { DirectorUI.toggle(true); }, 300);
    } else {
      syncToggleBtn(false);
    }
  }

  /* ---------------- 卡片编辑器：导演层三个区块 ---------------- */
  const ED_ID = 'drEditor';
  let edBuf = null;
  const edFold = {};   // 'npc:id' -> true 表示展开

  // 一行 = 可点的标题栏 + 展开后的表单体
  function rowWrap(kind, idx, obj, title, sub, body, delFn) {
    const key = kind + ':' + (obj && obj.id != null ? obj.id : idx);
    const open = !!edFold[key];
    return '<div class="dr-ed-row' + (open ? ' expanded' : '') + '" data-' + kind + '="' + idx + '">' +
      '<div class="dr-ed-head">' +
        '<span class="dr-ed-fold">▸</span>' +
        '<span class="dr-ed-sum">' + esc(title || '未命名') + '</span>' +
        '<span class="dr-ed-sub">' + esc(sub || '') + '</span>' +
        '<button type="button" class="dr-ed-del" onclick="Director.' + delFn + '(' + idx + ')">删除</button>' +
      '</div>' +
      '<div class="dr-ed-body">' + body + '</div>' +
    '</div>';
  }

  function bindFold() {
    $$('.dr-ed-row').forEach(function (row) {
      const head = row.querySelector('.dr-ed-head');
      if (!head || head.dataset.bound) return;
      head.dataset.bound = '1';
      head.onclick = function (e) {
        if (e.target.closest('.dr-ed-del')) return;
        row.classList.toggle('expanded');
        const kind = row.hasAttribute('data-npc') ? 'npc' : (row.hasAttribute('data-lock') ? 'lock' : 'node');
        const i = +row.getAttribute('data-' + kind);
        const obj = kind === 'npc' ? edBuf.npcs[i] : (kind === 'lock' ? edBuf.locks[i] : edBuf.map.nodes[i]);
        if (obj) edFold[kind + ':' + obj.id] = row.classList.contains('expanded');
        // 收起时量不到高度，展开后重新长一次
        if (row.classList.contains('expanded') && window.__autoGrowTextareas) {
          setTimeout(function () { window.__autoGrowTextareas(); }, 20);
        }
      };
    });
  }

  function drawEditor() {
    const nBox = $('#drNpcList'), lBox = $('#drLockList'), nBox2 = $('#drNodeList');
    if (!nBox) return;

    nBox.innerHTML = edBuf.npcs.map(function (n, i) {
      const body =
        '<label class="dr-ed-lbl">名字</label><input data-f="name" value="' + esc(n.name || '') + '">' +
        '<label class="dr-ed-lbl">身份</label><input data-f="role" value="' + esc(n.role || '') + '">' +
        '<label class="dr-ed-lbl">性格（逗号分隔）</label><input data-f="personality" value="' + esc([].concat(n.personality || []).join('，')) + '">' +
        '<label class="dr-ed-lbl">目标（不会为玩家放弃的东西）</label><input data-f="goal" value="' + esc(n.goal || '') + '">' +
        '<label class="dr-ed-lbl">秘密</label><textarea data-f="secret" rows="2">' + esc(n.secret || '') + '</textarea>' +
        '<label class="dr-ed-lbl">底线（一行一条，格式：名称|词1,词2）</label>' +
        '<textarea data-f="taboo">' + esc((n.taboo || []).map(t => (t.label || '') + '|' + (t.keys || []).join(',')).join('\n')) + '</textarea>' +
        '<label class="dr-ed-lbl">初始 好感 / 信任 / 耐心</label>' +
        '<div class="dr-ed-nums">' +
        '<input data-f="aff" value="' + esc((n.start && n.start.affection) || 30) + '">' +
        '<input data-f="trust" value="' + esc((n.start && n.start.trust) || 20) + '">' +
        '<input data-f="pat" value="' + esc((n.start && n.start.patience) || 6) + '">' +
        '</div>';
      const sub = [n.role || '', (n.personality || []).slice(0, 3).join('/')].filter(Boolean).join(' · ');
      return rowWrap('npc', i, n, n.name || '未命名角色', sub, body, 'delNpc');
    }).join('') || '<div class="dr-ed-lbl" style="padding:6px 0">还没有角色，点下面添加一个。</div>';

    lBox.innerHTML = edBuf.locks.map(function (l, i) {
      const opts = edBuf.npcs.map(function (n) {
        return '<option value="' + esc(n.id) + '"' + (n.id === l.npcId ? ' selected' : '') + '>' + esc(n.name) + '</option>';
      }).join('');
      const body =
        '<label class="dr-ed-lbl">所属角色</label><select data-f="npcId">' + opts + '</select>' +
        '<label class="dr-ed-lbl">名称</label><input data-f="name" value="' + esc(l.name || '') + '">' +
        '<label class="dr-ed-lbl">需要好感（0-100）</label><input data-f="aff" value="' + esc((l.require && l.require.affection) || '') + '">' +
        '<label class="dr-ed-lbl">需要线索（可空，逗号分隔；只认两种：visited:地点id = 去过某地，lock:心锁id = 已开某锁）</label>' +
        '<input data-f="flags" placeholder="visited:garden,lock:lk1" value="' + esc(((l.require && l.require.flags) || []).join(',')) + '">' +
        '<label class="dr-ed-lbl">玩家看到的模糊提示</label><input data-f="hint" value="' + esc(l.hint || '') + '">' +
        '<label class="dr-ed-lbl">揭示的真相</label><textarea data-f="reveal">' + esc(l.reveal || '') + '</textarea>';
      const owner = (edBuf.npcs.filter(function (n) { return n.id === l.npcId; })[0] || {}).name || '';
      const sub = [owner, (l.require && l.require.affection) ? '好感 ' + l.require.affection : ''].filter(Boolean).join(' · ');
      return rowWrap('lock', i, l, l.name || '未命名心锁', sub, body, 'delLock');
    }).join('') || '<div class="dr-ed-lbl" style="padding:6px 0">还没有心锁。</div>';

    if (nBox2) {
      nBox2.innerHTML = (edBuf.map.nodes || []).map(function (n, i) {
        const body =
          '<label class="dr-ed-lbl">id（英文）/ 名称</label>' +
          '<div style="display:flex;gap:6px"><input data-f="id" style="flex:1" value="' + esc(n.id) + '">' +
          '<input data-f="name" style="flex:1" value="' + esc(n.name) + '"></div>' +
          '<label class="dr-ed-lbl">x / y</label>' +
          '<div style="display:flex;gap:6px"><input data-f="x" style="flex:1" value="' + esc(n.x) + '">' +
          '<input data-f="y" style="flex:1" value="' + esc(n.y) + '"></div>' +
          '<label class="dr-ed-lbl">在此角色 id（逗号，可空）</label><input data-f="who" value="' + esc((n.who || []).join(',')) + '">' +
          '<label class="dr-ed-lbl">场景描述</label><textarea data-f="desc">' + esc(n.desc || '') + '</textarea>';
        return rowWrap('node', i, n, n.name || '未命名地点', n.id + ' · ' + n.x + ',' + n.y, body, 'delNode');
      }).join('') || '<div class="dr-ed-lbl" style="padding:6px 0">还没有节点。</div>';
    }
    bindFold();
    if (window.__autoGrowTextareas) window.__autoGrowTextareas();
  }

  function editorHTML(card) {
    const d = card && card.director ? card.director : null;
    const on = d && d.on;
    const npcs = (d && d.npcs) || [];
    const locks = (d && d.locks) || [];
    const map = (d && d.map) || { nodes: [], edges: [], start: '' };
    const items = (d && d.items) || { mind: 2, match: 1, ticket: 1 };

    let h = '<div class="form-section" id="' + ED_ID + '">';
    h += '<div class="form-section-title">✦ 导演层 <span class="hint">（不填就是原来的纯叙述模式）</span></div>';
    h += '<div class="form-group"><label style="display:flex;align-items:center;gap:8px;cursor:pointer">' +
      '<input type="checkbox" id="drOn" ' + (on ? 'checked' : '') + ' style="width:16px;height:16px;cursor:pointer">' +
      '<span>启用：加好感/信任/耐心、底线翻脸、心锁、地图</span></label></div>';

    h += '<div id="drNpcList" class="dr-ed"></div>';
    h += '<button class="dr-ed-add" onclick="Director.addNpc()">＋ 添加可攻略角色</button>';

    h += '<div style="margin-top:14px"><label class="dr-ed-lbl">心锁（满足条件才能窥探的真相）</label>' +
      '<div id="drLockList" class="dr-ed"></div>' +
      '<button class="dr-ed-add" onclick="Director.addLock()">＋ 添加心锁</button></div>';

    h += '<div style="margin-top:14px"><label class="dr-ed-lbl">地图节点（x/y 范围 0-300 / 0-250）</label>' +
      '<div id="drNodeList" class="dr-ed"></div>' +
      '<button class="dr-ed-add" onclick="Director.addNode()">＋ 添加节点</button>' +
      '<label class="dr-ed-lbl" style="margin-top:8px">连线（格式 a-b,b-c）</label>' +
      '<input type="text" id="drEdges" value="' + esc((map.edges || []).map(e => e.join('-')).join(',')) + '">' +
      '</div>';

    h += '<div style="margin-top:14px"><label class="dr-ed-lbl">金手指次数（改这里只影响还没开始玩的新局）</label>' +
      '<div style="display:flex;gap:6px">' +
      '<input type="number" min="0" max="9" id="drItemMind" style="flex:1" value="' + esc(num(items.mind, 2)) + '">' +
      '<input type="number" min="0" max="9" id="drItemMatch" style="flex:1" value="' + esc(num(items.match, 1)) + '">' +
      '<input type="number" min="0" max="9" id="drItemTicket" style="flex:1" value="' + esc(num(items.ticket, 1)) + '">' +
      '</div>' +
      '<div class="dr-ed-lbl" style="opacity:.62;margin-top:4px">依次是：读心术 / 记忆火柴 / 旧车票</div>' +
      '</div>';

    h += '</div>';

    // 暂存，渲染完再填
    edBuf = {
      npcs: JSON.parse(JSON.stringify(npcs)),
      locks: JSON.parse(JSON.stringify(locks)),
      map: JSON.parse(JSON.stringify(map)),
      items: { mind: num(items.mind, 2), match: num(items.match, 1), ticket: num(items.ticket, 1) }
    };
    return h;
  }

  function injectEditorDOM() {
    const form = document.querySelector('.form-container');
    if (!form) return;
    installFillBtn();
    const actions = form.querySelector('.form-actions');
    if (!actions || form.querySelector('#' + ED_ID)) return;
    const card = (typeof UI !== 'undefined' && UI.currentCardId) ? Storage.getCard(UI.currentCardId) : null;
    const wrap = document.createElement('div');
    wrap.innerHTML = editorHTML(card || {});
    const sec = wrap.firstElementChild;
    if (!sec) return;
    actions.parentNode.insertBefore(sec, actions);
    drawEditor();
  }

  function captureEditor() {
    if (!$('#' + ED_ID)) return null;
    const on = $('#drOn') && $('#drOn').checked;

    $$('#drNpcList [data-npc]').forEach(function (row) {
      const i = +row.getAttribute('data-npc');
      const n = edBuf.npcs[i];
      if (!n) return;
      row.querySelectorAll('[data-f]').forEach(function (inp) {
        const f = inp.getAttribute('data-f'), v = inp.value;
        if (f === 'personality') n.personality = v.split(/[，,、]/).map(s => s.trim()).filter(Boolean);
        else if (f === 'taboo') {
          n.taboo = v.split('\n').map(function (line) {
            const p = line.split('|');
            const label = (p[0] || '').trim();
            const keys = (p[1] || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
            return label ? { label: label, keys: keys.length ? keys : [label] } : null;
          }).filter(Boolean);
        } else if (f === 'aff' || f === 'trust') { n.start = n.start || {}; n.start[f === 'aff' ? 'affection' : 'trust'] = clamp(num(v, 0), 0, 100); }
        else if (f === 'pat') { n.start = n.start || {}; n.start.patience = clamp(num(v, 6), 0, 10); }
        else n[f] = v;
      });
      n.start = n.start || { affection: 30, trust: 20, patience: 6 };
    });

    $$('#drLockList [data-lock]').forEach(function (row) {
      const i = +row.getAttribute('data-lock');
      const l = edBuf.locks[i];
      if (!l) return;
      row.querySelectorAll('[data-f]').forEach(function (inp) {
        const f = inp.getAttribute('data-f'), v = inp.value;
        if (f === 'aff') {
          l.require = l.require || {};
          const nn = parseInt(v);
          if (nn > 0) l.require.affection = nn; else delete l.require.affection;
        } else if (f === 'flags') {
          l.require = l.require || {};
          const arr = v.split(/[,，]/).map(s => s.trim()).filter(Boolean);
          if (arr.length) l.require.flags = arr; else delete l.require.flags;
        } else l[f] = v;
      });
    });

    $$('#drNodeList [data-node]').forEach(function (row) {
      const i = +row.getAttribute('data-node');
      const n = edBuf.map.nodes[i];
      if (!n) return;
      row.querySelectorAll('[data-f]').forEach(function (inp) {
        const f = inp.getAttribute('data-f'), v = inp.value;
        if (f === 'x') n.x = clamp(num(v, 0), 0, 300);
        else if (f === 'y') n.y = clamp(num(v, 0), 0, 250);
        else if (f === 'who') n.who = v.split(/[,，]/).map(s => s.trim()).filter(Boolean);
        else n[f] = v;
      });
    });

    if ($('#drEdges')) {
      edBuf.map.edges = $('#drEdges').value.split(/[,，]/).map(s => s.trim()).filter(Boolean)
        .map(s => s.split('-').map(x => x.trim()))
        .filter(a => a.length === 2 && a[0] && a[1]);
    }
    // 起点兜底：为空、或指向已被删掉的节点，就退回第一个节点
    const nodeIds = (edBuf.map.nodes || []).map(n => n.id);
    if (!edBuf.map.start || nodeIds.indexOf(edBuf.map.start) < 0) {
      edBuf.map.start = nodeIds[0] || '';
    }
    // 连线里指向不存在节点的，直接丢掉，免得地图画出断线
    edBuf.map.edges = (edBuf.map.edges || []).filter(e => nodeIds.indexOf(e[0]) >= 0 && nodeIds.indexOf(e[1]) >= 0);

    if ($('#drItemMind')) edBuf.items.mind = clamp(parseInt($('#drItemMind').value) || 0, 0, 9);
    if ($('#drItemMatch')) edBuf.items.match = clamp(parseInt($('#drItemMatch').value) || 0, 0, 9);
    if ($('#drItemTicket')) edBuf.items.ticket = clamp(parseInt($('#drItemTicket').value) || 0, 0, 9);

    return { on: !!on, npcs: edBuf.npcs, locks: edBuf.locks, map: edBuf.map, items: edBuf.items };
  }

  /* ---------------- 一键填充：一段设定 → 整张表单 ---------------- */
  const FILL_KEY = 'ai-story-fill-text';

  const FILL_SCHEMA = '{"name":"角色卡名","cover":"一个emoji","identity":"我是谁：年龄/职业/处境","appearance":"外貌细节",' +
    '"personality":"性格标签，逗号分隔","languageStyle":"说话方式","tags":"分类标签，逗号分隔",' +
    '"background":"可直接开场的场景，4-6句","outline":"主线三到五步，可空","customSettings":"写作偏好/禁忌，可空",' +
    '"memoryRounds":20,' +
    '"worldBook":[{"keywords":"雨巷,钟楼","content":"这里放一段完整的世界设定"}],' +
    '"customFields":[{"name":"力量体系","value":"练气筑基金丹"}],' +
    '"npcs":[{"id":"英文小写","name":"","role":"身份·年龄","personality":[""],"goal":"","secret":"",' +
    '"taboo":[{"label":"底线名","keys":["触发词"]}],"affection":30,"trust":20,"patience":6}],' +
    '"locks":[{"npcId":"对应npc的id","name":"","affection":50,"hint":"玩家看到的模糊提示","reveal":"真相"}],' +
    '"nodes":[{"id":"英文小写","name":"","x":120,"y":100,"who":["npc的id"],"desc":"这里的场景"}],' +
    '"edges":[["起点id","另一个id"]],"start":"开场地点id","items":{"mind":2,"match":1,"ticket":1}}';

  const FILL_SYSTEM = [
    '你是互动小说的设定整理器。把用户给的任意文字拆成结构化 JSON。',
    '只输出一个 JSON 对象：不要 markdown 代码块，不要解释，不要注释。',
    '用户可能给一整段几百到几千字的小说式设定，里面人物、地点、世界观、禁忌全混在一起。先通读一遍再抽，不要漏掉任何一个有名字的人物。',
    '规则：',
    '1. 用户没提到的字段给空字符串或空数组，不要凭空编造世界观；但角色的性格、底线可以从语气里合理归纳 2-4 条。',
    '2. identity 用第一人称写清年龄、职业、处境；appearance 写具体可见的细节（衣物、疤痕、气味）。',
    '3. background 写成可以直接开场的 4-6 句，带地点和气氛；outline 是主线推进的 3-5 步。',
    '4. npcs：每个有名字的人物一条，id 用拼音小写英文（如 chenmo / aju），不要重名。',
    '   personality 2-4 个词；goal 是他想要什么；secret 是藏起来的事（没有就给空字符串）。',
    '   taboo 是碰了就翻脸的底线，每条 {label:"底线名", keys:["触发词","近义词"]}，至少 1 条、最多 3 条。',
    '   affection / trust 取 0-100，patience 取 1-10，按文本里的亲疏给初始值。',
    '5. nodes：地点 2-5 个，id 英文小写；x 取 0-300、y 取 0-250，几个点要分散开别重叠；',
    '   who 填站在这个地点的 npc id；edges 是双向连线 [[a,b],[b,c]]；start 是开场地点 id。',
    '6. locks 最多 3 条，affection 是解锁所需好感（30-80），hint 是玩家看得见的模糊线索，reveal 写清真相。',
    '7. items 是金手指次数：mind 读心术（默认2）、match 记忆火柴（默认1）、ticket 旧车票（默认1），按剧情难度微调。',
    '8. cover 只给一个 emoji，tags 给 2-4 个中文词。',
    '9. worldBook 是世界书词条，用来装「重要但塞不进上面格子的设定」：势力、历史、器物、规则、时间线、某个人的旧事。',
    '   每条 {keywords:"2-4个中文关键词，逗号分隔", content:"200字以内，写清这条设定的具体内容"}；',
    '   4-10 条；关键词必须是对话里真会出现的词（地名、人名、物品名、事件名），不要用「世界」「设定」这种空词。',
    '10. customFields 是结构化字段：3-6 条，name 4-8 个字（如「力量体系」「势力分布」「时间线」「货币」「禁忌」），value 写具体内容。',
    '11. memoryRounds 从 10/15/20/25/30 里选一个，设定复杂就给 25 或 30，简单就用 20。',
    'JSON 结构示例：' + FILL_SCHEMA
  ].join('\n');

  function toArr(v) {
    if (v == null) return [];
    if (Array.isArray(v)) return v.map(function (x) { return String(x).trim(); }).filter(Boolean);
    return String(v).split(/[，,、\/;；|]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function normId(s, fb) {
    const t = String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return t || fb || ('x' + Math.random().toString(36).slice(2, 6));
  }

  function toTaboo(v) {
    if (!v) return [];
    const arr = Array.isArray(v) ? v : [v];
    return arr.map(function (t) {
      if (typeof t === 'string') return t.trim() ? { label: t.trim(), keys: [t.trim()] } : null;
      const label = String((t && t.label) || '').trim();
      if (!label) return null;
      let keys = toArr(t.keys);
      if (!keys.length) keys = [label];
      return { label: label, keys: keys.slice(0, 6) };
    }).filter(Boolean).slice(0, 4);
  }

  function extractJSON(t) {
    let s = String(t || '').trim();
    s = s.replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim();
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('模型没返回 JSON');
    return s.slice(a, b + 1);
  }

  function flash(el) {
    if (!el || !el.classList) return;
    el.classList.remove('dr-filled');
    void el.offsetWidth;
    el.classList.add('dr-filled');
    setTimeout(function () { el.classList.remove('dr-filled'); }, 1200);
  }

  function setField(id, v, ow) {
    const el = document.getElementById(id);
    if (!el) return 0;
    const val = (v == null ? '' : String(v)).trim();
    if (!val) return 0;
    if (!ow && String(el.value || '').trim()) return 0;
    el.value = val;
    flash(el);
    return 1;
  }

  /* 没有 Key 时的本地兜底：只认「字段：内容」这种行 */
  function parseLocal(text) {
    const d = { npcs: [], locks: [], nodes: [], edges: [], items: {} };
    const keys = {
      '名称': 'name', '卡名': 'name', '标题': 'name', '角色卡': 'name', '书名': 'name',
      '身份': 'identity', '我是': 'identity',
      '外貌': 'appearance', '外观': 'appearance', '长相': 'appearance',
      '性格': 'personality', '语言': 'languageStyle', '说话': 'languageStyle', '口癖': 'languageStyle',
      '标签': 'tags', '类型': 'tags',
      '背景': 'background', '故事': 'background', '世界': 'background', '设定': 'background',
      '大纲': 'outline', '走向': 'outline', '主线': 'outline',
      '注意': 'customSettings', '禁忌': 'customSettings', '规则': 'customSettings', '风格': 'customSettings'
    };
    const plain = [];
    let npcNo = 0, nodeNo = 0;
    String(text || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (line) {
      const m = line.match(/^[【\[]?([^：:\]]{1,6})[】\]]?\s*[：:]\s*(.+)$/);
      if (m) {
        const k = m[1].trim(), v = m[2].trim();
        if (/^(角色|人物|npc|主角|女主|男主|配角|反派)/i.test(k) && v) {
          const p = v.split(/[，,、]/).map(function (s) { return s.trim(); }).filter(Boolean);
          const nm = (p.shift() || '').replace(/^(名字|叫)/, '').trim();
          if (nm) d.npcs.push({ id: 'npc' + (++npcNo), name: nm, role: p.shift() || '', personality: p });
          return;
        }
        if (/^(地点|场景|地图)/.test(k) && v) {
          v.split(/[、,，]/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (nm) {
            nodeNo++;
            d.nodes.push({ id: 'place' + nodeNo, name: nm, x: 40 + (nodeNo % 4) * 70, y: 50 + Math.floor(nodeNo / 4) * 70, who: [], desc: '' });
          });
          return;
        }
        if (keys[k]) { d[keys[k]] = v; return; }
      }
      // 「名字，28岁，职业，性格」这种自然行，也认成角色
      const p2 = line.match(/^([\u4e00-\u9fa5·]{2,6})\s*[，,]\s*(\d{1,2}\s*岁)\s*[，,]\s*([^，,。]{1,12})[，,]?\s*(.*)$/);
      if (p2) {
        const rest = p2[4].split(/[，,、。]/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 3);
        d.npcs.push({ id: 'npc' + (++npcNo), name: p2[1], role: p2[2] + '·' + p2[3], personality: rest });
        return;
      }
      plain.push(line);
    });
    if (!d.name) d.name = (plain[0] || String(text || '')).replace(/[《》「」]/g, '').slice(0, 12);
    if (!d.background) d.background = plain.join('\n').slice(0, 1600) || String(text || '').slice(0, 1600);
    // 剩下的长文别丢，塞成世界书词条
    if (plain.join('').length >= 120) {
      d.worldBook = [];
      let buf = '';
      plain.forEach(function (line) {
        if ((buf + '\n' + line).length > 420 && buf) { d.worldBook.push({ keywords: buf.slice(0, 6), content: buf }); buf = line; }
        else buf = buf ? buf + '\n' + line : line;
      });
      if (buf) d.worldBook.push({ keywords: buf.slice(0, 6), content: buf });
      d.worldBook = d.worldBook.slice(0, 4);
    }
    return d;
  }

  /* 一次最多送 4000 字，超了就按段落切开分几次解析，再合并 */
  const FILL_CHUNK = 4000;

  function hardSplit(p) {
    const sents = String(p).match(/[^。！？!?\n]*[。！？!?\n]+|[^。！？!?\n]+$/g) || [String(p)];
    const out = [];
    let cur = '';
    sents.forEach(function (s) {
      if (cur && cur.length + s.length > FILL_CHUNK) { out.push(cur); cur = s; }
      else cur += s;
    });
    if (cur) out.push(cur);
    const fin = [];
    out.forEach(function (c) {
      for (let i = 0; i < c.length; i += FILL_CHUNK) fin.push(c.slice(i, i + FILL_CHUNK));
    });
    return fin;
  }

  function splitChunks(text) {
    const s = String(text || '');
    if (s.length <= FILL_CHUNK) return [s];
    const paras = s.split(/\n\s*\n/);
    const out = [];
    let cur = '';
    paras.forEach(function (p) {
      if (cur && (cur.length + p.length + 2) > FILL_CHUNK) { out.push(cur); cur = p; }
      else cur = cur ? cur + '\n\n' + p : p;
    });
    if (cur) out.push(cur);
    const fin = [];
    out.forEach(function (p) {
      if (p.length <= FILL_CHUNK) fin.push(p);
      else hardSplit(p).forEach(function (c) { fin.push(c); });
    });
    return fin;
  }

  function longer(a, b) {
    a = String(a == null ? '' : a).trim();
    b = String(b == null ? '' : b).trim();
    if (!a) return b;
    if (!b) return a;
    return b.length > a.length * 1.4 ? b : a;
  }

  /* 多段结果合并：数组按名字去重，文本取更完整的那份 */
  function mergeFill(dst, src) {
    if (!dst) return src || {};
    if (!src) return dst;
    ['name', 'identity', 'appearance', 'personality', 'languageStyle', 'tags',
      'background', 'outline', 'customSettings', 'cover', 'start'].forEach(function (k) {
        const v = longer(dst[k], src[k]);
        if (v) dst[k] = v;
      });
    if (src.memoryRounds) dst.memoryRounds = Math.max(num(dst.memoryRounds, 20), num(src.memoryRounds, 20));

    const push = function (key, idKey, arr) {
      if (!Array.isArray(src[key])) return;
      if (!Array.isArray(dst[key])) dst[key] = [];
      src[key].forEach(function (raw) {
        if (!raw) return;
        const kk = String(raw[idKey] || '').trim();
        if (!kk) { dst[key].push(raw); return; }
        const hit = dst[key].filter(function (x) { return String(x && x[idKey] || '').trim() === kk; })[0];
        if (!hit) { dst[key].push(raw); return; }
        Object.keys(raw).forEach(function (f) {
          if (f === idKey) return;
          if (Array.isArray(raw[f])) {
            const base = Array.isArray(hit[f]) ? hit[f] : [];
            raw[f].forEach(function (v) {
              const dup = base.some(function (b) {
                return (typeof v === 'string' ? String(b) === String(v) : String(b && b.label) === String(v && v.label));
              });
              if (!dup) base.push(v);
            });
            hit[f] = base;
          } else if (raw[f] != null && raw[f] !== '') {
            hit[f] = longer(hit[f], raw[f]);
          }
        });
      });
    };
    push('npcs', 'name');
    push('locks', 'name');
    push('nodes', 'name');
    push('worldBook', 'keywords');
    push('customFields', 'name');

    if (Array.isArray(src.edges)) {
      if (!Array.isArray(dst.edges)) dst.edges = [];
      src.edges.forEach(function (e) {
        const a = Array.isArray(e) ? String(e[0]) : '';
        const b = Array.isArray(e) ? String(e[1]) : '';
        if (!a || !b) return;
        const dup = dst.edges.some(function (x) {
          const p = Array.isArray(x) ? [String(x[0]), String(x[1])] : ['', ''];
          return (p[0] === a && p[1] === b) || (p[1] === a && p[0] === b);
        });
        if (!dup) dst.edges.push([a, b]);
      });
    }

    if (src.items) {
      if (!dst.items) dst.items = {};
      ['mind', 'match', 'ticket'].forEach(function (k) {
        if (src.items[k] != null) dst.items[k] = Math.max(num(dst.items[k], 0), num(src.items[k], 0));
      });
    }
    return dst;
  }

  async function fillOnce(text, model, key, part) {
    const ud = part && part.total > 1
      ? '这是一整份设定的第 ' + part.i + '/' + part.total + ' 段，只抽取这段里出现的设定，没出现的字段给空值（不要下面几段的猜）。\n\n'
      : '把下面这段设定拆成 JSON：\n\n';
    const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) { } }, 120000) : null;
    let resp;
    try {
      const payload = {
        model: model,
        temperature: 0.3,
        max_tokens: 8000,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: FILL_SYSTEM },
          { role: 'user', content: ud + text }
        ]
      };
      const doFetch = function () {
        return fetch(chatUrl(), {
          method: 'POST',
          headers: authHeaders(key),
          signal: ctl ? ctl.signal : undefined,
          body: JSON.stringify(payload)
        });
      };
      resp = await doFetch();
      // 有的兼容接口不支持 response_format：去掉再试一次
      if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
        delete payload.response_format;
        resp = await doFetch();
      }
    } catch (e) {
      throw new Error(e && e.name === 'AbortError' ? '等了 2 分钟没回应，试试少贴一点' : '网络不通（' + e.message + '）');
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!resp.ok) {
      const t = await resp.text().catch(function () { return ''; });
      if (resp.status === 401) throw new Error('API Key 无效或过期（401），去设置里换一个');
      if (resp.status === 402) throw new Error('余额不足（402）');
      if (resp.status === 429) throw new Error('请求太密（429），等几秒再来');
      if (resp.status === 404) throw new Error('接口地址不对（404）：检查设置里的 API 地址和模型名');
      throw new Error('接口 ' + resp.status + '：' + t.slice(0, 90));
    }
    const j = await resp.json();
    const raw = (j && j.choices && j.choices[0] && j.choices[0].message) ? j.choices[0].message.content : '';
    let data;
    try { data = JSON.parse(extractJSON(raw)); }
    catch (e) { throw new Error('模型返回的不是 JSON，再点一次试试'); }
    return data;
  }

  async function askFill(text, onStep) {
    let key = '';
    try { key = (typeof Storage !== 'undefined' && Storage.getApiKey) ? (Storage.getApiKey() || '') : ''; } catch (e) { }
    if (!key && !apiHasKey()) return { local: true, data: parseLocal(text) };

    const model = (Storage.getModel && Storage.getModel()) || 'deepseek-chat';
    const chunks = splitChunks(text);
    let acc = null;
    for (let i = 0; i < chunks.length; i++) {
      if (onStep) onStep(i + 1, chunks.length);
      const one = await fillOnce(chunks[i], model, key, { i: i + 1, total: chunks.length });
      acc = acc ? mergeFill(acc, one) : one;
    }
    return { local: false, data: acc || {} };
  }

  function applyFill(d, ow) {
    const stat = { fields: 0, npcs: 0, locks: 0, nodes: 0, wb: 0, cf: 0 };
    if (!d || typeof d !== 'object') return stat;

    // ---- 基础格子 ----
    stat.fields += setField('cardName', d.name, ow);
    stat.fields += setField('cardIdentity', d.identity, ow);
    stat.fields += setField('cardAppearance', d.appearance, ow);
    stat.fields += setField('cardPersonality', d.personality, ow);
    stat.fields += setField('cardLanguageStyle', d.languageStyle, ow);
    stat.fields += setField('cardTags', d.tags, ow);
    stat.fields += setField('cardBackground', d.background, ow);
    stat.fields += setField('cardOutline', d.outline, ow);
    stat.fields += setField('cardCustomSettings', d.customSettings, ow);

    const cv = String(d.cover || '').trim();
    if (cv && cv.length <= 4) {
      const keep = ow || !UI.tempCover || UI.tempCover === '📖';
      if (keep) {
        UI.tempCover = cv;
        const p = $('#coverPreview'); if (p) { p.textContent = cv; flash(p); }
      }
    }

    // ---- 高级设定：记忆轮数 / 世界书 / 自定义字段 ----
    const mrEl = $('#cardMemoryRounds');
    const mr = num(d.memoryRounds, 0);
    if (mrEl && mr >= 5) {
      // 下拉框永远有默认值，用「用户有没有手动改过」来判断能不能填
      if (!mrEl.dataset.drBound) {
        mrEl.dataset.drBound = '1';
        mrEl.addEventListener('change', function () { mrEl.dataset.touched = '1'; });
      }
      const opts = [5, 10, 15, 20, 25, 30];
      const pick = opts.filter(function (n) { return n <= mr; }).pop() || 20;
      if (ow || !mrEl.dataset.touched) { mrEl.value = String(pick); flash(mrEl); stat.fields++; }
    }

    const wb = Array.isArray(d.worldBook) ? d.worldBook : [];
    if (wb.length) {
      if (!Array.isArray(UI.tempWorldBook)) UI.tempWorldBook = [];
      if (ow) UI.tempWorldBook.length = 0;
      wb.forEach(function (raw) {
        if (!raw) return;
        const kws = toArr(raw.keywords).join(',');
        const content = String(raw.content || '').trim();
        if (!kws || !content) return;
        const hit = UI.tempWorldBook.filter(function (x) {
          return toArr(x && x.keywords).join(',').toLowerCase() === kws.toLowerCase();
        })[0];
        if (hit) {
          if (ow || !String(hit.content || '').trim()) hit.content = content;
          return;
        }
        UI.tempWorldBook.push({ keywords: kws, content: content });
        stat.wb++;
      });
      if (typeof UI.renderWorldBookSection === 'function') UI.renderWorldBookSection();
    }

    const cf = Array.isArray(d.customFields) ? d.customFields : [];
    if (cf.length) {
      if (!Array.isArray(UI.tempCustomFields)) UI.tempCustomFields = [];
      if (ow) UI.tempCustomFields.length = 0;
      cf.forEach(function (raw) {
        if (!raw) return;
        const nm2 = String(raw.name || '').trim();
        const val = String(raw.value || '').trim();
        if (!nm2 || !val) return;
        const hit = UI.tempCustomFields.filter(function (x) { return String((x && x.name) || '').trim() === nm2; })[0];
        if (hit) {
          if (ow || !String(hit.value || '').trim()) hit.value = val;
          return;
        }
        UI.tempCustomFields.push({ name: nm2, value: val });
        stat.cf++;
      });
      if (typeof UI.renderCustomFields === 'function') UI.renderCustomFields();
    }

    // ---- 导演层 ----
    const npcs = Array.isArray(d.npcs) ? d.npcs : [];
    const locks = Array.isArray(d.locks) ? d.locks : [];
    const nodes = Array.isArray(d.nodes) ? d.nodes : [];
    if (!npcs.length && !locks.length && !nodes.length) { drawEditor(); return stat; }

    const onEl = $('#drOn'); if (onEl) onEl.checked = true;

    const byId = {}, byName = {}, idUse = {};
    if (npcs.length) {
      if (ow) edBuf.npcs.length = 0;
      npcs.forEach(function (raw, k) {
        if (!raw) return;
        const nm = String(raw.name || '').trim();
        if (!nm) return;
        let id = normId(raw.id || nm, 'npc' + (k + 1));
        while (idUse[id]) id = id + '_' + (k + 1);
        idUse[id] = 1;
        if (raw.id) byId[String(raw.id)] = id;
        byId[nm] = id; byName[nm] = id;
        const fresh = {
          id: id, name: nm, role: String(raw.role || '').trim(), look: raw.look || '', speech: raw.speech || '',
          personality: toArr(raw.personality), goal: raw.goal || '', secret: raw.secret || '',
          taboo: toTaboo(raw.taboo),
          start: {
            affection: clamp(num(raw.affection, 30), 0, 100),
            trust: clamp(num(raw.trust, 20), 0, 100),
            patience: clamp(num(raw.patience, 6), 1, 10),
            mood: raw.mood || '平静'
          }
        };
        const exist = edBuf.npcs.filter(function (x) { return x.name === nm; })[0];
        if (exist) {
          Object.keys(fresh).forEach(function (kk) {
            if (kk === 'id') return;
            if (kk === 'start') { exist.start = Object.assign({}, exist.start || {}, fresh.start); return; }
            if (ow || !exist[kk] || (Array.isArray(exist[kk]) && !exist[kk].length)) exist[kk] = fresh[kk];
          });
        } else {
          edBuf.npcs.push(fresh); stat.npcs++;
          idUse[fresh.id] = 1;
        }
      });
    }

    // 心锁：npcId 允许写名字
    if (locks.length) {
      if (ow) edBuf.locks.length = 0;
      locks.forEach(function (raw, k) {
        if (!raw) return;
        const nm = String(raw.name || '').trim();
        if (!nm) return;
        if (edBuf.locks.some(function (x) { return x.name === nm; })) return;
        const key = String(raw.npcId == null ? '' : raw.npcId);
        const nid = byId[key] || byName[key] || (edBuf.npcs[0] && edBuf.npcs[0].id) || '';
        if (!nid) return;
        edBuf.locks.push({
          id: 'lk' + Date.now() + '_' + k, npcId: nid, name: nm,
          hint: raw.hint || '', reveal: raw.reveal || '',
          require: { affection: clamp(num(raw.affection, 50), 0, 100) }
        });
        stat.locks++;
      });
    }

    // 地图
    if (nodes.length) {
      if (ow) { edBuf.map.nodes.length = 0; edBuf.map.edges = []; edBuf.map.start = ''; }
      const nid = {};
      nodes.forEach(function (raw, k) {
        if (!raw) return;
        const nm = String(raw.name || '').trim();
        if (!nm) return;
        let id = normId(raw.id || nm, 'place' + (k + 1));
        while (nid[id]) id = id + '_' + (k + 1);
        nid[id] = 1;
        if (raw.id) byId[String(raw.id)] = id;
        byId[nm] = id;
        const who = toArr(raw.who).map(function (w) { return byId[w] || byName[w] || ''; }).filter(Boolean);
        // 同名地点不重复堆：合并空字段，连线照样能接上
        const existNode = ow ? null : edBuf.map.nodes.filter(function (x) { return x.name === nm; })[0];
        if (existNode) {
          if ((!existNode.who || !existNode.who.length) && who.length) existNode.who = who;
          if (!String(existNode.desc || '').trim() && raw.desc) existNode.desc = raw.desc;
          if (raw.id) byId[String(raw.id)] = existNode.id;
          byId[nm] = existNode.id;
          return;
        }
        edBuf.map.nodes.push({
          id: id, name: nm,
          x: clamp(num(raw.x, 40 + (k % 4) * 72), 20, 280),
          y: clamp(num(raw.y, 46 + Math.floor(k / 4) * 74), 20, 230),
          who: who, desc: raw.desc || '', scene: ''
        });
        stat.nodes++;
      });

      const addEdge = function (a, b) {
        a = byId[a] || byName[a] || String(a || '').trim();
        b = byId[b] || byName[b] || String(b || '').trim();
        if (!a || !b || a === b) return;
        const ids = edBuf.map.nodes.map(function (n) { return n.id; });
        if (ids.indexOf(a) < 0 || ids.indexOf(b) < 0) return;
        const dup = edBuf.map.edges.some(function (e) {
          return (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a);
        });
        if (!dup) edBuf.map.edges.push([a, b]);
      };
      (Array.isArray(d.edges) ? d.edges : []).forEach(function (e) {
        if (Array.isArray(e) && e.length >= 2) addEdge(e[0], e[1]);
        else if (typeof e === 'string') {
          const p = e.split(/[-—>]/).map(function (s) { return s.trim(); }).filter(Boolean);
          if (p.length === 2) addEdge(p[0], p[1]);
        }
      });
      // 没连线就顺着串起来，别让地图空着
      if (!edBuf.map.edges.length && edBuf.map.nodes.length > 1) {
        for (let i = 1; i < edBuf.map.nodes.length; i++) {
          edBuf.map.edges.push([edBuf.map.nodes[i - 1].id, edBuf.map.nodes[i].id]);
        }
      }
      let st = byId[d.start] || byName[String(d.start == null ? '' : d.start)] || '';
      if (!st || !edBuf.map.nodes.some(function (n) { return n.id === st; })) {
        st = edBuf.map.nodes[0] ? edBuf.map.nodes[0].id : '';
      }
      if (st) edBuf.map.start = st;
    }

    // 道具
    const it = d.items || {};
    if (it.mind != null) edBuf.items.mind = clamp(num(it.mind, edBuf.items.mind), 0, 9);
    if (it.match != null) edBuf.items.match = clamp(num(it.match, edBuf.items.match), 0, 9);
    if (it.ticket != null) edBuf.items.ticket = clamp(num(it.ticket, edBuf.items.ticket), 0, 9);

    drawEditor();
    if ($('#drEdges')) $('#drEdges').value = (edBuf.map.edges || []).map(function (e) { return e.join('-'); }).join(',');
    if ($('#drItemMind')) $('#drItemMind').value = edBuf.items.mind;
    if ($('#drItemMatch')) $('#drItemMatch').value = edBuf.items.match;
    if ($('#drItemTicket')) $('#drItemTicket').value = edBuf.items.ticket;
    return stat;
  }

  function openFillDialog() {
    if ($('#drFillMask')) return;
    const mask = document.createElement('div');
    mask.className = 'dr-modal-mask';
    mask.id = 'drFillMask';
    mask.innerHTML = '<div class="dr-modal dr-fill-modal">' +
      '<h4>✨ 一键填充</h4>' +
      '<div class="dr-fill-tip">整段设定直接粘进来——千字长文也行，人物、地点、世界观、禁忌混在一起都行。' +
        'AI 会拆成：基础格子 / 角色卡设定 / 故事设定 / 高级设定（世界书·自定义字段）/ 导演层（角色·心锁·地图）。' +
        '已经填过的格子默认不动，勾上「覆盖」才重写。</div>' +
      '<textarea id="drFillText" placeholder="例：' + '\n' +
        '陈默，28岁，修锁匠，话少，怕黑，最恨别人动他的工具箱。' + '\n' +
        '阿菊，22岁，雨巷口卖花，嘴硬心软，父亲的事提不得。' + '\n' +
        '地点：雨巷、旧钟楼、码头。' + '\n' +
        '基调：潮湿，多写气味和声音，别写超能力。"></textarea>' +
      '<div class="dr-fill-count" id="drFillCount">0 字</div>' +
      '<label class="dr-fill-ck"><input type="checkbox" id="drFillOver"> 覆盖已填的内容</label>' +
      '<div class="dr-fill-actions"><button class="dr-fill-go" id="drFillGo">解析并填充</button>' +
      '<button class="dr-fill-cancel" id="drFillCancel">取消</button></div>' +
      '<div class="dr-fill-status" id="drFillStatus"></div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.onclick = function (e) { if (e.target === mask) mask.remove(); };
    $('#drFillCancel').onclick = function () { mask.remove(); };
    const ta = $('#drFillText');
    try { ta.value = localStorage.getItem(FILL_KEY) || ''; } catch (e) { }
    const cnt = $('#drFillCount');
    const syncCnt = function () {
      if (!cnt) return;
      const n = ta.value.length;
      const seg = Math.ceil(n / FILL_CHUNK);
      cnt.textContent = n + ' 字' + (seg > 1 ? '　·　将分 ' + seg + ' 段解析（约 ' + seg + ' 次请求）' : '');
      cnt.classList.toggle('long', seg > 1);
    };
    ta.addEventListener('input', syncCnt);
    syncCnt();
    setTimeout(function () { try { ta.focus(); } catch (e) { } }, 60);
    $('#drFillGo').onclick = runFill;
  }

  async function runFill() {
    const ta = $('#drFillText'), go = $('#drFillGo'), st = $('#drFillStatus');
    if (!ta || !go || !st) return;
    const text = String(ta.value || '').trim();
    if (text.length < 8) {
      st.className = 'dr-fill-status err';
      st.textContent = '再多写一点，至少把人物或背景说一句。';
      return;
    }
    try { localStorage.setItem(FILL_KEY, text); } catch (e) { }
    const ow = !!($('#drFillOver') && $('#drFillOver').checked);
    go.disabled = true; go.textContent = '解析中…';
    st.className = 'dr-fill-status';
    const total = splitChunks(text).length;
    st.textContent = total > 1
      ? '这段有点长，分成 ' + total + ' 段依次解析，别关页面…'
      : '正在拆解这段设定…';
    try {
      const r = await askFill(text, function (i, n) {
        if (n > 1) st.textContent = '正在解析第 ' + i + '/' + n + ' 段…';
      });
      // 预览模式返回的是内置示例，别把假数据写进用户表单
      if (r.data && r.data.__mock) {
        st.className = 'dr-fill-status err';
        st.textContent = '⚠️ 现在是预览模式（地址里带 mock=1），填充返回的是内置示例，不是你贴的这段文本。' +
          '把地址里的 mock=1 去掉（用 http://127.0.0.1:8818/index.html）再点一次。';
        return;
      }
      const stat = applyFill(r.data, ow);
      const parts = [];
      if (stat.fields) parts.push(stat.fields + ' 个格子');
      if (stat.npcs) parts.push(stat.npcs + ' 个角色');
      if (stat.locks) parts.push(stat.locks + ' 个心锁');
      if (stat.nodes) parts.push(stat.nodes + ' 个地点');
      if (stat.wb) parts.push(stat.wb + ' 条世界书');
      if (stat.cf) parts.push(stat.cf + ' 个自定义字段');
      if (stat.nodes) parts.push('地图已连好');

      // 模型给了、但因为「已经有内容」被跳过的项
      const d0 = r.data || {};
      let given = 0;
      ['name', 'identity', 'appearance', 'personality', 'languageStyle', 'tags', 'background', 'outline', 'customSettings']
        .forEach(function (k) { if (String(d0[k] || '').trim()) given++; });
      ['npcs', 'locks', 'nodes', 'worldBook', 'customFields'].forEach(function (k) {
        if (Array.isArray(d0[k])) given += d0[k].length;
      });
      const applied = stat.fields + stat.npcs + stat.locks + stat.nodes + stat.wb + stat.cf;
      const skipped = Math.max(0, given - applied);

      if (!parts.length) {
        st.className = 'dr-fill-status err';
        st.textContent = given > 0
          ? '解析出来了，但这些格子本来就有内容（' + given + ' 项），「只填空格子」所以没动。勾上「覆盖已填的内容」再点一次。'
          : '没认出能填的内容——把名字、身份、背景、地点写清楚一点再试。';
      } else {
        st.className = 'dr-fill-status ok';
        st.textContent = (r.local ? '⚠️ 没读到 API Key，只用本地规则粗略填：' : '') +
          '已填 ' + parts.join('、') + '。' +
          (skipped > 0 ? '另有 ' + skipped + ' 项本来就有内容没动，想重写就勾「覆盖已填的内容」。' : '角色/心锁默认收成一行，点右边的小箭头展开核对。');
        toast('✨ 已填 ' + parts.join('、'));
        setTimeout(function () { const m = $('#drFillMask'); if (m) m.remove(); }, skipped > 0 ? 4000 : 1600);
      }
    } catch (e) {
      st.className = 'dr-fill-status err';
      st.textContent = '失败：' + ((e && e.message) ? e.message : e);
    } finally {
      go.disabled = false; go.textContent = '解析并填充';
    }
  }

  function removeFillBtn() {
    const old = document.querySelector('.dr-form-head');
    if (old) {
      const h2 = old.querySelector('h2');
      if (h2 && old.parentNode) old.parentNode.insertBefore(h2, old);
      old.remove();
    }
  }

  function installFillBtn() {
    const form = document.querySelector('.form-container');
    if (!form) return;
    if (form.querySelector('.dr-form-head')) return;
    form.classList.add('dr-form');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dr-fill-btn';
    b.textContent = '✨ 一键填充';
    b.title = '把一段设定粘进来，自动填到下面的格子里';
    b.onclick = openFillDialog;
    // 标题行改成「左标题 右按钮」，比 fixed 稳，面板开合都不会跑
    const h2 = form.querySelector('h2');
    if (h2) {
      const head = document.createElement('div');
      head.className = 'dr-form-head';
      form.insertBefore(head, h2);
      head.appendChild(h2);
      head.appendChild(b);
    } else {
      form.insertBefore(b, form.firstChild);
    }
  }

  /* ---------------- 演示剧本 ---------------- */
  function demoCard() {
    const d = {
      on: true,
      npcs: [
        {
          id: 'shen', name: '沈砚', role: '修表匠 · 38 岁', look: '灰色围裙，右手虎口一道旧疤',
          speech: '话少，句子短，说数字的时候很准',
          personality: ['沉默', '守规矩', '倔'],
          goal: '修好父亲留下的那只表，谁也不能碰',
          secret: '那只表的后盖他十年没打开过',
          taboo: [
            { label: '碰他父亲那只表', keys: ['那只表', '父亲的表', '打开它', '撬开'] },
            { label: '问他手上的伤', keys: ['你的手', '那道疤', '怎么弄的'] }
          ],
          start: { affection: 34, trust: 22, patience: 7, mood: '疏离' }
        },
        {
          id: 'dong', name: '阿柊', role: '常客 · 19 岁', look: '校服外罩一件过大的风衣',
          speech: '语速快，爱用反问，笑着说话但眼睛不动',
          personality: ['话多', '试探', '藏事'],
          goal: '找到照片上那个人的下落',
          secret: '她根本不认识那个人，只是替别人来找',
          taboo: [{ label: '提她母亲', keys: ['你妈妈', '你母亲', '你妈', '家里人'] }],
          start: { affection: 42, trust: 30, patience: 8, mood: '好奇' }
        }
      ],
      locks: [
        {
          id: 'lk1', npcId: 'shen', name: '表壳夹层',
          require: { affection: 55 }, hint: '好感到 55，并且你要先让他相信你懂表',
          reveal: '表壳夹层里是一张 1998 年的车票，终点站名被人用指甲刮掉了。他父亲不是修表匠，是坐这趟车来的。'
        },
        {
          id: 'lk2', npcId: 'shen', name: '虎口的伤',
          require: { affection: 40, flags: ['lock:lk1'] }, hint: '先弄懂那只表，他才可能松口',
          reveal: '那道疤是他自己划的。为了不让人看出表盖内侧刻的字，他先毁了自己的手。'
        },
        {
          id: 'lk3', npcId: 'dong', name: '她在找谁',
          require: { affection: 60 }, hint: '好感到 60，别急着问她照片的事',
          reveal: '照片上的人她从来没见过。有人给了她一笔钱，让她每周三来这家店，坐到打烊。'
        },
        {
          id: 'lk4', npcId: 'dong', name: '每周三',
          require: { affection: 75, flags: ['lock:lk3'] }, hint: '还不到时候',
          reveal: '给她钱的人，穿的是和沈砚一样的灰围裙。'
        }
      ],
      map: {
        start: 'counter',
        nodes: [
          { id: 'counter', name: '柜台', x: 120, y: 150, who: ['shen'], desc: '玻璃柜台里躺着几十只停摆的表，指针全停在不同的时刻。', scene: '柜台后是沈砚的位置，他低头在修表，不太抬头。' },
          { id: 'door', name: '店门', x: 50, y: 205, who: [], desc: '门上的铜铃已经锈住，推门时不再响。', scene: '门口，街上有雾。' },
          { id: 'bench', name: '工作台', x: 210, y: 165, who: ['shen'], desc: '一盏台灯，一堆拆开的齿轮，按大小排成五排。', scene: '工作台，沈砚的工具都在这，他不喜欢别人碰。' },
          { id: 'attic', name: '阁楼', x: 240, y: 70, who: ['dong'], desc: '楼梯很陡，上面堆着落灰的钟，阿柊喜欢待在这里。', scene: '阁楼，阿柊常在这里等，她手里有一张照片。' },
          { id: 'alley', name: '后巷', x: 95, y: 80, who: [], desc: '窄，湿，墙上有一排被拆掉的电表。', scene: '后巷，没有灯。' },
          { id: 'tower', name: '钟楼', x: 30, y: 40, who: [], desc: '整条街的钟都由这座塔对时，但塔门锁着。', scene: '钟楼，需要沈砚信任你才进得去。', require: { affection: { shen: 70 } } }
        ],
        edges: [['door', 'counter'], ['counter', 'bench'], ['bench', 'attic'], ['counter', 'alley'], ['alley', 'tower']]
      },
      items: { mind: 2, match: 1, ticket: 1 }
    };

    return {
      id: 'card_demo',
      name: '雾港钟表店',
      cover: '🕰️',
      identity: '你是刚搬到这条街的租客，学的是机械，来这家店是想找一只配得上的旧机芯。',
      appearance: '二十多岁，手指上有洗不掉的机油。',
      personality: '好奇,耐得住,嘴上不留情',
      languageStyle: '直接,偶尔刻薄',
      tags: ['悬疑', '日常', '关系'],
      background: '雾港的第三条街，一间开了四十年的钟表店。店主沈砚话很少，每周三有个叫阿柊的女孩坐到打烊。柜台里几十只表，指针停在不同的时刻——像是有人故意让它们停在那里。',
      outline: '先摸清沈砚的规矩，再弄懂那只不能碰的表，最后从阿柊身上问出周三的来历。',
      customSettings: '偏冷色调，节奏慢，留白多。不要超自然解释，所有怪事都要有现实理由。',
      memoryRounds: 20,
      worldBook: [
        { keywords: '钟楼,塔', content: '钟楼是这条街对时的基准，塔门钥匙只有沈砚有。整条街的表如果同时停摆，说明钟楼停了。' },
        { keywords: '周三,阿柊', content: '阿柊每周三来，坐到最后一个人走。她从不点单，只看窗外。' }
      ],
      customFields: [],
      storyHistory: [],
      state: null,
      director: d
    };
  }

  function loadDemo() {
    try {
      const c = demoCard();
      Storage.upsertCard(c);
      UI.renderCardList();
      UI.openCard(c.id);
      toast('已载入演示剧本《雾港钟表店》');
    } catch (e) { console.warn('[director] demo', e); }
  }

  /* ---------------- 预览模式（?mock=1，不花钱、不联网） ---------------- */
  function installMock() {
    const realFetch = window.fetch.bind(window);
    const enc = new TextEncoder();

    // 预览模式塞一个假 key，否则原版会因为"未设置 Key"拦住开局
    try { if (!Storage.getApiKey()) Storage.setApiKey('mock-preview-key'); } catch (e) { }

    function fakeSSE(text) {
      const parts = String(text).match(/[\s\S]{1,14}/g) || [''];
      let i = 0;
      return {
        ok: true, status: 200,
        body: {
          getReader: function () {
            return {
              read: function () {
                if (i >= parts.length) return Promise.resolve({ done: true, value: undefined });
                const line = 'data: ' + JSON.stringify({ choices: [{ delta: { content: parts[i++] } }] }) + '\n\n';
                return Promise.resolve({ done: false, value: enc.encode(line) });
              }
            };
          }
        },
        json: function () { return Promise.resolve({}); }
      };
    }

    window.fetch = function (url, opt) {
      const u = String(url);
      // 预览模式拦截所有对话接口（不管设置里配的是哪家服务商）
      if (u.indexOf('/chat/completions') < 0 && u.indexOf('api.deepseek.com') < 0) return realFetch(url, opt);

      let body = {};
      try { body = JSON.parse((opt && opt.body) || '{}'); } catch (e) { }
      const sys = ((body.messages || [])[0] || {}).content || '';

      // 一键填充：返回假的解析结果，用来验证链路
      if (sys.indexOf('设定整理器') >= 0) {
        const fake = {
          __mock: true,
          name: '雨巷的花摊',
          cover: '🌧️',
          identity: '我是陈默，28岁，修锁匠，刚搬到这条巷子，接了个修旧锁的私活。',
          appearance: '手上有洗不掉的机油，常年一件磨破袖口的灰外套。',
          personality: '话少,认死理,怕黑',
          languageStyle: '短句，不爱解释，说数字很准',
          tags: '悬疑,市井,关系',
          background: '雨停了三天，巷子里的水还没退。花摊支在青石板上，阿菊把烂掉的花一枝枝挑出来，扔进桶里。她说这条巷子的锁都该换了，我说锁没坏，是人不肯换。',
          outline: '先摸清阿菊为什么守着这个摊，再弄懂旧钟楼里那口停摆的钟。',
          customSettings: '潮湿，多写气味和声音，不要超能力。',
          memoryRounds: 25,
          worldBook: [
            { keywords: '旧钟楼,那口钟,三点十七分', content: '钟面停在三点十七分，正是十年前那场大火烧起来的时刻。巷子里没人愿意提这件事。' },
            { keywords: '花摊,白花,阿菊的父亲', content: '阿菊每天收摊前都会留一枝白花，插在摊子左角的铁罐里，那是给她父亲的。' },
            { keywords: '修锁铺,老周,钥匙', content: '老周修了四十年锁，唯独不肯碰钟楼那一把，说那锁不是给人开的。' }
          ],
          customFields: [
            { name: '时代背景', value: '九十年代末的南方小城，梅雨季，到处是积水和潮气。' },
            { name: '核心谜团', value: '十年前那场火是谁放的，钟为什么停在三点十七分。' },
            { name: '叙事规则', value: '不出现超自然力量，所有怪事最后都要有现实解释。' }
          ],
          npcs: [
            {
              id: 'aju', name: '阿菊', role: '卖花的姑娘 · 22岁', personality: ['嘴硬', '心软', '记仇'],
              goal: '把父亲留下的花摊撑下去', secret: '父亲不是病死的',
              taboo: [{ label: '父亲的事', keys: ['父亲', '你爸', '他不是病死的'] }, { label: '白拿花', keys: ['送我一枝', '免费'] }],
              affection: 26, trust: 14, patience: 5
            },
            {
              id: 'laozhou', name: '老周', role: '巷口修鞋匠 · 60岁', personality: ['多嘴', '护短'],
              goal: '守住巷子里的规矩', secret: '知道那口钟为什么停',
              taboo: [{ label: '钟楼的事', keys: ['钟楼', '那口钟'] }],
              affection: 34, trust: 28, patience: 7
            }
          ],
          locks: [
            { npcId: 'aju', name: '父亲留下的信', affection: 55, hint: '她收摊时总会多留一枝白花。', reveal: '阿菊的父亲当年是为了替整条巷子的人扛下事故才死的，那口钟停在出事的那一刻。' }
          ],
          nodes: [
            { id: 'alley', name: '雨巷', x: 60, y: 60, who: ['aju'], desc: '青石板，积水映着灯笼，花摊在巷口。' },
            { id: 'tower', name: '旧钟楼', x: 220, y: 90, who: [], desc: '钟面停在三点十七分，门上的锁是新的。' },
            { id: 'shop', name: '修锁铺', x: 110, y: 190, who: ['laozhou'], desc: '一屋子旧锁，墙上挂着几十把钥匙。' }
          ],
          edges: [['alley', 'shop'], ['shop', 'tower'], ['alley', 'tower']],
          start: 'alley',
          items: { mind: 2, match: 2, ticket: 1 }
        };
        return Promise.resolve({
          ok: true, status: 200,
          json: function () { return Promise.resolve({ choices: [{ message: { content: JSON.stringify(fake) } }] }); }
        });
      }

      // 数值判定
      if (body.response_format) {
        const refuse = sys.indexOf('本轮导演裁定：refuse') >= 0;
        const silent = sys.indexOf('本轮导演裁定：silent') >= 0;
        const flat = sys.indexOf('本轮导演裁定：normal') >= 0 && sys.indexOf('讨好') >= 0;
        const data = refuse
          ? { affection: -6, trust: -3, patience: -1, mood: '冷淡', summary: '玩家越界，被明确拒绝', keywords: ['越界', '拒绝', '底线'], importance: 3 }
          : silent
            ? { affection: 0, trust: 0, patience: -2, mood: '沉默', summary: '没有得到任何回应', keywords: ['沉默'], importance: 2 }
            : flat
              ? { affection: 0, trust: 0, patience: -0.3, mood: '应付', summary: '听了几句好话，但没松口', keywords: ['讨好'], importance: 2 }
              : { affection: 2, trust: 1, patience: 0.2, mood: '平静', summary: '说了几句闲话，气氛松动一点', keywords: ['闲聊', '柜台'], importance: 2 };
        return Promise.resolve({
          ok: true, status: 200,
          json: function () { return Promise.resolve({ choices: [{ message: { content: JSON.stringify(data) } }] }); }
        });
      }

      // 叙述
      const m = sys.match(/你这一轮主要扮演：([^（(\n]+)/);
      const name = m ? m[1].trim() : '他';

      // 读心术这类一次性请求（不流式、不要 JSON）
      if (!body.stream) {
        return Promise.resolve({
          ok: true, status: 200,
          json: function () {
            return Promise.resolve({
              choices: [{
                message: {
                  content: '（预览）我不想再听表的事。他要是再问一次，我就把灯关了。' +
                    '这小子眼睛里有点东西，像是真懂，又像是在装。先看看他敢不敢碰右边那排。'
                }
              }]
            });
          }
        });
      }

      let text;
      if (sys.indexOf('【本轮裁定：拒绝】') >= 0) {
        text = '他把镊子放下，动作很轻，但那一下让整个柜台安静下来。\n\n' +
          '"这个不行。"' + name + '没有抬头，"别的都能说，这个不行。"\n\n' +
          '台灯的光落在他的侧脸上，你看不出他在想什么，只知道刚才那点温度已经收回去了。\n\n' +
          '---\nA. 换个话题，问这些表都是谁送来的\nB. 把手收回来，等他先开口\nC. 道歉，说自己只是好奇\nD. 转身走向门口';
      } else if (sys.indexOf('【本轮裁定：沉默】') >= 0) {
        text = '钟摆的声音忽然变得很清楚。\n\n' + name + '没有回答。他把那只表翻了个面，用绒布一下一下擦着表壳，像是你根本不在。\n\n' +
          '你站在原地，能听见楼上有人拖椅子的声音。\n\n' +
          '---\nA. 不再说话，安静站着\nB. 走到工作台边\nC. 转身离开\nD. 换一个完全不同的话题';
      } else {
        text = name + '抬了下眼，又低回去。\n\n你说的话他听进去了几分，看不出来。柜台上的灯管闪了一下，几十只停摆的表在玻璃下面排成一片。\n\n' +
          '"……你自己看吧。"他把一块绒布推到你面前，"别碰右边那排。"\n\n' +
          '---\nA. 拿起绒布，先看最左边那只\nB. 问他右边那排有什么不同\nC. 说起自己带来的旧机芯\nD. 什么都不动，只是看着他的手';
      }
      return Promise.resolve(fakeSSE(text));
    };

    setTimeout(function () { toast('预览模式：假数据，不消耗 API'); }, 800);
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    patchAPI();
    DirectorUI.bindSheetTap();

    if (!hasUI()) { console.warn('[director] 找不到 UI，未挂载'); return; }

    // 渲染完游戏界面后挂面板
    if (UI.renderGame) {
      const _rg = UI.renderGame.bind(UI);
      UI.renderGame = function () {
        try { removeFillBtn(); } catch (e) { }
        _rg();
        try { mount(); } catch (e) { console.warn('[director] mount', e); }
      };
    }

    // 回到默认页 / 任何非编辑界面，都别留着填充按钮
    if (UI.renderDefault) {
      const _rd = UI.renderDefault.bind(UI);
      UI.renderDefault = function () {
        try { removeFillBtn(); } catch (e) { }
        return _rd.apply(null, arguments);
      };
    }

    // 建卡 / 编辑卡：把导演层区块插到「保存」之前
    ['showCreateForm', 'showEditForm'].forEach(function (fn) {
      if (typeof UI[fn] !== 'function') return;
      const orig = UI[fn].bind(UI);
      UI[fn] = function (a) {
        orig(a);
        try { injectEditorDOM(); } catch (e) { console.warn('[director] 编辑器注入失败', e); }
      };
    });

    // 保存时把导演层一起收进来（原 saveCard 会重建卡片对象，不补就会丢字段）
    if (UI.saveCard) {
      const _sc = UI.saveCard.bind(UI);
      UI.saveCard = function (existingId) {
        let captured = null;
        try { captured = captureEditor(); } catch (e) { console.warn('[director] capture', e); }
        const before = existingId ? Storage.getCard(existingId) : null;
        _sc(existingId);

        const id = UI.currentCardId || (before && before.id);
        const c = id ? Storage.getCard(id) : null;
        if (!c) return;

        // 保留旧进度
        if (before && before.state) c.state = before.state;

        if (captured) {
          c.director = captured;
          const keep = c.state || null;
          c.state = null;
          Director.stateOf(c);              // 按新的角色/节点结构重建
          if (keep) {                       // 已有的数值、记忆、进度不丢
            Object.keys(keep.npcs || {}).forEach(function (k) {
              if (c.state.npcs[k]) c.state.npcs[k] = Object.assign({}, c.state.npcs[k], keep.npcs[k]);
            });
            c.state.memories = keep.memories || [];
            c.state.turn = keep.turn || 0;
            c.state.flags = keep.flags || {};
            c.state.visited = keep.visited || [];
            // 道具是进度：真有记录就保留；空的才用新配置初始化
            c.state.items = (keep.items && Object.keys(keep.items).length) ? keep.items : c.state.items;
            // 所在位置也只在节点还存在时才保留
            const _nodeIds = ((c.director.map || {}).nodes || []).map(x => x.id);
            if (keep.node && _nodeIds.indexOf(keep.node) >= 0) c.state.node = keep.node;
          }
        } else if (before && before.director) {
          c.director = before.director;
        }

        Storage.upsertCard(c);
        UI.renderGame();
      };
    }

    // 侧栏加「载入演示剧本」
    const footer = document.querySelector('.sidebar-footer');
    if (footer && footer.querySelector('.btn-import')) {
      const b = document.createElement('button');
      b.className = 'btn-settings';
      b.title = '载入演示剧本（含导演层）';
      b.textContent = '🧪';
      b.onclick = loadDemo;
      footer.insertBefore(b, footer.querySelector('.btn-import'));
    }

    window.Director = {
      loadDemo: loadDemo,
      refresh: function () { DirectorUI.refresh(); },
      toggle: function (f) { DirectorUI.toggle(f); },
      stateOf: function () { const c = currentCard(); return c ? Director.stateOf(c) : null; },
      addNpc: function () {
        captureEditor();
        const n = { id: 'npc' + Date.now(), name: '新角色', role: '', personality: [], goal: '', secret: '', taboo: [], start: { affection: 30, trust: 20, patience: 6, mood: '平静' } };
        edBuf.npcs.push(n);
        edFold['npc:' + n.id] = true;
        drawEditor();
      },
      delNpc: function (i) { captureEditor(); edBuf.npcs.splice(i, 1); drawEditor(); },
      addLock: function () {
        captureEditor();
        const first = edBuf.npcs[0];
        const l = { id: 'lk' + Date.now(), npcId: first ? first.id : '', name: '新心锁', hint: '', reveal: '', require: { affection: 50 } };
        edBuf.locks.push(l);
        edFold['lock:' + l.id] = true;
        drawEditor();
      },
      delLock: function (i) { captureEditor(); edBuf.locks.splice(i, 1); drawEditor(); },
      addNode: function () {
        captureEditor();
        const nd = { id: 'node' + Date.now(), name: '新地点', x: 150, y: 120, who: [], desc: '', scene: '' };
        edBuf.map.nodes.push(nd);
        edFold['node:' + nd.id] = true;
        drawEditor();
      },
      delNode: function (i) { captureEditor(); edBuf.map.nodes.splice(i, 1); drawEditor(); },
      fill: openFillDialog
    };

    // 原脚本的 init() 已经先跑过了，这里补一次带面板的渲染
    setTimeout(function () {
      try {
        const id = Storage.get('current_card_id', null);
        if (id && Storage.getCard(id)) { UI.currentCardId = id; UI.renderGame(); }
      } catch (e) { }
    }, 300);

    // 调试入口：index.html?demo=1 直接载入演示剧本
    if (/(\?|&)demo=1/.test(location.search)) setTimeout(loadDemo, 500);
    // 预览模式：不联网、不花钱，验证机制
    if (/(\?|&)mock=1/.test(location.search)) installMock();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();
