import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Merge only rigid siblings. Dynamic body, tail, wings and articulation groups
// retain their original animation and independent transforms.
export function batchRigidMeshes(root){
 root.traverse(group=>{
  if(!group.isGroup)return;
  const batches=new Map();
  for(const m of [...group.children]){
   if(!m.isMesh||m.isInstancedMesh||m.geometry.attributes.position.usage===T.DynamicDrawUsage||Array.isArray(m.material)||m.children.length)continue;
   const key=m.material.uuid+':'+Object.keys(m.geometry.attributes).sort().join(',');
   if(!batches.has(key))batches.set(key,[]);
   batches.get(key).push(m);
  }
  for(const meshes of batches.values()){
   if(meshes.length<2)continue;
   const parts=meshes.map(m=>{m.updateMatrix();const g=m.geometry.clone();g.applyMatrix4(m.matrix);return g;});
   const merged=mergeGeometries(parts);parts.forEach(g=>g.dispose());
   if(!merged)continue;
   group.add(new T.Mesh(merged,meshes[0].material));
   for(const m of meshes){group.remove(m);m.geometry.dispose();}
  }
 });
}
