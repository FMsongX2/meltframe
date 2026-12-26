import {encodeRecipe,recipeFromBase64Url,recipeHashHex,recipeToBase64Url} from '../physics/recipe';
import type {CourseId,MaterialId,MeltRecipe,RecipeEvent,RGB} from '../physics/types';

export const formatLtreeLabel=(id:string)=>'m'+id.toLowerCase().replaceAll('-','').replace(/[^a-z0-9]/g,'');
export const isValidLtreePath=(path:string)=>path.split('.').every(label=>/^[A-Za-z0-9_]+$/.test(label));
export const demos={espresso:'Espresso',apple:'Ruby Apple',toy:'Ceramic Robot'};
export type Demo=keyof typeof demos;
export const isDemo=(scene:string):scene is Demo=>Object.hasOwn(demos,scene);
export type FamilyMember={id:string;parentId:string|null;lineage:string;depth:number;title:string};
export type MeltSummary=FamilyMember&{
  tagline?:string;
  scene:string;course:CourseId;material:MaterialId;recipeBytes:number;recipeHash:string;finalStateHash:string|null;
  thumbnailUrl:string;source:'curated'|'cloud';allowRemix:boolean;publishedAt:string;reactions:Record<'love'|'wow'|'fire',number>;
};
export type MeltDetail=MeltSummary&{recipeBase64:string;expectedTicks:number;dimensions?:[number,number]};

export function parseRecipe(value:string){
  if(value.length>87382||!/^[-_A-Za-z0-9]+$/.test(value))throw new Error('Invalid recipe encoding');
  const recipe=recipeFromBase64Url(value);
  if(!recipe.particleCount||recipe.events.some(e=>e.tick>recipe.ticks)||recipeToBase64Url(recipe)!==value)throw new Error('Invalid recipe');
  return recipe;
}
export function sharedRecipe(scene:string|null,value:string|null){
  if(!scene||!isDemo(scene)||!value)throw new Error('Missing demo or recipe');
  const recipe=parseRecipe(value);
  if(recipe.scene!==scene)throw new Error('Recipe scene mismatch');
  return recipe;
}
const settings:Record<Demo,[number,number,number,RGB]>={
  espresso:[.72,.42,.04,[-.48,-.72,.5]],apple:[.755,.46,.05,[-.52,-.7,.49]],toy:[.765,.38,.06,[-.46,-.74,.49]]
};
export function buildCuratedRecipe(scene:Demo,material:MaterialId,events:RecipeEvent[]=[],course:CourseId='shelf'):MeltRecipe{
  const [y,friction,restitution,lightDirection]=settings[scene];
  return {scene,material,course,version:course==='shelf'?1:2,engine:'pbf-q16-v1',particleCount:course==='cascade3d'?3200:8500,seed:42,ticks:course==='shelf'?240:300,gravity:[0,980],wave:{active:true,duration:240},lightDirection,
    ledges:course==='shelf'?[{points:[[0,y],[1,y]],friction,restitution,oneWay:true}]:[],events};
}
export function demoDetail(id:string,title:string,recipe:MeltRecipe,lineage='',parentId:string|null=null,publishedAt=''):MeltDetail{
  return {id,title,parentId,lineage,depth:lineage.split('.').length-1,scene:recipe.scene,course:recipe.course??'shelf',material:recipe.material,expectedTicks:recipe.ticks,
    recipeBase64:recipeToBase64Url(recipe),recipeBytes:encodeRecipe(recipe).length,recipeHash:recipeHashHex(recipe),finalStateHash:null,
    thumbnailUrl:`/demos/${recipe.scene}/photo.webp`,source:'curated',allowRemix:true,publishedAt,reactions:{love:0,wow:0,fire:0}};
}
const torch=(tick:number,x:number,y:number):RecipeEvent=>({type:'torch',tick,x,y,heat:62000,radius:105});
const entries:[string,string,string,string,string|null,MeltRecipe][]=[
  ['espresso-honey-root','Espresso in Amber','Amber honey melt on a walnut shelf','m01espresso',null,buildCuratedRecipe('espresso','honey')],
  ['espresso-honey-pour','Right Bank Pour','Tilted gravity pour across the shelf','m01espresso.m02espressopour','espresso-honey-root',buildCuratedRecipe('espresso','honey',[{tick:100,type:'gravity',gravity:[420,880]}])],
  ['espresso-mercury-remix','Silver Sweep','Quicksilver sweep · Gen 2 remix','m01espresso.m02espressopour.m03espressomercury','espresso-honey-pour',buildCuratedRecipe('espresso','mercury',[torch(12,25000,30000),torch(24,32000,32000),torch(36,39500,33000),{tick:90,type:'gravity',gravity:[-420,880]}])],
  ['apple-oil-root','Ruby Impasto','Thick ruby oil impasto on wood','m04appleoil',null,buildCuratedRecipe('apple','oil_paint')],
  ['apple-mercury-remix','Quicksilver Orchard','Mirror mercury stirred mid-melt','m04appleoil.m05applemercury','apple-oil-root',buildCuratedRecipe('apple','mercury',[{type:'stir',tick:155,x:32768,y:42000,radius:180,dx:1500,dy:-900}])],
  ['toy-molten-root','Kiln Glow','Radiant molten glass heated by torch','m06toymolten',null,buildCuratedRecipe('toy','molten_glass',[torch(8,32000,24000),torch(60,35000,35500),torch(120,30000,42000)])],
  ['apple-jelly-cascade','Ruby Apple · Golden Cascade','9:16 jelly cascade over wheel & pegs','m07applecascade',null,buildCuratedRecipe('apple','jelly',[],'cascade')],
  ['toy-jelly-plinko','Ceramic Robot · Plinko Drop','Bouncy 9:16 Plinko bead pinball','m08toyplinko',null,buildCuratedRecipe('toy','jelly',[],'plinko')],
  ['apple-jelly-3d','Ruby Apple · 3D Cascade','3D inflated apple pouring as glossy liquid','m09apple3d',null,buildCuratedRecipe('apple','jelly',[],'cascade3d')],
  ['toy-beads-3d','Ceramic Robot · 3D Liquid-to-Beads','3D robot morphing from liquid to gel to beads','m10toybeads3d',null,buildCuratedRecipe('toy','jelly',[
    {tick:100,type:'granularity',granularity:128},{tick:190,type:'granularity',granularity:255}
  ],'cascade3d')]
];
export const CURATED_MELTS=entries.map(([id,title,tagline,path,parent,recipe],i)=>({
  ...demoDetail(id,title,recipe,path,parent,`2026-12-26T0${i}:00:00Z`),tagline
}));
export const getCuratedMelt=(id:string)=>CURATED_MELTS.find(m=>m.id===id);
export function getCuratedFamily(id:string){
  const root=getCuratedMelt(id)?.lineage.split('.')[0];
  return CURATED_MELTS.filter(m=>m.lineage.split('.')[0]===root).sort((a,b)=>a.depth-b.depth||a.publishedAt.localeCompare(b.publishedAt));
}
