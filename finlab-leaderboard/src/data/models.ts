import type { Model } from '../types';

export const models: Record<string, Model> = {
  'SWE-2': {
    icon: 'cognition', provider: 'Cognition', color: '#183898', modelId: 'devin/swe-2',
    sourceBatch: 'benchmark30-swe2-20261126', batchId: 'b3026',
  },
  'Qwen 3.8 Flash': {
    icon: 'qwen', provider: 'Alibaba', color: '#68a8d8', modelId: 'qwen3.8-flash',
    sourceBatch: 'benchmark30-qwen38-flash-20261129', batchId: 'q38f',
  },
  'DeepSeek 4.1 Flash': {
    icon: 'deepseek', provider: 'DeepSeek', color: '#0060b0', modelId: 'deepseek-flash',
    sourceBatch: 'benchmark30-deepseek41-flash-20261127', batchId: 'ds41f',
  },
};

export const modelColor = (name: string) => models[name]?.color ?? '#0060b0';
