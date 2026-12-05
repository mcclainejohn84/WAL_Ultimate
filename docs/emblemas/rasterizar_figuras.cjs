// Pinta cada figura (path en un cuadro de 1000) a 1600 px, negro sobre transparente.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');
const fs=require('fs');
(async()=>{
  const figs=JSON.parse(fs.readFileSync(__dirname+'/figuras.json','utf8'));
  const b=await chromium.launch(); const p=await b.newPage();
  await p.setContent('<canvas id=c width=1600 height=1600></canvas>');
  for (const [k,f] of Object.entries(figs)) {
    const data=await p.evaluate((d)=>{const c=document.getElementById('c');const x=c.getContext('2d');x.clearRect(0,0,1600,1600);x.setTransform(1.4,0,0,1.4,100,100);x.fillStyle='#000';x.fill(new Path2D(d));return c.toDataURL('image/png')}, f.d);
    fs.writeFileSync(__dirname+'/png/'+k+'.png', Buffer.from(data.split(',')[1],'base64'));
  }
  await b.close(); console.log('hecho', Object.keys(figs).length)
})()
