/** 从宽松的 AI 答案值推断 DPQB 答案规则。 */
export function inferAnswerRuleFromValue(value: unknown, type: string): unknown {
  if (type === 'true_false') {
    const text = String(value).trim();
    const truthy = value === true || /^(对|正确|√|✓|T|true|是)$/i.test(text);
    return { rule: 'boolean', value: truthy };
  }
  if (type === 'single_choice' || type === 'multiple_choice') {
    const values = Array.isArray(value)
      ? value.map(String)
      : String(value)
          .split(/[,，、\s]+/)
          .filter(Boolean);
    return { rule: 'choice', values };
  }
  if (type === 'number_input') {
    const match = String(value).match(/[+-]?\d+(?:\.\d+)?/);
    return { rule: 'number', value: match ? match[0] : String(value) };
  }
  if (type === 'fraction_input') {
    const match = String(value).match(/([+-]?\d+)\s*\/\s*(\d+)/);
    if (match) {
      return {
        rule: 'fraction',
        numerator: Number(match[1]),
        denominator: Number(match[2]),
        allowEquivalent: true,
      };
    }
    return { rule: 'number', value: String(value) };
  }
  if (type === 'fill_blank') {
    const text = String(value);
    const parts = text.split(/[|｜]/).map((s) => s.trim()).filter(Boolean);
    return {
      rule: 'blanks',
      blanks: (parts.length ? parts : [text]).map((part, index) => ({
        id: `b${index + 1}`,
        rule: 'text',
        value: part,
      })),
    };
  }
  return { rule: 'manual' };
}