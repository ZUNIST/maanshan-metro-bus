'use strict';
// Fixed regional rail concessions. Physical alignments are simplified; the same
// routes feed passenger assignment before and after a concession is signed.
(function (CM) {
  const R = CM.BerlinRail = {};
  const east = { id:'east', name:'九广铁路／东铁线', from:1970, color:'#648ab1', start:4, max:12, fee:40, entry:600, share:0.08, speed:100, stations:[
    ['尖沙咀总站',22.2941,114.1703,1910,1975], ['红磡',22.3028,114.1817,1975],
    ['旺角东',22.3222,114.1721], ['九龙塘',22.3371,114.1761],
    ['大围',22.3727,114.1788,1983], ['沙田',22.3833,114.1877],
    ['火炭',22.395,114.198,1985], ['大学',22.413,114.210],
    ['大埔墟',22.4446,114.1708], ['太和',22.4512,114.161,1989],
    ['粉岭',22.492,114.138], ['上水',22.501,114.128], ['罗湖',22.527,114.113],
  ]};
  const jin = { id:'jin', name:'金山铁路', from:2012, month:9, color:'#8e6c40', start:2, max:4, fee:75, entry:1800, speed:160, stations:[
    ['上海南站',31.1553,121.4266], ['莘庄',31.111,121.385,2025],
    ['春申',31.091,121.355], ['新桥',31.061,121.307], ['车墩',31.007,121.313],
    ['叶榭',30.942,121.318], ['亭林',30.890,121.344], ['金山园区',30.826,121.351], ['金山卫',30.727,121.345],
  ]};
  const schoen={id:'schoen',name:'舍讷贝格市营线',from:1910,month:12,color:'#c79124',start:5,max:12,fee:3,entry:180,speed:50,stations:[
    ['诺伦多夫广场',52.499,13.353],['维多利亚·路易丝广场',52.496,13.343],['巴伐利亚广场',52.488,13.34],['舍讷贝格市政厅',52.484,13.342],['因斯布鲁克广场',52.479,13.343]
  ]};
  R.definition = g => ({hk:east, sh:jin, be:schoen})[g.mapId];
  R.phaseDates = { schoen:[1929], east:[1975,1983,1985,1989,2007,2022], jin:[2025] };
  R.available = (g,d) => g.clock.y > d.from || (g.clock.y === d.from && g.clock.m >= (d.month || 1));
  R.terms = (g,d,state=g.railConcession) => {
    const local = state?.local ?? (d.id === 'east' && g.clock.y >= 1983 ? 8 : d.start);
    const express = state?.express ?? (d.id === 'jin' ? 1 : 0);
    const scale = CM.Metro.costIndex(g.clock.y);
    if(d.id==='schoen'){
      const merged=g.clock.y>1920 || (g.clock.y===1920 && g.clock.m>=10);
      const cost=g.clock.y>=1929 ? 0 : scale;
      return {local,express:0,entry:g.beState?.partner?0:d.entry*cost*(merged ? .5 : 1),monthly:d.fee*cost*(merged ? .75 : 1)*local*(g.beState?.partner ? .5:1)};
    }
    return { local, express, entry:d.entry*scale, monthly:d.fee*scale*(d.id === 'jin' ? local+express : 1) };
  };
  // 以典型走廊和主要换乘站近似历史市郊线网，坐标为经纬度。
  const B=CM.Berlin= {}, key=g=>g.clock.y*100+g.clock.m;
  B.wall=g=>g.mapId==='be'&&key(g)>=196108&&key(g)<198911;
  B.dual=g=>g.mapId==='be'&&key(g)>=194806&&key(g)<199201;
  const border=[[52.39,13.44],[52.45,13.47],[52.485,13.459],[52.505,13.441],[52.508,13.399],[52.51,13.377],[52.525,13.37],[52.535,13.383],[52.54,13.405],[52.57,13.395],[52.61,13.31],[52.7,13.28]];
  B.border=border;
  B.east=s=>{
    if(!s)return .5;
    if(s.beGate)return 0;
    const p=CM.curMap().geo.proj,lat=p.lat0-s.y/p.ky;
    const i=lat>=border.at(-1)[0]?border.length-1:Math.max(1,border.findIndex(a=>a[0]>=lat)),[a,x]=border[i-1],[b,y]=border[i];
    return +(p.lon0+s.x/p.kx>x+(y-x)*(lat-a)/(b-a));
  };
  const stops={
    zoo:['动物园站',13.332,52.507],west:['西十字',13.284,52.501],char:['夏洛滕堡',13.303,52.505],
    bel:['贝尔维尤',13.348,52.52],lehr:['莱尔特城市站',13.369,52.525],fri:['腓特烈大街',13.388,52.52],
    alex:['亚历山大广场',13.411,52.521],east:['西里西亚车站',13.435,52.51],ost:['施特拉劳·鲁梅尔斯堡',13.469,52.503],
    nord:['健康泉',13.389,52.549],wed:['威丁',13.367,52.543],jung:['少女荒原',13.34,52.53],end:['西区',13.284,52.518],
    hal:['哈伦湖',13.29,52.496],wil:['维尔默斯多夫',13.314,52.478],sch:['舍讷贝格',13.352,52.479],sud:['帕佩大街',13.365,52.476],
    tem:['滕珀尔霍夫',13.385,52.47],rix:['里克斯多夫',13.442,52.469],tre:['特雷普托',13.461,52.493],
    lan:['兰茨贝格大街',13.455,52.529],pre:['普伦茨劳大街',13.427,52.544],born:['博恩霍尔姆大街',13.399,52.554],
    pot:['波茨坦近郊站',13.376,52.507],ste:['施泰格利茨',13.32,52.456],zeh:['策伦多夫',13.259,52.432],wan:['万湖',13.178,52.421],
    stet:['斯德丁车站',13.387,52.532],pan:['潘科',13.412,52.567],kar:['卡罗',13.469,52.615],
    rum:['鲁梅尔斯堡',13.478,52.493],koh:['卡尔斯霍斯特',13.526,52.481],kop:['克佩尼克',13.578,52.458],
    anh:['安哈尔特车站',13.381,52.504],lich:['利希特费尔德东',13.329,52.429]
  };
  const lines=[
    ['环线','west end jung wed nord born pre lan ost tre rix tem sud sch wil hal west'],
    ['东西城市铁路','char zoo bel lehr fri alex east ost'],
    ['万湖线','pot sch ste zeh wan'],['北郊线','stet nord pan kar'],
    ['东郊线','ost rum koh kop'],['南郊线','anh sud lich']
  ];
  function suburban(net,g){
    const n={...net,stations:{...net.stations},segments:{...net.segments},lines:{...net.lines}},p=CM.curMap().geo.proj;
    lines.forEach(([name,path],i)=>{
      const id='l'+(910000+i),owned=i===2&&g.clock.y>=1984&&g.beState?.takeover;
      const line=n.lines[id]={id,name:'市郊铁路 · '+name,rail:'suburban',railOwned:!!owned,color:owned?'#258156':'#688878',speed:80,railFreq:owned?8:g.clock.y>=1930?6:4,rootSet:true};
      let prev;
      path.split(' ').forEach((k,j)=>{
        const [name,lon,lat]=stops[k],sid='s'+(910000+Object.keys(stops).indexOf(k));
        n.stations[sid] ||= {id:sid,name,x:(lon-p.lon0)*p.kx,y:(p.lat0-lat)*p.ky,type:'surface',size:'L',rail:'suburban',inherited:true};
        if(prev){const seg='g'+(910000+i*100+j);n.segments[seg]={id:seg,a:prev,b:sid,line:id,pts:[],type:'surface',inherited:true}}
        else line.root=sid;
        prev=sid;
      });
    });
    return n;
  }
  // 柏林 1900 实体化：将 6 条 S-Bahn 与 1910 舍讷贝格市营线直接建为 g.net 实体线并挂入 state_rail 公司
  R.syncBerlinEntities = (g, isInit) => {
    if (!g || g.mapId !== 'be' || !g.net || !g.city) return false;
    const RC = CM.RailConcessions;
    const p = CM.curMap() && CM.curMap().geo && CM.curMap().geo.proj;
    if (!RC || !RC.ensureStateRailCo || !RC.materializeLine || !p) return false;
    let changed = false;
    const merged = g.clock.y > 1920 || (g.clock.y === 1920 && g.clock.m >= 10);
    const sbCoName = merged ? '德意志国铁 · 柏林市郊' : '普鲁士国铁（柏林市郊）';
    const sbCo = RC.ensureStateRailCo(g, sbCoName, '#688878', 'be_sbahn');
    lines.forEach(([name, path], i) => {
      const id = 'be-sb-' + i;
      const owned = i === 2 && g.clock.y >= 1984 && g.beState?.takeover;
      const rawStops = path.split(' ').map((k, j, arr) => {
        const [sname, lon, lat] = stops[k];
        return [sname, (lon - p.lon0) * p.kx, (p.lat0 - lat) * p.ky, 'surface', [], (j === 0 || j === arr.length - 1) && i !== 0];
      });
      if (RC.materializeLine(g, id, { name: '市郊铁路 · ' + name, color: owned ? '#258156' : '#688878', speed: 80, freq: owned ? 8 : g.clock.y >= 1930 ? 6 : 4 }, sbCo.id, rawStops)) {
        changed = true;
      }
    });
    if (R.available(g, schoen)) {
      const schCo = RC.ensureStateRailCo(g, '舍讷贝格市营铁道', '#c79124', 'be_schoen');
      const schStops = schoen.stations.map(([sname, lat, lon], i, arr) => [
        sname, (lon - p.lon0) * p.kx, (p.lat0 - lat) * p.ky, 'underground', [], (i === 0 || i === arr.length - 1),
      ]);
      if (RC.materializeLine(g, 'schoen', { name: schoen.name, color: schoen.color, speed: schoen.speed, freq: schoen.start }, schCo.id, schStops)) {
        changed = true;
      }
    }
    if (changed && !isInit) { g.netVersion++; g._compKey = null; }
    return changed;
  };
  R.overlay = (net,g,state) => {
    const mat = new Set(Object.values(net.lines || {}).map(l => l && l.stateRailId).filter(Boolean));
    if(g.mapId==='be' && !mat.has('be-sb-0')) net=suburban(net,g);
    const d=R.definition(g);
    if (!d || !R.available(g,d) || mat.has(d.id)) return net;
    const {local,express}=R.terms(g,d,state);
    const n={...net, stations:{...net.stations}, segments:{...net.segments}, lines:{...net.lines}};
    const line={id:'l900000',name:d.name,color:d.color,speed:d.speed,rail:d.id,railOwned:!!state,rootSet:true,railFreq:local,railShare:d.share || 0};
    n.lines[line.id]=line;
    const p=CM.curMap().geo.proj, stops=[];
    const stations = d.id === 'east' ? [['金钟',22.279,114.165,2022],['会展',22.282,114.175,2022],...d.stations] : d.stations;
    for (const [i,[name,lat,lon,from,to]] of stations.entries()) {
      if (from && g.clock.y < from || to && g.clock.y >= to) continue;
      const point=d.id==='jin' && name!=='上海南站' ? CM.curMap().geo.places.find(row=>row[0]===name && row[3]===1) : null;
      const x=point?.[1] ?? (lon-p.lon0)*p.kx;
      const y=point?.[2] ?? (name==='罗湖' ? Math.max(0.6,(p.lat0-lat)*p.ky) : (p.lat0-lat)*p.ky);
      if (g.city.cellAt(x,y)<0) continue;
      const id='s'+(900000+i), type=d.id==='schoen'||name==='金钟'||name==='会展'?'underground':'surface';
      n.stations[id]={id,name,x,y,type,size:'L',rail:d.id,inherited:true};
      const prev=stops.at(-1);
      if (prev) {
        const sid='g'+(900000+i), underground=d.id==='schoen'||d.id==='east' && (type==='underground'||n.stations[prev].type==='underground'||name==='沙田'||name==='大围');
        n.segments[sid]={id:sid,a:prev,b:id,line:line.id,pts:[],type:underground?'underground':'surface',inherited:true};
      }
      stops.push(id);
    }
    line.root=stops[0];
    if (d.id==='east' && g.clock.y>=2007 && stops.length>2) {
      const [lat,lon]=[22.5145,114.0656], id='s900099', x=(lon-p.lon0)*p.kx,y=Math.max(0.6,(p.lat0-lat)*p.ky);
      if (g.city.cellAt(x,y)>=0) {
        n.stations[id]={id,name:'落马洲',x,y,type:'surface',size:'L',rail:d.id,inherited:true};
        n.segments.g900099={id:'g900099',a:stops.find(s=>n.stations[s].name==='上水'),b:id,line:line.id,pts:[],type:'surface',inherited:true};
        line.railSplit=true;
      }
    }
    if (express && stops.length>2) line.svcs=[{id:'rail-express',name:'直达',skip:stops.slice(1,-1),railFreq:express}];
    return n;
  };
  // 战时只改变可运营区间，永久线形与车辆分配仍保存在原网。
  const W=CM.BerlinWar={};
  W.active=g=>g.mapId==='be' && g.clock.y>=1940 && g.clock.y<=1945;
  W.closed=({y,m,d,minute})=>y===1945 && ((m===4 && (d>25 || d===25 && minute>=1080)) || (m===5 && d<14));
  W.blocks=(g,n)=>{
    if(!W.active(g))return null;
    const ids=Object.keys(n.segments);
    if(W.closed(g.clock))return new Set(ids);
    const set=new Set((g.beRepair?.jobs||[]).map(j=>j.id));
    if(g.clock.y===1945&&g.clock.m===5){
      // 复运首月仅开放两段完好的轨道，随后解除临时限制。
      const keep=new Set(g.beRepair?.first||ids.filter(id=>!set.has(id)).slice(0,2));
      for(const id of ids)if(!keep.has(id))set.add(id);
    }
    return set.size?set:null;
  };
  W.split=(routes,blocked)=>routes.flatMap(rt=>{
    if(!rt.segs.some(s=>blocked.has(s.id)))return [rt];
    const spans=[];let span;
    rt.segs.forEach((s,i)=>{
      if(blocked.has(s.id)){span=null;return}
      if(!span){span={st:[rt.st[i]],segs:[],loop:false};spans.push(span)}
      span.segs.push(s);span.st.push(rt.st[(i+1)%rt.st.length]);
    });
    if(rt.loop&&spans.length>1&&spans.at(-1).st.at(-1)===spans[0].st[0]){
      const tail=spans.pop();spans[0].st=tail.st.slice(0,-1).concat(spans[0].st);spans[0].segs=tail.segs.concat(spans[0].segs);
    }
    return spans;
  });
  W.month=g=>{
    if(g.mapId!=='be')return false;
    const {y,m}=g.clock;
    if(y===1946&&g.beRepair){delete g.beRepair;return true}
    if(!W.active(g))return false;
    const state=g.beRepair ||= {jobs:[],fixed:0},key=y*100+m;
    if(state.last===key)return false;
    state.last=key;
    const n=R.overlay(g.net,g,g.railConcession),before=state.jobs.length;
    state.jobs=state.jobs.filter(j=>n.segments[j.id]);
    for(const j of state.jobs.slice(0,2))if(--j.left===0)state.fixed++;
    state.jobs=state.jobs.filter(j=>j.left>0);
    const count=({194009:1,194104:1,194211:1,194303:2,194311:3,194312:2,194401:2,194403:3,194406:2,194411:3,194502:3,194503:2,194504:3,194505:2})[key]||0;
    const pool=Object.keys(n.segments).sort().filter(id=>{
      const ln = n.lines[n.segments[id].line];
      return ln && ln.rail !== 'suburban' && !(ln.stateRailId && ln.stateRailId.startsWith('be-sb-')) && !state.jobs.some(j=>j.id===id);
    });
    let seed=(Number(g.seed)^key)>>>0;
    const pick=len=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%len;
    const hits=[];
    for(let i=0;i<count && pool.length>2 && state.jobs.length<6;i++){
      const id=pool.splice(pick(pool.length),1)[0],seg=n.segments[id];
      const job={id,name:n.stations[seg.a].name+'—'+n.stations[seg.b].name,left:1+pick(3)};
      hits.push(job);state.jobs.push(job);
    }
    if(key===194505)state.first=pool.slice(0,2);
    if(hits.length){
      const ev={y,m,tag:'模拟',title:key===194505?'隧道进水':'柏林空袭 · '+hits.length+' 处中断',desc:hits.map(j=>j.name).join('、')+'。任务 → 战时抢修可调整两队优先级。',raid:key!==194505?hits.map(j=>j.id):null};
      g.logEvent({...ev});g.emit('histEvent',ev);
    }
    return before!==state.jobs.length||hits.length>0||key===194506;
  };
  W.transition=(g,stop)=>{
    const ev={y:1945,m:stop?4:5,tag:'史实',title:stop?'4 月 25 日 18 时 · 全网停运':'5 月 14 日 · 局部复运',desc:stop?'供电中断，列车停驶。线路与车辆保留，抢修继续。':'先开放至多两个完好区间。6 月起其余修复区间陆续恢复。'};
    g.logEvent({...ev});g.emit('histEvent',ev);
    g.netVersion++;g._compKey=null;g.compiled=R.compile(g.net,g);
    g.model.cancelPredict();g.model.setNetwork(g.compiled);
    if(g.draft)g.draft.compVer=-1;
    g.emit('network');
  };

  R.compile=(net,g,state=g.railConcession)=>{
    const n=R.overlay(net,g,state);
    if(!B.wall(g)){
      const C=CM.Metro.compile(n,g.city,W.blocks(g,n));
      if(g.mapId==='be')C.beSource=net;
      return C;
    }
    const blocked=new Set(),ghost=new Set(),checks=new Set();
    const gate=n.stations['s'+(910000+Object.keys(stops).indexOf('fri'))] || Object.values(n.stations).find(s=>s&&s.name==='腓特烈大街');
    for(const l of Object.values(n.lines)){
      const tp=CM.Metro.lineTopo(n,l.id),route=tp.routes[0];
      const east=id=>B.east(n.stations[id]);
      if(!l.rail&&tp.topo==='path'&&route&&!east(route.st[0])&&!east(route.st.at(-1))&&route.st.some(east)&&route.segs.every(s=>n.segments[s.id].type==='underground')){
        // 过境站只对西侧开放。独立站台避免通过共站绕过封锁。
        const skip=route.st.filter(east);
        const distance=id=>Math.hypot(n.stations[id].x-gate.x,n.stations[id].y-gate.y)*CM.CFG.CELL_M;
        const check=skip.filter(id=>distance(id)<=300&&CM.Metro.stationLines(n,id).length===1)
          .sort((a,b)=>distance(a)-distance(b))[0];
        if(check){
          checks.add(check);skip.splice(skip.indexOf(check),1);
          n.stations[check]={...n.stations[check],beGate:true};
        }
        n.lines[l.id]={...l,beSkip:skip,svcs:[]};
        skip.forEach(id=>ghost.add(id));
      }else for(const s of CM.Metro.lineSegs(n,l.id))if(east(s.a)!==east(s.b))blocked.add(s.id);
    }
    n.links=Object.fromEntries(Object.entries(n.links||{}).filter(([,v])=>B.east(n.stations[v.a])===B.east(n.stations[v.b])));
    const C=CM.Metro.compile(n,g.city,blocked);
    C.beSource=net;C.beBlocked=blocked;C.beGhost=ghost;C.beChecks=checks;
    return C;
  };
  B.demand=(model,D,start)=>{
    const month=Math.round(model.year*12);
    const closed=month>=1961*12+7&&month<1989*12+10;
    const sides=Array.from({length:D.Z},(_,i)=>B.east({x:D.zCx[i],y:D.zCy[i]}));
    const trips=[0,0];
    for(let i=0;i<D.Z;i++){
      const side=sides[i];
      for(let k=start[i];k<start[i+1];k++){
        const j=D.out.dest[k],other=sides[j<D.Z?j:D.hostZ[j]];
        const cross=closed&&other!==side;
        for(let p=0;p<D.out.t.length;p++){
          const row=D.out.t[p],before=row[k];
          if(cross){row[k]*=.03;D.tot[p]+=row[k]-before}
          trips[side]+=row[k];
        }
      }
    }
    model.beTrips=trips;
  };
  // 东侧记录余额，西侧为差额，未指定归属的全市收支按四六合摊。
  B.balance=g=>{
    if(!B.dual(g)||g.econ.isFree())return null;
    const f=g.econ.funds,s=g.beState ||= {};
    if(s.last==null){s.e=f*.4;s.last=f}
    s.e+=(f-s.last)*.4;s.last=f;
    return {e:s.e,w:f-s.e};
  };
  B.lineSide=(net,lid)=>{
    const l=net.lines[lid],s=net.stations[l?.root]||net.stations[CM.Metro.lineSegs(net,lid)[0]?.a];
    return B.east(s);
  };
  B.allowed=(g,t,lid,net=g.net,svc)=>!B.wall(g)||!lid||t.beHome==null||t.beHome===B.home(net,lid,svc);
  B.quote=(g,net,ev)=>{
    const bal=B.balance(g);if(!bal)return null;
    let e=0,total=0;
    for(const it of ev.items){
      const order=net.trainOrders?.[it.ref],id=order?.lid||it.ref,seg=net.segments[id]||g.net.segments[id],st=k=>net.stations[k]||g.net.stations[k];
      const share=seg?(B.east(st(seg.a))+B.east(st(seg.b)))/2:st(id)?B.east(st(id)):net.lines[id]?B.home(net,id,order?.svc||it.svc):.4;
      e+=it.amount*share;total+=it.amount;
    }
    const cost=Math.max(0,ev.total-(g.econ.capex||0)),east=total?cost*e/total:0;
    return {east,west:cost-east,reason:east>0&&east>bal.e+.001?'东侧预算不足':cost-east>.001&&cost-east>bal.w+.001?'西侧预算不足':null};
  };
  B.settle=(g,q)=>{
    if(!B.balance(g))return;
    const C=g.compiled,flow=g.model.stDaily?.inn;
    let e=0,n=0,em=0,m=0;
    C.stations.forEach((s,i)=>{
      if(s.rail&&!Array.from(C.stationLines[i]).some(id=>C.net.lines[id].railOwned))return;
      const side=B.east(s),v=flow?.[i]||0;e+=side*v;n+=v;em+=side;m++;
    });
    let km=0,ekm=0;
    for(const rt of C.routes){
      if(rt.line.rail&&!rt.line.railOwned)continue;
      rt.legLenM.forEach((d,i)=>{
        const side=j=>B.east(C.net.stations[rt.stIds[j%rt.stIds.length]]);
        km+=d;ekm+=d*(side(i)+side(i+1))/2;
      });
    }
    const share=n?e/n:.4,maint=m?em/m:.4,run=km?ekm/km:maint;
    const s=g.beState;
    s.comp=B.wall(g)?0:q.fareWan*(run-share)*.5;
    s.e+=q.fareWan*(share-.4)+s.comp-q.ops*((maint+run)/2-.4);
    s.entries=share;
  };
  // 分营期以本侧在营站点与高峰拥挤情况考核，每年结算西侧，五年结算东侧。
  B.targets=g=>{
    if(!B.operating(g)||!B.balance(g))return;
    const s=g.beState,C=g.compiled,sd=g.model.stDaily;
    const sides=[{count:0,entries:0,over:0},{count:0,entries:0,over:0}];
    C.stations.forEach((st,i)=>{
      if(st.rail||!C.serviced[i])return;
      const o=sides[B.east(st)];o.count++;o.entries+=sd?.inn[i]||0;
      if((sd?.peak?.[i]||0)>CM.Metro.stationCapacity(st))o.over++;
    });
    s.sides=sides;
    sides.forEach((o,i)=>{
      const term=i?5:1,k=i?'eastPlan':'westPlan';
      o.sat=o.count?Math.round(100*(1-o.over/o.count)):0;
      o.trips=Math.round(g.model.beTrips?.[i]||0);
      const demandScore=Math.min(1,o.entries/Math.max(1,o.trips*.15));
      o.service=Math.round(.65*o.sat+35*demandScore);
      if(s[k]&&g.clock.y>=s[k].until){
        if(o.count>=s[k].goal&&o.sat>=80&&o.service>=60){
          const grant=g.econ.grantFor(g.clock.y,g.clock.m)*term;
          g.econ.income('grant',grant);s.last=g.econ.funds;if(i)s.e+=grant;
          g.logEvent({tag:'模拟',title:i?'东侧五年计划完成':'西侧年度服务目标完成',desc:'专项奖励 '+CM.U.fmtMoney(grant)+' 已拨入本侧预算。'});
        }
        delete s[k];
      }
      s[k] ||= {goal:o.count+(i?3:1),until:g.clock.y+term};
    });
  };
  B.partner=g=>{
    if(g.mapId!=='be'||g.econ.isFree()||key(g)<190801||key(g)>=191012||g.beState?.partner||g.jumping||g.pending)return false;
    const cost=90*CM.Metro.costIndex(g.clock.y);
    if(!g.econ.canAfford(cost))return false;
    g.econ.spend('pppOut',cost);
    (g.beState ||= {}).partner=true;
    g.logEvent({tag:'模拟',title:'合资舍讷贝格市营线',desc:'已出资 '+CM.U.fmtMoney(cost)+'。开通后免首付，1929 年前按半价支付班次费。'});
    g.touch();return true;
  };
  B.operating=g=>B.dual(g)&&key(g)>=194908&&key(g)<199010&&!g.econ.isFree();
  // 按交路终点识别驻地，封墙期间保留原配属供复通时恢复。
  B.home=(net,lid,svc)=>net.stations[svc]?B.east(net.stations[svc]):B.lineSide(net,lid);
  B.finance=(g,side,amount,kind,note)=>{
    B.balance(g);
    const e=g.econ;
    if(amount>0)e.income(kind,amount);else e.spend(kind,-amount);
    if(kind!=='commerce')e.log(kind,amount,'gen',note,g.clock);
    if(B.dual(g)){
      if(side)g.beState.e+=amount;
      g.beState.last=e.funds;
    }
  };
  B.action=(g,op)=>{
    if(g.pending||g.jumping||g.draft?.liveSnap||!B.operating(g))return '当前无法调整分营方案';
    const bal=B.balance(g),s=g.beState,ym=key(g),grant=g.econ.grantFor(g.clock.y,g.clock.m);
    if(['off','west','east'].includes(op))s.manage=op;
    else if(op==='credit'){
      if(s.loan?.left)return '西侧贷款尚未还清';
      const sum=Math.max(1,Math.round(grant*6));
      s.loan={sum,left:36,start:ym};
      B.finance(g,0,sum,'ppp','西侧商业融资');
    }else if(op==='supply'){
      if(s.delivered===g.clock.y)return '今年已交车';
      const row=B.need(g,1);
      if(!row)return '东侧暂无需要补车的自动调度交路';
      const price=CM.Fleet.price(g,row.m,row.cars);
      if(bal.e<price*.5)return '东侧预算不足以支付半价购车款';
      const result=CM.Fleet.buy(g,row.x.lid,row.x.svc,row.m.id,row.cars,1,false,.5);
      if(!result.ok)return result.error;
      s.delivered=g.clock.y;
    }else return '未知方案';
    g.touch();return null;
  };
  B.need=(g,side)=>{
    const F=CM.Fleet;
    if(!g.fleet||!g.model.trafficReady())return null;
    const needs=[];
    for(const lid of Object.keys(g.net.lines)){
      if(g.fleet.ops[lid]?.mode==='manual')continue;
      for(const r of F.lineInfo(g,lid)||[]){
        if(r.svc||B.home(g.net,lid,r.id)!==side)continue;
        const short=Math.max(r.floor,r.peakNeed)-r.avail;
        if(short>0)needs.push({lid,svc:r.id,rt:r.rt,maxCars:r.maxCars,short});
      }
    }
    return F.fillCost(g,{needs}).rows.sort((a,b)=>b.n-a.n)[0];
  };
  B.manage=g=>{
    if(g.mapId!=='be'||g.econ.isFree())return;
    const s=g.beState ||= {},ym=key(g);
    if(s.processed===ym)return;
    s.processed=ym;
    if(ym>=190801&&ym<192010&&g.tasks.done.some(t=>t.id==='be-housing')){
      const bonus=g.econ.grantFor(g.clock.y,g.clock.m)*.12;
      g.econ.income('propertyIncome',bonus);
      s.rent=(s.rent||0)+bonus;
    }
    if(B.operating(g)&&s.sides?.[0]?.entries>0){
      const revenue=Math.min(g.econ.grantFor(g.clock.y,g.clock.m)*.15,s.sides[0].entries*.00015);
      B.finance(g,0,revenue,'commerce','西侧站内商铺分成');
    }
    if(s.loan?.left&&ym>s.loan.start){
      B.finance(g,0,-s.loan.sum*1.06/36,'pppOut','西侧融资还款');
      s.loan.left--;
    }
    if(B.operating(g)&&['west','east'].includes(s.manage)){
      const side=+(s.manage==='east'),row=B.need(g,side),bal=B.balance(g);
      if(side&&s.delivered!==g.clock.y&&row&&row.cost/row.n*.5<=bal.e*.15){
        const r=CM.Fleet.buy(g,row.x.lid,row.x.svc,row.m.id,row.cars,1,false,.5);
        if(r.ok)s.delivered=g.clock.y;
      }else if(row&&row.cost/row.n<=(side?bal.e:bal.w)*.15)
        CM.Fleet.buy(g,row.x.lid,row.x.svc,row.m.id,row.cars,1);
    }
    if(ym===199201&&!s.final){
      const done=g.tasks.done.filter(t=>t.id?.startsWith('be-')).length;
      s.final='完成 '+done+' 项柏林历史任务，保留 '+Object.keys(g.net.lines).length+' 条自建线路、'+Object.keys(g.net.stations).length+' 座车站。'+(s.takeover?'万湖线继续由市属企业经营。':'万湖线继续独立经营。')+'可继续自由发展。';
      g.logEvent({tag:'模拟',title:'柏林百年线网回顾',desc:s.final});
    }
  };
  B.assignHomes=(g,C=g.compiled)=>{
    if(!B.wall(g)||!g.fleet)return;
    const counts=new Map();
    if(!C.beBlocked)return;
    for(const t of g.fleet.trains){
      if(t.beHome!=null)continue;
      const options=C.routes.filter(r=>r.lineId===t.line&&!r.svc);
      const i=counts.get(t.line)||0;counts.set(t.line,i+1);
      const rt=options[i%options.length];
      t.beHome=rt?B.east(C.net.stations[rt.stIds[0]]):t.line?B.home(g.net,t.line,t.svc):i%2;
    }
  };
  B.month=g=>{
    if(g.mapId!=='be')return false;
    const k=key(g);
    if(B.dual(g)){
      B.balance(g);
      if(!B.wall(g)||k===196108)for(const t of g.fleet?.trains||[])delete t.beHome;
    }
    if(k===199201&&g.beState){delete g.beState.e;delete g.beState.last}
    return [193001,196108,198911,199007,199010,199201].includes(k);
  };
  R.due = (g,d,plan) => {
    const q=R.terms(g,d,plan), first=!g.railConcession;
    const days=CM.U.daysInMonth(g.clock.y,g.clock.m);
    const remaining=(days-g.clock.d+1)/days;
    const current=first?0:R.terms(g,d).monthly;
    return (first?q.entry:0)+Math.max(0,q.monthly-current)*remaining;
  };
  R.change=(g,local,express)=>{
    const d=R.definition(g);
    if (!d || !R.available(g,d) || g.pending || g.jumping || g.draft?.liveSnap || g.model.predJob) return '当前不能调整铁路合同';
    if (!Number.isInteger(local)||!Number.isInteger(express)||local<1||express<0||local+express>d.max||(d.id!=='jin'&&express)) return '班次超出合同允许范围';
    const first=!g.railConcession, due=R.due(g,d,{local,express});
    if (!g.econ.canAfford(due)) return '可用资金不足';
    g.econ.spend('pppOut',due);
    g.railConcession={local,express};
    g.logEvent({tag:'运营',title:(first?'签约接管：':'调整铁路班次：')+d.name,
      desc:'每方向每小时站站停 '+local+' 班'+(express?'，直达 '+express+' 班':'')+'。'});
    g.refreshOperations();
    return null;
  };
  R.monthly=g=>{
    const d=R.definition(g);
    if (d&&g.railConcession) g.econ.spend('pppOut',R.terms(g,d).monthly);
  };
})(window.CM);
