import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  NetworkError,
  approveSpecimen,
  getSpecimen,
  imageUrl,
  listSpecimens,
  saveDraft,
} from "./api";
import { pageCount, pageRangeLabel } from "./lib/format";
import {
  EDITABLE_FIELDS,
  EMPTY_FILTERS,
  FAMILIES,
  FIELD_LABELS,
  IDENTITIES,
  ROLE_STORAGE_KEY,
  STATUS_LABELS,
  STATUS_ORDER,
  fieldsOf,
  type ApproveReceipt,
  type EditableField,
  type Filters,
  type Role,
  type Specimen,
  type SpecimenFields,
} from "./types";

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "warn" | "error";
}

function readRole(): Role | null {
  try {
    const raw = localStorage.getItem(ROLE_STORAGE_KEY);
    return raw === "reviewer" || raw === "assistant" ? raw : null;
  } catch {
    return null;
  }
}

function storeRole(role: Role | null): void {
  try {
    if (role) localStorage.setItem(ROLE_STORAGE_KEY, role);
    else localStorage.removeItem(ROLE_STORAGE_KEY);
  } catch {
    /* 存储不可用时保持内存态 */
  }
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message || "请求失败";
  if (error instanceof NetworkError) return "网络不可用";
  return "操作失败，请稍后重试";
}

export default function App() {
  const [role, setRole] = useState<Role | null>(() => readRole());
  if (!role) {
    return (
      <LoginScreen
        onPick={(next) => {
          storeRole(next);
          setRole(next);
        }}
      />
    );
  }
  return (
    <Workbench
      key={role}
      role={role}
      onLogout={() => {
        storeRole(null);
        setRole(null);
      }}
    />
  );
}

function LoginScreen({ onPick }: { onPick: (role: Role) => void }) {
  return (
    <div className="login-screen">
      <div className="login-card">
        <p className="eyebrow">青栎标本馆 · 虚构馆藏演示</p>
        <h1 className="login-title">著录复核台</h1>
        <p className="login-note">
          480 条合成标本的著录复核工作台。馆员可暂存与送审；助理只读。
        </p>
        <button type="button" className="primary login-button" onClick={() => onPick("reviewer")}>
          馆员 沈知遥（可编辑）
        </button>
        <button type="button" className="login-button" onClick={() => onPick("assistant")}>
          助理 陆青禾（只读）
        </button>
        <p className="login-foot">桌面工作台 · 页码分页 · 整页复核</p>
      </div>
    </div>
  );
}

function Workbench({ role, onLogout }: { role: Role; onLogout: () => void }) {
  const identity = IDENTITIES[role];
  const canWrite = role === "reviewer";
  const pageSize = 24;

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [items, setItems] = useState<Specimen[]>([]);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Specimen | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [edits, setEdits] = useState<Record<number, SpecimenFields>>({});
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const filtersRef = useRef(filters);
  const selectedIdRef = useRef<number | null>(selectedId);
  const itemsRef = useRef(items);
  const detailRef = useRef(detail);
  const editsRef = useRef(edits);
  filtersRef.current = filters;
  selectedIdRef.current = selectedId;
  itemsRef.current = items;
  detailRef.current = detail;
  editsRef.current = edits;

  const toastSeq = useRef(0);
  const pushToast = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 4500);
  }, []);

  const applySaved = useCallback((specimen: Specimen) => {
    setDetail((prev) => (prev && prev.id === specimen.id ? specimen : prev));
    setItems((prev) => prev.map((item) => (item.id === specimen.id ? specimen : item)));
  }, []);

  const applyReceipt = useCallback((receipt: ApproveReceipt) => {
    setDetail((prev) =>
      prev && prev.id === receipt.specimenId
        ? {
            ...prev,
            status: "approved",
            version: receipt.version,
            approvedAt: receipt.approvedAt,
            approvedBy: receipt.approvedBy,
            updatedAt: receipt.approvedAt,
            updatedBy: receipt.approvedBy,
          }
        : prev,
    );
    setItems((prev) =>
      prev.map((item) =>
        item.id === receipt.specimenId
          ? {
              ...item,
              status: "approved",
              version: receipt.version,
              approvedAt: receipt.approvedAt,
              approvedBy: receipt.approvedBy,
              updatedAt: receipt.approvedAt,
              updatedBy: receipt.approvedBy,
            }
          : item,
      ),
    );
  }, []);

  const clearEdit = useCallback((id: number) => {
    setEdits((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const detailReqRef = useRef(0);
  const loadDetail = useCallback(
    async (id: number, quiet = false) => {
      const req = ++detailReqRef.current;
      setDetailLoading(true);
      try {
        const specimen = await getSpecimen(identity.key, id);
        if (req !== detailReqRef.current) return;
        if (selectedIdRef.current === id) setDetail(specimen);
      } catch (error) {
        if (!quiet && req === detailReqRef.current) pushToast(errorText(error), "error");
      } finally {
        if (req === detailReqRef.current) setDetailLoading(false);
      }
    },
    [identity.key, pushToast],
  );

  const listReqRef = useRef(0);
  const reloadList = useCallback(
    async (nextFilters: Filters, nextPage: number) => {
      const req = ++listReqRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const data = await listSpecimens(identity.key, nextFilters, nextPage);
        if (req !== listReqRef.current) return;
        setItems(data.items);
        setPage(data.page);
        setTotal(data.total);
        setLoadedOnce(true);
      } catch (error) {
        if (req === listReqRef.current) {
          setListError(errorText(error));
          setItems([]);
          setTotal(0);
          setLoadedOnce(true);
        }
      } finally {
        if (req === listReqRef.current) setListLoading(false);
      }
    },
    [identity.key],
  );

  const selectById = useCallback(
    (id: number) => {
      selectedIdRef.current = id;
      setSelectedId(id);
      void loadDetail(id);
    },
    [loadDetail],
  );

  const moveSelection = useCallback(
    (delta: number) => {
      const list = itemsRef.current;
      if (list.length === 0) return;
      const current = selectedIdRef.current;
      const index = list.findIndex((item) => item.id === current);
      const nextIndex =
        index < 0
          ? delta > 0
            ? 0
            : list.length - 1
          : Math.min(list.length - 1, Math.max(0, index + delta));
      selectById(list[nextIndex].id);
    },
    [selectById],
  );

  useEffect(() => {
    void reloadList(EMPTY_FILTERS, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity.key]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return;
      }
      const key = event.key.toLowerCase();
      if (key === "j") {
        event.preventDefault();
        moveSelection(1);
      } else if (key === "k") {
        event.preventDefault();
        moveSelection(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moveSelection]);

  const selectedSpecimen = selectedId !== null && detail && detail.id === selectedId ? detail : null;
  const form: SpecimenFields | null =
    selectedId === null ? null : edits[selectedId] ?? (selectedSpecimen ? fieldsOf(selectedSpecimen) : null);
  const canEdit = canWrite && selectedSpecimen !== null && selectedSpecimen.status !== "approved";
  const totalPages = pageCount(total, pageSize);

  function applyFilter(patch: Partial<Filters>) {
    const next = { ...filtersRef.current, ...patch };
    filtersRef.current = next;
    setFilters(next);
    setPage(0);
    void reloadList(next, 0);
  }

  function changePage(delta: number) {
    const next = Math.min(totalPages - 1, Math.max(0, page + delta));
    if (next === page) return;
    setPage(next);
    void reloadList(filtersRef.current, next);
  }

  function changeField(field: EditableField, value: string) {
    if (selectedId === null || !selectedSpecimen) return;
    const base = editsRef.current[selectedId] ?? fieldsOf(selectedSpecimen);
    const next = { ...base, [field]: value };
    setEdits((prev) => ({ ...prev, [selectedId]: next }));
  }

  async function handleSaveDraft() {
    const id = selectedIdRef.current;
    const current = detailRef.current;
    const local = id === null ? null : editsRef.current[id] ?? (current && current.id === id ? fieldsOf(current) : null);
    if (!canWrite || id === null || !local || !current || current.id !== id) return;
    if (current.status === "approved") {
      pushToast("该标本已通过审核，著录锁定", "warn");
      return;
    }
    setBusy(true);
    try {
      const specimen = await saveDraft(identity.key, id, local);
      applySaved(specimen);
      clearEdit(id);
      pushToast("草稿已保存");
    } catch (error) {
      pushToast(errorText(error), "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    const id = selectedIdRef.current;
    const current = detailRef.current;
    if (!canWrite || id === null || !current || current.id !== id) return;
    if (current.status === "approved") {
      pushToast("该标本已通过审核", "warn");
      return;
    }
    setBusy(true);
    try {
      const receipt = await approveSpecimen(identity.key, id);
      applyReceipt(receipt);
      clearEdit(id);
      pushToast("已送审通过");
    } catch (error) {
      pushToast(errorText(error), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">栎</span>
          <div>
            <p className="brand-kicker">青栎标本馆 · 虚构馆藏</p>
            <h1 className="brand-title">著录复核台</h1>
          </div>
        </div>
        <div className="topbar-right">
          <span className="identity-chip">{role === "reviewer" ? "馆员" : "助理"} · {identity.name}</span>
          <button type="button" className="ghost" onClick={onLogout}>切换身份</button>
        </div>
      </header>

      <main className="workspace">
        <nav className="pane pane-list" aria-label="标本列表">
          <div className="pane-head">
            <div>
              <p className="eyebrow">馆藏</p>
              <h2 className="pane-title">标本列表</h2>
            </div>
            <span className="pane-count">{loadedOnce ? `${items.length} 条` : "读取中"}</span>
          </div>
          <div className="filters">
            <label className="filter-field">
              <span>状态</span>
              <select aria-label="状态" value={filters.status} onChange={(event) => applyFilter({ status: event.target.value })}>
                <option value="">全部状态</option>
                {STATUS_ORDER.map((status) => (
                  <option key={status} value={status}>{STATUS_LABELS[status]}</option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span>科属</span>
              <select aria-label="科属" value={filters.family} onChange={(event) => applyFilter({ family: event.target.value })}>
                <option value="">全部科属</option>
                {FAMILIES.map((family) => (
                  <option key={family} value={family}>{family}</option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span>采集人</span>
              <input aria-label="采集人" type="text" value={filters.collector} onChange={(event) => applyFilter({ collector: event.target.value })} />
            </label>
            {(filters.status || filters.family || filters.collector) && (
              <button type="button" className="ghost filter-clear" onClick={() => applyFilter({ status: "", family: "", collector: "" })}>
                清除筛选
              </button>
            )}
          </div>
          {listError && <p className="list-error" role="alert">列表加载失败：{listError}</p>}
          {loadedOnce && !listLoading && items.length === 0 && !listError && <p className="empty">没有符合条件的标本</p>}
          <ul className="specimen-list" role="listbox" aria-label="标本条目">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={item.id === selectedId}
                  className={`specimen-row${item.id === selectedId ? " is-selected" : ""}`}
                  onClick={() => selectById(item.id)}
                >
                  <span className="row-top">
                    <span className="row-acc">{item.accessionNo}</span>
                    <span className={`status-pill status-${item.status}`}>{STATUS_LABELS[item.status]}</span>
                  </span>
                  <span className="row-taxon">{item.family} · {item.genus} {item.species}</span>
                  <span className="row-meta">采集人 {item.collector} · v{item.version}</span>
                </button>
              </li>
            ))}
          </ul>
          {loadedOnce && (
            <div className="pager">
              <button type="button" onClick={() => changePage(-1)} disabled={page <= 0 || listLoading}>上一页</button>
              <span className="pager-label">{pageRangeLabel(page, total, pageSize)}</span>
              <button type="button" onClick={() => changePage(1)} disabled={page >= totalPages - 1 || listLoading}>下一页</button>
            </div>
          )}
        </nav>

        <section className="pane pane-detail" aria-label="著录详情" data-status={selectedSpecimen ? selectedSpecimen.status : "none"}>
          {selectedSpecimen ? (
            <>
              <div className="detail-head">
                <div>
                  <p className="eyebrow">著录详情</p>
                  <h2 className="detail-acc">{selectedSpecimen.accessionNo}</h2>
                </div>
                <span className={`status-pill status-${selectedSpecimen.status}`} data-role="status">{STATUS_LABELS[selectedSpecimen.status]}</span>
              </div>
              <p className="detail-sub">
                采集日期 {selectedSpecimen.collectionDate} · 版本 v{selectedSpecimen.version} · 最近更新 {selectedSpecimen.updatedBy}
              </p>
              <div className="field-grid">
                {EDITABLE_FIELDS.map((field) => (
                  <label key={field} className={`field${field === "locality" ? " field-wide" : ""}`}>
                    <span className="field-label">{FIELD_LABELS[field]}</span>
                    {field === "locality" ? (
                      <textarea
                        aria-label={FIELD_LABELS[field]}
                        value={form?.[field] ?? ""}
                        rows={3}
                        readOnly={!canEdit}
                        onChange={(event) => changeField(field, event.target.value)}
                      />
                    ) : (
                      <input
                        aria-label={FIELD_LABELS[field]}
                        type="text"
                        value={form?.[field] ?? ""}
                        readOnly={!canEdit}
                        onChange={(event) => changeField(field, event.target.value)}
                      />
                    )}
                  </label>
                ))}
              </div>
              {!canWrite && <p className="readonly-note">助理身份只读：可查看与筛选，不能暂存或送审。</p>}
              {selectedSpecimen.status === "approved" && (
                <p className="locked-note">已通过审核，著录锁定。</p>
              )}
              <div className="detail-actions">
                <button type="button" className="primary" onClick={() => void handleSaveDraft()} disabled={!canEdit || busy}>保存草稿</button>
                <button type="button" className="accent" onClick={() => void handleApprove()} disabled={!canEdit || busy}>送审通过</button>
              </div>
            </>
          ) : (
            <div className="detail-empty">
              <p className="empty-title">{detailLoading ? "正在读取详情…" : "从列表中选择一条标本开始复核"}</p>
              <p className="muted">桌面端可用 J / K 切换相邻标本；输入框聚焦时快捷键不会触发。</p>
            </div>
          )}
        </section>

        <section className="pane pane-plate" aria-label="图版">
          {selectedSpecimen ? (
            <figure className="plate">
              <div className="plate-frame">
                <img
                  src={imageUrl(selectedSpecimen.id)}
                  data-width={1280}
                  width={1280}
                  height={960}
                  alt={`标本图版 ${selectedSpecimen.accessionNo}`}
                  draggable={false}
                />
              </div>
              <figcaption className="plate-caption">
                <span>{selectedSpecimen.accessionNo} · {selectedSpecimen.family}</span>
                <span className="plate-dims">1280 宽 · 固定单图</span>
              </figcaption>
            </figure>
          ) : (
            <div className="plate-empty">选择标本后显示图版</div>
          )}
        </section>
      </main>

      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.tone}`} data-role="toast">{toast.text}</div>
        ))}
      </div>
    </div>
  );
}
