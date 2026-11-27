import type { EditionSummary, EditorialThemeId, ExploreTask } from '@shared/types';

export const THEME_LABELS: Record<string, string> = {
  classic_newspaper: '经典晨报',
  frog_zine: '青蛙画报',
  anime_zine: '连环蛙刊',
};

const EDITION_STATUS_LABELS: Record<EditionSummary['status'], string> = {
  draft: '草稿',
  rendering: '印刷中',
  ready_to_claim: '待领取',
  claimed: '已投递',
  failed: '印刷失败',
};

const TASK_STATUS_LABELS: Record<ExploreTask['status'], string> = {
  pending: '排队中',
  exploring: '探索中',
  curating: '策展中',
  completed: '已完成',
  failed: '已中止',
  cancelled: '已取消',
};

export interface EditionsTabProps {
  editions: readonly EditionSummary[];
  tasks: readonly ExploreTask[];
  busy: boolean;
  onPrintSample: (themeId: EditorialThemeId) => void;
  onRefreshArchive: () => void;
  onClaimEdition: (editionId: string) => void;
  onRetryEdition: (editionId: string) => void;
  onOpenEdition: (editionId: string) => void;
  onRevealEdition: (editionId: string) => void;
  onRunTaskNow: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  onRetryTask: (taskId: string) => void;
}

export function EditionsTab({
  editions,
  tasks,
  busy,
  onPrintSample,
  onRefreshArchive,
  onClaimEdition,
  onRetryEdition,
  onOpenEdition,
  onRevealEdition,
  onRunTaskNow,
  onCancelTask,
  onRetryTask,
}: EditionsTabProps) {
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>一键试印样刊（无需 API Key）</h2>
          <span className="muted-tag">本地印刷机真实印制 A4 PDF</span>
        </div>
        <p className="muted-tag" style={{ margin: 0 }}>
          点击下方任意版式，印刷机将立即印制一份真实样刊交由桌角小青蛙衔回，也可直接在下方档案列表领取并打开。
        </p>
        <div className="sample-btn-row">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => onPrintSample('classic_newspaper')}
          >
            试印经典晨报（THE FROG POST）
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => onPrintSample('frog_zine')}
          >
            试印青蛙画报（FROG ZINE）
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => onPrintSample('anime_zine')}
          >
            试印连环蛙刊（FROG! 蛙刊）
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>历史期数档案</h2>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={onRefreshArchive}
          >
            刷新列表
          </button>
        </div>

        {editions.length === 0 ? (
          <div className="empty-journal">
            <p>报社书架暂时还是空的。</p>
            <p className="sub">
              点击上方“一键试印样刊”，或点击桌角小青蛙派发一次探索任务，新印好的 A4 PDF
              都会收录在这里。
            </p>
          </div>
        ) : (
          <ul className="archive-list">
            {editions.map((ed) => (
              <li key={ed.id} className="archive-row">
                <div className="archive-info">
                  <div className="archive-badges">
                    <span className="issue-no-tag">NO.{String(ed.issueNo).padStart(3, '0')}</span>
                    <span className="theme-tag">{THEME_LABELS[ed.themeId] ?? ed.themeId}</span>
                    <span className={`edition-status status-${ed.status}`}>
                      {EDITION_STATUS_LABELS[ed.status]}
                    </span>
                    <span className="muted-tag">{ed.createdAt.slice(0, 10)}</span>
                  </div>
                  <p className="archive-title">{ed.title}</p>
                </div>
                <div className="archive-actions">
                  {ed.status === 'ready_to_claim' && (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={() => onClaimEdition(ed.id)}
                    >
                      领取并打开
                    </button>
                  )}
                  {ed.status === 'failed' && (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy}
                      onClick={() => onRetryEdition(ed.id)}
                    >
                      重新印刷
                    </button>
                  )}
                  {ed.status === 'claimed' && ed.pdfPath && (
                    <>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => onOpenEdition(ed.id)}
                      >
                        打开 PDF
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => onRevealEdition(ed.id)}
                      >
                        定位文件
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {tasks.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>近期探索任务记录</h2>
            <span className="muted-tag">最近 {tasks.length} 条</span>
          </div>
          <ul className="archive-list">
            {tasks.slice(0, 10).map((task) => (
              <li key={task.id} className="archive-row">
                <div className="archive-info">
                  <div className="archive-badges">
                    <span className={`edition-status status-${task.status}`}>
                      {TASK_STATUS_LABELS[task.status]}
                    </span>
                    <span className="muted-tag">{task.createdAt.slice(0, 10)}</span>
                    {task.recurrence === 'daily' && <span className="theme-tag">每日循环</span>}
                  </div>
                  <p className="archive-title">{task.topicSummary}</p>
                </div>
                <div className="archive-actions">
                  {task.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busy}
                        onClick={() => onRunTaskNow(task.id)}
                      >
                        立即运行
                      </button>
                      <button
                        type="button"
                        className="btn-danger"
                        disabled={busy}
                        onClick={() => onCancelTask(task.id)}
                      >
                        取消
                      </button>
                    </>
                  )}
                  {(task.status === 'exploring' || task.status === 'curating') && (
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      onClick={() => onCancelTask(task.id)}
                    >
                      中止
                    </button>
                  )}
                  {(task.status === 'failed' || task.status === 'cancelled') && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() => onRetryTask(task.id)}
                    >
                      重试
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
