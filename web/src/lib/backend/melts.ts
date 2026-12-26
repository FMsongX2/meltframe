import 'server-only';
import {z} from 'zod';
import {isDemo,parseRecipe,type MeltDetail} from './curated';

export const publishSchema=z.strictObject({course:z.enum(['shelf','cascade','plinko','cascade3d']).optional(),title:z.string().trim().min(1).max(100),visibility:z.enum(['private','unlisted','public']),allowRemix:z.boolean(),parentId:z.uuid().optional(),
  foregroundId:z.uuid(),maskId:z.uuid(),plateId:z.uuid(),thumbnailId:z.uuid().optional(),recipeBase64:z.string().max(87382),finalStateHash:z.string().regex(/^[a-fA-F0-9]{64}$/)});
export const columns='id,parent_id,lineage,title,allow_remix,recipe,recipe_hash,final_state_hash,published_at,thumbnail_id,foreground:assets!foreground_id(width,height)';
type Row={id:string;parent_id:string|null;lineage:string;title:string;allow_remix:boolean;recipe:string;recipe_hash:string;final_state_hash:string;published_at:string;thumbnail_id:string|null;foreground:{width:number;height:number}};
export function cloudMelt(row:Row):MeltDetail{
  const bytes=Buffer.from(row.recipe.slice(2),'hex'),recipeBase64=bytes.toString('base64url');
  const {scene,ticks,material,course='shelf'}=parseRecipe(recipeBase64);
  const thumbnailUrl=row.thumbnail_id||!isDemo(scene)?`/api/melts/${row.id}/assets/${row.thumbnail_id?'thumbnail':'foreground'}`:`/demos/${scene}/photo.webp`;
  return {id:row.id,parentId:row.parent_id,lineage:row.lineage,depth:row.lineage.split('.').length-1,title:row.title,allowRemix:row.allow_remix,scene,course,material,recipeBase64,expectedTicks:ticks,
    dimensions:[row.foreground.width,row.foreground.height],recipeBytes:bytes.length,recipeHash:row.recipe_hash.slice(2),finalStateHash:row.final_state_hash.slice(2),
    thumbnailUrl,source:'cloud',publishedAt:row.published_at,reactions:{love:0,wow:0,fire:0}};
}
