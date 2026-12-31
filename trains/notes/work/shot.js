const {chromium}=require('playwright');(async()=>{
const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-webgl','--ignore-gpu-blocklist']});
const at=process.argv[2]&&process.argv[2]!=='-'?+new Date(process.argv[2]):0;
for(const [n,w,h] of [['desk',1280,800],['phone',390,844]].filter(x=>x[0]==process.argv[3])){
 const p=await b.newPage({viewport:{width:w,height:h}});
 p.on('console',m=>m.type()=='error'&&console.log(n,m.text()));p.on('pageerror',e=>console.log(n,'ERR',e.message));
 if(at)await p.addInitScript(o=>{const D=Date.now.bind(Date),d=o-D();Date.now=()=>D()+d},at);
 if(!at)await p.route('**/api.bart.gov/**',r=>r.fulfill({body:require('fs').readFileSync('new/etd.json'),contentType:'application/json',headers:{'access-control-allow-origin':'*'}}));
 await p.goto('http://localhost:8123/trains/');await p.waitForFunction('window.trains',null,{timeout:60000});await p.waitForTimeout(4000);
 await p.screenshot({path:`work/${n}1.png`});
 console.log(n,await p.evaluate(()=>[document.querySelector('#top').innerText,document.documentElement.scrollWidth]));
 const q=await p.evaluate(()=>{const T=trains(),r=T.runs.find(r=>r.g.key=='bart'&&r.pat.stops.length>15&&r.now&&(z=>z.x>420&&z.x<900||innerWidth<700&&z.x>50&&z.x<340&&z.y>200)(T.map.project(r.now.p)));const z=T.map.project(r.now.p);return [z.x,z.y]});
 await p.mouse.click(...q);await p.waitForTimeout(500);await p.click('#ride');await p.waitForTimeout(9000);await p.screenshot({path:`work/${n}2.png`});
 console.log(await p.evaluate(()=>document.querySelector('#card').innerText.slice(0,200)));
 if(n=='phone')await p.click('#shut');await p.click('#home');await p.waitForTimeout(1500);
 await p.evaluate(()=>{const T=trains();T.map.jumpTo({center:[-122.29,37.81],zoom:11.6,pitch:50});T.pick({g:T.roads[0],i:T.roads[0].stations.findIndex(s=>/^12th/.test(s[0])),station:'12th Street / Oakland City Center'})});await p.waitForTimeout(2500);await p.screenshot({path:`work/${n}3.png`});
}await b.close()})()
