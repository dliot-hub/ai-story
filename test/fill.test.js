/* 只测填充链路的纯逻辑：分段 / 合并 / 本地兜底解析
 * 用法：node test/fill.test.js
 */
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'director.js'), 'utf8');
const a = src.indexOf('const FILL_KEY');
const b = src.indexOf('function applyFill(d, ow)');
if (a < 0 || b <= a) throw new Error('没找到填充代码段');
const code = src.slice(a, b);

const sandbox = {
  num: (v, d) => { const n = parseFloat(v); return isNaN(n) ? d : n; },
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  $: () => null,
  document: { getElementById: () => null, querySelector: () => null },
  Storage: { getApiKey: () => '', getModel: () => 'deepseek-chat' },
  UI: {},
  toast: () => { },
  setTimeout,
  clearTimeout,
  console
};

const fn = new Function(...Object.keys(sandbox),
  code + '\nreturn { splitChunks, mergeFill, parseLocal, FILL_CHUNK, longer };');
const M = fn(...Object.values(sandbox));

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}

console.log('分段');
ok('短文本不分段', M.splitChunks('陈默，28岁，修锁匠。').length === 1);
const long = Array.from({ length: 80 }, (_, i) => '第' + i + '段：雨巷里没有人，只有水声和远处钟楼的回响。'.repeat(4)).join('\n\n');
const chunks = M.splitChunks(long);
ok('长文本切多段', chunks.length > 1);
ok('每段不超限', chunks.every(c => c.length <= M.FILL_CHUNK * 1.5));
ok('字数不丢', chunks.join('').replace(/\s/g, '').length === long.replace(/\s/g, '').length);
const oneLine = '雨一连下了七天，巷子里的水漫过脚踝。'.repeat(400);
const oc = M.splitChunks(oneLine);
ok('整段无空行也能切', oc.length > 1 && oc.every(c => c.length <= M.FILL_CHUNK));
ok('整段切分不丢字', oc.join('').replace(/\s/g, '').length === oneLine.replace(/\s/g, '').length);

console.log('合并');
const m1 = M.mergeFill(
  { name: '雨巷', npcs: [{ name: '阿菊', role: '卖花', personality: ['嘴硬'], taboo: [{ label: '父亲' }] }], edges: [['a', 'b']] },
  { name: '雨巷花事', npcs: [{ name: '阿菊', goal: '找父亲' }, { name: '陈默', role: '修锁匠' }], edges: [['b', 'a'], ['b', 'c']], items: { mind: 2 } }
);
ok('角色按名字合并不重复', m1.npcs.length === 2);
ok('合并补上 goal', m1.npcs[0].goal === '找父亲');
ok('原有字段不被覆盖', m1.npcs[0].role === '卖花' && m1.npcs[0].personality[0] === '嘴硬');
ok('连线双向去重', m1.edges.length === 2);
ok('名字取更完整的', m1.name === '雨巷花事');

console.log('本地兜底');
const local = M.parseLocal([
  '名称：雨巷的花摊',
  '身份：我叫周野，24岁，替人跑腿。',
  '地点：雨巷、旧钟楼、码头',
  '阿菊，22岁，卖花姑娘，嘴硬心软，父亲的事提不得',
  '雨一连下了七天，巷子里的水漫过脚踝。石板缝里长出水草，晾在门外的衣服永远干不了。',
  '钟楼在子时敲十三下，没人知道为什么。老辈人说那是给不该回来的人听的。',
  '这条巷子十年前有过一场大火，烧掉了半条街，如今墙上还留着焦黑的印子，',
  '下雨天走过还能闻到烟味，所以本地人宁愿绕远路也不从这儿过。'
].join('\n'));
ok('认出卡名', local.name === '雨巷的花摊');
ok('认出地点 3 个', local.nodes.length === 3);
ok('自然行认出角色', local.npcs.length === 1 && local.npcs[0].name === '阿菊');
ok('角色带上年龄职业', /22岁/.test(local.npcs[0].role) && /卖花/.test(local.npcs[0].role));
ok('剩余长文进世界书', Array.isArray(local.worldBook) && local.worldBook.length >= 1);

console.log('\n' + pass + ' 通过，' + fail + ' 失败');
process.exit(fail ? 1 : 0);
