import {particleTiers,runConservationSuite,runDeterminismCheck,runLedgeStressTest,runScalingPoint,
  type BenchmarkProgress,type BenchmarkReport} from '../lib/physics/benchmark';

function progress(message:BenchmarkProgress){self.postMessage(message);}
self.onmessage=()=>{
  progress({status:'1 / 8 · Checking mass and pigment across five materials',report:{}});
  const conservation=runConservationSuite();
  progress({status:'2 / 8 · Reversing gravity and testing shelf collisions',report:{conservation}});
  const stress=runLedgeStressTest();
  progress({status:'3 / 8 · Replaying 80 interactions from binary',report:{conservation,stress}});
  const report:BenchmarkReport={conservation,stress,determinism:runDeterminismCheck(),scaling:[]};
  particleTiers.forEach((count,i)=>{
    progress({status:`${4+i} / 8 · Timing ${count.toLocaleString('en-US')} particles`,report});
    report.scaling.push(runScalingPoint(count,count>=8500?16:24));
  });
  progress({status:'Complete',report,complete:true});
};
