import type { FormEvent } from 'react';
import type { EditorialLanguage, PersonaSummary } from '@shared/types';
import { buildAssetUrl } from '../../pet/manifest';

export const CUSTOM_PERSONA_TEMPLATE = `id: coffee_frog
name: 深夜咖啡馆青蛙
description: 喜欢在雨夜磨手冲咖啡的小青蛙主编，语气松弛、偏爱冷门长文与独立创作。
voice_rules:
  - 说话舒缓带一点咖啡香气与深夜电台感，偶尔轻声“呱”一下。
  - 回复简洁有画面感，绝不用客服腔。
  - 严格忠于真实来源，不编造未查证的信息。
onboarding_style:
  greeting: "呱，刚冲好一杯手冲耶加雪菲。今晚想让我去哪片互联网夜色里帮你逛逛？"
  ask_duration: "收到，这趟想让我逛多久再把热乎的刊物背回来？"
  ask_format: "这次想排成经典晨报、青蛙画报，还是连环蛙刊？"
  ask_count: "这期想让我收录几篇呀？（1–20 任选，单篇精读也可以）"
  confirm_prefix: "来核对一下今晚的采编单："
  depart_ack: "咖啡杯先放桌角，我去外面逛一圈，挑够好东西就回来递给你。"
feedback_lines:
  up: "呱，记在吧台小本子上了，下次多留意这类好东西。"
  down: "好嘞，这类先收进抽屉，下期尽量少挑。"
delivery_lines:
  ready_to_claim: "呱！《{title}》配着晚风刚印好，点我领取。"
  claimed: "刊物放到桌面啦，配杯热饮慢慢翻吧。"
  empty_result: "今晚逛了一圈还没遇上够格的好文章，换个方向再找找看？"
editor_note_prompt: "以深夜咖啡馆里整理手账的青蛙主编口吻，用 80-120 字写一段温润松弛、贴合本期真实条目的卷首手记。"
`;

export interface PersonaTabProps {
  personas: readonly PersonaSummary[];
  personaId: string;
  yamlEditorOpen: boolean;
  yamlDraft: string;
  editingPersonaLabel: string;
  outputLanguage: EditorialLanguage;
  deliveryDir: string;
  autoOpenPdf: boolean;
  busy: boolean;
  onToggleNewYaml: () => void;
  onImportPersonaFile: () => void;
  onOpenPersonasDir: () => void;
  onSelectPersona: (persona: PersonaSummary) => void;
  onClonePersona: (persona: PersonaSummary) => void;
  onEditCustomPersona: (persona: PersonaSummary) => void;
  onDeleteCustomPersona: (persona: PersonaSummary) => void;
  onChangeYamlDraft: (val: string) => void;
  onCloseYamlEditor: () => void;
  onSaveCustomPersona: (activateAfterSave: boolean) => void;
  onChangeOutputLanguage: (lang: EditorialLanguage) => void;
  onChangeDeliveryDir: (dir: string) => void;
  onPickDeliveryDir: () => void;
  onChangeAutoOpenPdf: (autoOpen: boolean) => void;
  onSaveDelivery: (event: FormEvent) => void;
}

export function PersonaTab({
  personas,
  personaId,
  yamlEditorOpen,
  yamlDraft,
  editingPersonaLabel,
  outputLanguage,
  deliveryDir,
  autoOpenPdf,
  busy,
  onToggleNewYaml,
  onImportPersonaFile,
  onOpenPersonasDir,
  onSelectPersona,
  onClonePersona,
  onEditCustomPersona,
  onDeleteCustomPersona,
  onChangeYamlDraft,
  onCloseYamlEditor,
  onSaveCustomPersona,
  onChangeOutputLanguage,
  onChangeDeliveryDir,
  onPickDeliveryDir,
  onChangeAutoOpenPdf,
  onSaveDelivery,
}: PersonaTabProps) {
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>青蛙性格包（内置三性格 + 自定义 YAML）</h2>
          <div className="inline-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={onToggleNewYaml}
            >
              {yamlEditorOpen ? '收起 YAML 编辑器' : '+ 新建自定义性格'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={onImportPersonaFile}
            >
              导入 .yaml
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={onOpenPersonasDir}
            >
              打开性格目录
            </button>
          </div>
        </div>

        <div className="persona-grid">
          {personas.map((item) => {
            const isActive = item.id === personaId;
            return (
              <article
                key={item.id}
                className={isActive ? 'persona-stamp-card active' : 'persona-stamp-card'}
              >
                <div className="persona-stamp-layout">
                  <img
                    className="persona-portrait px-img"
                    src={buildAssetUrl(item.portraitAsset)}
                    width={64}
                    height={64}
                    alt={`${item.name}立绘`}
                  />
                  <div className="persona-stamp-content">
                    <div className="persona-stamp-head">
                      <strong>
                        {item.name}
                        <span className="persona-id-code">({item.id})</span>
                      </strong>
                      <div className="persona-badges">
                        <span className={item.isBuiltin ? 'theme-tag' : 'custom-tag'}>
                          {item.isBuiltin ? '内置' : '自定义'}
                        </span>
                        {isActive && <span className="stamp-badge">当前启用</span>}
                      </div>
                    </div>
                    <p className="persona-desc">{item.description}</p>
                    <blockquote className="persona-quote">
                      “{item.onboarding_style.greeting}”
                    </blockquote>
                    <div className="persona-card-actions">
                      {!isActive && (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={busy}
                          onClick={() => onSelectPersona(item)}
                        >
                          切换为当前性格
                        </button>
                      )}
                      {item.isBuiltin ? (
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={busy}
                          onClick={() => onClonePersona(item)}
                        >
                          复制并定制
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={busy}
                            onClick={() => onEditCustomPersona(item)}
                          >
                            编辑 YAML
                          </button>
                          <button
                            type="button"
                            className="btn-danger"
                            disabled={busy}
                            onClick={() => onDeleteCustomPersona(item)}
                          >
                            删除
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {yamlEditorOpen && (
          <div className="persona-yaml-studio">
            <div className="persona-studio-head">
              <strong>{editingPersonaLabel}</strong>
              <span className="muted-tag">id 仅支持英文/数字/_/-，且不能与内置性格重名</span>
            </div>
            <textarea
              className="yaml-editor"
              rows={16}
              spellCheck={false}
              value={yamlDraft}
              onChange={(e) => onChangeYamlDraft(e.target.value)}
            />
            <div className="actions inline-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={onCloseYamlEditor}
              >
                取消
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => onSaveCustomPersona(false)}
              >
                仅保存性格包
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => onSaveCustomPersona(true)}
              >
                保存并立即启用
              </button>
            </div>
          </div>
        )}
      </section>

      <form className="card" onSubmit={onSaveDelivery}>
        <div className="card-head">
          <h2>刊物语言与桌面投递设置</h2>
        </div>

        <label className="field">
          <span>默认刊物编辑语言（聊天派单时也可随时口头或点胶囊切换）</span>
          <select
            value={outputLanguage}
            onChange={(e) => onChangeOutputLanguage(e.target.value as EditorialLanguage)}
          >
            <option value="zh">简体中文（自动将外文素材编译为流畅中文）</option>
            <option value="en">English（英文编排，自动将中文素材编译为英文）</option>
          </select>
        </label>

        <label className="field">
          <span className="field-label-with-icon">
            <img
              className="px-img"
              src={buildAssetUrl('ui/folder_icon_64.png')}
              width={18}
              height={18}
              alt=""
            />
            默认 PDF 桌面交付目录
          </span>
          <div className="dir-picker-row">
            <input
              type="text"
              value={deliveryDir}
              onChange={(e) => onChangeDeliveryDir(e.target.value)}
            />
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={onPickDeliveryDir}
            >
              选择文件夹…
            </button>
          </div>
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={autoOpenPdf}
            onChange={(e) => onChangeAutoOpenPdf(e.target.checked)}
          />
          <span>点击青蛙领取刊物落盘桌面后，自动用系统阅读器打开 PDF</span>
        </label>

        <div className="actions">
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? '保存中…' : '保存交付与语言偏好'}
          </button>
        </div>
      </form>
    </>
  );
}
