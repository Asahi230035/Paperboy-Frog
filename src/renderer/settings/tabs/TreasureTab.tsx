import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeStampRarityRates,
  computeWardrobeRarityRates,
  getActiveDailyFortune,
  getEffectiveStampChargeTarget,
  getEffectiveWardrobeDrawCost,
  getTreasureItem,
  RARITY_LABELS,
  REDEEM_COST_BY_RARITY,
  SLOT_LABELS,
  TREASURE_CATALOG,
  type TreasureDrawOutcome,
  type TreasureRarity,
  type TreasureSlot,
  type TreasureState,
  type TypingSettings,
  type TypingStats,
  type WearableSlot,
} from '@shared/index';
import { sharedSoundManager } from '../../audio/soundManager';
import { TreasureSpriteIcon } from '../../bubble/TreasureSpriteIcon';
import { loadTreasureAssets, type LoadedTreasureAssets } from '../../pet/accessoryRenderer';
import { PixelFrogCanvas } from '../../pet/PixelFrogCanvas';
import { PixelTheaterEngine, type PixelTheaterSnapshot } from '../../pet/pixelTheater';
import { loadSpritePack, type LoadedSpritePack } from '../../pet/spriteLoader';

export interface TreasureTabProps {
  treasureState: TreasureState | null;
  typingStats: TypingStats | null;
  typingSettings: TypingSettings;
  busy: boolean;
  lastOutcomes: TreasureDrawOutcome[];
  onOpenStampParcel: (count: number) => void;
  onRollWardrobe: (count: 1 | 5) => void;
  onEquipItem: (slot: WearableSlot, itemId: string | null) => void;
  onRedeemItem: (itemId: string) => void;
  onDrawFortune: () => void;
  onUpdateTypingPatch: (patch: Partial<TypingSettings>) => void;
  onResetTreasure: () => void;
}

const EMPTY_PREVIEW_THEATER: PixelTheaterSnapshot = {
  isNight: false,
  clockMs: 0,
  particles: [],
  fireflies: [],
  fishingLoot: null,
  typeTiles: [],
};

const WEARABLE_SLOT_META: ReadonlyArray<{ slot: WearableSlot; label: string }> = [
  { slot: 'head', label: '头饰帽徽' },
  { slot: 'desk', label: '桌角摆件' },
  { slot: 'aura', label: '氛围光环' },
];

export function TreasureTab({
  treasureState,
  typingStats,
  typingSettings,
  busy,
  lastOutcomes,
  onOpenStampParcel,
  onRollWardrobe,
  onEquipItem,
  onRedeemItem,
  onDrawFortune,
  onUpdateTypingPatch,
  onResetTreasure,
}: TreasureTabProps) {
  const [pack, setPack] = useState<LoadedSpritePack | null>(null);
  const [treasureAssets, setTreasureAssets] = useState<LoadedTreasureAssets | null>(null);
  const [previewMode, setPreviewMode] = useState<'idle' | 'typing'>('idle');
  const [previewFrame, setPreviewFrame] = useState(0);
  const [previewTheater, setPreviewTheater] = useState<PixelTheaterSnapshot>(EMPTY_PREVIEW_THEATER);
  const [slotFilter, setSlotFilter] = useState<'all' | TreasureSlot>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | TreasureRarity>('all');
  const [showOdds, setShowOdds] = useState(false);

  const theaterRef = useRef<PixelTheaterEngine | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadSpritePack().catch(() => null), loadTreasureAssets().catch(() => null)])
      .then(([loadedPack, loadedTreasure]) => {
        if (cancelled) return;
        setPack(loadedPack);
        setTreasureAssets(loadedTreasure);
        if (loadedPack) {
          theaterRef.current = new PixelTheaterEngine({
            pivotX: loadedPack.manifest.pivot.x,
            pivotY: loadedPack.manifest.pivot.y,
            getHour: () => 14,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const equippedAura = treasureState?.equipped.aura ?? null;
  useEffect(() => {
    theaterRef.current?.setActiveAura(equippedAura);
  }, [equippedAura]);

  // Lightweight 6fps preview ticker for the wardrobe studio canvas
  useEffect(() => {
    if (!pack) return;
    const clipName = previewMode === 'typing' ? 'type_ready' : 'idle_breathe';
    const clipFrames = pack.manifest.clips[clipName]?.frames ?? 4;
    let tickCount = 0;
    const timer = window.setInterval(() => {
      tickCount += 1;
      if (tickCount % 2 === 0) {
        setPreviewFrame((f) => (f + 1) % clipFrames);
      }
      const theater = theaterRef.current;
      if (theater) {
        const snap = theater.tick(
          160,
          previewMode === 'typing' ? 'typing' : 'idle',
          clipName,
          'right',
        );
        setPreviewTheater({
          ...snap,
          particles: [...snap.particles],
          fireflies: [],
          typeTiles: [],
        });
      }
    }, 160);
    return () => window.clearInterval(timer);
  }, [pack, previewMode]);

  const unlockedCount = useMemo(() => {
    if (!treasureState) return 0;
    return TREASURE_CATALOG.filter((item) => (treasureState.collection[item.id] ?? 0) > 0).length;
  }, [treasureState]);

  const filteredCatalog = useMemo(() => {
    return TREASURE_CATALOG.filter((item) => {
      if (slotFilter !== 'all' && item.slot !== slotFilter) return false;
      if (rarityFilter !== 'all' && item.rarity !== rarityFilter) return false;
      return true;
    });
  }, [slotFilter, rarityFilter]);

  if (!treasureState) {
    return (
      <section className="card">
        <p className="muted-tag">正在翻开报社百宝箱…</p>
      </section>
    );
  }

  const activeFortune = getActiveDailyFortune(treasureState);
  const stampTarget = getEffectiveStampChargeTarget(typingSettings.stampChargeTarget, treasureState);
  const stampPct = Math.min(100, Math.round((treasureState.stampChargeProgress / stampTarget) * 100));
  const singleCost = getEffectiveWardrobeDrawCost(1, treasureState);
  const fiveCost = getEffectiveWardrobeDrawCost(5, treasureState);
  const stampRates = computeStampRarityRates(treasureState.stampPitySinceSr);
  const wardrobeRates = computeWardrobeRarityRates(
    treasureState.wardrobePitySinceSr,
    treasureState.wardrobePitySinceSsr,
  );
  const srPityLeft = Math.max(1, 10 - treasureState.wardrobePitySinceSr);
  const ssrPityLeft = Math.max(1, 40 - treasureState.wardrobePitySinceSsr);
  const stampSrPityLeft = Math.max(1, 6 - treasureState.stampPitySinceSr);

  return (
    <>
      {/* 1. Dual-Counter Summary Strip */}
      <section className="card treasure-summary-card">
        <div className="card-head">
          <h2>双计数隔离总览 · 报社百宝箱</h2>
          <span className="muted-tag">
            图鉴收集 {unlockedCount} / {TREASURE_CATALOG.length}
          </span>
        </div>
        <div className="treasure-kpi-grid">
          <div className="treasure-kpi">
            <span className="treasure-kpi-label">永久累计敲击（只增不减）</span>
            <strong className="treasure-kpi-val">
              {(typingStats?.totalKeystrokes ?? 0).toLocaleString('en-US')}
            </strong>
            <span className="treasure-kpi-hint">自动触发免费纪念邮票包</span>
          </div>
          <div className="treasure-kpi accent">
            <span className="treasure-kpi-label">可用打字点数（抽装扮专用）</span>
            <strong className="treasure-kpi-val">
              {treasureState.spendableKeystrokes.toLocaleString('en-US')}
            </strong>
            <span className="treasure-kpi-hint">
              随敲击 1:1 增长 · 已投入 {treasureState.spentKeystrokes.toLocaleString('en-US')}
            </span>
          </div>
          <div className="treasure-kpi seal">
            <span className="treasure-kpi-label">报社火漆印（防非酋自选）</span>
            <strong className="treasure-kpi-val">
              <TreasureSpriteIcon assets={treasureAssets} spriteId="ui_wax_seal" scale={1} />{' '}
              {treasureState.waxSeals}
            </strong>
            <span className="treasure-kpi-hint">重复品自动折算，可直兑图鉴</span>
          </div>
        </div>
      </section>

      {/* 2. Dual Gacha Decks: Cumulative Stamp Parcels + Spendable Wardrobe Gacha */}
      <div className="treasure-two-col">
        <section className="card">
          <div className="card-head">
            <h2>纪念邮票拆包台（积累免费触发）</h2>
            <span className="treasure-count-pill">待拆 ×{treasureState.pendingStampParcels}</span>
          </div>

          <div className="treasure-charge-box">
            <div className="treasure-charge-head">
              <span>下一份纪念邮票包充能</span>
              <strong>
                {treasureState.stampChargeProgress} / {stampTarget} 次
              </strong>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${Math.max(3, stampPct)}%` }} />
            </div>
            <p className="muted-tag" style={{ margin: '4px 0 0' }}>
              满档自动发包且绝不扣减任何打字次数 · 距 SR 珍稀邮票保底还差 {stampSrPityLeft} 包
            </p>
          </div>

          <div className="inline-actions" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || treasureState.pendingStampParcels < 1}
              onClick={() => onOpenStampParcel(1)}
            >
              免费拆 1 包
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || treasureState.pendingStampParcels < 2}
              onClick={() => onOpenStampParcel(Math.min(5, treasureState.pendingStampParcels))}
            >
              批量连拆 ({Math.min(5, treasureState.pendingStampParcels)} 包)
            </button>
            <label className="treasure-inline-select">
              <span>门槛</span>
              <select
                aria-label="邮票包充能门槛"
                value={typingSettings.stampChargeTarget}
                onChange={(e) =>
                  onUpdateTypingPatch({ stampChargeTarget: Number(e.target.value) })
                }
              >
                <option value={100}>轻松 100</option>
                <option value={150}>标准 150</option>
                <option value={300}>深度 300</option>
              </select>
            </label>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>青蛙装扮扭蛋机（消耗可用点数）</h2>
            <button
              type="button"
              className="btn-link"
              onClick={() => setShowOdds((v) => !v)}
            >
              {showOdds ? '收起概率' : '概率公示'}
            </button>
          </div>

          <p className="muted-tag" style={{ margin: 0 }}>
            消耗可用点数抽取 <strong>16 款可穿戴头饰 / 桌角摆件 / 氛围光环</strong>
            ；只扣可用点数，永久累计打字数纹丝不动。
          </p>

          <div className="treasure-pity-bar">
            <span>距 SR+ 保底还差 {srPityLeft} 抽</span>
            <span>·</span>
            <span>
              距 SSR 保底还差 {ssrPityLeft} 抽
              {wardrobeRates.pityMode === 'ssr_soft' ? '（概率递增中！）' : ''}
            </span>
          </div>

          <div className="inline-actions" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-primary"
              disabled={busy || treasureState.spendableKeystrokes < singleCost}
              onClick={() => onRollWardrobe(1)}
            >
              单抽装扮（{singleCost} 点）
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || treasureState.spendableKeystrokes < fiveCost}
              onClick={() => onRollWardrobe(5)}
            >
              五连抽（{fiveCost} 点）
            </button>
          </div>

          {showOdds && (
            <div className="treasure-odds-panel">
              <div>
                <strong>当前装扮池实时概率：</strong>
                SSR {(wardrobeRates.SSR * 100).toFixed(1)}% · SR{' '}
                {(wardrobeRates.SR * 100).toFixed(1)}% · R {(wardrobeRates.R * 100).toFixed(1)}% · N{' '}
                {(wardrobeRates.N * 100).toFixed(1)}%
              </div>
              <div>
                <strong>当前邮票包实时概率：</strong>
                SR {(stampRates.SR * 100).toFixed(1)}% · R {(stampRates.R * 100).toFixed(1)}% · N{' '}
                {(stampRates.N * 100).toFixed(1)}%（同稀有度 75% 优先未拥有）
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 2.5 Latest Draw Results Banner */}
      {lastOutcomes.length > 0 && (
        <section className="card treasure-results-card">
          <div className="card-head">
            <h2>本次开启结果（共 {lastOutcomes.length} 件）</h2>
          </div>
          <div className="treasure-results-strip">
            {lastOutcomes.map((out, idx) => {
              const wearable = out.slot !== 'stamp';
              const isEquipped =
                wearable && treasureState.equipped[out.slot as WearableSlot] === out.itemId;
              return (
                <div
                  key={`${out.itemId}_${idx}`}
                  className={`treasure-result-chip rarity-${out.rarity.toLowerCase()}`}
                >
                  <div className="treasure-result-head">
                    <span className={`rarity-pill rarity-${out.rarity.toLowerCase()}`}>
                      {out.rarity}
                    </span>
                    {out.isNew ? (
                      <span className="parcel-new-tag">NEW</span>
                    ) : (
                      <span className="muted-tag">+{out.waxSealsGained} 印</span>
                    )}
                  </div>
                  <div className="treasure-result-icon">
                    <TreasureSpriteIcon assets={treasureAssets} spriteId={out.itemId} scale={3} />
                  </div>
                  <strong className="treasure-result-name">{out.name}</strong>
                  {wearable && (
                    <button
                      type="button"
                      className="btn-secondary treasure-mini-btn"
                      disabled={busy}
                      onClick={() => {
                        sharedSoundManager.play('chip_click');
                        onEquipItem(out.slot as WearableSlot, isEquipped ? null : out.itemId);
                      }}
                    >
                      {isEquipped ? '已穿戴' : '立即穿戴'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Daily Fortune Slip + Live Wardrobe Preview */}
      <div className="treasure-two-col">
        <section className="card">
          <div className="card-head">
            <h2>每日报社运势签筒</h2>
            <span className="muted-tag">{activeFortune ? activeFortune.date : '今日待抽'}</span>
          </div>

          {activeFortune ? (
            <div className="fortune-slip-box">
              <div className="fortune-slip-header">
                <span className="fortune-grade-stamp">{activeFortune.grade}</span>
                <strong>{activeFortune.title}</strong>
              </div>
              <div className="fortune-slip-meta">
                <span>
                  <strong>宜：</strong>
                  {activeFortune.goodFor}
                </span>
                <span>
                  <strong>忌：</strong>
                  {activeFortune.avoidFor}
                </span>
              </div>
              <p className="fortune-slip-note">“{activeFortune.frogNote}”</p>
              <div className="fortune-buff-badge">{activeFortune.buffLabel}</div>
            </div>
          ) : (
            <div className="fortune-empty-box">
              <p className="muted-tag" style={{ margin: 0 }}>
                每天免费摇一次复古报社运势签，获取今日码字宜忌、青蛙批注以及专属 Buff 加成！
              </p>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={onDrawFortune}
              >
                摇一摇今日运势签
              </button>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>桌角实时换装预览室</h2>
            <div className="inline-actions">
              <button
                type="button"
                className={previewMode === 'idle' ? 'btn-primary treasure-mini-btn' : 'btn-secondary treasure-mini-btn'}
                onClick={() => setPreviewMode('idle')}
              >
                待机态
              </button>
              <button
                type="button"
                className={previewMode === 'typing' ? 'btn-primary treasure-mini-btn' : 'btn-secondary treasure-mini-btn'}
                onClick={() => setPreviewMode('typing')}
              >
                打字态
              </button>
            </div>
          </div>

          <div className="wardrobe-studio-row">
            <div className="wardrobe-preview-stage">
              {pack ? (
                <PixelFrogCanvas
                  pack={pack}
                  clipName={previewMode === 'typing' ? 'type_ready' : 'idle_breathe'}
                  frameIndex={previewFrame}
                  facing="right"
                  hopOffsetY={0}
                  theater={previewTheater}
                  treasureAssets={treasureAssets}
                  equipped={treasureState.equipped}
                  scale={2}
                />
              ) : (
                <span className="muted-tag">加载中…</span>
              )}
            </div>

            <div className="wardrobe-slots-col">
              {WEARABLE_SLOT_META.map(({ slot, label }) => {
                const equippedId = treasureState.equipped[slot];
                const equippedItem = equippedId ? getTreasureItem(equippedId) : null;
                return (
                  <div key={slot} className="wardrobe-slot-row">
                    <div className="wardrobe-slot-info">
                      <span className="muted-tag">{label}</span>
                      <strong>{equippedItem ? equippedItem.name : '未穿戴'}</strong>
                    </div>
                    {equippedItem && (
                      <button
                        type="button"
                        className="btn-secondary treasure-mini-btn"
                        disabled={busy}
                        onClick={() => onEquipItem(slot, null)}
                      >
                        卸下
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* 4. Full 24-Item Codex & Wax Seal Redemption */}
      <section className="card">
        <div className="card-head">
          <h2>报社百宝箱全图鉴（{unlockedCount} / {TREASURE_CATALOG.length}）</h2>
          <div className="treasure-filter-bar">
            {(
              [
                ['all', '全部'],
                ['head', '头饰'],
                ['desk', '摆件'],
                ['aura', '光环'],
                ['stamp', '邮票'],
              ] as Array<['all' | TreasureSlot, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={slotFilter === key ? 'filter-chip active' : 'filter-chip'}
                onClick={() => setSlotFilter(key)}
              >
                {label}
              </button>
            ))}
            <select
              aria-label="按稀有度筛选"
              className="filter-select"
              value={rarityFilter}
              onChange={(e) => setRarityFilter(e.target.value as 'all' | TreasureRarity)}
            >
              <option value="all">全部稀有度</option>
              <option value="SSR">SSR · 青蛙秘宝</option>
              <option value="SR">SR · 特刊奇物</option>
              <option value="R">R · 报社珍藏</option>
              <option value="N">N · 日常邮品</option>
            </select>
          </div>
        </div>

        <div className="codex-grid">
          {filteredCatalog.map((item) => {
            const qty = treasureState.collection[item.id] ?? 0;
            const owned = qty > 0;
            const wearable = item.slot !== 'stamp';
            const equipped =
              wearable && treasureState.equipped[item.slot as WearableSlot] === item.id;
            const redeemCost = REDEEM_COST_BY_RARITY[item.rarity];
            const canRedeem = !owned && treasureState.waxSeals >= redeemCost;

            return (
              <article
                key={item.id}
                className={`codex-card rarity-${item.rarity.toLowerCase()}${owned ? ' owned' : ' locked'}${equipped ? ' equipped' : ''}`}
              >
                <div className="codex-card-top">
                  <span className={`rarity-pill rarity-${item.rarity.toLowerCase()}`}>
                    {item.rarity}
                  </span>
                  <span className="codex-slot-tag">{SLOT_LABELS[item.slot]}</span>
                  {owned && <span className="codex-qty-tag">×{qty}</span>}
                </div>

                <div className="codex-sprite-stage">
                  <TreasureSpriteIcon
                    assets={treasureAssets}
                    spriteId={item.id}
                    scale={3}
                    locked={!owned}
                  />
                </div>

                <strong className="codex-name">{item.name}</strong>
                <p className="codex-flavor">
                  {owned
                    ? item.flavor
                    : item.pool === 'stamp'
                      ? '通过永久打字积累触发「纪念邮票包」或火漆印解锁'
                      : '通过消耗可用点数玩「装扮扭蛋机」或火漆印解锁'}
                </p>

                <div className="codex-actions">
                  {owned ? (
                    wearable ? (
                      <button
                        type="button"
                        className={
                          equipped
                            ? 'btn-primary treasure-mini-btn'
                            : 'btn-secondary treasure-mini-btn'
                        }
                        disabled={busy}
                        onClick={() => {
                          sharedSoundManager.play('chip_click');
                          onEquipItem(item.slot as WearableSlot, equipped ? null : item.id);
                        }}
                      >
                        {equipped ? '穿戴中 · 卸下' : '给青蛙戴上'}
                      </button>
                    ) : (
                      <span className="codex-collected-tag">
                        已收录 · {RARITY_LABELS[item.rarity]}
                      </span>
                    )
                  ) : (
                    <button
                      type="button"
                      className="btn-secondary treasure-mini-btn"
                      disabled={busy || !canRedeem}
                      title={
                        canRedeem
                          ? `消耗 ${redeemCost} 枚火漆印直接解锁`
                          : `需要 ${redeemCost} 枚火漆印（当前 ${treasureState.waxSeals} 枚）`
                      }
                      onClick={() => onRedeemItem(item.id)}
                    >
                      火漆印兑换 ({redeemCost})
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 5. Recent History & Settings */}
      <section className="card">
        <div className="card-head">
          <h2>近期开包与奇遇手账</h2>
          <div className="inline-actions">
            <label className="checkbox-row" style={{ fontSize: 12 }}>
              <input
                type="checkbox"
                checked={typingSettings.enableSerendipity}
                onChange={(e) => onUpdateTypingPatch({ enableSerendipity: e.target.checked })}
              />
              <span>启用打字奇遇微提示（45秒冷却）</span>
            </label>
            <button
              type="button"
              className="btn-secondary treasure-mini-btn"
              disabled={busy}
              onClick={onResetTreasure}
            >
              重置百宝箱
            </button>
          </div>
        </div>

        {treasureState.recentHistory.length === 0 ? (
          <p className="muted-tag" style={{ margin: 0 }}>
            还没有开包或奇遇记录，先拆开上方赠送的迎新邮票包或抽一发装扮试试手气吧！
          </p>
        ) : (
          <ul className="treasure-history-list">
            {treasureState.recentHistory.slice(0, 12).map((entry) => (
              <li key={entry.id}>
                <span className="treasure-history-time">
                  {entry.timestamp.slice(5, 16).replace('T', ' ')}
                </span>
                <span className="treasure-history-text">{entry.summary}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
