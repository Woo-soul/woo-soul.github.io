const {validate,infer}=require('./inference.js');
const [m,test,expected]=JSON.parse(require('fs').readFileSync(0,'utf8'));
validate(m);
for(const name in expected){
  const hits=test.filter((x,i)=>infer(m,name,x).label===expected[name][i]).length;
  console.log(name,'JS agreement',hits,'/',test.length);
  if(hits!==test.length) process.exitCode=1;
}
