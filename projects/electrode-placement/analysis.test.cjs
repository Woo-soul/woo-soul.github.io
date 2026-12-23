const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const lib = vm.runInNewContext(fs.readFileSync(path.join(__dirname,'analysis.js'),'utf8')+
  '\n({fit,mapPoint,dist,usableFit})');
test('reject inconsistent fitted scale or landmark residual, allow genuine resizing',()=>{
  assert.equal(lib.usableFit({scale:.46,error:37.8},84.2,81.5),false);
  assert.equal(lib.usableFit({scale:.46,error:1},84.2,81.5),false);
  assert.equal(lib.usableFit({scale:1,error:37.8},null,null),false);
  assert.equal(lib.usableFit({scale:.5,error:1},160,80),true);
});
const src=[[10,20],[100,5],[180,55]];
const dst=src.map(([x,y])=>[100-2*y,50+2*x]);
test('body fit removes camera translation, rotation and uniform scale',()=>{
  const t=lib.fit(src,dst);
  assert.ok(Math.abs(t.scale-2)<1e-9 && Math.abs(t.angle-90)<1e-9);
  assert.ok(t.rms<1e-9);
  assert.ok(lib.dist(lib.mapPoint(t,[30,20]),[60,110])<1e-9);
});
test('an electrode shifted 3 pixels remains shifted after registration',()=>{
  const t=lib.fit(src,dst);
  assert.ok(Math.abs(lib.dist(lib.mapPoint(t,[33,20]),[60,110])-6)<1e-9);
});
test('missing, incompatible or collapsed landmarks block alignment',()=>{
  for(const marks of [[null,...src.slice(1)],src.slice(1),Array(3).fill([1,2])]){
    assert.equal(lib.fit(marks,dst),null);
  }
});
test('shape differences leave a residual',()=>{
  assert.ok(lib.fit(src,[[50,35],...dst.slice(1)]).error>0);
});
