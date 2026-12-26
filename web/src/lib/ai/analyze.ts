import {z} from 'zod';
import type {RGB} from '../physics/types';

const unit=z.number().min(0).max(1),size=z.int().positive().max(4096);
export const AnalyzeRequestSchema=z.strictObject({
  imageDataUrl:z.string().max(1_500_000).regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/).refine(s=>s.slice(s.indexOf(',')+1).length%4===0).optional(),
  width:size,height:size,stats:z.strictObject({meanR:unit,meanG:unit,meanB:unit,meanLuminance:unit,bottomEdgeY:unit}).optional()
});
export const ScenePhysicsSchema=z.strictObject({
  material:z.enum(['water','honey','mercury','oil_paint','molten_glass','jelly']),lightDirection:z.tuple([z.number(),z.number(),z.number()]),
  ledges:z.array(z.strictObject({points:z.array(z.tuple([unit,unit])).min(2).max(16),friction:unit,restitution:unit,oneWay:z.boolean(),confidence:unit})).max(8),
  sceneTags:z.array(z.string().max(32)).max(6),suggestedMeltDirection:z.enum(['down','left','right']),rationale:z.string().max(200),
  source:z.enum(['bedrock-nova','local-heuristic']),modelId:z.string().max(128)
});
export type ScenePhysics=z.infer<typeof ScenePhysicsSchema>;
export function normalizeLight([x,y,z]:RGB):RGB{
  const length=Math.hypot(x,y,z);
  return length&&Number.isFinite(length)?[x/length,y/length,z/length]:[-.48,-.64,.6];
}
export function analyzeSceneHeuristic(input:z.infer<typeof AnalyzeRequestSchema>):ScenePhysics{
  const {meanR:r,meanG:g,meanB:b,meanLuminance:l,bottomEdgeY:y}=input.stats??{meanR:.72,meanG:.54,meanB:.32,meanLuminance:.56,bottomEdgeY:.74};
  const spread=Math.max(r,g,b)-Math.min(r,g,b);
  const material=r>.8&&g<.4&&b>g+.14&&b<r?'jelly':r>g&&g>b+.06&&g>r*.5?'honey':spread>.48?(r>.8&&g<.4?'molten_glass':'oil_paint'):
    l>.91||b>r+.12?'water':l>.57&&spread<.16?'mercury':r>b?'honey':'water';
  const tone={jelly:'Glossy raspberry',honey:'Warm golden',mercury:'Cool metallic',water:'Clear luminous',oil_paint:'Saturated',molten_glass:'Intense red'}[material];
  return {material,lightDirection:normalizeLight([-.48,-.72,.5]),ledges:[{points:[[0,y],[1,y]],friction:.42,restitution:.04,oneWay:true,confidence:input.stats?.bottomEdgeY!==undefined?.8:.5}],
    sceneTags:[tone,'tabletop'],suggestedMeltDirection:'down',rationale:`${tone} tones suggest ${material.replace('_',' ')}. A horizontal shelf supports the lower edge.`,source:'local-heuristic',modelId:'color-and-edge-v1'};
}
