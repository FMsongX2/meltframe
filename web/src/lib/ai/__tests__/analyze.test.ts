import {expect,it} from 'vitest';
import {AnalyzeRequestSchema,ScenePhysicsSchema,analyzeSceneHeuristic} from '../analyze';

const size={width:512,height:384};
it.each([
  [.96,.21,.49,.47,'jelly'],
  [.94,.68,.23,.7,'honey'],[.72,.75,.79,.74,'mercury'],[.6,.78,.98,.81,'water'],[.19,.86,.3,.64,'oil_paint'],[.96,.19,.12,.4,'molten_glass']
] as const)('calibrates RGB %s %s %s', (meanR,meanG,meanB,meanLuminance,material)=>{
  const result=analyzeSceneHeuristic({...size,stats:{meanR,meanG,meanB,meanLuminance,bottomEdgeY:.69}});
  expect(ScenePhysicsSchema.parse(result).material).toBe(material);
  expect(result.ledges[0].points).toEqual([[0,.69],[1,.69]]);
  expect(Math.hypot(...result.lightDirection)).toBeCloseTo(1);
});
it('allows bounded raster input only',()=>{
  for(const imageDataUrl of ['data:image/svg+xml;base64,AAAA','data:text/html;base64,AAAA','data:image/png;base64,'+'A'.repeat(1500000)])expect(AnalyzeRequestSchema.safeParse({...size,imageDataUrl}).success).toBe(false);
  for(const type of ['png','jpeg','webp'])expect(AnalyzeRequestSchema.safeParse({...size,imageDataUrl:`data:image/${type};base64,AAAA`}).success).toBe(true);
  for(const width of [0,-1,1.5,4097,Infinity])expect(AnalyzeRequestSchema.safeParse({...size,width}).success).toBe(false);
});
it('rejects unsafe scene predictions',()=>{
  const scene=analyzeSceneHeuristic(size),ledge=scene.ledges[0];
  expect(ledge.points[0][1]).toBe(.74);
  for(const change of [{material:'unknown'},{ledges:Array(9).fill(ledge)},...[-.1,1.1].map(x=>({ledges:[{...ledge,points:[[x,0],[1,1]]}]}))])expect(ScenePhysicsSchema.safeParse({...scene,...change}).success).toBe(false);
});
