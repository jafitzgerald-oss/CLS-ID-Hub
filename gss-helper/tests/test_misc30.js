imports.gi.versions.GLib = '2.0';
const GLib = imports.gi.GLib;
const text = new TextDecoder().decode(GLib.file_get_contents('chk_v30.js')[1]);
function grab(name) {
  const a = text.indexOf('function ' + name + '(');
  if (a < 0) throw new Error('missing ' + name);
  let i = text.indexOf('{', a), d = 0, q = null;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; continue; }
    if (ch === '/' && /[(,=:!&|?{};]/.test(text[i - 1])) { i++; let cls = false; for (; i < text.length; i++) { const c = text[i]; if (c === '\\') { i++; continue; } if (c === '[') cls = true; else if (c === ']') cls = false; else if (c === '/' && !cls) break; } continue; }
    if (ch === '{') d++; else if (ch === '}') { d--; if (!d) break; }
  }
  return text.slice(a, i + 1);
}
let fails = 0; const check = (n, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; print((ok ? 'ok ' : 'FAIL ') + n + (ok ? '' : ' got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want))); };

// ---------- markdown cell -> plain text + formats
eval(['moveItem','isDragNode','mdSplitRow','parseMdTable'].map(grab).join('\n')+';globalThis.F={moveItem,parseMdTable};');
// ---------- arrow routing
const calls=[];globalThis.moveItemTo=(it,i)=>calls.push(['to',it.id,i]);globalThis.reordering=false;
globalThis.showVeil=(msg,cb)=>{calls.push(['veil',msg]);cb();};globalThis.hideVeil=(f)=>{calls.push(['hide']);if(f)f();};globalThis.flashItem=(p)=>calls.push(['flash',p.id]);globalThis.refreshAll=()=>{};
globalThis.simulateDragSwap=(a,b,h,d,done)=>{calls.push(['swap',a.id,b.id]);const L=a.parentElement&&a.parentElement.children;if(L&&L.includes(a)&&L.includes(b)){const i=L.indexOf(a),j=L.indexOf(b);L[i]=b;L[j]=a;}if(done)done();};globalThis.waitIdle=(cb)=>cb();globalThis.waitForSave=(T,cb)=>cb(true);globalThis.pnow=()=>0;globalThis.openModal=(o)=>calls.push(['modal',o.title]);
const mk=(id,par)=>({id,parentElement:par,isConnected:true,classList:{contains:(c)=>c==='cdk-drag'},hasAttribute:()=>false,querySelector:()=>null});
const btn=(item,hdr)=>({isConnected:true,closest:(s)=>s.includes('mat-expansion-panel-header')?hdr:item});
const list={classList:{contains:(c)=>c==='lesson-sections'},children:[]};const a=mk('a',list),b=mk('b',list),c=mk('c',list);list.children=[a,b,c];a.nextElementSibling=b;b.previousElementSibling=a;b.nextElementSibling=c;c.previousElementSibling=b;
F.moveItem(btn(b,null),'up');F.moveItem(btn(b,null),'down');
const mods={classList:{contains:()=>false},children:[]};const m1=mk('m1',mods),m2=mk('m2',mods);m1.nextElementSibling=m2;mods.children.push(m1,m2);
const panel={id:'panel1'};const h1={classList:{contains:(x)=>x==='module'},scrollIntoView(){},closest:()=>panel};m1.querySelector=()=>h1;
F.moveItem(btn(m1,h1),'down');
setTimeout(()=>{const lessons={classList:{contains:()=>false},children:[]};const l1=mk('l1',lessons),l2=mk('l2',lessons);l1.nextElementSibling=l2;lessons.children.push(l1,l2);const lh={classList:{contains:(x)=>x==='lesson'},scrollIntoView(){},closest:()=>({id:'lp'})};l1.querySelector=()=>lh;
F.moveItem(btn(l1,lh),'down');
const p1=mk('p1',mods),p2=mk('p2',mods);p1.nextElementSibling=p2;F.moveItem(btn(p1,null),'down');},500);
const loop=new GLib.MainLoop(null,false);
setTimeout(()=>{
check('component arrows -> moveItemTo',calls.slice(0,2),[['to','b',0],['to','b',2]]);
check('module arrows -> cover, swap, flash',calls.filter((x)=>JSON.stringify(x).includes('m')||x[0]==='veil'&&x[1].includes('module')).slice(0,2),[['veil','Moving module\u2026'],['swap','m1','m2']]);
check('flashes',calls.filter((x)=>x[0]==='flash').map((x)=>x[1]),['panel1','lp']);
check('lesson cover text',calls.some((x)=>x[0]==='veil'&&x[1]==='Moving lesson\u2026'),true);
check('other drag items: plain swap',calls[calls.length-1][0]==='swap'||calls.some((x)=>x[0]==='swap'&&x[1]==='p1'),true);
check('reordering released',reordering,false);check('no failure modal',calls.some((x)=>x[0]==='modal'),false);
// ---------- markdown warnings
const P=F.parseMdTable;
check('good table',P('| A | B |\n| --- | --- |\n| 1 | 2 |').rows,[['1','2']]);
check('blank lines ok',P('| A | B |\n\n| --- | --- |\n\n| 1 | 2 |\n\n| 3 | 4 |').rows.length,2);
check('em dash separator',P('| A | B |\n| \u2014- | \u2014- |\n| 1 | 2 |').rows,[['1','2']]);
check('no body rows',/no body rows/.test(P('| A | B |\n| --- | --- |').err),true);
check('broken row',/Body row 1 is split across lines/.test(P('| A | B |\n| --- | --- |\n| 1 | - x\n- y |\n| 3 | 4 |').err),true);
check('broken straight after separator',/breaks after the heading row/.test(P('| A | B |\n| --- | --- |\nstray\n| 3 | 4 |').err),true);
check('split cell after separator',/A row is split/.test(P('| A | B |\n| --- | --- |\n- y |\n| 3 | 4 |').err),true);check('text after table ok',P('| A | B |\n| --- | --- |\n| 1 | 2 |\nSource: me').rows.length,1);
check('extra cells',/Body row 1 has 3 cells/.test(P('| A | B |\n| --- | --- |\n| 1 | 2 | 3 |').err),true);
check('trailing empty cell ok',P('| A | B |\n| --- | --- |\n| 1 | 2 | |').rows,[['1','2']]);
check('short row padded',P('| A | B |\n| --- | --- |\n| 1 |').rows,[['1','']]);
check('7 cols',/limit is 6/.test(P('|a|b|c|d|e|f|g|\n|-|-|-|-|-|-|-|\n|1|2|3|4|5|6|7|').err),true);
print(fails?'FAILURES: '+fails:'ALL MISC TESTS PASSED');loop.quit();},1400);
loop.run();
