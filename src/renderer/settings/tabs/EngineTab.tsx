import type {
  AppSettings,
  AudioSettings,
  EngineHealth,
  SecretStatus,
  TypingMonitorStatus,
  TypingSettings,
  TypingStats,
  TypingTileDisplayMode,
} from '@shared/types';
import type { SoundEffectId } from '../../audio/soundManager';

const ENGINE_STATUS_LABELS: Record<EngineHealth['status'], string> = {
  ready: '运行中',
  starting: '启动中',
  restarting: '自动重连中',
  error: '异常',
  stopped: '已停止',
};

export interface EngineTabProps {
  audio: AudioSettings;
  typing: TypingSettings;
  typingStatus: TypingMonitorStatus | null;
  typingStats: TypingStats | null;
  health: EngineHealth | null;
  settings: AppSettings | null;
  secretStatus: SecretStatus | null;
  busy: boolean;
  onUpdateAudioPatch: (patch: Partial<AudioSettings>) => void;
  onUpdateTypingPatch: (patch: Partial<TypingSettings>) => void;
  onToggleTypingMode: () => void;
  onOpenAccessibilitySettings: () => void;
  onResetTypingStats: () => void;
  onPreviewSound: (effect: SoundEffectId) => void;
  onResetPetPosition: () => void;
  onRestartWorker: () => void;
}

export function EngineTab({
  audio,
  typing,
  typingStatus,
  typingStats,
  health,
  settings,
  secretStatus,
  busy,
  onUpdateAudioPatch,
  onUpdateTypingPatch,
  onToggleTypingMode,
  onOpenAccessibilitySettings,
  onResetTypingStats,
  onPreviewSound,
  onResetPetPosition,
  onRestartWorker,
}: EngineTabProps) {
  const isTypingActive = typingStatus?.mode === 'typing';
  const typingSourceLabel = !isTypingActive
    ? '未开启（日常陪伴模式）'
    : typingStatus?.source === 'global'
      ? '全局键盘实时同步中'
      : typingStatus?.needsAccessibilityPrompt
        ? '节奏演示中（未授予系统辅助功能权限）'
        : '节奏演示中';

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>桌面打字陪伴（复古打字机）</h2>
          <div className="inline-actions">
            {typingStatus?.needsAccessibilityPrompt && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={onOpenAccessibilitySettings}
              >
                打开辅助功能授权
              </button>
            )}
            <button
              type="button"
              className={isTypingActive ? 'btn-secondary' : 'btn-primary'}
              disabled={busy}
              onClick={onToggleTypingMode}
            >
              {isTypingActive ? '退出打字模式' : '开启打字模式'}
            </button>
          </div>
        </div>

        <div className="field-grid">
          <label className="field">
            <span>活字铅块显示（隐私档位）</span>
            <select
              aria-label="活字铅块显示"
              value={typing.tileDisplayMode}
              onChange={(e) =>
                onUpdateTypingPatch({ tileDisplayMode: e.target.value as TypingTileDisplayMode })
              }
            >
              <option value="real">真实键帽（默认 · 密码框由系统自动屏蔽）</option>
              <option value="random">随机报社活字（仅显示动效，不显真实键帽）</option>
              <option value="off">关闭活字弹出（仅小青蛙敲打字机动作）</option>
            </select>
          </label>

          <div className="field">
            <span>当前同步状态与试听</span>
            <div className="inline-actions">
              <span className="muted-tag" style={{ margin: 0 }}>
                {typingSourceLabel}
              </span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onPreviewSound('type_clack')}
              >
                打字敲键
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onPreviewSound('type_bell')}
              >
                回车叮
              </button>
            </div>
          </div>
        </div>

        <div className="audio-toggle-grid">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={typing.showCounter}
              onChange={(e) => onUpdateTypingPatch({ showCounter: e.target.checked })}
            />
            <span>显示复古长期打字计数器（默认显示永久累计，左键可切换 累计 / 今日 / 手速）</span>
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={typing.enableTypingSound}
              onChange={(e) => onUpdateTypingPatch({ enableTypingSound: e.target.checked })}
            />
            <span>打字陪伴时播放柔和复古打字机拟音（默认关闭，避免与实体键盘重叠）</span>
          </label>
        </div>

        <dl className="meta-grid" style={{ marginTop: 10 }}>
          <div>
            <dt>永久累计敲击</dt>
            <dd>{(typingStats?.totalKeystrokes ?? 0).toLocaleString('en-US')} 次</dd>
          </div>
          <div>
            <dt>今日敲击</dt>
            <dd>{(typingStats?.todayKeystrokes ?? 0).toLocaleString('en-US')} 次</dd>
          </div>
          <div>
            <dt>累计回车</dt>
            <dd>{(typingStats?.totalEnters ?? 0).toLocaleString('en-US')} 次</dd>
          </div>
          <div>
            <dt>历史最高手速</dt>
            <dd>{typingStats?.peakKpm ?? 0} KPM</dd>
          </div>
        </dl>

        <div className="inline-actions" style={{ justifyContent: 'space-between', marginTop: 8 }}>
          <p className="muted-tag" style={{ margin: 0 }}>
            数据原子化持久保存于本地
            typing_stats.json（含按日历史，供后续成就/周报功能复用）；绝不记录任何按键内容。
          </p>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy || (typingStats?.totalKeystrokes ?? 0) === 0}
            onClick={onResetTypingStats}
          >
            清零累计统计
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>治愈系像素音效与夜间免打扰</h2>
          <button
            type="button"
            className={audio.muted || !audio.enabled ? 'btn-primary' : 'btn-secondary'}
            disabled={busy}
            onClick={() =>
              onUpdateAudioPatch({
                enabled: true,
                muted: !(audio.muted || !audio.enabled),
              })
            }
          >
            {audio.muted || !audio.enabled ? '已静音 · 点击开启' : '一键静音'}
          </button>
        </div>

        <div className="field-grid">
          <label className="field">
            <span>主音量（{Math.round(audio.volume * 100)}%）</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audio.volume}
              onChange={(e) => onUpdateAudioPatch({ volume: Number(e.target.value) })}
            />
          </label>

          <div className="field">
            <span>即时试听（内置 Web Audio 复古合成器）</span>
            <div className="inline-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onPreviewSound('deliver_bell')}
              >
                递报邮铃
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onPreviewSound('bubble_open')}
              >
                气泡弹出
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onPreviewSound('frog_croak')}
              >
                随机呱呱
              </button>
            </div>
          </div>
        </div>

        <div className="audio-toggle-grid">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={audio.enableUiSounds}
              onChange={(e) => onUpdateAudioPatch({ enableUiSounds: e.target.checked })}
            />
            <span>交互微音效（气泡弹出、邮票按压、递报邮铃、PDF 印章反馈）</span>
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={audio.enableActivitySounds}
              onChange={(e) => onUpdateAudioPatch({ enableActivitySounds: e.target.checked })}
            />
            <span>待机活动拟音（钓鱼入水/上钩、翻报沙沙声、小跳落地轻响）</span>
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={audio.enableAmbientCroak}
              onChange={(e) => onUpdateAudioPatch({ enableAmbientCroak: e.target.checked })}
            />
            <span>低频随机“呱呱”拟声（带 ±12% 音高微调与防刷屏冷却）</span>
          </label>
        </div>

        <div className="quiet-hours-row">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={audio.quietHoursEnabled}
              onChange={(e) => onUpdateAudioPatch({ quietHoursEnabled: e.target.checked })}
            />
            <span>启用夜间免打扰时段</span>
          </label>

          {audio.quietHoursEnabled && (
            <div className="quiet-hours-selects">
              <select
                aria-label="免打扰开始时间"
                value={audio.quietStartHour}
                onChange={(e) => onUpdateAudioPatch({ quietStartHour: Number(e.target.value) })}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
              <span>至</span>
              <select
                aria-label="免打扰结束时间"
                value={audio.quietEndHour}
                onChange={(e) => onUpdateAudioPatch({ quietEndHour: Number(e.target.value) })}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <p className="muted-tag" style={{ margin: 0 }}>
          提示：也可在项目 assets/audio/ 目录放入同名 .wav / .ogg 文件覆盖任意内置合成音效。
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>后台引擎与桌宠控制</h2>
          <div className="inline-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={onResetPetPosition}
            >
              重置小青蛙到桌角
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={onRestartWorker}
            >
              重启后台引擎
            </button>
          </div>
        </div>

        <dl className="meta-grid">
          <div>
            <dt>后台引擎状态</dt>
            <dd>
              {health
                ? `${ENGINE_STATUS_LABELS[health.status] ?? health.status} (PID ${health.pid ?? '-'})`
                : '加载中…'}
            </dd>
          </div>
          <div>
            <dt>崩溃自动重启次数</dt>
            <dd>{health?.workerRestarts ?? 0} / 3</dd>
          </div>
          <div>
            <dt>公开信息源连接器</dt>
            <dd>{health ? `${health.connectorCount} 个已就绪` : '加载中…'}</dd>
          </div>
          <div>
            <dt>系统密钥加密后端</dt>
            <dd>
              {secretStatus
                ? `${secretStatus.encryptionAvailable ? '可用' : '不可用'} (${secretStatus.storageBackend})`
                : '检测中…'}
            </dd>
          </div>
          <div>
            <dt>当前性格包</dt>
            <dd>{health?.personaId ?? settings?.personaId ?? 'gentle_traveler'}</dd>
          </div>
          <div>
            <dt>LLM 密钥状态</dt>
            <dd>{health?.hasLlmApiKey ? '已安全注入内存' : '未配置（仅公开源 / 本地模式）'}</dd>
          </div>
        </dl>
      </section>
    </>
  );
}
