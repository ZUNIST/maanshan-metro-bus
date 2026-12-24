// 升龙（河内）—海防—海阳—太平—府里—宁平 红河平原中文地名转译引擎（v1 草案）
// 复用嘉定汉越音节表，补充北圻地名音节与六城要地/水系/车站名。
import { SYLLABLES as BASE } from './jd-zh.mjs';

const EXTRA = {
  'vọng': '望', 'đa': '多', 'giấy': '纸', 'đống': '栋', 'kiếm': '剑', 'hoàn': '还', 'trưng': '征',
  'đình': '亭', 'ngọc': '玉', 'trúc': '竹', 'thăng': '升', 'phố': '铺', 'lò': '炉', 'hỏa': '火',
  'nhật': '日', 'chương': '章', 'phòng': '防', 'phúc': '福', 'phủ': '府', 'lý': '里', 'hoa': '华',
  'lư': '闾', 'định': '定', 'thụy': '瑞', 'lãng': '朗', 'bảo': '保', 'vì': '维', 'tường': '祥',
  'lạc': '乐', 'mê': '麋', 'sóc': '朔', 'chí': '至', 'tín': '信', 'xuyên': '川', 'ứng': '应',
  'phượng': '凤', 'hoài': '怀', 'thất': '室', 'oai': '威', 'đan': '丹', 'tây': '西', 'đông': '东',
  'nam': '南', 'bắc': '北', 'thái': '泰', 'bình': '平', 'hưng': '兴', 'yên': '安', 'hải': '海',
  'dương': '阳', 'ninh': '宁', 'mỹ': '美', 'đức': '德', 'thanh': '清', 'trì': '池', 'thường': '常',
  'phú': '富', 'vinh': '荣', 'bà': '婆', 'đồ': '涂', 'nguyên': '原', 'kiến': '建', 'tiên': '仙',
  'vĩnh': '永', 'cát': '吉', 'quốc': '国', 'thạch': '石', 'hà': '河', 'sơn': '山', 'thủy': '水',
  'chí': '至', 'linh': '灵', 'kẻ': '价', 'giao': '交', 'thủy': '水', 'hậu': '后', 'nghĩa': '义',
  'thuận': '顺', 'thành': '成', 'quế': '桂', 'võ': '武', 'du': '游', 'phong': '丰', 'gia': '嘉',
  'lương': '良', 'tài': '才', 'văn': '文', 'lâm': '林', 'yên': '安', 'khoái': '快', 'châu': '州',
  'kim': '金', 'động': '洞', 'ân': '恩', 'thi': '施', 'lữ': '吕', 'phù': '扶', 'cừ': '渠',
  'hạ': '下', 'long': '龙', 'biên': '边', 'gia': '嘉', 'lâm': '林', 'đức': '德', 'thắng': '胜',
  'văn': '文', 'giang': '江', 'mỹ': '美', 'hào': '豪', 'đông': '东', 'hưng': '兴', 'quỳnh': '琼',
  'phụ': '附', 'tiền': '钱', 'xương': '昌', 'thư': '舒', 'vũ': '武', 'nhân': '仁', 'duy': '维',
  'liêm': '廉', 'bình': '平', 'lục': '陆', 'nho': '儒', 'quan': '关', 'khánh': '庆', 'mô': '模',
  'điệp': '叠', 'lộc': '禄', 'bản': '本', 'ý': '懿', 'trực': '直', 'xuân': '春', 'trường': '长',
  'giao': '交', 'thủy': '水', 'hậu': '后', 'nghĩa': '义', 'hưng': '兴', 'bắc': '北', 'ninh': '宁',
  'từ': '慈', 'sơn': '山', 'thành': '成', 'quế': '桂', 'võ': '武', 'tiên': '仙', 'du': '游',
  'phong': '丰', 'gia': '嘉', 'bình': '平', 'lương': '良', 'tài': '才',
};

export const ADMIN_OVERRIDE = {
  // 省级 / 直辖
  'Hà Nội': '升龙', 'Hải Phòng': '海防', 'Hải Dương': '海阳', 'Thái Bình': '太平',
  'Hà Nam': '河南', 'Ninh Bình': '宁平', 'Nam Định': '南定', 'Bắc Ninh': '北宁',
  'Hưng Yên': '兴安', 'Vĩnh Phúc': '永福',
  // 升龙核心 wards / districts
  'Hoàn Kiếm': '还剑坊', 'Ba Đình': '巴亭坊', 'Tây Hồ': '西湖坊', 'Đống Đa': '栋多坊',
  'Hai Bà Trưng': '二征夫人坊', 'Hoàng Mai': '黄梅坊', 'Thanh Xuân': '青春坊', 'Cầu Giấy': '纸桥坊',
  'Long Biên': '龙编坊', 'Gia Lâm': '嘉林坊', 'Đông Anh': '东英坊', 'Sóc Sơn': '朔山坊',
  'Mê Linh': '麋泠坊', 'Hà Đông': '河东坊', 'Thanh Trì': '青池坊', 'Hoài Đức': '怀德坊',
  'Đan Phượng': '丹凤坊', 'Thạch Thất': '石室坊', 'Quốc Oai': '国威坊', 'Chương Mỹ': '彰美坊',
  'Ứng Hòa': '应和坊', 'Mỹ Đức': '美德坊', 'Thanh Oai': '青威坊', 'Thường Tín': '常信坊',
  'Phú Xuyên': '富川坊', 'Sơn Tây': '山西坊', 'Ba Vì': '巴维坊', 'Bắc Từ Liêm': '北慈廉坊', 'Nam Từ Liêm': '南慈廉坊',
  // 以旧坊社名（2025 合并前 OSM 中仍常见）
  'Hàng Trống': '行鼓坊', 'Hàng Bạc': '行银坊', 'Hàng Đào': '行桃坊', 'Hàng Mã': '行马坊',
  'Hàng Bông': '行绒坊', 'Cửa Đông': '东门坊', 'Lý Thái Tổ': '李太祖坊', 'Tràng Tiền': '长钱坊',
  'Phan Chu Trinh': '潘周桢坊', 'Cửa Nam': '南门坊', 'Điện Biên': '奠边坊', 'Đội Cấn': '队艮坊',
  'Kim Mã': '金马坊', 'Ngọc Hà': '玉河坊', 'Quán Thánh': '观圣坊', 'Trúc Bạch': '竹帛坊',
  'Nhật Tân': '日新坊', 'Quảng An': '广安坊', 'Tứ Liên': '四联坊', 'Yên Phụ': '安阜坊',
  'Bưởi': '柚坊', 'Thụy Khuê': '瑞桂坊', 'Xuân La': '春罗坊', 'Nghĩa Đô': '义都坊',
  'Dịch Vọng': '驿望坊', 'Mai Dịch': '梅驿坊', 'Nghĩa Tân': '义新坊', 'Yên Hòa': '安和坊',
  'Trung Hòa': '中和坊', 'Nhân Chính': '仁政坊', 'Thanh Xuân Trung': '青春中坊', 'Khương Trung': '姜中坊',
  'Khương Mai': '姜梅坊', 'Thượng Đình': '上亭坊', 'Hạ Đình': '下亭坊', 'Kim Giang': '金江坊',
  'Hoàng Liệt': '黄烈坊', 'Lĩnh Nam': '岭南坊', 'Vĩnh Hưng': '永兴坊', 'Yên Sở': '安所坊',
  'Định Công': '定功坊', 'Mai Động': '枚洞坊', 'Tương Mai': '湘梅坊', 'Giáp Bát': '甲八坊',
  'Văn Điển': '文典坊', 'Tứ Hiệp': '四协坊', 'Ngũ Hiệp': '五协坊', 'Thanh Liệt': '清烈坊',
  'Long Biên': '龙编坊', 'Bồ Đề': '菩提坊', 'Giang Biên': '江边坊', 'Việt Hưng': '越兴坊',
  'Phúc Lợi': '福利坊', 'Sài Đồng': '柴同坊', 'Thạch Bàn': '石盘坊', 'Cự Khối': '巨块坊',
  'Yên Viên': '安员坊', 'Đình Xuyên': '亭川坊', 'Ninh Hiệp': '宁协坊', 'Phù Đổng': '扶董坊',
  'Trâu Quỳ': '枣葵坊', 'Bát Tràng': '钵场坊', 'Kim Lan': '金兰坊', 'Văn Đức': '文德坊',
  'Đa Tốn': '多逊坊', 'Kiêu Kỵ': '骄忌坊', 'Cổ Bi': '古碑坊', 'Đặng Xá': '邓舍坊',
  // 海防
  'Thủy Nguyên': '水原坊', 'An Dương': '安阳坊', 'An Lão': '安老坊', 'Kiến Thụy': '建瑞坊',
  'Tiên Lãng': '先朗坊', 'Vĩnh Bảo': '永保坊', 'Đồ Sơn': '涂山坊', 'Cát Hải': '吉海坊',
  'Cát Bà': '吉婆坊', 'Hồng Bàng': '鸿庞坊', 'Ngô Quyền': '吴权坊', 'Lê Chân': '黎真坊',
  'Hải An': '海安坊', 'Kiến An': '建安坊', 'Dương Kinh': '阳京坊',
  // 海阳
  'Chí Linh': '至灵坊', 'Nam Sách': '南策坊', 'Kinh Môn': '荆门坊', 'Kim Thành': '金城坊',
  'Thanh Hà': '清河坊', 'Tứ Kỳ': '四岐坊', 'Gia Lộc': '嘉禄坊', 'Ninh Giang': '宁江坊',
  'Thanh Miện': '青沔坊', 'Bình Giang': '平江坊', 'Cẩm Giàng': '锦江坊',
  // 太平
  'Đông Hưng': '东兴坊', 'Hưng Hà': '兴河坊', 'Quỳnh Phụ': '琼附坊', 'Thái Thụy': '太瑞坊',
  'Tiền Hải': '钱海坊', 'Kiến Xương': '建昌坊', 'Vũ Thư': '武舒坊',
  // 府里 / 河南
  'Phủ Lý': '府里', 'Duy Tiên': '维先坊', 'Kim Bảng': '金榜坊', 'Thanh Liêm': '清廉坊',
  'Bình Lục': '平陆坊', 'Lý Nhân': '李仁坊',
  // 宁平
  'Hoa Lư': '华闾坊', 'Gia Viễn': '嘉远坊', 'Nho Quan': '儒关坊', 'Yên Khánh': '安庆坊',
  'Kim Sơn': '金山坊', 'Yên Mô': '安模坊', 'Tam Điệp': '三叠坊',
  // 南定
  'Mỹ Lộc': '美禄坊', 'Vụ Bản': '务本坊', 'Ý Yên': '懿安坊', 'Nam Trực': '南直坊',
  'Trực Ninh': '直宁坊', 'Xuân Trường': '春长坊', 'Giao Thủy': '胶水坊', 'Hải Hậu': '海后坊',
  'Nghĩa Hưng': '义兴坊',
  // 北宁 / 兴安 / 永福
  'Từ Sơn': '慈山坊', 'Thuận Thành': '顺成坊', 'Quế Võ': '桂武坊', 'Tiên Du': '仙游坊',
  'Yên Phong': '安丰坊', 'Gia Bình': '嘉平坊', 'Lương Tài': '良才坊', 'Văn Giang': '文江坊',
  'Văn Lâm': '文林坊', 'Mỹ Hào': '美豪坊', 'Yên Mỹ': '安美坊', 'Khoái Châu': '快州坊',
  'Kim Động': '金洞坊', 'Ân Thi': '恩施坊', 'Tiên Lữ': '仙吕坊', 'Phù Cừ': '扶渠坊',
  'Vĩnh Yên': '永安坊', 'Phúc Yên': '福安坊', 'Vĩnh Tường': '永祥坊', 'Yên Lạc': '安乐坊',
};

export const STATION_OVERRIDE = {
  'Hà Nội': '升龙总站', 'Long Biên': '龙编站', 'Gia Lâm': '嘉林站', 'Yên Viên': '安员站',
  'Đông Anh': '东英站', 'Hải Phòng': '海防站', 'Hải Dương': '海阳站', 'Phủ Lý': '府里站',
  'Ninh Bình': '宁平站', 'Nam Định': '南定站', 'Bắc Ninh': '北宁站', 'Hưng Yên': '兴安站',
  'Vĩnh Yên': '永安站', 'Sơn Tây': '山西站', 'Giáp Bát': '甲八站', 'Văn Điển': '文典站',
  'Thường Tín': '常信站', 'Phú Xuyên': '富川站', 'Cẩm Giàng': '锦江站', 'Phú Thái': '富泰站',
  'Thượng Lý': '上里站', 'Nam Hải': '南海站', 'Hải Dương Ga': '海阳站',
};

export const AIRPORT_OVERRIDE = {
  'Sân bay Quốc tế Nội Bài': '嘉隆国际机场', 'Sân bay Nội Bài': '嘉隆国际机场',
  'Cảng hàng không quốc tế Nội Bài': '嘉隆国际机场', 'Sân bay quốc tế Cát Bi': '吉碑国际机场',
  'Cảng hàng không quốc tế Cát Bi': '吉碑国际机场', 'Sân bay Cát Bi': '吉碑国际机场',
};

export const WATER_OVERRIDE = {
  'Sông Hồng': '珥河', 'Sông Hồng Hà': '珥河', 'Sông Đuống': '天德江',
  'Sông Thái Bình': '太平江', 'Sông Đáy': '底江', 'Sông Luộc': '陆江',
  'Sông Nhuệ': '润江', 'Sông Tô Lịch': '苏历江', 'Sông Cầu': '求江',
  'Sông Cà Lồ': '歌卢江', 'Sông Cấm': '禁江', 'Sông Lạch Tray': '沥柴江',
  'Sông Văn Úc': '文澳江', 'Sông Kinh Thầy': '荆柴江', 'Sông Chanh': '争江',
  'Hồ Hoàn Kiếm': '还剑湖', 'Hồ Gươm': '还剑湖', 'Hồ Tây': '西湖',
  'Hồ Trúc Bạch': '竹帛湖', 'Hồ Bảy Mẫu': '七亩湖', 'Hồ Thiền Quang': '禅光湖',
  'Hồ Linh Đàm': '灵潭', 'Hồ Yên Sở': '安所湖', 'Hồ Đống Đa': '栋多湖',
  'Hồ Cầu Giấy': '纸桥湖', 'Hồ Giảng Võ': '讲武湖', 'Hồ Thành Công': '成功湖',
  'Hồ Bán Nguyệt': '半月湖', 'Hồ Văn Quán': '文馆湖',
};

export const ROAD_OVERRIDE = {
  'Đường sắt': '铁道', 'Đường sắt Bắc Nam': '北南铁路', 'Đường sắt Hà Nội - Hải Phòng': '升龙—海防铁路',
  'Phố Tràng Tiền': '长钱街', 'Phố Hàng Bài': '行牌街', 'Phố Hàng Ngang': '横街', 'Phố Hàng Đào': '行桃街',
  'Phố Hàng Bạc': '行银街', 'Phố Hàng Bông': '行绒街', 'Phố Hàng Mã': '行马街', 'Phố Hàng Gai': '行街',
  'Phố Đinh Tiên Hoàng': '丁先皇街', 'Phố Lê Thái Tổ': '李太祖街', 'Phố Lý Thường Kiệt': '李常杰街',
  'Phố Trần Hưng Đạo': '陈兴道街', 'Phố Hai Bà Trưng': '二征夫人街', 'Phố Nguyễn Du': '阮攸街',
  'Đường Giải Phóng': '解放路', 'Đường Trường Chinh': '长征路', 'Đường Nguyễn Trãi': '阮廌路',
  'Đường Nguyễn Văn Cừ': '阮文渠路', 'Đường Nguyễn Văn Huyên': '阮文暄路', 'Đường Xuân Thủy': '春水路',
  'Đường Phạm Văn Đồng': '范文同路', 'Đường Võ Chí Công': '武志公路', 'Đường Láng': '朗路',
  'Đường Cầu Giấy': '纸桥路', 'Đường Kim Mã': '金马路', 'Đường Đội Cấn': '队艮路',
  'Đường Hoàng Quốc Việt': '黄国越路', 'Đường Nguyễn Chí Thanh': '阮志清路', 'Đường Lê Duẩn': '黎笋路',
  'Đường Đại Cồ Việt': '大瞿越路', 'Đường Bạch Đằng': '白藤路', 'Đường Trần Quang Khải': '陈光启路',
  'Đường Yên Phụ': '安阜路', 'Đường Nghi Tàm': '宜潭路', 'Đường Âu Cơ': '瓯姬路',
  'Đường Lạc Long Quân': '雒龙君路', 'Đường Võ Nguyên Giáp': '武元甲路', 'Đường Nhật Tân': '日新路',
  'Đường Vành đai 3': '三环路', 'Đường Vành đai 2': '二环路', 'Đường Vành đai 2,5': '二点五环路',
  'Quốc lộ 5': '五号国道', 'Quốc lộ 1A': '一号国道', 'Cao tốc Hà Nội - Hải Phòng': '升龙—海防高速',
  'Đường Hồ Chí Minh': '南北大道', 'Hồ Chí Minh': '南北大道',
};

const SYLLABLES = Object.assign({}, BASE, EXTRA);

const PREFIX_TYPE = [
  [/^Phường\s+/i, '', '坊'], [/^Xã\s+/i, '', '社'], [/^Thị trấn\s+/i, '', '镇'],
  [/^Thị xã\s+/i, '', '镇'], [/^Quận\s+/i, '', '郡'], [/^Huyện\s+/i, '', '县'],
  [/^Thành phố\s+/i, '', '市'], [/^Đường\s+/i, '', '路'], [/^Đại lộ\s+/i, '', '大道'],
  [/^Cầu\s+/i, '', '桥'], [/^Kênh\s+/i, '', '涌'], [/^Sông\s+/i, '', '江'],
  [/^Hồ\s+/i, '', '湖'], [/^Chợ\s+/i, '', '市'], [/^Ga\s+/i, '', '站'],
];
const NOISE_RE = /^(Hẻm|Ngõ|Ngách|Khu phố|Tổ|Ấp|Lô|Block|Zone|Cluster|Phase|Đường số|Đường nhánh|Đường nội bộ|Đường D\d|Đường N\d|Unnamed|No name|KDC|Khu đô thị|Khu công nghiệp)\b/i;

const stripPrefix = function (raw) {
  let body = raw, suffix = '';
  for (const [re, _pre, suf] of PREFIX_TYPE) if (re.test(body)) { body = body.replace(re, '').trim(); suffix = suf; break; }
  return { body: body, suffix: suffix };
};

export function translateName(raw, kind = 'place') {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s) return '';
  const ex = stripPrefix(s);
  // 人工要地词典优先（含带前缀写法与裸名）
  if (kind === 'station' && (STATION_OVERRIDE[s] || STATION_OVERRIDE[ex.body])) return STATION_OVERRIDE[s] || STATION_OVERRIDE[ex.body];
  if (kind === 'airport' && (AIRPORT_OVERRIDE[s] || AIRPORT_OVERRIDE[ex.body])) return AIRPORT_OVERRIDE[s] || AIRPORT_OVERRIDE[ex.body];
  if (kind === 'water' && (WATER_OVERRIDE[s] || WATER_OVERRIDE[ex.body])) return WATER_OVERRIDE[s] || WATER_OVERRIDE[ex.body];
  if (kind === 'road' && (ROAD_OVERRIDE[s] || ROAD_OVERRIDE[ex.body])) return ROAD_OVERRIDE[s] || ROAD_OVERRIDE[ex.body];
  if (ADMIN_OVERRIDE[s]) return ADMIN_OVERRIDE[s];
  if (ADMIN_OVERRIDE[ex.body]) {
    const nm = ADMIN_OVERRIDE[ex.body];
    if (kind === 'water') return nm.replace(/(坊|社|镇|郡|县|市)$/, '') + (ex.suffix || '');
    if ((kind === 'admin' || kind === 'place') && /坊$|社$|镇$|郡$|县$|市$/.test(nm)) return nm;
    return nm + (ex.suffix && ex.suffix !== '市' ? ex.suffix : '');
  }
  if (STATION_OVERRIDE[s]) return STATION_OVERRIDE[s];
  if (AIRPORT_OVERRIDE[s]) return AIRPORT_OVERRIDE[s];
  if (WATER_OVERRIDE[s]) return WATER_OVERRIDE[s];
  if (ROAD_OVERRIDE[s]) return ROAD_OVERRIDE[s];
  if (NOISE_RE.test(s)) return '';

  const body = ex.body, suffix = ex.suffix;
  if (!body || /^\d+$/.test(body)) return '';
  const words = body.replace(/[-–—]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 8) return '';
  const zh = [];
  for (const w of words) {
    const k = w.toLowerCase();
    if (SYLLABLES[k]) zh.push(SYLLABLES[k]);
    else if (/^\d+[A-Za-z]?$/.test(w)) zh.push(w);
    else return '';
  }
  const res = zh.join('');
  if (!res) return '';
  if (suffix && !res.endsWith(suffix)) {
    if (suffix === '坊' && res.length >= 3) return res;
    if (suffix === '社' && res.length >= 3) return res;
    return res + suffix;
  }
  return res;
}
