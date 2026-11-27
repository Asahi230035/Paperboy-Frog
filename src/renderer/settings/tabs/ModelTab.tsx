import type { FormEvent } from 'react';
import {
  findPresetById,
  isLocalLlmEndpoint,
  LLM_PROVIDER_PRESETS,
  type LlmProviderPreset,
} from '@shared/llmPresets';
import type { LlmProvider, LlmTestResult, SearchProvider, SecretStatus } from '@shared/types';

const PRESET_GROUPS: Array<{ key: LlmProviderPreset['group']; title: string }> = [
  { key: 'china', title: '国内常用' },
  { key: 'international', title: '国际主流' },
  { key: 'local', title: '本地免费' },
];

export interface ModelTabProps {
  presetId: string;
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  temperature: number;
  timeoutMs: number;
  enableWebSearch: boolean;
  searchProvider: SearchProvider;
  llmApiKey: string;
  searchApiKey: string;
  secretStatus: SecretStatus | null;
  showAdvancedLlm: boolean;
  testResult: LlmTestResult | null;
  testingLlm: boolean;
  busy: boolean;
  onApplyPreset: (preset: LlmProviderPreset) => void;
  onChangeProvider: (provider: LlmProvider) => void;
  onChangeModel: (model: string) => void;
  onChangeBaseUrl: (url: string) => void;
  onChangeLlmApiKey: (key: string) => void;
  onChangeSearchProvider: (provider: SearchProvider) => void;
  onChangeSearchApiKey: (key: string) => void;
  onChangeEnableWebSearch: (enabled: boolean) => void;
  onToggleAdvancedLlm: () => void;
  onChangeTemperature: (temp: number) => void;
  onChangeTimeoutMs: (ms: number) => void;
  onClearSecrets: () => void;
  onTestConnection: () => void;
  onSave: (event: FormEvent) => void;
}

export function ModelTab({
  presetId,
  provider,
  baseUrl,
  model,
  temperature,
  timeoutMs,
  enableWebSearch,
  searchProvider,
  llmApiKey,
  searchApiKey,
  secretStatus,
  showAdvancedLlm,
  testResult,
  testingLlm,
  busy,
  onApplyPreset,
  onChangeProvider,
  onChangeModel,
  onChangeBaseUrl,
  onChangeLlmApiKey,
  onChangeSearchProvider,
  onChangeSearchApiKey,
  onChangeEnableWebSearch,
  onToggleAdvancedLlm,
  onChangeTemperature,
  onChangeTimeoutMs,
  onClearSecrets,
  onTestConnection,
  onSave,
}: ModelTabProps) {
  const activePreset = findPresetById(presetId);
  const isLocalEndpoint = isLocalLlmEndpoint(baseUrl);

  return (
    <form className="card" onSubmit={onSave}>
      <div className="card-head">
        <h2>大模型与联网搜索配置</h2>
        {secretStatus?.hasLlmApiKey && (
          <button
            type="button"
            className="btn-danger"
            disabled={busy || testingLlm}
            onClick={onClearSecrets}
          >
            清除已存密钥
          </button>
        )}
      </div>

      <div className="preset-section">
        <div className="preset-section-title">
          常见服务商一键预设（点选自动填入，仍可自由修改任意参数）
        </div>
        {PRESET_GROUPS.map((group) => (
          <div key={group.key} className="preset-group-row">
            <span className="preset-group-label">{group.title}</span>
            <div className="preset-chip-list">
              {LLM_PROVIDER_PRESETS.filter((p) => p.group === group.key).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={presetId === preset.id ? 'preset-chip active' : 'preset-chip'}
                  onClick={() => onApplyPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        ))}
        {activePreset && <p className="preset-hint">{activePreset.hint}</p>}
      </div>

      <div className="field-grid">
        <label className="field">
          <span>协议类型</span>
          <select
            value={provider}
            onChange={(e) => {
              const nextProvider = e.target.value as LlmProvider;
              onChangeProvider(nextProvider);
              if (nextProvider !== 'gemini' && searchProvider === 'llm-native') {
                onChangeSearchProvider('none');
              }
            }}
          >
            <option value="openai-compatible">
              OpenAI 兼容协议（OpenAI / DeepSeek / OpenRouter / 国内各家 / Ollama）
            </option>
            <option value="gemini">Google Gemini 原生协议</option>
            <option value="anthropic">Anthropic Claude 原生协议</option>
          </select>
        </label>

        <label className="field">
          <span>主编模型（Model · 可点选或手输）</span>
          <input
            type="text"
            list="llm-model-suggestions"
            value={model}
            onChange={(e) => onChangeModel(e.target.value)}
            placeholder="例如 deepseek-chat / gpt-4.1 / gemini-2.5-pro"
            required
          />
          <datalist id="llm-model-suggestions">
            {(activePreset?.modelSuggestions ?? []).map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
      </div>

      <label className="field">
        <span>Base URL</span>
        <input
          type="url"
          value={baseUrl}
          onChange={(e) => onChangeBaseUrl(e.target.value)}
          placeholder="https://api.openai.com/v1"
        />
      </label>

      <label className="field">
        <span>
          LLM API Key（
          {isLocalEndpoint
            ? '本地端点免 Key，可留空'
            : `系统密钥库加密保存 · ${secretStatus?.hasLlmApiKey ? '已保存' : '未配置'}`}
          ）
        </span>
        <input
          type="password"
          value={llmApiKey}
          onChange={(e) => onChangeLlmApiKey(e.target.value)}
          placeholder={
            isLocalEndpoint
              ? '本地 Ollama / LM Studio 无需填写 API Key'
              : secretStatus?.hasLlmApiKey
                ? '已加密存储；如需更换请输入新密钥'
                : '输入你的 API Key（sk-...）'
          }
          autoComplete="off"
        />
      </label>

      <div className="field-grid">
        <label className="field">
          <span>联网搜索补充引擎</span>
          <select
            value={
              provider !== 'gemini' && searchProvider === 'llm-native' ? 'none' : searchProvider
            }
            onChange={(e) => onChangeSearchProvider(e.target.value as SearchProvider)}
          >
            {provider === 'gemini' && (
              <option value="llm-native">Gemini 原生 Search Grounding</option>
            )}
            <option value="tavily">Tavily Search API</option>
            <option value="brave">Brave Search API</option>
            <option value="serper">Serper API</option>
            <option value="none">仅使用内置公开直连源（GitHub / Steam / Bangumi / RSS 等）</option>
          </select>
        </label>

        <label className="field">
          <span>搜索 API Key（选填 · 仅 Tavily/Brave/Serper 需要）</span>
          <input
            type="password"
            value={searchApiKey}
            onChange={(e) => onChangeSearchApiKey(e.target.value)}
            placeholder={secretStatus?.hasSearchApiKey ? '已加密存储' : '如使用第三方搜索可填'}
            autoComplete="off"
          />
        </label>
      </div>

      <div className="advanced-toggle-row">
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={enableWebSearch}
            onChange={(e) => onChangeEnableWebSearch(e.target.checked)}
          />
          <span>启用双引擎探索（公开直连连接器 + 大模型联网长尾补齐）</span>
        </label>
        <button type="button" className="btn-secondary" onClick={onToggleAdvancedLlm}>
          {showAdvancedLlm ? '收起高级参数' : '高级参数'}
        </button>
      </div>

      {showAdvancedLlm && (
        <div className="field-grid advanced-panel">
          <label className="field">
            <span>写作发散度（Temperature：{temperature.toFixed(2)}）</span>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.05}
              value={temperature}
              onChange={(e) => onChangeTemperature(Number(e.target.value))}
            />
          </label>

          <label className="field">
            <span>单次请求超时（秒）</span>
            <input
              type="number"
              min={10}
              max={180}
              step={5}
              value={Math.round(timeoutMs / 1000)}
              onChange={(e) =>
                onChangeTimeoutMs(Math.max(10, Math.min(180, Number(e.target.value) || 45)) * 1000)
              }
            />
          </label>
        </div>
      )}

      {testResult && (
        <div className={testResult.ok ? 'test-result ok' : 'test-result fail'}>
          <strong>{testResult.ok ? '✓ 连通测试通过' : '✕ 连通测试失败'}</strong>
          <span>
            {testResult.message}
            {testResult.latencyMs > 0 ? `（耗时 ${testResult.latencyMs}ms）` : ''}
          </span>
        </div>
      )}

      <div className="actions inline-actions">
        <button
          type="button"
          className="btn-secondary"
          disabled={busy || testingLlm}
          onClick={onTestConnection}
        >
          {testingLlm ? '测试连接中…' : '保存并测试 API 连接'}
        </button>
        <button type="submit" className="btn-primary" disabled={busy || testingLlm}>
          {busy ? '保存中…' : '保存模型与密钥设置'}
        </button>
      </div>
    </form>
  );
}
