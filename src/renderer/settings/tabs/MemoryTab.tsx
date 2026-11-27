import { useState, type FormEvent } from 'react';
import type { MemoryCategory, MemoryItem } from '@shared/types';

const ACTIVE_MEMORY_CATEGORIES: Array<[MemoryCategory, string]> = [
  ['long_term', '长期兴趣'],
  ['goal', '近期目标'],
  ['tracking', '持续追踪'],
  ['negative', '少推过滤'],
];

const MEMORY_CATEGORY_LABELS: Record<MemoryItem['category'], string> = {
  long_term: '长期兴趣',
  goal: '近期目标',
  tracking: '持续追踪',
  negative: '少推过滤',
  aesthetic: '偏好备注',
};

export interface MemoryTabProps {
  memories: readonly MemoryItem[];
  busy: boolean;
  onCreateMemory: (category: MemoryCategory, content: string) => Promise<boolean>;
  onUpdateMemory: (id: string, category: MemoryCategory, content: string) => Promise<boolean>;
  onDeleteMemory: (id: string) => void;
}

export function MemoryTab({
  memories,
  busy,
  onCreateMemory,
  onUpdateMemory,
  onDeleteMemory,
}: MemoryTabProps) {
  const [memoryFilter, setMemoryFilter] = useState<'all' | MemoryCategory>('all');
  const [newMemCategory, setNewMemCategory] = useState<MemoryCategory>('long_term');
  const [newMemContent, setNewMemContent] = useState('');
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemCategory, setEditingMemCategory] = useState<MemoryCategory>('long_term');
  const [editingMemContent, setEditingMemContent] = useState('');

  const handleSubmitCreate = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = newMemContent.trim();
    if (!cleaned) return;
    const ok = await onCreateMemory(newMemCategory, cleaned);
    if (ok) setNewMemContent('');
  };

  const handleStartEdit = (item: MemoryItem) => {
    setEditingMemId(item.id);
    setEditingMemCategory(item.category);
    setEditingMemContent(item.content);
  };

  const handleSaveEdit = async (id: string) => {
    const cleaned = editingMemContent.trim();
    if (!cleaned) return;
    const ok = await onUpdateMemory(id, editingMemCategory, cleaned);
    if (ok) setEditingMemId(null);
  };

  const filtered = memories.filter((m) => memoryFilter === 'all' || m.category === memoryFilter);

  return (
    <section className="card">
      <div className="card-head">
        <h2>青蛙的小本本（长期兴趣与偏好记忆）</h2>
        <span className="muted-tag">完全本地存储 · 随时可增删改</span>
      </div>

      <form className="memory-add-form" onSubmit={(e) => void handleSubmitCreate(e)}>
        <select
          value={newMemCategory}
          onChange={(e) => setNewMemCategory(e.target.value as MemoryCategory)}
          aria-label="记忆分类"
        >
          {ACTIVE_MEMORY_CATEGORIES.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={newMemContent}
          onChange={(e) => setNewMemContent(e.target.value)}
          placeholder="手动记一笔给小青蛙（例如：偏爱：Rust 异步生态 / 少推：AI 营销水文）"
          maxLength={300}
        />
        <button
          type="submit"
          className="btn-primary"
          disabled={busy || newMemContent.trim().length === 0}
        >
          写入小本本
        </button>
      </form>

      <div className="memory-filter-bar" role="tablist" aria-label="按分类筛选记忆">
        <button
          type="button"
          className={memoryFilter === 'all' ? 'preset-chip active' : 'preset-chip'}
          onClick={() => setMemoryFilter('all')}
        >
          全部 ({memories.length})
        </button>
        {ACTIVE_MEMORY_CATEGORIES.map(([key, label]) => {
          const count = memories.filter((m) => m.category === key).length;
          return (
            <button
              key={key}
              type="button"
              className={memoryFilter === key ? 'preset-chip active' : 'preset-chip'}
              onClick={() => setMemoryFilter(key)}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="empty-journal">
          <p>{memories.length === 0 ? '小本本目前还是空白页呢。' : '当前分类下还没有记录。'}</p>
          <p className="sub">
            你可以在上方手动记一笔，或在聊天与 PDF 印章反馈中让小青蛙自动学习你的品味。
          </p>
        </div>
      ) : (
        <ul className="memory-list">
          {filtered.map((item) => {
            const isEditing = editingMemId === item.id;
            return (
              <li key={item.id} className="memory-row">
                {isEditing ? (
                  <div className="memory-edit-inline">
                    <select
                      value={editingMemCategory}
                      onChange={(e) => setEditingMemCategory(e.target.value as MemoryCategory)}
                    >
                      {ACTIVE_MEMORY_CATEGORIES.map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={editingMemContent}
                      onChange={(e) => setEditingMemContent(e.target.value)}
                      maxLength={300}
                    />
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busy || editingMemContent.trim().length === 0}
                        onClick={() => void handleSaveEdit(item.id)}
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => setEditingMemId(null)}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div>
                      <span className="memory-cat">{MEMORY_CATEGORY_LABELS[item.category]}</span>
                      <p>{item.content}</p>
                    </div>
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => handleStartEdit(item)}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="btn-danger"
                        disabled={busy}
                        onClick={() => onDeleteMemory(item.id)}
                      >
                        划掉
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
