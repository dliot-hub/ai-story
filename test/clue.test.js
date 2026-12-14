const fs = require('fs');
const vm = require('vm');

// 直接从源码里切出「线索板」那一段来跑，避免测试文件和实现各存一份走偏
const src = fs.readFileSync(__dirname + '/../js/director.js', 'utf8');
const snippet = src.slice(src.indexOf('  /* ---------------- 线索板'), src.indexOf('  /* ---------------- 每回合之后的数值判定'));
const ctx = {
  num: (v, d) => (typeof v === 'number' && isFinite(v)) ? v : (parseFloat(v) || d || 0),
  Director: {
    stateOf: (card) => {
      if (!card.state) card.state = { clues: [], turn: 0 };
      card.state.clues = card.state.clues || [];
      return card.state;
    },
    nodeOf: () => ({ name: '雨巷' })
  }
};
vm.createContext(ctx);
vm.runInContext(snippet + '\nthis.Clues = Clues; this.CLUE_MAX = CLUE_MAX;', ctx);
const Clues = ctx.Clues;

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}

const card = {};
ok('空卡能加第一条', Clues.add(card, '答应过阿沅不问她在等谁', '约定') === true);
ok('加进去后有 1 条', Clues.list(card).length === 1);
ok('kind 落库正确', Clues.list(card)[0].kind === '约定');
ok('完全重复不记', Clues.add(card, '答应过阿沅不问她在等谁', '约定') === false);
ok('标点差异也算重复', Clues.add(card, '答应过阿沅，不问她在等谁。', '约定') === false);
ok('包含关系也算重复', Clues.add(card, '答应过阿沅不问她在等谁这件事', '约定') === false);
ok('新事实能加', Clues.add(card, '拿到后门的铁钥匙', '物品') === true);
ok('kind 不在白名单归为备注', Clues.add(card, '天在下雨', '天气') && Clues.list(card).slice(-1)[0].kind === '备注');
ok('空字符串不记', Clues.add(card, '   ', '备注') === false);
ok('超长截到 60 字', (() => { Clues.add(card, 'x'.repeat(120)); const l = Clues.list(card).slice(-1)[0].text; return l.length === 60; })());

const before = Clues.list(card).length;
ok('merge 最多收 3 条', Clues.merge(card, [
  { text: '第一件事', kind: '约定' }, { text: '第二件事', kind: '物品' },
  { text: '第三件事', kind: '秘密' }, { text: '第四件事', kind: '风险' }
]) === 3 && Clues.list(card).length === before + 3);
ok('merge 兼容纯字符串', Clues.merge(card, ['第五件事']) === 1);
ok('merge 空数组无副作用', Clues.merge(card, []) === 0 && Clues.merge(card, undefined) === 0);

const id = Clues.list(card)[0].id;
Clues.pin(card, id);
ok('钉住生效', Clues.list(card).find(c => c.id === id).pin === true);
Clues.pin(card, id);
ok('再点一次取消钉住', Clues.list(card).find(c => c.id === id).pin === false);
Clues.del(card, id);
ok('删除生效', Clues.list(card).every(c => c.id !== id));

const block0 = Clues.block(card);
ok('block 带标题', block0.indexOf('【线索板') >= 0);
ok('block 带条目', block0.indexOf('· [物品] 拿到后门的铁钥匙') >= 0);
const empty = Clues.block({ state: { clues: [], turn: 0 } });
ok('没有线索时 block 返回空串', empty === '');

const big = {};
for (let i = 0; i < 45; i++) Clues.add(big, '第 ' + i + ' 条线索内容');
ok('超过 40 条会裁剪', Clues.list(big).length === ctx.CLUE_MAX);
ok('裁剪留下的是最新的', Clues.list(big).slice(-1)[0].text === '第 44 条线索内容');
const pinId = Clues.list(big)[0].id;
Clues.pin(big, pinId);
for (let i = 45; i < 60; i++) Clues.add(big, '追加 ' + i + ' 条');
ok('钉住的不会被挤掉', Clues.list(big).some(c => c.id === pinId));
ok('裁剪后仍不超上限', Clues.list(big).length <= ctx.CLUE_MAX);

const many = { state: { clues: [], turn: 12 } };
for (let i = 0; i < 20; i++) Clues.add(many, '事实编号 ' + i);
ok('block 默认只带最近 12 条', (Clues.block(many).match(/·\s*\[/g) || []).length === 12);

console.log('\n' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
