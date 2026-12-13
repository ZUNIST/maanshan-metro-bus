// 给每条营业线找到 OSM 里对应的 route 关系（站序与线形的权威来源）。
// 打分：终点站对得上 > 是「普通/各駅」> 停车点多；名字里带「・」的跨线直通关系降权（那是一条车跑两条线）。
import { readFileSync, writeFileSync } from 'node:fs';
import { LINES } from './os-lines-2010.mjs';

const CACHE = 'C:/Users/zuni/WorkBuddy/2026-11-15-15-18-24/osm-cache-os/osdata';
const rels = JSON.parse(readFileSync(CACHE + '/routes-body.json', 'utf8')).elements;

const OP = [
  ['西日本旅客鉄道', 'jrwest'], ['JR West', 'jrwest'], ['JR西日本', 'jrwest'], ['アーバンネットワーク', 'jrwest'],
  ['大阪市高速電気軌道', 'osakametro'], ['神戸市交通局', 'kobecity'], ['京都市交通局', 'kyotocity'], ['京都市営地下鉄', 'kyotocity'],
  ['阪急電鉄', 'hankyu'], ['阪神電気鉄道', 'hanshin'], ['京阪電気鉄道', 'keihan'],
  ['近畿日本鉄道', 'kintetsu'], ['Kintetsu Corporation', 'kintetsu'],
  ['南海電気鉄道', 'nankai'], ['南海電鉄', 'nankai'], ['山陽電気鉄道', 'sanyo'],
  ['神戸電鉄', 'shintetsu'], ['神戸新交通', 'kobeshin'], ['北大阪急行電鉄', 'hokushin'],
  ['泉北高速鉄道', 'senboku'], ['大阪モノレール', 'osakamono'], ['阪堺電気軌道', 'hankai'], ['阪堺電車', 'hankai'],
  ['京福電気鉄道', 'keifuku'], ['叡山電鉄', 'eizan'], ['嵯峨野観光鉄道', 'sagano'],
  ['和歌山電鐵', 'wakayama'], ['水間鉄道', 'mizuma'], ['能勢電', 'nose'],
];
const opOf = (t) => {
  const raw = String(t.operator || '') + '|' + String(t.network || '');
  for (const [k, v] of OP) if (raw.includes(k)) return v;
  return null;
};

// 关键词（默认取 way 名去掉运营主体前缀；共用线形与 JR 的营业线手工指定）
const JP = {
  'JR 京都线': ['JR東海道本線', 'JR京都線'],
  'JR 神户线': ['JR神戸線'],
  'JR 山阳线': ['山陽本線'],
  'JR 琵琶湖线': ['JR琵琶湖線'],
  'JR 湖西线': ['JR湖西線'],
  'JR 奈良线': ['JR奈良線'],
  '学研都市线': ['JR片町線'],
  'JR 东西线': ['JR東西線'],
  '大和路线': ['JR大和路線'],
  'JR 阪和线': ['JR阪和線'],
  'JR 大阪东线': ['おおさか東線'],
  '大阪环状线': ['大阪環状線'],
  'JR 樱岛线': ['JR桜島線'],
  'JR 嵯峨野线': ['嵯峨野線'],
  'JR 宝塚线': ['JR宝塚線'],
  'JR 关西机场线': ['JR関西空港線'],
  'JR 和歌山线': ['JR和歌山線'],
  'JR 樱井线': ['JR桜井線'],
  'JR 纪势线': ['紀勢本線'],
  '和田岬线': ['和田岬'],
  '南北线': ['北大阪急行電鉄南北線', '北大阪電鉄南北線'],
  '港岛线': ['ポートライナー'],
  '六甲岛线': ['六甲ライナー'],
  '彩都线': ['彩都'],
  '泉北高速线': ['泉北'],
  '贵志川线': ['貴志川線'],
  '水间线': ['水間鉄道'],
  '嵯峨野观光线': ['嵯峨野観光'],
  '石山坂本线': ['石山坂本線'],
  '京津线': ['京津線'],
  '鸭东线': ['鴨東線'],
  '中之岛线': ['中之島線'],
  '本线': null, '难波线': null, '岚山线': null, '今津线': null, '神户高速线': null,
};
const PREFIX = ['Osaka Metro', 'Osaka Metor', '大阪市営地下鉄', '大阪市交通局', '神戸市営地下鉄', '京都市営地下鉄',
  '阪急電鉄', '阪神電気鉄道', '京阪電気鉄道', '近畿日本鉄道', '南海電気鉄道', '山陽電気鉄道', '神戸電鉄', '能勢電鉄',
  '北大阪急行電鉄', '大阪モノレール', '神戸新交通', '京福電気鉄道', '叡山電鉄', '阪堺電車', '和歌山電鐵', '水間鉄道',
  '嵯峨野観光鉄道', 'JR', '南海'];
const baseName = (w) => { let s = w; for (const p of PREFIX) if (s.startsWith(p)) s = s.slice(p.length); return s; };
const strip = (s) => String(s || '').replace(/駅$/, '').replace(/\s/g, '');

const SPECIFIC = {
  'nankai|本线': ['南海本線'], 'nankai|高野线': ['高野線'], 'nankai|空港线': ['南海空港線'],
  'hankyu|本线': ['阪急電鉄神戸線', '阪急神戸本線'],
  'hankyu|神户线': ['阪急電鉄神戸線', '阪急神戸本線'],
  'hankyu|宝塚线': ['阪急電鉄宝塚本線', '阪急電鉄宝塚線'],
  'hankyu|京都线': ['阪急電鉄京都本線', '阪急京都本線'],
  'hankyu|千里线': ['阪急千里線', '阪急電鉄千里線'],
  'hankyu|甲阳线': ['阪急甲陽線', '阪急電鉄甲陽線'],
  'hankyu|岚山线': ['阪急電鉄嵐山線'], 'hankyu|今津线': ['阪急電鉄今津線'], 'hankyu|宝塚线': ['阪急電鉄宝塚線'],
  'hankyu|伊丹线': ['阪急電鉄伊丹線'],
  'hankyu|箕面线': ['阪急電鉄箕面線'], 'hankyu|甲阳线': ['阪急電鉄甲陽線'], 'hankyu|神户高速线': ['阪急電鉄神戸高速線'],
  'hanshin|本线': ['阪神電気鉄道本線'], 'hanshin|难波线': ['阪神なんば線'], 'hanshin|武库川线': ['阪神電気鉄道武庫川線'],
  'keihan|本线': ['京阪電気鉄道京阪本線'], 'keihan|宇治线': ['京阪宇治線'], 'keihan|交野线': ['京阪電気鉄道交野線'],
  'kintetsu|难波线': ['近畿日本鉄道難波線'], 'kintetsu|奈良线': ['近畿日本鉄道奈良線'], 'kintetsu|大阪线': ['近畿日本鉄道大阪線'],
  'kintetsu|京都线': ['近畿日本鉄道京都線', '近鉄京都線'], 'kintetsu|南大阪线': ['近畿日本鉄道南大阪線'],
  'kintetsu|けいはんな线': ['けいはんな線'], 'kintetsu|天理线': ['近畿日本鉄道天理線'], 'kintetsu|田原本线': ['近畿日本鉄道田原本線'],
  'kintetsu|生驹线': ['近畿日本鉄道生駒線'], 'kintetsu|信贵线': ['近畿日本鉄道信貴線'], 'kintetsu|长野线': ['近畿日本鉄道長野線'],
  'kintetsu|道明寺线': ['近畿日本鉄道道明寺線'], 'kintetsu|御所线': ['近畿日本鉄道御所線'],
  'osakametro|本线': ['御堂筋線'], 'osakametro|南港港城线': ['南港ポートタウン線', 'ニュートラム'], 'sanyo|本线': ['山陽電気鉄道本線'], 'osakamono|本线': ['大阪モノレール本線'],
  'shintetsu|有马线': ['有馬線'], 'shintetsu|三田线': ['有馬・三田線', '神戸電鉄三田線'], 'shintetsu|粟生线': ['神戸電鉄粟生線'],
  'shintetsu|公园都市线': ['公園都市線'],
  'nose|妙见线': ['能勢電鉄妙見線'], 'nose|日生线': ['能勢電鉄日生線'],
  'kobecity|西神·山手线': ['西神・山手線'], 'kobecity|海岸线': ['海岸線'],
  'kyotocity|乌丸线': ['京都市営地下鉄烏丸線'], 'kyotocity|东西线': ['京都市営地下鉄東西線'],
  'hankai|阪堺线': ['阪堺電気軌道阪堺線'], 'hankai|上町线': ['阪堺電気軌道上町線'],
  'keifuku|岚山本线': ['京福電気鉄道嵐山本線'], 'keifuku|北野线': ['京福電気鉄道北野線'],
  'eizan|叡山本线': ['叡山電鉄叡山本線'], 'eizan|鞍马线': ['叡山電鉄鞍馬線'],
};

const out = {}, report = [];
for (const L of LINES) {
  const key = L.co + '|' + L.name;
  let keys = SPECIFIC[key] || JP[L.name];
  if (keys === null || keys === undefined) keys = [baseName(L.ways[0])];
  const want = [strip(L.from), strip(L.to)].filter(Boolean);

  const scored = rels.filter(r => {
    const t = r.tags || {};
    if (opOf(t) !== L.co) return false;
    const nm = String(t.name || '');
    if (!keys.some(k => nm.includes(k))) return false;
    if (/特急|急行|ライナー|回送|ラピート|サザン|こうのとり|はまかぜ|まいづる|はるか|みずほ|こだま|のぞみ|快速|新快速/.test(nm) && !/普通|各駅/.test(nm)) return false;
    const stops = (r.members || []).filter(m => m.type === 'node' && m.role === 'stop').length;
    return stops >= 2;
  }).map(r => {
    const t = r.tags || {};
    const stops = (r.members || []).filter(m => m.type === 'node' && m.role === 'stop').length;
    const ends = [strip(t.from), strip(t.to)];
    let endHit = 0;
    for (const w of want) if (ends.includes(w)) endHit++;
    let s = endHit * 1000 + (want.length ? 0 : 0) + (r.tags && /普通|各駅/.test(String(t.name)) ? 100 : 0) + stops;
    if (/・|;/.test(String(t.name))) s -= 500;              // 跨线直通：一条车跑两条线
    if (String(t.name).includes('直通')) s -= 300;
    return { id: r.id, name: t.name, stops, s };
  }).sort((a, b) => b.s - a.s);

  out[key] = scored.slice(0, 2).map(c => c.id);
  report.push({ L, key, pick: scored[0] || null, n: scored.length });
}

let miss = 0;
for (const r of report) {
  if (!r.pick) { miss++; console.log('✗', r.L.co.padEnd(10), r.L.name.padEnd(14), '无关系'); continue; }
  console.log('  ' + r.L.co.padEnd(10), r.L.name.padEnd(14), String(r.pick.stops).padStart(3) + ' 站', '#' + r.pick.id,
    String(r.pick.name).slice(0, 44));
}
console.log('缺关系', miss, '/', LINES.length);
writeFileSync(CACHE + '/line-rels.json', JSON.stringify(out, null, 1), 'utf8');
