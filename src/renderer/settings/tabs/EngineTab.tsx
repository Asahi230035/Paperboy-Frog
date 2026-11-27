import type { AppSettings, AudioSettings, EngineHealth, SecretStatus } from '@shared/types';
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
  health: EngineHealth | null;
  settings: AppSettings | null;
  secretStatus: SecretStatus | null;
  busy: boolean;
  onUpdateAudioPatch: (patch: Partial<AudioSettings>) => void;
  onPreviewSound: (effect: SoundEffectId) => void;
  onResetPetPosition: () => void;
  onRestartWorker: () => void;
}

export function EngineTab({
  audio,
  health,
  settings,
  secretStatus,
  busy,
  onUpdateAudioPatch,
  onPreviewSound,
  onResetPetPosition,
  onRestartWorker,
}: EngineTabProps) {
  return (
    <>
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
