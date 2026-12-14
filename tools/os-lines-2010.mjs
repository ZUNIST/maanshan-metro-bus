// 京阪神 2010 年 4 月的铁路：运营主体 + 线路 + 真实站序（站序与线形都来自 OpenStreetMap 的线路名 way）。
// ways 是 OSM 里属于这条线的 way 名字（线名按日本铁路的习惯写在 way.name 上），按名字取线形后，
// 沿线把车站点投影排序，就得到真实站序；from/to 用站名截取区间（同一条物理线路被拆成多条营业线时用）。
// 站名用各公司自己的叫法：同名即同一座车站（引擎按「同名 + 同址」合并），不同公司各自设闸的站名不同，自然分成两座。

export const COMPANIES = [
  { key: 'jrwest', name: 'JR 西日本', color: '#0072bc' },
  { key: 'osakametro', name: '大阪市交通局', color: '#e5171f' },
  { key: 'kobecity', name: '神户市交通局', color: '#00ae8e' },
  { key: 'kyotocity', name: '京都市交通局', color: '#3cb371' },
  { key: 'hankyu', name: '阪急电铁', color: '#8b1e41' },
  { key: 'hanshin', name: '阪神电铁', color: '#0a2f6b' },
  { key: 'keihan', name: '京阪电铁', color: '#009944' },
  { key: 'kintetsu', name: '近畿日本铁道', color: '#c8102e' },
  { key: 'nankai', name: '南海电铁', color: '#0f7a3d' },
  { key: 'sanyo', name: '山阳电铁', color: '#b21e2b' },
  { key: 'shintetsu', name: '神户电铁', color: '#d0021b' },
  { key: 'nose', name: '能势电铁', color: '#451c1d' },
  { key: 'hokushin', name: '北大阪急行', color: '#1d9e75' },
  { key: 'osakamono', name: '大阪单轨', color: '#d4537e' },
  { key: 'kobeshin', name: '神户新交通', color: '#3573bd' },
  { key: 'senboku', name: '泉北高速铁道', color: '#9bb43b' },
  { key: 'hankai', name: '阪堺电气轨道', color: '#854f0b' },
  { key: 'keifuku', name: '京福电铁', color: '#b8193f' },
  { key: 'eizan', name: '叡山电铁', color: '#d91235' },
  { key: 'wakayama', name: '和歌山电铁', color: '#639922' },
  { key: 'mizuma', name: '水间铁道', color: '#ba7517' },
];

// 跨公司换乘协议（0 直通 / 1 一票 / 2 出站 / 3 不通）。没列出的公司对一律 2（出站换乘）：
// 日本各家公司闸机分开，除直通运转外都要出闸再进闸。
export const CO_TIER = [
  ['osakametro', 'hokushin', 0],   // 御堂筋线直通北大阪急行
  ['osakametro', 'kintetsu', 0],   // 中央线直通近铁けいはんな线
  ['hankyu', 'osakametro', 0],     // 阪急千里线直通地铁堺筋线
  ['hanshin', 'kintetsu', 0],      // 阪神难波线直通近铁奈良线
  ['keihan', 'kyotocity', 0],      // 京阪京津线直通地铁东西线
  ['kintetsu', 'kyotocity', 0],    // 近铁京都线直通地铁乌丸线
  ['hankyu', 'kobecity', 0],       // 阪急神户线直通神户市营（新开地—西神）
  ['hanshin', 'sanyo', 0],         // 阪神—山阳直通特急
];

export const LINES = [
  // ---------------- JR 西日本 ----------------
  { co: 'jrwest', name: 'JR 京都线', color: '#0072bc', type: 'surface', ways: ['東海道本線'], from: '京都', to: '大阪', big: ['京都', '大阪', '新大阪', '高槻'] },
  { co: 'jrwest', name: 'JR 神户线', color: '#1e3a8a', type: 'surface', ways: ['東海道本線'], from: '大阪', to: '神戸', big: ['大阪', '尼崎', '神戸', '三ノ宮'] },
  { co: 'jrwest', name: 'JR 山阳线', color: '#65a30d', type: 'surface', stops: ['神戸','兵庫','鷹取','須磨海浜公園','須磨','塩屋','垂水','舞子','朝霧','明石','西明石'], ways: ['山陽本線'], from: '神戸', big: ['神戸', '明石', '西明石'], avoid: '大阪' },
  { co: 'jrwest', name: 'JR 琵琶湖线', color: '#06b6d4', type: 'surface', ways: ['東海道本線'], from: '京都', big: ['京都', '草津'], avoid: '大阪' },
  { co: 'jrwest', name: 'JR 湖西线', color: '#60a5fa', type: 'surface', ways: ['JR湖西線'], from: '京都', big: ['京都', '堅田'], avoid: '大阪' },
  { co: 'jrwest', name: 'JR 奈良线', color: '#ba7c31', type: 'surface', stops: ['京都','東福寺','稲荷','JR藤森','桃山','六地蔵','木幡','黄檗','宇治','JR小倉','新田','城陽','長池','山城青谷','山城多賀','玉水','棚倉','上狛','木津','平城山','奈良'], ways: ['JR奈良線'], from: '京都', to: '奈良', big: ['京都', '宇治', '奈良'] },
  { co: 'jrwest', name: '学研都市线', color: '#e11d74', type: 'surface', ways: ['片町線', 'JR学研都市線（片町線）', 'JR片町線'], from: '京橋', to: '木津', big: ['京橋', '四条畷', '木津'] },
  { co: 'jrwest', name: 'JR 东西线', color: '#9333ea', type: 'underground', ways: ['JR東西線'], from: '京橋', to: '尼崎', big: ['京橋', '北新地', '尼崎'] },
  { co: 'jrwest', name: '大和路线', color: '#02ad73', type: 'surface', stops: ['加茂','木津','平城山','奈良','郡山','大和小泉','法隆寺','王寺','三郷','河内堅上','高井田','柏原','志紀','八尾','久宝寺','加美','東部市場前','天王寺','新今宮','今宮','JR難波'], ways: ['JR大和路線(関西本線)', 'JR関西線(関西本線)'], from: 'JR難波', to: '加茂', big: ['JR難波', '天王寺', '王寺', '奈良'] },
  { co: 'jrwest', name: 'JR 阪和线', color: '#f59e0b', type: 'surface', ways: ['JR阪和線'], from: '天王寺', to: '和歌山', big: ['天王寺', '堺市', '鳳', '和歌山'] },
  { co: 'jrwest', name: '阪和线东羽衣支线', color: '#d946ef', type: 'surface', ways: ['JR阪和線東羽衣支線'], from: '鳳', to: '東羽衣' },
  { co: 'jrwest', name: 'JR 大阪东线', color: '#447694', type: 'surface', ways: ['おおさか東線', 'JRおおさか東線'], from: '大阪', to: '久宝寺', big: ['大阪', '久宝寺'] },
  { co: 'jrwest', name: '大阪环状线', color: '#e80000', type: 'elevated', loop: true, ways: ['大阪環状線', 'JR大阪環状線'], big: ['大阪', '京橋', '天王寺', '新今宮', '鶴橋'] },
  { co: 'jrwest', name: 'JR 樱岛线', color: '#fb7185', type: 'surface', ways: ['桜島線（JRゆめ咲線）', 'JRゆめ咲線（桜島線）', 'JRゆめ咲線（JR桜島線）'], from: '西九条', to: '桜島' },
  { co: 'jrwest', name: 'JR 嵯峨野线', color: '#6366f1', type: 'surface', ways: ['JR山陰線', '山陰本線'], from: '京都', to: '園部', big: ['京都', '嵯峨嵐山', '園部'], avoid: '大阪' },
  { co: 'jrwest', name: 'JR 宝塚线', color: '#ea580c', type: 'surface', ways: ['JR福知山線', '福知山線'], from: '大阪', to: '篠山口', big: ['大阪', '尼崎', '宝塚'] },
  { co: 'jrwest', name: 'JR 关西机场线', color: '#0f766e', type: 'surface', ways: ['JR関西空港線'], from: '日根野', to: '関西空港' },
  { co: 'jrwest', name: 'JR 和歌山线', color: '#ca8a04', type: 'surface', stops: ['王寺','畠田','志都美','香芝','JR五位堂','高田','大和新庄','御所','玉手','掖上','吉野口','北宇智','五条','大和二見','隅田','下兵庫','橋本','紀伊山田','高野口','中飯降','妙寺','大谷','笠田','西笠田','名手','粉河','紀伊長田','打田','下井阪','岩出','船戸','紀伊小倉','布施屋','千旦','田井ノ瀬','和歌山'], ways: ['JR和歌山線'], from: '王寺', to: '和歌山', big: ['王寺', '高田', '和歌山'] },
  { co: 'jrwest', name: 'JR 樱井线', color: '#991b1b', type: 'surface', ways: ['JR万葉まほろば線(桜井線)'], from: '奈良', to: '高田', big: ['奈良', '天理', '桜井', '高田'] },
  // 纪势本线从和歌山市经纪和、和歌山往南沿海走：宮前、紀三井寺、黒江、海南。
  // 原先的站序把貴志川線的竈山/岡崎前/吉礼/伊太祈曽/山東/大池遊園/貴志 当成了纪势线的站，
  // 线路为了够到这些站会在紀三井寺南边掉头折返 2.8 km，看起来就是「和歌山地区线路是乱的」。
  { co: 'jrwest', name: 'JR 纪势线', color: '#94a3b8', type: 'surface', stops: ['和歌山市','紀和','和歌山','宮前','紀三井寺','黒江','海南'], ways: ['JR紀勢線'], from: '和歌山市', to: '海南', big: ['和歌山', '和歌山市'], avoid: '大阪' },
  { co: 'jrwest', name: '和田岬线', color: '#3f6212', type: 'surface', ways: ['山陽本線（和田岬線）'], from: '兵庫', to: '和田岬' },

  // ---------------- 大阪市交通局（大阪市营地下鉄） ----------------
  { co: 'osakametro', name: '御堂筋线', color: '#e5171f', type: 'underground', ways: ['Osaka Metro御堂筋線'], from: '江坂', to: 'なかもず', big: ['梅田', 'なんば', '天王寺', '新大阪'] },
  { co: 'osakametro', name: '谷町线', color: '#522886', type: 'underground', ways: ['Osaka Metro谷町線', '大阪市営地下鉄谷町線'], big: ['東梅田', '天満橋', '天王寺'] },
  { co: 'osakametro', name: '四桥线', color: '#0078ba', type: 'underground', ways: ['Osaka Metro四つ橋線'], big: ['西梅田', '難波'] },
  { co: 'osakametro', name: '中央线', color: '#019a66', type: 'underground', ways: ['Osaka Metro中央線', '大阪市営地下鉄中央線'], from: 'コスモスクエア', to: '長田', big: ['本町', '森ノ宮'] },
  { co: 'osakametro', name: '千日前线', color: '#e44d93', type: 'underground', ways: ['Osaka Metro千日前線'], big: ['難波', '鶴橋'] },
  { co: 'osakametro', name: '堺筋线', color: '#814721', type: 'underground', ways: ['Osaka Metro堺筋線'], from: '天神橋筋六丁目', to: '天下茶屋', big: ['天神橋筋六丁目', '日本橋'] },
  { co: 'osakametro', name: '长堀鹤见绿地线', color: '#a9cc51', type: 'underground', ways: ['Osaka Metro長堀鶴見緑地線'], big: ['心斎橋', '京橋'] },
  { co: 'osakametro', name: '南港港城线', sys: 'lrt', color: '#00a0de', type: 'elevated', ways: ['Osaka Metroニュートラム', 'Osaka Metro南港ポートタウン線'] },
  { co: 'osakametro', name: '今里筋线', color: '#ee7b1a', type: 'underground', ways: ['Osaka Metro今里筋線'] },

  // ---------------- 神户市交通局 ----------------
  { co: 'kobecity', name: '西神·山手线', color: '#00a040', type: 'underground', ways: ['神戸市営地下鉄西神・山手線'], from: '西神中央', to: '新神戸', big: ['三宮', '新長田', '新神戸'] },
  { co: 'kobecity', name: '海岸线', color: '#0f6cb0', type: 'underground', ways: ['神戸市営地下鉄海岸線'], big: ['三宮・花時計前', '新長田'] },

  // ---------------- 京都市交通局 ----------------
  { co: 'kyotocity', name: '乌丸线', color: '#00a0e9', type: 'underground', ways: ['京都市営地下鉄烏丸線'], from: '国際会館', to: '竹田', big: ['京都', '四条', '烏丸御池'] },
  { co: 'kyotocity', name: '东西线', color: '#e60012', type: 'underground', ways: ['京都市営地下鉄東西線'], from: '六地蔵', to: '太秦天神川', big: ['三条京阪', '烏丸御池', '山科'] },

  // ---------------- 阪急电铁 ----------------
  { co: 'hankyu', name: '神户线', color: '#0d6fb8', type: 'surface', ways: ['阪急電鉄神戸線'], from: '大阪梅田', to: '神戸三宮', big: ['大阪梅田', '西宮北口', '神戸三宮'] },
  { co: 'hankyu', name: '宝塚线', color: '#f26627', type: 'surface', ways: ['阪急電鉄宝塚線', '阪急電鉄宝塚本線'], from: '大阪梅田', to: '宝塚', big: ['大阪梅田', '宝塚'] },
  { co: 'hankyu', name: '京都线', color: '#21ab36', type: 'surface', ways: ['阪急電鉄京都線', '阪急京都線'], from: '大阪梅田', to: '京都河原町', big: ['大阪梅田', '高槻市', '桂', '京都河原町'] },
  { co: 'hankyu', name: '千里线', color: '#21ab36', type: 'surface', ways: ['阪急電鉄千里線'], from: '天神橋筋六丁目', to: '北千里', big: ['天神橋筋六丁目', '北千里'] },
  { co: 'hankyu', name: '岚山线', color: '#31b781', type: 'surface', ways: ['阪急電鉄嵐山線'], from: '桂', to: '嵐山' },
  { co: 'hankyu', name: '甲阳线', color: '#007ac4', type: 'surface', ways: ['阪急電鉄甲陽線'], from: '夙川', to: '甲陽園' },
  { co: 'hankyu', name: '今津线', color: '#007ac4', type: 'surface', stops: ['宝塚','宝塚南口','逆瀬川','小林','仁川','甲東園','門戸厄神','西宮北口','阪神国道','今津'], ways: ['阪急電鉄今津線'], from: '宝塚', to: '今津', big: ['西宮北口', '宝塚'] },
  { co: 'hankyu', name: '伊丹线', color: '#007ac4', type: 'surface', ways: ['阪急電鉄伊丹線'], from: '塚口', to: '伊丹' },
  // 阪急箕面线站序是 石桥阪大前 → 桜井 → 牧落 → 箕面（原先 牧落/桜井 写反，线在站台上折返）
  { co: 'hankyu', name: '箕面线', color: '#f26627', type: 'surface', stops: ['石橋阪大前','桜井','牧落','箕面'], ways: ['阪急電鉄箕面線'], from: '石橋阪大前', to: '箕面' },
  // 神户高速线（阪急直通）没有元町：元町是阪神本线的站，混进来会让线路在元町处向东折回
  { co: 'hankyu', name: '神户高速线', color: '#0000ff', type: 'underground', stops: ['神戸三宮','花隈','西元町','高速神戸','新開地'], ways: ['阪急電鉄神戸高速線'], from: '神戸三宮', to: '新開地' },

  // ---------------- 阪神电铁 ----------------
  { co: 'hanshin', name: '本线', color: '#0a2f6b', type: 'surface', ways: ['阪神電気鉄道本線'], from: '大阪梅田', to: '元町', big: ['大阪梅田', '尼崎', '甲子園', '神戸三宮'] },
  { co: 'hanshin', name: '难波线', color: '#0a2f6b', type: 'surface', ways: ['阪神電気鉄道なんば線'], from: '大阪難波', to: '尼崎', big: ['大阪難波', '尼崎'] },
  { co: 'hanshin', name: '武库川线', color: '#0a2f6b', type: 'surface', stops: ['武庫川','東鳴尾','洲先','武庫川団地前'], ways: ['阪神電気鉄道武庫川線'], from: '武庫川', to: '武庫川団地前' },
  { co: 'hanshin', name: '神户高速线', color: '#0a2f6b', type: 'underground', stops: ['元町','西元町','高速神戸','新開地','大開','高速長田','西代'], ways: ['阪神電気鉄道神戸高速線'], from: '元町', to: '西代', big: ['新開地', '高速神戸'] },

  // ---------------- 京阪电铁 ----------------
  { co: 'keihan', name: '本线', color: '#009944', type: 'surface', exclude: ['大阪城北詰'], ways: ['京阪電気鉄道京阪本線'], from: '淀屋橋', to: '三条', big: ['京橋', '枚方市', '三条'] },
  { co: 'keihan', name: '鸭东线', color: '#009944', type: 'surface', ways: ['京阪電気鉄道鴨東線'], from: '三条', to: '出町柳' },
  { co: 'keihan', name: '中之岛线', color: '#009944', type: 'underground', stops: ['中之島','渡辺橋','大江橋','なにわ橋','天満橋'], ways: ['京阪電気鉄道中之島線'], from: '中之島', to: '天満橋' },
  { co: 'keihan', name: '宇治线', color: '#5ba094', type: 'surface', stops: ['中書島','観月橋','桃山南口','六地蔵','木幡','黄檗','三室戸','宇治'], ways: ['京阪電気鉄道宇治線'], from: '中書島', to: '宇治' },
  { co: 'keihan', name: '交野线', color: '#5ba094', type: 'surface', stops: ['枚方市','宮之阪','星ヶ丘','村野','郡津','交野市','河内森','私市'], ways: ['京阪電気鉄道交野線'], from: '枚方市', to: '私市' },
  { co: 'keihan', name: '京津线', sys: 'tram', color: '#009944', type: 'surface', stops: ['びわ湖浜大津','上栄町','大谷','追分','京阪山科','御陵'], ways: ['京阪電気鉄道京津線'], from: 'びわ湖浜大津', to: '御陵' },
  { co: 'keihan', name: '石山坂本线', sys: 'tram', color: '#009944', type: 'surface', stops: ['石山寺','唐橋前','京阪石山','粟津','瓦ヶ浜','中ノ庄','錦','石場','島ノ関','びわ湖浜大津','三井寺','大津市役所前','京阪大津京','近江神宮前','穴太','松ノ馬場','坂本比叡山口'], ways: ['京阪電気鉄道石山坂本線', '石山坂本線'], from: '石山寺', to: '坂本' },

  // ---------------- 近畿日本铁道 ----------------
  { co: 'kintetsu', name: '难波线', color: '#c8102e', type: 'underground', ways: ['近畿日本鉄道難波線'], from: '大阪難波', to: '大阪上本町' },
  { co: 'kintetsu', name: '奈良线', color: '#c8102e', type: 'surface', ways: ['近畿日本鉄道奈良線'], from: '布施', to: '近鉄奈良', big: ['鶴橋', '生駒', '近鉄奈良'] },
  { co: 'kintetsu', name: '大阪线', color: '#4694d1', type: 'surface', ways: ['近畿日本鉄道大阪線'], from: '大阪上本町', to: '伊勢中川', big: ['大阪上本町', '鶴橋', '大和八木'] },
  { co: 'kintetsu', name: '京都线', color: '#fab202', type: 'surface', ways: ['近畿日本鉄道京都線'], from: '京都', to: '大和西大寺', big: ['京都', '竹田', '大和西大寺'] },
  { co: 'kintetsu', name: '南大阪线', color: '#028e46', type: 'surface', ways: ['近畿日本鉄道南大阪線'], from: '大阪阿部野橋', to: '橿原神宮前', big: ['大阪阿部野橋', '藤井寺', '橿原神宮前'] },
  { co: 'kintetsu', name: '吉野线', color: '#028e46', type: 'surface', ways: ['近畿日本鉄道吉野線'], from: '橿原神宮前', to: '吉野', big: ['橿原神宮前', '吉野'] },
  { co: 'kintetsu', name: '橿原线', color: '#028e46', type: 'surface', stops: ['大和西大寺','尼ヶ辻','西ノ京','九条','近鉄郡山','筒井','平端','ファミリー公園前','結崎','石見','田原本','笠縫','新ノ口','大和八木','八木西口','畝傍御陵前','橿原神宮前'], ways: ['近畿日本鉄道橿原線'], from: '大和西大寺', to: '橿原神宮前', big: ['大和西大寺', '橿原神宮前'] },
  { co: 'kintetsu', name: 'けいはんな线', color: '#65c03a', type: 'underground', stops: ['長田','荒本','吉田','新石切','生駒','白庭台','学研北生駒','学研奈良登美ヶ丘'], ways: ['近畿日本鉄道けいはんな線'], from: '長田', to: '学研奈良登美ヶ丘', big: ['生駒'] },
  { co: 'kintetsu', name: '天理线', color: '#028e46', type: 'surface', ways: ['近畿日本鉄道天理線'], from: '平端', to: '天理' },
  { co: 'kintetsu', name: '田原本线', color: '#028e46', type: 'surface', stops: ['新王寺','大輪田','佐味田川','池部','箸尾','但馬','黒田','西田原本'], ways: ['近畿日本鉄道田原本線'], from: '新王寺', to: '西田原本' },
  { co: 'kintetsu', name: '生驹线', color: '#028e46', type: 'surface', ways: ['近畿日本鉄道生駒線'], from: '王寺', to: '生駒' },
  { co: 'kintetsu', name: '信贵线', color: '#028e46', type: 'surface', ways: ['近畿日本鉄道信貴線'], from: '河内山本', to: '信貴山口' },
  { co: 'kintetsu', name: '长野线', color: '#028e46', type: 'surface', stops: ['古市','喜志','富田林','富田林西口','川西','滝谷不動','汐ノ宮','河内長野'], ways: ['近畿日本鉄道長野線'], from: '古市', to: '河内長野' },
  { co: 'kintetsu', name: '道明寺线', color: '#028e46', type: 'surface', ways: ['近畿日本鉄道道明寺線'], from: '柏原', to: '道明寺' },
  { co: 'kintetsu', name: '御所线', color: '#028e46', type: 'surface', ways: ['近畿日本鉄道御所線'], from: '尺土', to: '近鉄御所' },

  // ---------------- 南海电铁 ----------------
  { co: 'nankai', name: '本线', color: '#0065af', type: 'surface', ways: ['南海電気鉄道南海本線', '南海本線'], from: '難波', to: '和歌山市', big: ['難波', '新今宮', '堺', '岸和田', '和歌山市'] },
  { co: 'nankai', name: '高野线', color: '#009a41', type: 'surface', ways: ['南海電気鉄道高野線', '南海高野線'], from: '難波', to: '極楽橋', big: ['難波', '新今宮', '天下茶屋', '堺東', '河内長野', '橋本'] },
  { co: 'nankai', name: '空港线', color: '#ff4500', type: 'surface', ways: ['南海電気鉄道空港線'], from: '泉佐野', to: '関西空港' },
  { co: 'nankai', name: '多奈川线', color: '#0065af', type: 'surface', ways: ['南海電気鉄道多奈川線'], from: 'みさき公園', to: '多奈川' },
  { co: 'nankai', name: '加太线', color: '#0065af', type: 'surface', ways: ['南海電気鉄道加太線'], from: '和歌山市', to: '加太' },
  { co: 'nankai', name: '高师浜线', color: '#0065af', type: 'surface', ways: ['南海電気鉄道高師浜線'], from: '羽衣', to: '高師浜' },
  { co: 'nankai', name: '汐见桥线', color: '#009a41', type: 'surface', stops: ['汐見橋','芦原町','木津川','津守','西天下茶屋','岸里玉出'], ways: ['南海電気鉄道汐見橋線', '南海電気鉄道汐見橋線（高野線）'], from: '汐見橋', to: '岸里玉出' },
  { co: 'nankai', name: '和歌山港线', color: '#0065af', type: 'surface', ways: ['南海電気鉄道和歌山港線'], from: '和歌山市', to: '和歌山港' },

  // ---------------- 泉北高速铁道 ----------------
  { co: 'senboku', name: '泉北高速线', color: '#9bb43b', type: 'surface', ways: ['南海泉北線'], from: '中百舌鳥', to: '和泉中央', big: ['中百舌鳥', '和泉中央'] },

  // ---------------- 山阳电铁 ----------------
  { co: 'sanyo', name: '本线', color: '#b21e2b', type: 'surface', ways: ['山陽電気鉄道本線'], from: '西代', big: ['板宿', '山陽明石', '山陽姫路'] },

  // ---------------- 神户电铁 ----------------
  { co: 'shintetsu', name: '有马线', color: '#d0021b', type: 'surface', ways: ['神戸電鉄有馬線'], from: '新開地', to: '有馬温泉', big: ['新開地', '有馬温泉'] },
  { co: 'shintetsu', name: '三田线', color: '#d0021b', type: 'surface', ways: ['神戸電鉄三田線'], from: '有馬口', to: '三田', big: ['三田'] },
  { co: 'shintetsu', name: '粟生线', color: '#d0021b', type: 'surface', ways: ['神戸電鉄粟生線'], from: '鈴蘭台', to: '粟生' },
  { co: 'shintetsu', name: '公园都市线', color: '#d0021b', type: 'surface', stops: ['三田','三田本町','フラワータウン','南ウッディタウン','ウッディタウン中央'], ways: ['神戸電鉄公園都市線'], from: '三田', to: 'ウッディタウン中央' },

  // ---------------- 能势电铁 ----------------
  { co: 'nose', name: '妙见线', color: '#451c1d', type: 'surface', ways: ['能勢電鉄妙見線'], from: '川西能勢口', to: '妙見口' },
  { co: 'nose', name: '日生线', color: '#bd2b3f', type: 'surface', ways: ['能勢電鉄日生線'], from: '山下', to: '日生中央' },

  // ---------------- 北大阪急行 ----------------
  { co: 'hokushin', name: '南北线', color: '#1d9e75', type: 'underground', ways: ['北大阪急行電鉄南北線'], from: '江坂', to: '千里中央' },

  // ---------------- 大阪单轨 ----------------
  { co: 'osakamono', name: '本线', sys: 'mono', color: '#d4537e', type: 'elevated', ways: ['大阪モノレール本線'], from: '大阪空港', to: '門真市', big: ['大阪空港', '万博記念公園', '門真市'] },
  { co: 'osakamono', name: '彩都线', sys: 'mono', color: '#d4537e', type: 'elevated', ways: ['大阪モノレール国際文化公園都市モノレール線'], from: '万博記念公園', to: '彩都西' },

  // ---------------- 神户新交通 ----------------
  { co: 'kobeshin', name: '港岛线', sys: 'lrt', color: '#3573bd', type: 'elevated', ways: ['ポートライナー'], from: '三宮', to: '神戸空港' },
  { co: 'kobeshin', name: '六甲岛线', sys: 'lrt', color: '#3e754e', type: 'elevated', ways: ['六甲ライナー'], from: '住吉', to: 'マリンパーク' },

  // ---------------- 阪堺电气轨道 ----------------
  { co: 'hankai', name: '阪堺线', sys: 'tram', color: '#854f0b', type: 'surface', stops: ['恵美須町','今池','今船','松田町','北天下茶屋','聖天坂','天神ノ森','東玉出','塚西','東粉浜','住吉','住吉鳥居前','細井川','安立町','我孫子道','大和川','高須神社','綾ノ町','神明町','妙国寺前','花田口','大小路','宿院','寺地町','御陵前','東湊','石津北','石津','船尾','浜寺駅前'], ways: ['阪堺電車阪堺線'], from: '恵美須町', to: '浜寺駅前', big: ['恵美須町', '浜寺駅前'] },
  { co: 'hankai', name: '上町线', sys: 'tram', color: '#854f0b', type: 'surface', stops: ['天王寺駅前','阿倍野','松虫','東天下茶屋','北畠','姫松','帝塚山三丁目','帝塚山四丁目','神ノ木','住吉'], ways: ['阪堺電車上町線', '阪堺電車上町線 (Hankai densha Uemachi-sen)'], from: '天王寺駅前', to: '住吉' },

  // ---------------- 京福电铁 ----------------
  { co: 'keifuku', name: '岚山本线', sys: 'tram', color: '#b8193f', type: 'surface', ways: ['京福電気鉄道嵐山本線'], from: '四条大宮', to: '嵐山' },
  { co: 'keifuku', name: '北野线', sys: 'tram', color: '#406681', type: 'surface', ways: ['京福電気鉄道北野線'], from: '北野白梅町', to: '帷子ノ辻' },

  // ---------------- 叡山电铁 ----------------
  { co: 'eizan', name: '叡山本线', color: '#119614', type: 'surface', stops: ['出町柳','元田中','茶山・京都芸術大学','一乗寺','修学院','宝ヶ池','三宅八幡','八瀬比叡山口'], ways: ['叡山電鉄叡山本線'], from: '出町柳', to: '八瀬比叡山口' },
  { co: 'eizan', name: '鞍马线', color: '#d91235', type: 'surface', ways: ['叡山電鉄鞍馬線'], from: '宝ヶ池', to: '鞍馬' },

  // ---------------- 和歌山电铁 ----------------
  { co: 'wakayama', name: '贵志川线', color: '#639922', type: 'surface', ways: ['和歌山電鐵貴志川線'], from: '和歌山', to: '貴志' },

  // ---------------- 水间铁道 ----------------
  { co: 'mizuma', name: '水间线', color: '#ba7517', type: 'surface', ways: ['水間鉄道水間線'], from: '貝塚', to: '水間観音' },

  // ---------------- 嵯峨野观光铁道 ----------------
];
