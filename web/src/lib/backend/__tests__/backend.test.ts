import {expect,it} from 'vitest';
import {CURATED_MELTS,formatLtreeLabel,getCuratedFamily,getCuratedMelt,isValidLtreePath,parseRecipe,sharedRecipe} from '../curated';
import {encodeRecipe,recipeFromBase64Url,recipeHashHex,recipeToBase64Url} from '../../physics/recipe';

it.each(CURATED_MELTS)('round trips $id with its binary identity and lineage',m=>{
  const recipe=recipeFromBase64Url(m.recipeBase64);
  expect(recipeToBase64Url(recipe)).toBe(m.recipeBase64);
  expect(recipeHashHex(recipe)).toBe(m.recipeHash);
  expect(encodeRecipe(recipe).length).toBe(m.recipeBytes);
  expect(recipe.course).toBe(m.course);
  expect(recipe.version).toBe(m.course==='shelf'?1:2);
  expect(recipe.ticks).toBe(m.course==='shelf'?240:300);
  expect(recipe.wave).toEqual({active:true,duration:240});
  expect(isValidLtreePath(m.lineage)).toBe(true);
  if(m.parentId)expect(m.lineage.startsWith(`${getCuratedMelt(m.parentId)!.lineage}.`)).toBe(true);
});
it('lists the complete espresso tree from any generation',()=>{
  expect(CURATED_MELTS).toHaveLength(10);
  expect(parseRecipe(getCuratedMelt('toy-beads-3d')!.recipeBase64)).toMatchObject({course:'cascade3d',events:[
    {tick:100,type:'granularity',granularity:128},{tick:190,type:'granularity',granularity:255}
  ]});
  expect(parseRecipe(getCuratedMelt('apple-jelly-3d')!.recipeBase64)).toMatchObject({course:'cascade3d',particleCount:3200,material:'jelly',seed:42});
  expect(getCuratedMelt('apple-jelly-cascade')).toMatchObject({course:'cascade',material:'jelly',lineage:'m07applecascade'});
  expect(getCuratedMelt('toy-jelly-plinko')).toMatchObject({course:'plinko',material:'jelly',lineage:'m08toyplinko'});
  for(const id of ['espresso-honey-root','espresso-mercury-remix'])expect(getCuratedFamily(id).map(m=>m.depth)).toEqual([0,1,2]);
});
it('formats safe labels and rejects invalid paths',()=>{
  expect(formatLtreeLabel('06FD1153-AFA8-4912-B1C6-52C72FA58C74')).toMatch(/^[A-Za-z0-9_]+$/);
  for(const path of ['a..b','a.b-c','.a',''])expect(isValidLtreePath(path)).toBe(false);
});
it('rejects mismatched scenes, corrupt data and oversized recipes',()=>{
  const {recipeBase64}=CURATED_MELTS[0];
  expect(sharedRecipe('espresso',recipeBase64).scene).toBe('espresso');
  for(const scene of ['apple','../toy',null])expect(()=>sharedRecipe(scene,recipeBase64)).toThrow();
  for(const value of ['!',recipeBase64.slice(1),'A'.repeat(87383)])expect(()=>parseRecipe(value)).toThrow();
});
