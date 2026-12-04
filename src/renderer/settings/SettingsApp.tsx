import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { LlmProviderPreset } from '@shared/llmPresets';
import {
  AudioSettingsSchema,
  SettingsTabIdSchema,
  TREASURE_CATALOG,
  TypingSettingsSchema,
  type AppSettings,
  type AudioSettings,
  type EditionSummary,
  type EditorialLanguage,
  type EditorialThemeId,
  type EngineHealth,
  type ExploreTask,
  type LlmProvider,
  type LlmTestResult,
  type MemoryCategory,
  type MemoryItem,
  type PersonaSummary,
  type SearchProvider,
  type SecretStatus,
  type SettingsTabId,
  type TreasureDrawOutcome,
  type TreasureState,
  type TypingMonitorStatus,
  type TypingSettings,
  type TypingStats,
  type WearableSlot,
} from '@shared/index';
import { sharedSoundManager, type SoundEffectId } from '../audio/soundManager';
import { getPaperboyApi } from '../services/ipcClient';
import { EditionsTab, THEME_LABELS } from './tabs/EditionsTab';
import { EngineTab } from './tabs/EngineTab';
import { MemoryTab } from './tabs/MemoryTab';
import { ModelTab } from './tabs/ModelTab';
import { CUSTOM_PERSONA_TEMPLATE, PersonaTab } from './tabs/PersonaTab';
import { TreasureTab } from './tabs/TreasureTab';

type SettingsTab = SettingsTabId;

function getInitialSettingsTab(): SettingsTab {
  const raw = new URLSearchParams(window.location.search).get('tab');
  const parsed = SettingsTabIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'model';
}

interface ActiveTaskProgress {
  taskId: string;
  stage: string;
  percent: number;
  message: string;
}

export function SettingsApp() {
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => getInitialSettingsTab());
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [secretStatus, setSecretStatus] = useState<SecretStatus | null>(null);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [editions, setEditions] = useState<EditionSummary[]>([]);
  const [tasks, setTasks] = useState<ExploreTask[]>([]);
  const [personas, setPersonas] = useState<PersonaSummary[]>([]);
  const [activeProgress, setActiveProgress] = useState<ActiveTaskProgress | null>(null);

  const [personaId, setPersonaId] = useState('gentle_traveler');
  const [yamlEditorOpen, setYamlEditorOpen] = useState(false);
  const [yamlDraft, setYamlDraft] = useState(CUSTOM_PERSONA_TEMPLATE);
  const [editingPersonaLabel, setEditingPersonaLabel] = useState('新建自定义性格包');

  const [audio, setAudio] = useState<AudioSettings>(() => AudioSettingsSchema.parse({}));
  const [typing, setTyping] = useState<TypingSettings>(() => TypingSettingsSchema.parse({}));
  const [typingStatus, setTypingStatus] = useState<TypingMonitorStatus | null>(null);
  const [typingStats, setTypingStats] = useState<TypingStats | null>(null);
  const [treasureState, setTreasureState] = useState<TreasureState | null>(null);
  const [lastTreasureOutcomes, setLastTreasureOutcomes] = useState<TreasureDrawOutcome[]>([]);
  const [presetId, setPresetId] = useState('openai');
  const [provider, setProvider] = useState<LlmProvider>('openai-compatible');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [fastModel, setFastModel] = useState('');
  const [temperature, setTemperature] = useState(0.55);
  const [timeoutMs, setTimeoutMs] = useState(45000);
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [searchProvider, setSearchProvider] = useState<SearchProvider>('llm-native');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [searchApiKey, setSearchApiKey] = useState('');
  const [outputLanguage, setOutputLanguage] = useState<EditorialLanguage>('zh');
  const [deliveryDir, setDeliveryDir] = useState('');
  const [autoOpenPdf, setAutoOpenPdf] = useState(true);

  const [showAdvancedLlm, setShowAdvancedLlm] = useState(false);
  const [testResult, setTestResult] = useState<LlmTestResult | null>(null);
  const [testingLlm, setTestingLlm] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshArchive = useCallback(async () => {
    const api = getPaperboyApi();
    const [nextEditions, nextTasks, nextMemories] = await Promise.all([
      api.listEditions().catch(() => [] as EditionSummary[]),
      api.listTasks().catch(() => [] as ExploreTask[]),
      api.listMemories().catch(() => [] as MemoryItem[]),
    ]);
    setEditions(nextEditions);
    setTasks(nextTasks);
    setMemories(nextMemories);
  }, []);

  const refreshPersonas = useCallback(async () => {
    const list = await getPaperboyApi()
      .listPersonas()
      .catch(() => [] as PersonaSummary[]);
    setPersonas(list);
  }, []);

  const loadAll = useCallback(async () => {
    const api = getPaperboyApi();
    const [
      nextHealth,
      nextSettings,
      nextSecrets,
      nextMemories,
      nextEditions,
      nextTasks,
      nextPersonas,
      nextTypingStatus,
      nextTypingStats,
      nextTreasureState,
    ] = await Promise.all([
      api.getEngineHealth(),
      api.getSettings(),
      api.getSecretStatus(),
      api.listMemories().catch(() => [] as MemoryItem[]),
      api.listEditions().catch(() => [] as EditionSummary[]),
      api.listTasks().catch(() => [] as ExploreTask[]),
      api.listPersonas().catch(() => [] as PersonaSummary[]),
      api.getPetMode().catch(() => null),
      api.getTypingStats().catch(() => null),
      api.getTreasureState().catch(() => null),
    ]);
    setHealth(nextHealth);
    setSettings(nextSettings);
    setSecretStatus(nextSecrets);
    setMemories(nextMemories);
    setEditions(nextEditions);
    setTasks(nextTasks);
    setPersonas(nextPersonas);
    setTypingStatus(nextTypingStatus);
    setTypingStats(nextTypingStats);
    setTreasureState(nextTreasureState);

    setPersonaId(nextSettings.personaId || 'gentle_traveler');
    setAudio(nextSettings.audio);
    setTyping(nextSettings.typing);
    sharedSoundManager.updateSettings(nextSettings.audio);
    setPresetId(nextSettings.llm.presetId || 'openai');
    setProvider(nextSettings.llm.provider);
    setBaseUrl(nextSettings.llm.baseUrl);
    setModel(nextSettings.llm.model);
    setFastModel(nextSettings.llm.fastModel);
    setTemperature(nextSettings.llm.temperature);
    setTimeoutMs(nextSettings.llm.timeoutMs);
    setEnableWebSearch(nextSettings.llm.enableWebSearch);
    setSearchProvider(nextSettings.llm.searchProvider);
    setOutputLanguage(nextSettings.outputLanguage);
    setDeliveryDir(nextSettings.deliveryDir);
    setAutoOpenPdf(nextSettings.autoOpenPdf);
  }, []);

  useEffect(() => {
    void loadAll().catch((err) => {
      setNotice(`初始化失败：${err instanceof Error ? err.message : String(err)}`);
    });
    return getPaperboyApi().onEvent((event) => {
      if (event.type === 'engine.status') {
        setHealth(event.payload);
      } else if (event.type === 'settings.changed') {
        setSettings(event.payload);
        setAudio(event.payload.audio);
        setTyping(event.payload.typing);
        sharedSoundManager.updateSettings(event.payload.audio);
      } else if (event.type === 'pet.mode') {
        setTypingStatus(event.payload);
      } else if (event.type === 'pet.typing_stats') {
        setTypingStats(event.payload);
      } else if (event.type === 'pet.treasure_state') {
        setTreasureState(event.payload);
      } else if (event.type === 'settings.navigate') {
        setActiveTab(event.payload.tab);
      } else if (event.type === 'persona.changed') {
        setPersonaId(event.payload.id);
        void refreshPersonas();
      } else if (event.type === 'task.progress') {
        if (event.payload.stage === 'empty' || event.payload.stage === 'failed') {
          setActiveProgress(null);
          setNotice(event.payload.message);
          void refreshArchive();
        } else {
          setActiveProgress(event.payload);
          if (event.payload.stage === 'rendering') void refreshArchive();
        }
      } else if (event.type === 'edition.ready_to_claim') {
        setActiveProgress(null);
        setNotice(
          `新刊《${event.payload.title}》(NO.${String(event.payload.issueNo).padStart(3, '0')}) 已印制完成，可点击桌角青蛙或在“往期与试印”直接打开！`,
        );
        void refreshArchive();
      } else if (event.type === 'pet.react') {
        void refreshArchive();
      }
    });
  }, [loadAll, refreshArchive, refreshPersonas]);

  const runBusy = async (fn: () => Promise<void>, errorPrefix: string) => {
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      setNotice(`${errorPrefix}：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const applyPreset = (preset: LlmProviderPreset) => {
    setPresetId(preset.id);
    setProvider(preset.provider);
    setBaseUrl(preset.baseUrl);
    setModel(preset.defaultModel);
    setFastModel(preset.defaultFastModel);
    setSearchProvider(preset.provider === 'gemini' ? preset.recommendedSearchProvider : 'none');
    setTestResult(null);
    setNotice(`已套用「${preset.label}」预设参数：${preset.hint}`);
  };

  const persistCurrentSettings = async () => {
    const api = getPaperboyApi();
    const updated = await api.updateSettings({
      personaId,
      outputLanguage,
      deliveryDir,
      autoOpenPdf,
      audio,
      llm: {
        presetId,
        provider,
        baseUrl,
        model,
        fastModel,
        temperature,
        timeoutMs,
        enableWebSearch,
        searchProvider,
      },
    });
    setSettings(updated);

    const secretPatch: { llmApiKey?: string; searchApiKey?: string } = {};
    if (llmApiKey.trim()) secretPatch.llmApiKey = llmApiKey.trim();
    if (searchApiKey.trim()) secretPatch.searchApiKey = searchApiKey.trim();
    if (Object.keys(secretPatch).length > 0) {
      setSecretStatus(await api.setSecrets(secretPatch));
      setLlmApiKey('');
      setSearchApiKey('');
    }
    setHealth(await api.getEngineHealth());
  };

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    setNotice('');
    void runBusy(async () => {
      await persistCurrentSettings();
      setNotice('已写入报社手账！API 密钥经系统安全密钥库加密存储，磁盘零明文。');
    }, '保存失败');
  };

  const handleTestConnection = async () => {
    setTestingLlm(true);
    setTestResult(null);
    setNotice('');
    try {
      await persistCurrentSettings();
      setTestResult(await getPaperboyApi().testLlmConnection());
    } catch (error) {
      setTestResult({
        ok: false,
        model,
        latencyMs: 0,
        message: `测试异常：${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setTestingLlm(false);
    }
  };

  const handleClearSecrets = () => {
    setNotice('');
    void runBusy(async () => {
      const api = getPaperboyApi();
      setSecretStatus(await api.clearSecrets());
      setHealth(await api.getEngineHealth());
      setTestResult(null);
      setNotice('已清除本地加密保存的 API 密钥。');
    }, '清除失败');
  };

  const handlePrintSample = (themeId: EditorialThemeId) => {
    setNotice(`正在用本地印刷机试印「${THEME_LABELS[themeId] ?? themeId}」样刊…`);
    void runBusy(async () => {
      const created = await getPaperboyApi().printSampleEdition({ themeId });
      setEditions((prev) => [created, ...prev.filter((e) => e.id !== created.id)]);
    }, '试印失败');
  };

  const handleClaimEdition = (editionId: string) =>
    void runBusy(async () => {
      const res = await getPaperboyApi().claimEdition({ editionId });
      setNotice(
        res.deliveredPath
          ? `已投递至 ${res.deliveredPath}${res.opened ? ' 并用默认阅读器打开。' : '。'}`
          : '已标记为领取。',
      );
      await refreshArchive();
    }, '领取失败');

  const handleOpenEdition = (editionId: string) =>
    void runBusy(async () => {
      const res = await getPaperboyApi().openEditionFile({ editionId });
      if (!res.opened) setNotice('本地 PDF 文件不存在或已被移动，无法直接打开。');
    }, '打开失败');

  const handleRevealEdition = (editionId: string) =>
    void runBusy(async () => {
      const res = await getPaperboyApi().revealEditionFile({ editionId });
      if (!res.opened) setNotice('本地 PDF 文件不存在或已被移动，无法定位所在文件夹。');
    }, '定位文件失败');

  const handleRetryEdition = (editionId: string) => {
    setNotice('正在重新送入本地印刷机印制 PDF…');
    void runBusy(async () => {
      const updated = await getPaperboyApi().retryEdition({ editionId });
      setEditions((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    }, '重印失败');
  };

  const handleCancelTask = (taskId: string) =>
    void runBusy(async () => {
      const res = await getPaperboyApi().cancelTask({ taskId });
      if (res.cancelled) {
        setNotice('已取消该探索任务。');
        await refreshArchive();
      }
    }, '取消任务失败');

  const handleRunTaskNow = (taskId: string) =>
    void runBusy(async () => {
      const res = await getPaperboyApi().runTaskNow({ taskId });
      setNotice(res.triggered ? '已立即唤醒小青蛙出发探索！' : '当前任务状态不可立即触发。');
      await refreshArchive();
    }, '立即执行失败');

  const handleRetryTask = (taskId: string) =>
    void runBusy(async () => {
      await getPaperboyApi().retryTask({ taskId });
      setNotice('已基于历史选题重新派发一次快速探索任务！');
      await refreshArchive();
    }, '重试任务失败');

  const handlePickDeliveryDir = async () => {
    try {
      const picked = await getPaperboyApi().pickDeliveryDir();
      if (!picked.cancelled && picked.path) {
        setDeliveryDir(picked.path);
        setNotice(`已选择交付目录：${picked.path}（别忘了点击下方“保存交付与语言偏好”）`);
      }
    } catch (error) {
      setNotice(`选择目录失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleCreateMemory = async (
    category: MemoryCategory,
    content: string,
  ): Promise<boolean> => {
    let ok = false;
    setNotice('');
    await runBusy(async () => {
      const created = await getPaperboyApi().createMemory({ category, content });
      setMemories((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
      setNotice('已写入小青蛙的小本本！');
      ok = true;
    }, '新增记忆失败');
    return ok;
  };

  const handleUpdateMemory = async (
    id: string,
    category: MemoryCategory,
    content: string,
  ): Promise<boolean> => {
    let ok = false;
    setNotice('');
    await runBusy(async () => {
      const updated = await getPaperboyApi().updateMemory({ id, category, content });
      setMemories((prev) => prev.map((m) => (m.id === id ? updated : m)));
      setNotice('已更新该条记忆。');
      ok = true;
    }, '更新记忆失败');
    return ok;
  };

  const handleDeleteMemory = (id: string) =>
    void runBusy(async () => {
      await getPaperboyApi().deleteMemory({ id });
      setMemories((prev) => prev.filter((m) => m.id !== id));
    }, '删除记忆失败');

  const handleUpdateAudioPatch = async (patch: Partial<AudioSettings>) => {
    const nextAudio: AudioSettings = { ...audio, ...patch };
    setAudio(nextAudio);
    sharedSoundManager.updateSettings(nextAudio);
    try {
      const updated = await getPaperboyApi().updateSettings({ audio: patch });
      setSettings(updated);
      setAudio(updated.audio);
      sharedSoundManager.updateSettings(updated.audio);
    } catch (error) {
      setNotice(`保存音效设置失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleUpdateTypingPatch = async (patch: Partial<TypingSettings>) => {
    const nextTyping: TypingSettings = { ...typing, ...patch };
    setTyping(nextTyping);
    try {
      const updated = await getPaperboyApi().updateSettings({ typing: patch });
      setSettings(updated);
      setTyping(updated.typing);
    } catch (error) {
      setNotice(`保存打字陪伴设置失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleToggleTypingMode = async () => {
    const nextMode = typingStatus?.mode === 'typing' ? 'companion' : 'typing';
    try {
      const status = await getPaperboyApi().setPetMode({
        mode: nextMode,
        promptAccessibility: nextMode === 'typing',
      });
      setTypingStatus(status);
      setNotice(
        status.mode === 'typing'
          ? status.source === 'global'
            ? '已开启打字桌宠模式（全局键盘实时同步中）。'
            : '已开启打字桌宠模式（当前为节奏演示；开启系统辅助功能权限后将自动升级为全局同步）。'
          : '已退出打字桌宠模式，小青蛙收起打字机回到日常待机。',
      );
    } catch (error) {
      setNotice(`切换打字模式失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleOpenAccessibilitySettings = async () => {
    const res = await getPaperboyApi()
      .openAccessibilitySettings()
      .catch(() => ({ opened: false }));
    if (res.opened) {
      setNotice(
        '已打开系统「隐私与安全性 → 辅助功能」，勾选 Paperboy Frog 后将自动切换为全局同步。',
      );
    } else {
      setNotice('请在系统设置中开启「辅助功能」权限以启用全局键盘同步。');
    }
  };

  const handleResetTypingStats = () => {
    if (!window.confirm('确认清零永久累计的打字统计数据吗？（清零后无法恢复）')) {
      return;
    }
    void runBusy(async () => {
      const reset = await getPaperboyApi().resetTypingStats();
      setTypingStats(reset);
      setNotice('已清零永久打字统计数据。');
    }, '重置打字统计失败');
  };

  const playOutcomeSound = (outcomes: TreasureDrawOutcome[]) => {
    if (outcomes.some((o) => o.rarity === 'SSR')) {
      sharedSoundManager.play('parcel_ssr');
    } else if (outcomes.some((o) => o.rarity === 'SR' || o.rarity === 'R')) {
      sharedSoundManager.play('parcel_rare');
    } else if (outcomes.length > 0) {
      sharedSoundManager.play('parcel_open');
    }
  };

  const handleOpenStampParcel = (count: number) => {
    setNotice('');
    void runBusy(async () => {
      const res = await getPaperboyApi().openStampParcel({ count });
      setTreasureState(res.state);
      setLastTreasureOutcomes(res.outcomes);
      playOutcomeSound(res.outcomes);
      if (res.outcomes.length > 0) {
        const newCount = res.outcomes.filter((o) => o.isNew).length;
        setNotice(
          `成功拆开 ${res.outcomes.length} 个纪念邮票包（新解锁 ${newCount} 件），永久累计敲击未受任何影响！`,
        );
      }
    }, '拆开邮票包失败');
  };

  const handleRollWardrobe = (count: 1 | 5) => {
    setNotice('');
    void runBusy(async () => {
      const res = await getPaperboyApi().rollWardrobeGacha({ count });
      setTreasureState(res.state);
      setLastTreasureOutcomes(res.outcomes);
      playOutcomeSound(res.outcomes);
      const newCount = res.outcomes.filter((o) => o.isNew).length;
      setNotice(
        `消耗 ${res.pointsSpent} 点可用打字点数，完成 ${res.outcomes.length} 次装扮扭蛋（新解锁 ${newCount} 件；永久累计敲击不变）！`,
      );
    }, '装扮扭蛋失败');
  };

  const handleEquipTreasure = (slot: WearableSlot, itemId: string | null) => {
    setNotice('');
    void runBusy(async () => {
      const updated = await getPaperboyApi().equipTreasureItem({ slot, itemId });
      setTreasureState(updated);
      setNotice(itemId ? '已为桌角小青蛙换上新装扮！' : '已卸下该槽位装扮。');
    }, '换装失败');
  };

  const handleRedeemTreasure = (itemId: string) => {
    setNotice('');
    void runBusy(async () => {
      const updated = await getPaperboyApi().redeemTreasureItem({ itemId });
      setTreasureState(updated);
      sharedSoundManager.play('parcel_rare');
      setNotice('火漆印兑换成功！已收入报社百宝箱图鉴。');
    }, '火漆印兑换失败');
  };

  const handleDrawDailyFortune = () => {
    setNotice('');
    void runBusy(async () => {
      const res = await getPaperboyApi().drawDailyFortune();
      setTreasureState(res.state);
      sharedSoundManager.play('feedback_up');
      setNotice(
        `今日运势：${res.fortune.grade} · 《${res.fortune.title}》（${res.fortune.buffLabel}）`,
      );
    }, '抽取每日运势失败');
  };

  const handleResetTreasure = () => {
    if (!window.confirm('确认重置百宝箱收藏、火漆印与可用点数吗？（不会影响永久累计打字统计）')) {
      return;
    }
    void runBusy(async () => {
      const reset = await getPaperboyApi().resetTreasureState();
      setTreasureState(reset);
      setLastTreasureOutcomes([]);
      setNotice('已重置百宝箱数据并重新赠送迎新邮票包与启动点数。');
    }, '重置百宝箱失败');
  };

  const handlePreviewSound = (effect: SoundEffectId) => {
    sharedSoundManager.updateSettings(audio);
    if (!sharedSoundManager.play(effect, { preview: true, force: true })) {
      setNotice('当前环境不支持 Web Audio 播放。');
    }
  };

  const handleSelectPersona = (target: PersonaSummary) => {
    setNotice('');
    void runBusy(async () => {
      const api = getPaperboyApi();
      const updated = await api.updateSettings({ personaId: target.id });
      setSettings(updated);
      setPersonaId(updated.personaId);
      setHealth(await api.getEngineHealth());
      setNotice(`已切换性格为「${target.name}」，桌角小青蛙与后续刊物手记已实时同步！`);
    }, '切换性格失败');
  };

  const handleSaveCustomPersona = (activateAfterSave: boolean) => {
    setNotice('');
    void runBusy(async () => {
      const api = getPaperboyApi();
      const saved = await api.saveCustomPersona({ yamlText: yamlDraft });
      await refreshPersonas();
      if (activateAfterSave) {
        const updated = await api.updateSettings({ personaId: saved.id });
        setSettings(updated);
        setPersonaId(updated.personaId);
        setHealth(await api.getEngineHealth());
        setNotice(`自定义性格「${saved.name}」已保存并立即启用！`);
      } else {
        setNotice(`自定义性格「${saved.name}」已保存至本地性格目录。`);
      }
      setYamlEditorOpen(false);
    }, '保存自定义性格失败');
  };

  const handleDeleteCustomPersona = (target: PersonaSummary) => {
    setNotice('');
    void runBusy(async () => {
      const api = getPaperboyApi();
      const res = await api.deleteCustomPersona({ id: target.id });
      await refreshPersonas();
      setPersonaId(res.activePersonaId);
      setSettings(await api.getSettings());
      setHealth(await api.getEngineHealth());
      setNotice(`已删除自定义性格「${target.name}」。`);
    }, '删除失败');
  };

  const handleImportPersonaFile = () => {
    setNotice('');
    void runBusy(async () => {
      const res = await getPaperboyApi().importPersonaYamlFile();
      if (!res.cancelled && res.persona) {
        await refreshPersonas();
        setNotice(`已成功导入性格包「${res.persona.name}」(${res.persona.id})！`);
      }
    }, '导入 YAML 失败');
  };

  const handleOpenPersonasDir = async () => {
    try {
      const res = await getPaperboyApi().openCustomPersonasDir();
      if (!res.opened) setNotice(`无法打开性格目录：${res.path}`);
    } catch (error) {
      setNotice(`打开目录失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleRestartWorker = () => {
    setNotice('正在重启后台编采引擎…');
    void runBusy(async () => {
      const nextHealth = await getPaperboyApi().restartEngine();
      setHealth(nextHealth);
      setNotice(`后台引擎已重新连接 (PID ${nextHealth.pid ?? '-'})。`);
    }, '重启失败');
  };

  return (
    <main className="journal-shell">
      <header className="journal-header">
        <div>
          <span className="eyebrow">PAPERBOY FROG PRESS · 复古报社手账本</span>
          <h1>青蛙送报员 · 设置与记忆手账</h1>
        </div>
        <div className={`status-pill status-${health?.status ?? 'starting'}`}>
          <span className="status-dot" />
          <span>
            {health?.status === 'ready'
              ? `后台引擎在线 · PID ${health.pid}`
              : health?.status === 'restarting'
                ? `重连中 (${health.workerRestarts}/3)`
                : health?.status === 'error'
                  ? '后台引擎异常'
                  : '后台引擎启动中…'}
          </span>
        </div>
      </header>

      <nav className="journal-tabs" aria-label="设置分栏">
        {(
          [
            ['model', '模型与密钥'],
            ['editions', `往期与试印 (${editions.length})`],
            ['persona', '性格与交付'],
            ['memory', `长期记忆手账 (${memories.length})`],
            [
              'treasure',
              `百宝箱 (${treasureState ? Object.values(treasureState.collection).filter((v) => v > 0).length : 0}/${TREASURE_CATALOG.length})`,
            ],
            ['engine', '引擎与桌宠'],
          ] as Array<[SettingsTab, string]>
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            className={activeTab === tabKey ? 'journal-tab active' : 'journal-tab'}
            onClick={() => setActiveTab(tabKey)}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeProgress && (
        <section className="progress-banner" aria-live="polite">
          <div className="progress-banner-head">
            <strong>小青蛙正在外勤探索…</strong>
            <span className="progress-pct">{Math.round(activeProgress.percent)}%</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.max(4, Math.min(100, activeProgress.percent))}%` }}
            />
          </div>
          <p className="progress-msg">{activeProgress.message}</p>
        </section>
      )}

      {notice && <p className="notice">{notice}</p>}

      {activeTab === 'model' && (
        <ModelTab
          presetId={presetId}
          provider={provider}
          baseUrl={baseUrl}
          model={model}
          temperature={temperature}
          timeoutMs={timeoutMs}
          enableWebSearch={enableWebSearch}
          searchProvider={searchProvider}
          llmApiKey={llmApiKey}
          searchApiKey={searchApiKey}
          secretStatus={secretStatus}
          showAdvancedLlm={showAdvancedLlm}
          testResult={testResult}
          testingLlm={testingLlm}
          busy={busy}
          onApplyPreset={applyPreset}
          onChangeProvider={setProvider}
          onChangeModel={setModel}
          onChangeBaseUrl={setBaseUrl}
          onChangeLlmApiKey={setLlmApiKey}
          onChangeSearchProvider={setSearchProvider}
          onChangeSearchApiKey={setSearchApiKey}
          onChangeEnableWebSearch={setEnableWebSearch}
          onToggleAdvancedLlm={() => setShowAdvancedLlm((v) => !v)}
          onChangeTemperature={setTemperature}
          onChangeTimeoutMs={setTimeoutMs}
          onClearSecrets={handleClearSecrets}
          onTestConnection={() => void handleTestConnection()}
          onSave={handleSave}
        />
      )}

      {activeTab === 'editions' && (
        <EditionsTab
          editions={editions}
          tasks={tasks}
          busy={busy}
          onPrintSample={handlePrintSample}
          onRefreshArchive={() => void refreshArchive()}
          onClaimEdition={handleClaimEdition}
          onRetryEdition={handleRetryEdition}
          onOpenEdition={handleOpenEdition}
          onRevealEdition={handleRevealEdition}
          onRunTaskNow={handleRunTaskNow}
          onCancelTask={handleCancelTask}
          onRetryTask={handleRetryTask}
        />
      )}

      {activeTab === 'persona' && (
        <PersonaTab
          personas={personas}
          personaId={personaId}
          yamlEditorOpen={yamlEditorOpen}
          yamlDraft={yamlDraft}
          editingPersonaLabel={editingPersonaLabel}
          outputLanguage={outputLanguage}
          deliveryDir={deliveryDir}
          autoOpenPdf={autoOpenPdf}
          busy={busy}
          onToggleNewYaml={() => {
            setYamlDraft(CUSTOM_PERSONA_TEMPLATE);
            setEditingPersonaLabel('新建自定义性格包');
            setYamlEditorOpen((open) => !open);
          }}
          onImportPersonaFile={handleImportPersonaFile}
          onOpenPersonasDir={() => void handleOpenPersonasDir()}
          onSelectPersona={handleSelectPersona}
          onClonePersona={(source) => {
            const clonedId = `custom_${source.id}`;
            const clonedYaml = source.yamlText
              .replace(/^id:\s*.+$/m, `id: ${clonedId}`)
              .replace(/^name:\s*.+$/m, `name: ${source.name}·定制版`);
            setYamlDraft(clonedYaml);
            setEditingPersonaLabel(`基于「${source.name}」复制定制`);
            setYamlEditorOpen(true);
          }}
          onEditCustomPersona={(target) => {
            setYamlDraft(target.yamlText);
            setEditingPersonaLabel(`编辑自定义性格：${target.name} (${target.id})`);
            setYamlEditorOpen(true);
          }}
          onDeleteCustomPersona={handleDeleteCustomPersona}
          onChangeYamlDraft={setYamlDraft}
          onCloseYamlEditor={() => setYamlEditorOpen(false)}
          onSaveCustomPersona={handleSaveCustomPersona}
          onChangeOutputLanguage={setOutputLanguage}
          onChangeDeliveryDir={setDeliveryDir}
          onPickDeliveryDir={() => void handlePickDeliveryDir()}
          onChangeAutoOpenPdf={setAutoOpenPdf}
          onSaveDelivery={handleSave}
        />
      )}

      {activeTab === 'memory' && (
        <MemoryTab
          memories={memories}
          busy={busy}
          onCreateMemory={handleCreateMemory}
          onUpdateMemory={handleUpdateMemory}
          onDeleteMemory={handleDeleteMemory}
        />
      )}

      {activeTab === 'treasure' && (
        <TreasureTab
          treasureState={treasureState}
          typingStats={typingStats}
          typingSettings={typing}
          busy={busy}
          lastOutcomes={lastTreasureOutcomes}
          onOpenStampParcel={handleOpenStampParcel}
          onRollWardrobe={handleRollWardrobe}
          onEquipItem={handleEquipTreasure}
          onRedeemItem={handleRedeemTreasure}
          onDrawFortune={handleDrawDailyFortune}
          onUpdateTypingPatch={(patch) => void handleUpdateTypingPatch(patch)}
          onResetTreasure={handleResetTreasure}
        />
      )}

      {activeTab === 'engine' && (
        <EngineTab
          audio={audio}
          typing={typing}
          typingStatus={typingStatus}
          typingStats={typingStats}
          health={health}
          settings={settings}
          secretStatus={secretStatus}
          busy={busy}
          onUpdateAudioPatch={(patch) => void handleUpdateAudioPatch(patch)}
          onUpdateTypingPatch={(patch) => void handleUpdateTypingPatch(patch)}
          onToggleTypingMode={() => void handleToggleTypingMode()}
          onOpenAccessibilitySettings={() => void handleOpenAccessibilitySettings()}
          onResetTypingStats={handleResetTypingStats}
          onPreviewSound={handlePreviewSound}
          onResetPetPosition={() => void getPaperboyApi().resetPetPosition()}
          onRestartWorker={handleRestartWorker}
        />
      )}
    </main>
  );
}
