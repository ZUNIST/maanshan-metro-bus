// 芜湖：行政区划按年份演变（v4.13）。只跑城市生成，不需要交通模型。
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const scope = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout };
scope.window = scope;
vm.createContext(scope);
const html = await readFile(new URL('index.html', root), 'utf8');
for (const [, file] of html.matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(file, root), 'utf8'), scope, { filename: file });
  if (file === 'js/metro.js') break;
}

const { CM } = scope;
CM.useMap('wu');
const city = new CM.City();
city.generate(20000101, 2000);

const adminOf = (id) => {
  const rg = city.regions.find((r) => r.id === id);
  return rg && rg.admin;
};
const at = (y) => { city.applyRegionHistory(y); return y; };

// 2000：芜湖县、繁昌县、南陵县 + 马塘区；无为在巢湖市，江北三镇与沈巷也在巢湖
at(2000);
assert.equal(adminOf('jh_c'), '镜湖区');
assert.equal(adminOf('yj_c'), '马塘区');
assert.equal(adminOf('ss'), '繁昌县');
assert.equal(adminOf('wz'), '芜湖县');
assert.equal(adminOf('ww'), '巢湖市无为县');
assert.equal(adminOf('jj_r'), '巢湖市（无为·和县）');
console.log('ok 2000 归属');

// 2006：新芜并镜湖、马塘改弋江、三山镇设三山区
const fresh06 = city.applyRegionHistory(2006);
assert.equal(adminOf('yj_c'), '弋江区');
assert.equal(adminOf('yj_s'), '弋江区');
assert.equal(adminOf('ss'), '三山区');
assert.equal(adminOf('wz'), '芜湖县');
assert.ok(fresh06.some((c) => c.y === 2006), '2006 的调整应作为新事件返回');
console.log('ok 2006 市区重组');

// 2011：撤销巢湖市，无为与江北三镇、和县沈巷划归芜湖
city.applyRegionHistory(2011);
assert.equal(adminOf('ww'), '无为县');
assert.equal(adminOf('ww_g'), '无为县');
assert.equal(adminOf('ww_r'), '无为县');
assert.equal(adminOf('jj_r'), '鸠江区');
console.log('ok 2011 撤销巢湖市');

// 2019：无为撤县设市
city.applyRegionHistory(2019);
assert.equal(adminOf('ww'), '无为市');
console.log('ok 2019 无为设市');

// 2020：芜湖县→湾沚区、繁昌县→繁昌区、三山并入弋江
city.applyRegionHistory(2020);
assert.equal(adminOf('wz'), '湾沚区');
assert.equal(adminOf('wz_r'), '湾沚区');
assert.equal(adminOf('fc'), '繁昌区');
assert.equal(adminOf('fc_r'), '繁昌区');
assert.equal(adminOf('ss'), '弋江区');
console.log('ok 2020 撤县设区');

// 幂等：同一年再调一次不产生新事件，归属不变
const again = city.applyRegionHistory(2020);
assert.equal(again.length, 0, '同一年重复调用不应再报事件');
assert.equal(adminOf('wz'), '湾沚区');
console.log('ok 幂等');

// 回退年份：从基准重算，回到 2000 的归属（存档回退、看历史年份都不会残留）
city.applyRegionHistory(2000);
assert.equal(adminOf('wz'), '芜湖县');
assert.equal(adminOf('ss'), '繁昌县');
assert.equal(adminOf('ww'), '巢湖市无为县');
console.log('ok 回退');

// 其它地图没有 regime 表，调用应安全返回空
CM.useMap('ms');
const ms = new CM.City();
ms.generate(19800101, 2000);
assert.equal(ms.applyRegionHistory(2020).length, 0, '没有 regime 表的地图返回空');
console.log('ok 其它地图无副作用');

console.log('\n全部通过');
