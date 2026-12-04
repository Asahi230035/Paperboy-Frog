import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_STAMP_CHARGE_TARGET,
  getEffectiveStampChargeTarget,
  isTypingMilestone,
  TreasureStateSchema,
  TypingSettingsSchema,
  TypingStatsSchema,
  type BubbleDirection,
  type ChatMode,
  type PersonaSummary,
  type PetMode,
  type QuickReply,
  type TreasureDrawOutcome,
  type TreasureState,
  type TypingMonitorStatus,
  type TypingSettings,
  type TypingStats,
  type WearableSlot,
} from '@shared/index';
import { sharedSoundManager } from '../audio/soundManager';
import { getPaperboyApi } from '../services/ipcClient';
import { GuidedBubble, type BubbleHistoryItem } from '../bubble/GuidedBubble';
import { HoldPaperBadge } from '../bubble/HoldPaperBadge';
import { HoverJournalMenu } from '../bubble/HoverJournalMenu';
import { MiniToastBubble } from '../bubble/MiniToastBubble';
import { ParcelReadyBadge } from '../bubble/ParcelReadyBadge';
import { ParcelRevealCard } from '../bubble/ParcelRevealCard';
import { TypingCounterPill } from '../bubble/TypingCounterPill';
import { loadUiAssets, type LoadedUiAssets } from '../bubble/uiAssets';
import { loadTreasureAssets, type LoadedTreasureAssets } from './accessoryRenderer';
import { FrogHFSM, type FacingDirection, type PetActivity } from './hfsm';
import { PixelFrogCanvas } from './PixelFrogCanvas';
import {
  pickPettingReactionLine,
  PixelTheaterEngine,
  type PixelTheaterSnapshot,
} from './pixelTheater';
import { loadSpritePack, type LoadedSpritePack } from './spriteLoader';

const STAGE_WIDTH = 820;
const STAGE_HEIGHT = 620;
const FROG_RENDER_SIZE = 192;
const FROG_BOTTOM_MARGIN = 24;
const FROG_LEFT = Math.round((STAGE_WIDTH - FROG_RENDER_SIZE) / 2);
const DEFAULT_FROG_TOP = STAGE_HEIGHT - FROG_BOTTOM_MARGIN - FROG_RENDER_SIZE;

const INITIAL_QUICK_REPLIES: QuickReply[] = [
  { id: 'topic_tech', label: '科技与开源', value: '想看科技与开源项目', icon: 'topic_tech' },
  { id: 'topic_game', label: '游戏与动漫', value: '想逛独立游戏和动漫', icon: 'topic_game' },
  { id: 'topic_design', label: '设计与创意', value: '想看创意站点和设计', icon: 'topic_design' },
  { id: 'topic_surprise', label: '随缘寻宝', value: '你帮我随缘寻宝吧', icon: 'topic_surprise' },
];

const CHAT_QUICK_REPLIES: QuickReply[] = [
  {
    id: 'chat_mem',
    label: '看看我的偏好',
    value: '我现在在小本本里记了哪些偏好？',
    icon: 'topic_design',
  },
  {
    id: 'chat_editions',
    label: '查查往期报刊',
    value: '帮我看看最近出了哪些报刊和进度',
    icon: 'format_newspaper',
  },
];

const INITIAL_GREETING = '呱，刚在桌角晒了会儿太阳。这趟想让我去哪片互联网水域帮你逛逛？';

const INITIAL_CHAT_GREETING =
  '呱！桌角茶还温着，想随便聊聊、查点新动态、改改阅读偏好，还是丢个链接让我替你瞅瞅？';

interface FrameSnapshot {
  clipName: string;
  frameIndex: number;
  facing: FacingDirection;
  activity: PetActivity;
  hopOffsetY: number;
  theater: PixelTheaterSnapshot;
}

const EMPTY_THEATER: PixelTheaterSnapshot = {
  isNight: false,
  clockMs: 0,
  particles: [],
  fireflies: [],
  fishingLoot: null,
  typeTiles: [],
};

export function PetStage() {
  const [pack, setPack] = useState<LoadedSpritePack | null>(null);
  const [ui, setUi] = useState<LoadedUiAssets | null>(null);
  const [treasureAssets, setTreasureAssets] = useState<LoadedTreasureAssets | null>(null);
  const [treasureState, setTreasureState] = useState<TreasureState>(() =>
    TreasureStateSchema.parse({}),
  );
  const [stampTarget, setStampTarget] = useState<number>(DEFAULT_STAMP_CHARGE_TARGET);
  const [revealedOutcome, setRevealedOutcome] = useState<TreasureDrawOutcome | null>(null);
  const [frame, setFrame] = useState<FrameSnapshot>({
    clipName: 'idle_breathe',
    frameIndex: 0,
    facing: 'right',
    activity: 'idle',
    hopOffsetY: 0,
    theater: EMPTY_THEATER,
  });

  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [bubbleMode, setBubbleMode] = useState<ChatMode>('editorial');
  const [bubbleSide, setBubbleSide] = useState<BubbleDirection>('top');
  const [frogTop, setFrogTop] = useState<number>(DEFAULT_FROG_TOP);
  const frogTopRef = useRef<number>(DEFAULT_FROG_TOP);
  const [bubbleMessage, setBubbleMessage] = useState(INITIAL_GREETING);
  const [bubbleHistoryByMode, setBubbleHistoryByMode] = useState<
    Record<ChatMode, BubbleHistoryItem[]>
  >({
    chat: [{ id: 'init_chat', role: 'frog', text: INITIAL_CHAT_GREETING }],
    editorial: [{ id: 'init_ed', role: 'frog', text: INITIAL_GREETING }],
  });
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>(INITIAL_QUICK_REPLIES);
  const [bubbleThinking, setBubbleThinking] = useState(false);
  const [bubbleAutoCloseMs, setBubbleAutoCloseMs] = useState<number | undefined>(undefined);

  const [miniToast, setMiniToast] = useState<string | null>(null);
  const [activeProgress, setActiveProgress] = useState<{
    stage: string;
    percent: number;
    message: string;
  } | null>(null);
  const [hoverNearFrog, setHoverNearFrog] = useState(false);
  const [menuExpanded, setMenuExpanded] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [activePersona, setActivePersona] = useState<PersonaSummary | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [petMode, setPetMode] = useState<PetMode>('companion');
  const [typingSource, setTypingSource] = useState<TypingMonitorStatus['source']>('inactive');
  const [showTypingCounter, setShowTypingCounter] = useState(true);
  const [typingStats, setTypingStats] = useState<TypingStats>(() => TypingStatsSchema.parse({}));
  const [demoTypingCount, setDemoTypingCount] = useState(0);
  const [liveKpm, setLiveKpm] = useState(0);
  const [counterPulseSeq, setCounterPulseSeq] = useState(0);

  const hasPendingPaper = pendingCount > 0;

  const hfsmRef = useRef<FrogHFSM | null>(null);
  const theaterRef = useRef<PixelTheaterEngine | null>(null);
  const packRef = useRef<LoadedSpritePack | null>(null);
  const frameRef = useRef<FrameSnapshot>(frame);
  const ignoreMouseRef = useRef<boolean>(true);
  const toastTimerRef = useRef<number | null>(null);
  const revealTimerRef = useRef<number | null>(null);
  const hoverFadeTimerRef = useRef<number | null>(null);
  const kpmDecayTimerRef = useRef<number | null>(null);
  const claimingRef = useRef<boolean>(false);
  const openingParcelRef = useRef<boolean>(false);
  const personaRef = useRef<PersonaSummary | null>(null);
  const typingSettingsRef = useRef<TypingSettings>(TypingSettingsSchema.parse({}));
  const treasureStateRef = useRef<TreasureState>(treasureState);
  const lastClickAtRef = useRef<number>(0);
  const lastTheaterPaintRef = useRef<number>(0);

  const applyTreasureState = useCallback((next: TreasureState) => {
    treasureStateRef.current = next;
    setTreasureState(next);
    theaterRef.current?.setActiveAura(next.equipped.aura);
    setStampTarget(
      getEffectiveStampChargeTarget(typingSettingsRef.current.stampChargeTarget, next),
    );
  }, []);

  const applyPersona = useCallback((persona: PersonaSummary) => {
    personaRef.current = persona;
    setActivePersona(persona);
  }, []);

  const getGreetingLine = useCallback(
    () => personaRef.current?.onboarding_style.greeting ?? INITIAL_GREETING,
    [],
  );

  // Drag state
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startScreenX: number;
    startScreenY: number;
    lastScreenX: number;
    lastScreenY: number;
  }>({
    active: false,
    moved: false,
    startScreenX: 0,
    startScreenY: 0,
    lastScreenX: 0,
    lastScreenY: 0,
  });

  // Accumulated walk sub-pixel delta
  const walkAccumRef = useRef(0);
  const walkMovingRef = useRef(false);

  const showMiniToast = useCallback((text: string, durationMs = 3000) => {
    setMiniToast(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setMiniToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  const setIgnoreMouse = useCallback((ignore: boolean) => {
    if (ignoreMouseRef.current === ignore) return;
    ignoreMouseRef.current = ignore;
    void getPaperboyApi()
      .setPetIgnoreMouse({ ignore })
      .catch(() => undefined);
  }, []);

  const applyPlacement = useCallback(
    (info: { preferredBubbleSide: BubbleDirection; frogTop?: number }) => {
      setBubbleSide(info.preferredBubbleSide);
      if (typeof info.frogTop === 'number' && Number.isFinite(info.frogTop)) {
        frogTopRef.current = info.frogTop;
        setFrogTop(info.frogTop);
      }
    },
    [],
  );

  const refreshPlacement = useCallback(async () => {
    try {
      const info = await getPaperboyApi().getPetPlacement();
      applyPlacement(info);
    } catch {
      // ignore
    }
  }, [applyPlacement]);

  // Load sprite sheets + 9-slice UI assets + treasure atlas + restore unclaimed state
  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadSpritePack(), loadUiAssets(), loadTreasureAssets().catch(() => null)])
      .then(([loadedPack, loadedUi, loadedTreasure]) => {
        if (cancelled) return;
        packRef.current = loadedPack;
        const hfsm = new FrogHFSM({ manifest: loadedPack.manifest });
        hfsmRef.current = hfsm;
        theaterRef.current = new PixelTheaterEngine({
          pivotX: loadedPack.manifest.pivot.x,
          pivotY: loadedPack.manifest.pivot.y,
        });
        setPack(loadedPack);
        setUi(loadedUi);
        setTreasureAssets(loadedTreasure);
        void refreshPlacement();
        void getPaperboyApi()
          .getSettings()
          .then((loadedSettings) => {
            if (!cancelled) {
              sharedSoundManager.updateSettings(loadedSettings.audio);
              setAudioMuted(loadedSettings.audio.muted || !loadedSettings.audio.enabled);
              typingSettingsRef.current = loadedSettings.typing;
              setShowTypingCounter(loadedSettings.typing.showCounter);
              setStampTarget(
                getEffectiveStampChargeTarget(
                  loadedSettings.typing.stampChargeTarget,
                  treasureStateRef.current,
                ),
              );
              hfsm.configureTyping({
                burstKpm: loadedSettings.typing.burstKpm,
                dozeAfterSec: loadedSettings.typing.dozeAfterSec,
              });
            }
          })
          .catch(() => undefined);
        void getPaperboyApi()
          .getTreasureState()
          .then((loadedTreasureState) => {
            if (!cancelled) {
              applyTreasureState(loadedTreasureState);
            }
          })
          .catch(() => undefined);
        void getPaperboyApi()
          .getPetMode()
          .then((status) => {
            if (!cancelled) {
              setPetMode(status.mode);
              setTypingSource(status.source);
              hfsm.setTypingMode(status.mode === 'typing');
            }
          })
          .catch(() => undefined);
        void getPaperboyApi()
          .getTypingStats()
          .then((stats) => {
            if (!cancelled) {
              setTypingStats(stats);
            }
          })
          .catch(() => undefined);
        void getPaperboyApi()
          .getActivePersona()
          .then((persona) => {
            if (!cancelled) {
              applyPersona(persona);
            }
          })
          .catch(() => undefined);
        void getPaperboyApi()
          .listPendingEditions()
          .then((pending) => {
            if (!cancelled && pending.length > 0) {
              setPendingCount(pending.length);
              hfsm.setPendingPaper(true);
            }
          })
          .catch(() => undefined);
      })
      .catch((err) => {
        console.error('[pet] Failed to load assets:', err);
      });
    return () => {
      cancelled = true;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (revealTimerRef.current !== null) {
        window.clearTimeout(revealTimerRef.current);
        revealTimerRef.current = null;
      }
      if (hoverFadeTimerRef.current !== null) {
        window.clearTimeout(hoverFadeTimerRef.current);
        hoverFadeTimerRef.current = null;
      }
      if (kpmDecayTimerRef.current !== null) {
        window.clearTimeout(kpmDecayTimerRef.current);
        kpmDecayTimerRef.current = null;
      }
    };
  }, [applyPersona, applyTreasureState, refreshPlacement]);

  const showRevealCard = useCallback((outcome: TreasureDrawOutcome) => {
    setRevealedOutcome(outcome);
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
    }
    revealTimerRef.current = window.setTimeout(() => {
      setRevealedOutcome(null);
      revealTimerRef.current = null;
    }, 6500);
  }, []);

  const handleOpenStampParcel = useCallback(async () => {
    if (openingParcelRef.current) return;
    openingParcelRef.current = true;
    try {
      const res = await getPaperboyApi().openStampParcel({ count: 1 });
      applyTreasureState(res.state);
      const outcome = res.outcomes[0];
      if (!outcome) {
        showMiniToast('当前还没有待拆的纪念邮票包，继续敲键盘就能免费积累哦～', 2800);
        return;
      }
      setBubbleOpen(false);
      setMenuExpanded(false);
      hfsmRef.current?.triggerHappyHop();
      theaterRef.current?.spawnParcelBurst(outcome.rarity);
      sharedSoundManager.play(
        outcome.rarity === 'SSR'
          ? 'parcel_ssr'
          : outcome.rarity === 'SR' || outcome.rarity === 'R'
            ? 'parcel_rare'
            : 'parcel_open',
      );
      showRevealCard(outcome);
    } catch (error) {
      console.error('[pet] Failed to open stamp parcel:', error);
    } finally {
      openingParcelRef.current = false;
    }
  }, [applyTreasureState, showMiniToast, showRevealCard]);

  const handleEquipFromReveal = useCallback(
    async (slot: WearableSlot, itemId: string) => {
      try {
        const updated = await getPaperboyApi().equipTreasureItem({ slot, itemId });
        applyTreasureState(updated);
        sharedSoundManager.play('chip_click');
        showMiniToast('呱！新装扮已经戴好啦，好看吗？', 2400);
      } catch (error) {
        console.error('[pet] Failed to equip item:', error);
      }
    },
    [applyTreasureState, showMiniToast],
  );

  const handleDrawDailyFortune = useCallback(async () => {
    try {
      const res = await getPaperboyApi().drawDailyFortune();
      applyTreasureState(res.state);
      sharedSoundManager.play(res.alreadyDrawnToday ? 'chip_click' : 'feedback_up');
      if (!res.alreadyDrawnToday) {
        hfsmRef.current?.triggerHappyHop();
        theaterRef.current?.spawnCloverSparkles();
      }
      const prefix = res.alreadyDrawnToday ? '今日已抽签 · ' : '今日抽签 · ';
      showMiniToast(
        `${prefix}${res.fortune.grade}《${res.fortune.title}》：${res.fortune.buffLabel}`,
        4600,
      );
    } catch (error) {
      console.error('[pet] Failed to draw daily fortune:', error);
    }
  }, [applyTreasureState, showMiniToast]);

  const triggerPettingEasterEgg = useCallback(() => {
    const hfsm = hfsmRef.current;
    if (!hfsm) return;
    setBubbleOpen(false);
    setMenuExpanded(false);
    hfsm.triggerHappyHop();
    theaterRef.current?.spawnPettingHearts();
    sharedSoundManager.play('feedback_up');
    const persona = personaRef.current;
    const line = pickPettingReactionLine(
      persona?.id ?? 'gentle_traveler',
      persona?.name ?? '治愈系小旅人',
    );
    showMiniToast(line, 3400);
  }, [showMiniToast]);

  const applyTypingStatus = useCallback(
    (status: TypingMonitorStatus, announce = false) => {
      setPetMode(status.mode);
      setTypingSource(status.source);
      if (status.mode === 'companion') {
        setLiveKpm(0);
      }
      hfsmRef.current?.setTypingMode(status.mode === 'typing');
      if (!announce) return;
      if (status.mode === 'typing') {
        if (status.source === 'global') {
          showMiniToast('呱！小圆眼镜戴好啦，你敲键盘我陪你打字！', 3400);
        } else if (status.needsAccessibilityPrompt) {
          showMiniToast(
            '已切到打字陪伴（节奏演示）；在手账「引擎与桌宠」授辅助功能后即可同步全局键盘～',
            4600,
          );
        } else {
          showMiniToast('呱！复古打字机架好啦，一起进入节奏演示模式～', 3400);
        }
      } else {
        showMiniToast('打字机收进报袋啦，回到桌角日常陪伴～', 2600);
      }
    },
    [showMiniToast],
  );

  const switchPetMode = useCallback(
    async (nextMode: PetMode, promptAccessibility = false) => {
      if (nextMode === 'typing') {
        setBubbleOpen(false);
        setMenuExpanded(false);
      }
      try {
        const status = await getPaperboyApi().setPetMode({
          mode: nextMode,
          promptAccessibility,
        });
        applyTypingStatus(status, true);
      } catch (error) {
        console.error('[pet] Failed to switch pet mode:', error);
        setPetMode(nextMode);
        hfsmRef.current?.setTypingMode(nextMode === 'typing');
      }
    },
    [applyTypingStatus],
  );

  const claimPendingEdition = useCallback(async () => {
    const hfsm = hfsmRef.current;
    if (!hfsm || claimingRef.current) return;
    claimingRef.current = true;
    try {
      const api = getPaperboyApi();
      if (hfsm.isTypingMode()) {
        // Exit typing monitor so global hook stops while Frog packs typewriter -> delivers paper
        void api
          .setPetMode({ mode: 'companion', promptAccessibility: false })
          .catch(() => undefined);
        setPetMode('companion');
      }
      const pending = await api.listPendingEditions();
      if (pending[0]) {
        const claimed = await api.claimEdition({ editionId: pending[0].id });
        const nextRemaining = Math.max(0, pending.length - 1);
        setPendingCount(nextRemaining);
        hfsm.triggerDeliverGift();
        sharedSoundManager.play('deliver_bell');
        if (nextRemaining > 0) {
          window.setTimeout(() => hfsm.setPendingPaper(true), 1600);
        }
        const claimedLine =
          personaRef.current?.delivery_lines?.claimed ??
          '呱！新刊已经递给你并保存到桌面啦，慢慢翻阅哦！';
        showMiniToast(claimed.deliveredPath ? claimedLine : '呱！刊物已经系好丝带递给你啦。', 3800);
        return;
      }
      setPendingCount(0);
      hfsm.triggerDeliverGift();
      showMiniToast('呱！刊物已经系好丝带递给你啦。', 3200);
    } catch (error) {
      console.error('[pet] Claim edition failed:', error);
      showMiniToast('呱…刚刚递报纸时没找着文件，去手账“往期与试印”看看吧。', 3800);
    } finally {
      claimingRef.current = false;
    }
  }, [showMiniToast]);

  // Keep HFSM paused from walking while bubble or menu is open
  useEffect(() => {
    hfsmRef.current?.setPausedForDialogue(bubbleOpen || menuExpanded);
  }, [bubbleOpen, menuExpanded]);

  // Listen to worker & main process events (edition ready, PDF feedback reaction, etc.)
  useEffect(() => {
    const api = getPaperboyApi();
    return api.onEvent((event) => {
      const hfsm = hfsmRef.current;
      if (!hfsm) return;

      if (event.type === 'settings.changed') {
        sharedSoundManager.updateSettings(event.payload.audio);
        setAudioMuted(event.payload.audio.muted || !event.payload.audio.enabled);
        typingSettingsRef.current = event.payload.typing;
        setShowTypingCounter(event.payload.typing.showCounter);
        setStampTarget(
          getEffectiveStampChargeTarget(
            event.payload.typing.stampChargeTarget,
            treasureStateRef.current,
          ),
        );
        hfsm.configureTyping({
          burstKpm: event.payload.typing.burstKpm,
          dozeAfterSec: event.payload.typing.dozeAfterSec,
        });
        return;
      }

      if (event.type === 'pet.mode') {
        applyTypingStatus(event.payload, false);
        return;
      }

      if (event.type === 'pet.typing_stats') {
        setTypingStats(event.payload);
        return;
      }

      if (event.type === 'pet.treasure_state') {
        const prevPending = treasureStateRef.current.pendingStampParcels;
        applyTreasureState(event.payload);
        if (event.payload.pendingStampParcels > prevPending) {
          sharedSoundManager.play('parcel_drop');
          theaterRef.current?.spawnCloverSparkles();
        }
        return;
      }

      if (event.type === 'pet.serendipity') {
        const { kind, toastText } = event.payload;
        if (kind === 'bonus_parcel') {
          sharedSoundManager.play('parcel_rare');
          theaterRef.current?.spawnParcelBurst('SR');
        } else {
          sharedSoundManager.play('parcel_drop');
          theaterRef.current?.spawnCloverSparkles();
        }
        showMiniToast(toastText, 4000);
        return;
      }

      if (event.type === 'pet.typing') {
        const {
          hand,
          kind,
          label,
          kpm,
          demo,
          totalKeystrokes,
          todayKeystrokes,
          spendableKeystrokes,
          stampChargeProgress,
          stampChargeTarget,
          pendingStampParcels,
        } = event.payload;
        hfsm.onKeystroke({ hand, kind, kpm });
        theaterRef.current?.spawnTypeTile(label, kind, hfsm.getFacing());
        setLiveKpm(kpm);
        if (kpmDecayTimerRef.current !== null) {
          window.clearTimeout(kpmDecayTimerRef.current);
        }
        kpmDecayTimerRef.current = window.setTimeout(() => {
          setLiveKpm(0);
          kpmDecayTimerRef.current = null;
        }, 3500);
        setCounterPulseSeq((seq) => seq + 1);
        if (demo) {
          setDemoTypingCount((c) => c + 1);
        } else {
          if (typeof stampChargeTarget === 'number' && stampChargeTarget > 0) {
            setStampTarget(stampChargeTarget);
          }
          if (
            typeof spendableKeystrokes === 'number' ||
            typeof stampChargeProgress === 'number' ||
            typeof pendingStampParcels === 'number'
          ) {
            setTreasureState((prev) => {
              const next: TreasureState = {
                ...prev,
                spendableKeystrokes: spendableKeystrokes ?? prev.spendableKeystrokes,
                stampChargeProgress: stampChargeProgress ?? prev.stampChargeProgress,
                pendingStampParcels: pendingStampParcels ?? prev.pendingStampParcels,
              };
              treasureStateRef.current = next;
              return next;
            });
          }
          setTypingStats((prev) => {
            const nextTotal = totalKeystrokes ?? prev.totalKeystrokes + 1;
            const nextToday = todayKeystrokes ?? prev.todayKeystrokes + 1;
            if (isTypingMilestone(nextTotal)) {
              theaterRef.current?.spawnDeliveryConfetti();
              showMiniToast(
                `呱！累计敲击突破 ${nextTotal.toLocaleString('en-US')} 次啦，咱们已经是老搭档了！`,
                3600,
              );
            }
            return {
              ...prev,
              totalKeystrokes: nextTotal,
              todayKeystrokes: nextToday,
            };
          });
        }
        if (typingSettingsRef.current.enableTypingSound) {
          sharedSoundManager.play(kind === 'enter' ? 'type_bell' : 'type_clack');
        }
        return;
      }

      if (event.type === 'persona.changed') {
        applyPersona(event.payload);
        return;
      }

      if (event.type === 'engine.status' && event.payload.status === 'ready') {
        void api
          .getActivePersona()
          .then((persona) => applyPersona(persona))
          .catch(() => undefined);
        void api
          .listPendingEditions()
          .then((pending) => {
            setPendingCount(pending.length);
            if (pending.length > 0) {
              hfsm.setPendingPaper(true);
            }
          })
          .catch(() => undefined);
        return;
      }

      if (event.type === 'task.progress') {
        const { stage, percent, message } = event.payload;
        if (stage === 'empty' || stage === 'failed') {
          setActiveProgress(null);
          hfsm.setExploring(false);
        } else {
          if (stage === 'planning') {
            hfsm.setExploring(true);
          } else if (stage === 'fetching' || stage === 'curating') {
            hfsm.setExploring(true);
          }
          setActiveProgress({ stage, percent, message });
        }
        return;
      }

      if (event.type === 'edition.ready_to_claim') {
        setActiveProgress(null);
        hfsm.setExploring(false);
        setPendingCount((prev) => Math.max(1, prev + 1));
        void api
          .listPendingEditions()
          .then((list) => setPendingCount(list.length))
          .catch(() => undefined);
        hfsm.setPendingPaper(true);
        sharedSoundManager.play('deliver_bell');
        const readyTpl =
          personaRef.current?.delivery_lines?.ready_to_claim ??
          '呱！《{title}》已经抱回来啦，点我领取。';
        showMiniToast(readyTpl.replace('{title}', event.payload.title), 3800);
        return;
      }

      if (event.type === 'pet.react') {
        const { action, miniBubbleText, durationMs } = event.payload;
        switch (action) {
          case 'happy_hop':
            hfsm.triggerHappyHop();
            theaterRef.current?.spawnPettingHearts();
            sharedSoundManager.play('feedback_up');
            break;
          case 'take_note':
            hfsm.triggerTakeNote();
            sharedSoundManager.play('feedback_down');
            break;
          case 'confused':
            hfsm.triggerConfused();
            sharedSoundManager.play('frog_croak');
            break;
          case 'search_peek':
            hfsm.triggerSearchPeek();
            break;
          case 'hold_paper':
            setPendingCount((prev) => Math.max(1, prev));
            hfsm.setPendingPaper(true);
            sharedSoundManager.play('deliver_bell');
            break;
          case 'deliver_gift':
            setPendingCount(0);
            hfsm.triggerDeliverGift();
            sharedSoundManager.play('deliver_bell');
            break;
          case 'react_click':
            hfsm.triggerClickReaction();
            sharedSoundManager.play('pet_click');
            break;
        }
        if (miniBubbleText) {
          showMiniToast(miniBubbleText, durationMs ?? 3000);
        }
      }
    });
  }, [applyPersona, applyTreasureState, applyTypingStatus, showMiniToast]);

  // Main 60fps requestAnimationFrame loop driving HFSM & Hi-bit pixel theater props
  useEffect(() => {
    if (!pack) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (ts: number) => {
      const dtMs = ts - lastTs;
      lastTs = ts;

      const hfsm = hfsmRef.current;
      const theater = theaterRef.current;
      if (hfsm && theater) {
        const tick = hfsm.tick(dtMs);

        if (tick.spawnDeliveryParticles) {
          theater.spawnDeliveryConfetti();
        }

        const prev = frameRef.current;
        if (prev.clipName !== tick.clipName) {
          if (tick.clipName === 'fish_enter') {
            sharedSoundManager.play('fish_splash');
            theater.spawnFishingSplash(tick.facing);
          } else if (tick.clipName === 'fish_catch') {
            sharedSoundManager.play('fish_catch');
            const loot = theater.spawnFishingCatchLoot(tick.facing);
            showMiniToast(loot.toast, 3600);
          } else if (tick.clipName === 'read_paper') {
            sharedSoundManager.play('paper_rustle');
          } else if (tick.clipName === 'hop_right') {
            sharedSoundManager.play('hop_land');
          }
        }

        const theaterSnap = theater.tick(dtMs, tick.activity, tick.clipName, tick.facing);

        // Autonomous gentle stroll across desktop edge
        if (tick.moveDeltaX !== 0 && !dragRef.current.active) {
          walkAccumRef.current += tick.moveDeltaX;
          if (Math.abs(walkAccumRef.current) >= 2 && !walkMovingRef.current) {
            const delta = Math.trunc(walkAccumRef.current);
            walkAccumRef.current -= delta;
            walkMovingRef.current = true;
            void getPaperboyApi()
              .movePetBy({ dx: delta, dy: 0, clampToWorkArea: true })
              .then((placement) => {
                applyPlacement(placement);
                // Turn around if frog approaches horizontal screen boundary
                const frogX = placement.bounds.x + placement.bounds.width / 2;
                const nearLeftEdge = frogX <= placement.workArea.x + 84;
                const nearRightEdge = frogX >= placement.workArea.x + placement.workArea.width - 84;
                if (
                  (nearLeftEdge && hfsm.getFacing() === 'left') ||
                  (nearRightEdge && hfsm.getFacing() === 'right')
                ) {
                  hfsm.reverseFacing();
                }
              })
              .catch(() => undefined)
              .finally(() => {
                walkMovingRef.current = false;
              });
          }
        }

        const spriteChanged =
          prev.clipName !== tick.clipName ||
          prev.frameIndex !== tick.frameIndex ||
          prev.facing !== tick.facing ||
          prev.activity !== tick.activity ||
          prev.hopOffsetY !== tick.hopOffsetY;
        const fastParticles =
          theaterSnap.particles.length > 0 ||
          theaterSnap.typeTiles.length > 0 ||
          theaterSnap.fishingLoot !== null;
        const hasAnimatedProp =
          treasureStateRef.current.equipped.desk === 'desk_teacup' ||
          treasureStateRef.current.equipped.desk === 'desk_gramophone' ||
          treasureStateRef.current.equipped.aura !== null;
        const slowAmbientDue =
          (theaterSnap.isNight || hasAnimatedProp) && ts - lastTheaterPaintRef.current >= 80;
        const clearedParticles =
          (prev.theater.particles.length > 0 ||
            prev.theater.typeTiles.length > 0 ||
            prev.theater.fishingLoot !== null) &&
          !fastParticles;

        if (spriteChanged || fastParticles || slowAmbientDue || clearedParticles) {
          lastTheaterPaintRef.current = ts;
          const snapshot: FrameSnapshot = {
            clipName: tick.clipName,
            frameIndex: tick.frameIndex,
            facing: tick.facing,
            activity: tick.activity,
            hopOffsetY: tick.hopOffsetY,
            theater: {
              isNight: theaterSnap.isNight,
              clockMs: theaterSnap.clockMs,
              particles: [...theaterSnap.particles],
              fireflies: theaterSnap.fireflies.map((f) => ({ ...f })),
              fishingLoot: theaterSnap.fishingLoot ? { ...theaterSnap.fishingLoot } : null,
              typeTiles: [...theaterSnap.typeTiles],
            },
          };
          frameRef.current = snapshot;
          setFrame(snapshot);
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [pack, showMiniToast]);

  // Subtle low-frequency ambient frog croak when calmly idling on the desktop
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (frameRef.current.activity === 'idle' && Math.random() < 0.28) {
        sharedSoundManager.play('frog_croak');
      }
    }, 38_000);
    return () => window.clearInterval(timer);
  }, []);

  const hitTestFrog = useCallback((clientX: number, clientY: number): boolean => {
    const loadedPack = packRef.current;
    if (!loadedPack) return false;
    const scale = loadedPack.manifest.defaultScale;
    const localX = (clientX - FROG_LEFT) / scale;
    const localY = (clientY - frogTopRef.current - frameRef.current.hopOffsetY) / scale;
    return loadedPack.hitTestPixel(
      frameRef.current.clipName,
      frameRef.current.frameIndex,
      localX,
      localY,
      frameRef.current.facing === 'left',
      10,
    );
  }, []);

  // Global mousemove hit-test: 100% click-through on transparent pixels, instant capture on frog or active UI
  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      if (dragRef.current.active) {
        setIgnoreMouse(false);
        const dx = event.screenX - dragRef.current.lastScreenX;
        const dy = event.screenY - dragRef.current.lastScreenY;
        const totalDist = Math.hypot(
          event.screenX - dragRef.current.startScreenX,
          event.screenY - dragRef.current.startScreenY,
        );

        if (!dragRef.current.moved && totalDist >= 5) {
          dragRef.current.moved = true;
          setBubbleOpen(false);
          setMenuExpanded(false);
          hfsmRef.current?.startDrag();
        }

        if (dragRef.current.moved && (dx !== 0 || dy !== 0)) {
          dragRef.current.lastScreenX = event.screenX;
          dragRef.current.lastScreenY = event.screenY;
          void getPaperboyApi()
            .movePetBy({ dx, dy, clampToWorkArea: true })
            .then((info) => applyPlacement(info))
            .catch(() => undefined);
        }
        return;
      }

      const target = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const overUi = Boolean(target?.closest('[data-interactive-ui="true"]'));
      const overFrog = hitTestFrog(event.clientX, event.clientY);

      const hit = overUi || overFrog;
      setIgnoreMouse(!hit);

      if (overFrog || overUi) {
        if (hoverFadeTimerRef.current !== null) {
          window.clearTimeout(hoverFadeTimerRef.current);
          hoverFadeTimerRef.current = null;
        }
        if (overFrog) {
          setHoverNearFrog(true);
        }
      } else if (!menuExpanded && hoverFadeTimerRef.current === null) {
        hoverFadeTimerRef.current = window.setTimeout(() => {
          setHoverNearFrog(false);
          hoverFadeTimerRef.current = null;
        }, 420);
      }
    };

    const onPointerUp = () => {
      if (!dragRef.current.active) return;
      const wasDragged = dragRef.current.moved;
      dragRef.current.active = false;
      dragRef.current.moved = false;

      if (wasDragged) {
        hfsmRef.current?.endDrag();
        void refreshPlacement();
      } else {
        // Pure click on frog body: double-click (<340ms) pets the frog with hearts; single-click opens chat or claims paper
        setMenuExpanded(false);
        const hfsm = hfsmRef.current;
        if (hfsm?.hasPendingPaper()) {
          void claimPendingEdition();
        } else {
          const now = Date.now();
          if (now - lastClickAtRef.current <= 340) {
            lastClickAtRef.current = 0;
            triggerPettingEasterEgg();
          } else {
            lastClickAtRef.current = now;
            hfsm?.triggerClickReaction();
            sharedSoundManager.play('pet_click');
            void refreshPlacement();
            setBubbleOpen((open) => {
              if (!open) {
                sharedSoundManager.play('bubble_open');
                const greeting = getGreetingLine();
                setBubbleMode('editorial');
                setBubbleMessage(greeting);
                setBubbleHistoryByMode((prev) => ({
                  ...prev,
                  editorial: [{ id: `greet_${Date.now()}`, role: 'frog', text: greeting }],
                }));
                setQuickReplies(INITIAL_QUICK_REPLIES);
                setBubbleAutoCloseMs(undefined);
                void getPaperboyApi()
                  .resetChatSession({ sessionId: 'default' })
                  .catch(() => undefined);
              }
              return !open;
            });
          }
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [
    claimPendingEdition,
    getGreetingLine,
    hitTestFrog,
    menuExpanded,
    refreshPlacement,
    setIgnoreMouse,
    triggerPettingEasterEgg,
  ]);

  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button === 2) {
      if (hitTestFrog(event.clientX, event.clientY)) {
        event.preventDefault();
        setBubbleOpen(false);
        setHoverNearFrog(true);
        setMenuExpanded((prev) => !prev);
      }
      return;
    }

    if (event.button !== 0) return;

    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-interactive-ui="true"]')) {
      return;
    }

    if (hitTestFrog(event.clientX, event.clientY)) {
      dragRef.current = {
        active: true,
        moved: false,
        startScreenX: event.screenX,
        startScreenY: event.screenY,
        lastScreenX: event.screenX,
        lastScreenY: event.screenY,
      };
    } else {
      // Clicked outside active UI -> gently close open popups
      setBubbleOpen(false);
      setMenuExpanded(false);
    }
  };

  const handleSwitchBubbleMode = useCallback(
    (nextMode: ChatMode) => {
      if (petMode === 'typing') {
        void switchPetMode('companion');
      }
      setBubbleMode(nextMode);
      setBubbleAutoCloseMs(undefined);
      const existing = bubbleHistoryByMode[nextMode];
      const lastFrog = [...existing].reverse().find((m) => m.role === 'frog');
      if (nextMode === 'chat') {
        setBubbleMessage(lastFrog?.text ?? INITIAL_CHAT_GREETING);
        setQuickReplies(existing.length <= 1 ? CHAT_QUICK_REPLIES : []);
      } else {
        const edGreeting = getGreetingLine();
        setBubbleMessage(lastFrog?.text ?? edGreeting);
        setQuickReplies(existing.length <= 1 ? INITIAL_QUICK_REPLIES : []);
      }
    },
    [bubbleHistoryByMode, getGreetingLine, petMode, switchPetMode],
  );

  const sendDialogueTurn = useCallback(
    async (text: string, quickReplyId?: string) => {
      const activeMode = bubbleMode;
      setBubbleThinking(true);
      setBubbleAutoCloseMs(undefined);
      setBubbleHistoryByMode((prev) => ({
        ...prev,
        [activeMode]: [
          ...prev[activeMode].slice(-10),
          { id: `u_${Date.now()}`, role: 'user' as const, text },
        ],
      }));
      try {
        const response = await getPaperboyApi().sendChatTurn({
          sessionId: 'default',
          text,
          quickReplyId,
          mode: activeMode,
        });
        setBubbleMessage(response.replyText);
        setQuickReplies(response.quickReplies);
        setBubbleAutoCloseMs(response.autoCloseMs);
        setBubbleHistoryByMode((prev) => ({
          ...prev,
          [activeMode]: [
            ...prev[activeMode].slice(-11),
            {
              id: `f_${Date.now()}`,
              role: 'frog' as const,
              text: response.replyText,
              toolActivities: response.toolActivities,
            },
          ],
        }));
      } catch (error) {
        const errText = `呱…刚刚信号有点卡壳：${error instanceof Error ? error.message : String(error)}`;
        setBubbleMessage(errText);
        setQuickReplies([]);
        setBubbleAutoCloseMs(5000);
        setBubbleHistoryByMode((prev) => ({
          ...prev,
          [activeMode]: [
            ...prev[activeMode].slice(-11),
            { id: `e_${Date.now()}`, role: 'frog' as const, text: errText },
          ],
        }));
      } finally {
        setBubbleThinking(false);
      }
    },
    [bubbleMode],
  );

  if (!pack || !ui) {
    return <div className="pet-stage" />;
  }

  return (
    <div
      className="pet-stage"
      onPointerDown={handleStagePointerDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className={`frog-anchor${frogTop < 260 ? ' frog-upper-half' : ''}${frogTop < 92 ? ' frog-near-top' : ''}`}
        style={{
          left: `${FROG_LEFT}px`,
          top: `${frogTop}px`,
          width: `${FROG_RENDER_SIZE}px`,
          height: `${FROG_RENDER_SIZE}px`,
        }}
      >
        <PixelFrogCanvas
          pack={pack}
          clipName={frame.clipName}
          frameIndex={frame.frameIndex}
          facing={frame.facing}
          hopOffsetY={frame.hopOffsetY}
          theater={frame.theater}
          treasureAssets={treasureAssets}
          equipped={treasureState.equipped}
        />

        {hasPendingPaper && !bubbleOpen && (
          <HoldPaperBadge ui={ui} count={pendingCount} onClick={() => void claimPendingEdition()} />
        )}

        {treasureAssets &&
          treasureState.pendingStampParcels > 0 &&
          !bubbleOpen &&
          !revealedOutcome && (
            <ParcelReadyBadge
              assets={treasureAssets}
              count={treasureState.pendingStampParcels}
              offsetLeft={hasPendingPaper}
              onClick={() => void handleOpenStampParcel()}
            />
          )}

        {revealedOutcome && treasureAssets && !bubbleOpen && (
          <ParcelRevealCard
            ui={ui}
            assets={treasureAssets}
            outcome={revealedOutcome}
            remainingParcels={treasureState.pendingStampParcels}
            onEquip={(slot, itemId) => void handleEquipFromReveal(slot, itemId)}
            onOpenAnother={() => void handleOpenStampParcel()}
            onOpenTreasureTab={() => {
              setRevealedOutcome(null);
              void getPaperboyApi().openSettingsWindow({ tab: 'treasure' });
            }}
            onClose={() => setRevealedOutcome(null)}
          />
        )}

        {activeProgress && !hasPendingPaper && !bubbleOpen && !miniToast && !revealedOutcome && (
          <button
            type="button"
            className="pet-progress-pill"
            data-interactive-ui="true"
            title={activeProgress.message}
            onClick={() => void getPaperboyApi().openSettingsWindow()}
          >
            <span className="pet-progress-label">
              {activeProgress.stage === 'rendering'
                ? '压制 PDF'
                : activeProgress.stage === 'curating'
                  ? '排版手记'
                  : '外勤探索'}{' '}
              {Math.round(activeProgress.percent)}%
            </span>
            <span className="pet-progress-bar">
              <span
                className="pet-progress-bar-fill"
                style={{ width: `${Math.max(8, Math.min(100, activeProgress.percent))}%` }}
              />
            </span>
          </button>
        )}

        {miniToast && !bubbleOpen && !revealedOutcome && (
          <MiniToastBubble ui={ui} text={miniToast} />
        )}

        {petMode === 'typing' && showTypingCounter && !(bubbleOpen && bubbleSide === 'bottom') && (
          <TypingCounterPill
            totalKeystrokes={typingStats.totalKeystrokes}
            todayKeystrokes={typingStats.todayKeystrokes}
            spendableKeystrokes={treasureState.spendableKeystrokes}
            stampChargeProgress={treasureState.stampChargeProgress}
            stampChargeTarget={stampTarget}
            pendingStampParcels={treasureState.pendingStampParcels}
            demoCount={demoTypingCount}
            liveKpm={liveKpm}
            isDemo={typingSource === 'demo'}
            pulseSeq={counterPulseSeq}
          />
        )}

        <HoverJournalMenu
          ui={ui}
          visible={hoverNearFrog && !bubbleOpen}
          expanded={menuExpanded}
          audioMuted={audioMuted}
          petMode={petMode}
          pendingCount={pendingCount}
          pendingParcelCount={treasureState.pendingStampParcels}
          spendableKeystrokes={treasureState.spendableKeystrokes}
          onToggleExpand={() => setMenuExpanded((prev) => !prev)}
          onClaimPending={() => {
            setMenuExpanded(false);
            void claimPendingEdition();
          }}
          onOpenParcel={() => {
            setMenuExpanded(false);
            void handleOpenStampParcel();
          }}
          onDrawFortune={() => {
            setMenuExpanded(false);
            void handleDrawDailyFortune();
          }}
          onOpenTreasureBox={() => {
            setMenuExpanded(false);
            void getPaperboyApi().openSettingsWindow({ tab: 'treasure' });
          }}
          onChat={() => {
            setMenuExpanded(false);
            void refreshPlacement();
            sharedSoundManager.play('bubble_open');
            const greeting = getGreetingLine();
            setBubbleMode('editorial');
            setBubbleMessage(greeting);
            setBubbleHistoryByMode((prev) => ({
              ...prev,
              editorial: [{ id: `greet_${Date.now()}`, role: 'frog', text: greeting }],
            }));
            setQuickReplies(INITIAL_QUICK_REPLIES);
            setBubbleAutoCloseMs(undefined);
            void getPaperboyApi()
              .resetChatSession({ sessionId: 'default' })
              .catch(() => undefined);
            setBubbleOpen(true);
          }}
          onToggleTypingMode={() => {
            setMenuExpanded(false);
            sharedSoundManager.play('chip_click');
            void switchPetMode(petMode === 'typing' ? 'companion' : 'typing', petMode !== 'typing');
          }}
          onPetFrog={() => {
            triggerPettingEasterEgg();
          }}
          onToggleMute={() => {
            setMenuExpanded(false);
            const nextMuted = !audioMuted;
            setAudioMuted(nextMuted);
            void getPaperboyApi()
              .updateSettings({ audio: { enabled: true, muted: nextMuted } })
              .then((updated) => {
                sharedSoundManager.updateSettings(updated.audio);
                setAudioMuted(updated.audio.muted || !updated.audio.enabled);
                showMiniToast(
                  nextMuted ? '已一键静音，桌角保持安静。' : '像素音效已重新开启！',
                  2200,
                );
              })
              .catch(() => undefined);
          }}
          onOpenSettings={() => {
            setMenuExpanded(false);
            void getPaperboyApi().openSettingsWindow();
          }}
          onResetPosition={() => {
            setMenuExpanded(false);
            void getPaperboyApi()
              .resetPetPosition()
              .then((info) => applyPlacement(info));
          }}
          onQuit={() => {
            setMenuExpanded(false);
            void getPaperboyApi().quitApp();
          }}
        />

        {bubbleOpen && (
          <GuidedBubble
            ui={ui}
            side={bubbleSide}
            personaName={activePersona?.name ?? '治愈系小旅人'}
            mode={bubbleMode}
            petMode={petMode}
            onChangeMode={handleSwitchBubbleMode}
            onToggleTypingMode={() => {
              void switchPetMode(
                petMode === 'typing' ? 'companion' : 'typing',
                petMode !== 'typing',
              );
            }}
            history={bubbleHistoryByMode[bubbleMode]}
            message={bubbleMessage}
            quickReplies={quickReplies}
            thinking={bubbleThinking}
            activeProgress={activeProgress}
            autoCloseMs={bubbleAutoCloseMs}
            onSelectQuickReply={(reply) => void sendDialogueTurn(reply.value, reply.id)}
            onSubmitText={(text) => void sendDialogueTurn(text)}
            onClose={() => setBubbleOpen(false)}
            onPlaySound={(effect) => {
              sharedSoundManager.play(effect);
            }}
          />
        )}
      </div>
    </div>
  );
}
