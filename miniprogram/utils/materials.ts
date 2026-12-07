/** 材料组展开：把 material_ref 替换为材料内容（单层，避免递归）。 */
import type { ContentBlock, Material, Question } from '../core/domain/types';

export function expandMaterials(question: Question, materials: Material[]): Question {
  if (materials.length === 0 || !question.content.some((b) => b.type === 'material_ref')) return question;
  const map = new Map(materials.map((m) => [m.id, m]));
  const blocks: ContentBlock[] = [];
  for (const block of question.content) {
    if (block.type === 'material_ref' && block.materialId) {
      const material = map.get(block.materialId);
      if (material) {
        material.content.forEach((b) => blocks.push(b));
        continue;
      }
    }
    blocks.push(block);
  }
  return { ...question, content: blocks };
}