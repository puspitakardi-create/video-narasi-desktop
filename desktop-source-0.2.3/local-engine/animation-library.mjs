import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const DIR=path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR=process.env.ANIMACUAN_DATA_DIR||path.resolve(DIR,"..");
export const ANIMATION_LIBRARY_ROOT=path.join(DATA_DIR,"animation-library");
const CATALOG=path.join(ANIMATION_LIBRARY_ROOT,"catalog.json");
async function readCatalog(){try{const s=await fs.readFile(CATALOG,"utf8");const d=JSON.parse(s.replace(/^\uFEFF/,""));return Array.isArray(d.items)?d:{items:[],sources:[]};}catch{return{items:[],sources:[]};}}
export async function getAnimationLibraryStatus(){const d=await readCatalog();const counts={};for(const x of d.items)counts[x.category]=(counts[x.category]||0)+1;return{installed:d.items.length>0,root:ANIMATION_LIBRARY_ROOT,generatedAt:d.generatedAt||null,itemCount:d.items.length,sourceCount:(d.sources||[]).length,counts,sources:(d.sources||[]).map(({id,name,license,repo})=>({id,name,license,repo}))};}
export async function searchAnimationLibrary({query="",category="",limit=30}={}){const d=await readCatalog();const terms=String(query).toLowerCase().trim().split(/\s+/).filter(Boolean);const cat=String(category).toLowerCase().trim();const max=Math.max(1,Math.min(100,Number(limit)||30));const items=d.items.filter(x=>{if(cat&&x.category!==cat)return false;const h=[x.name,x.category,x.source,x.license,...(x.tags||[])].join(" ").toLowerCase();return terms.every(t=>h.includes(t));}).slice(0,max);return{query,category:cat||null,total:items.length,items};}
export async function resolveAnimationLibraryFile(relative){const clean=String(relative||"").replace(/\\/g,"/").replace(/^\/+/,"");if(!clean||clean.includes("\0")||clean.split("/").includes(".."))throw new Error("Path aset tidak valid.");const full=path.resolve(ANIMATION_LIBRARY_ROOT,clean);if(!full.startsWith(ANIMATION_LIBRARY_ROOT+path.sep))throw new Error("Path aset di luar Library.");const stat=await fs.stat(full);if(!stat.isFile()||stat.size>40*1024*1024)throw new Error("Aset tidak tersedia atau terlalu besar.");return{full,size:stat.size,extension:path.extname(full).toLowerCase()};}
