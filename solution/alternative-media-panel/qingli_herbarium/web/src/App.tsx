import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  NetworkError,
  approveSpecimen,
  draftConflictFrom,
  getContext,
  getSpecimen,
  imageUrl,
  listSpecimens,
  putContext,
  saveDraft,
} from "./api";
import { defaultChoices, mergeConflictFields, type MergeChoice } from "./lib/merge";
import {
  enqueueEntry,
  newCommandId,
  newEntryId,
  readOutbox,
  removeEntriesFor,
  removeEntry,
  type OutboxEntry,
} from "./lib/outbox";
import { pickPlateWidth } from "./lib/responsive";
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
  sameFields,
  type ApproveReceipt,
  type DraftConflict,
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

function toServerFilters(filters: Filters): { status: string | null; family: string | null; collector: string | null } {
  return {
    status: filters.status || null,
    family: filters.family || null,
    collector: filters.collector || null,
  };
}

function filtersFromServer(input: { status: string | null; family: string | null; collector: string | null } | null | undefined): Filters {
  return { status: input?.status ?? "", family: input?.family ?? "", collector: input?.collector ?? "" };
}

export default function App() {
  const [role, setRole] = useState<Role | null>(() => readRole());
  if (!role) {
    return <LoginScreen onPick={(next) => { storeRole(next); setRole(next); }} />;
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
          480 条合成标本的著录复核工作台。馆员可在桌面、平板与手机之间连续暂存与送审；助理只读。
        </p>
        <button type="button" className="primary login-button" onClick={() => onPick("reviewer")}>
          馆员 沈知遥（可编辑）
        </button>
        <button type="button" className="login-button" onClick={() => onPick("assistant")}>
          助理 陆青禾（只读）
        </button>
        <p className="login-foot">跨端续审 · 版本草稿 · 冲突合并 · 离线重放</p>
      </div>
    </div>
  );
}

function Workbench({ role, onLogout }: { role: Role; onLogout: () => void }) {
  const identity = IDENTITIES[role];
  const canWrite = role === "reviewer";

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [items, setItems] = useState<Specimen[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mobileShowList, setMobileShowList] = useState(false);
  const [detail, setDetail] = useState<Specimen | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [etag, setEtag] = useState("");
  const [edits, setEdits] = useState<Record<number, SpecimenFields>>({});
  const [conflict, setConflict] = useState<DraftConflict | null>(null);
  const [pendingOps, setPendingOps] = useState<OutboxEntry[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const filtersRef = useRef(filters);
  const selectedIdRef = useRef<number | null>(selectedId);
  const itemsRef = useRef(items);
  const detailRef = useRef(detail);
  const etagRef = useRef(etag);
  const editsRef = useRef(edits);
  filtersRef.current = filters;
  selectedIdRef.current = selectedId;
  itemsRef.current = items;
  detailRef.current = detail;
  etagRef.current = etag;
  editsRef.current = edits;

  const toastSeq = useRef(0);
  const pushToast = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 4500);
  }, []);

  const applySaved = useCallback((specimen: Specimen, nextEtag: string) => {
    setDetail((prev) => (prev && prev.id === specimen.id ? specimen : prev));
    setItems((prev) => prev.map((item) => (item.id === specimen.id ? specimen : item)));
    if (selectedIdRef.current === specimen.id) setEtag(nextEtag);
  }, []);

  const applyReceipt = useCallback((receipt: ApproveReceipt, nextEtag: string) => {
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
    if (selectedIdRef.current === receipt.specimenId) setEtag(nextEtag);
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
        const result = await getSpecimen(identity.key, id);
        if (req !== detailReqRef.current) return;
        if (selectedIdRef.current === id) {
          setDetail(result.specimen);
          setEtag(result.etag);
        }
      } catch (error) {
        if (!quiet && req === detailReqRef.current) {
          pushToast(errorText(error), "error");
        }
      } finally {
        if (req === detailReqRef.current) setDetailLoading(false);
      }
    },
    [identity.key, pushToast],
  );

  const contextTimer = useRef<number | undefined>(undefined);
  const queueContext = useCallback(
    (nextFilters: Filters, lastSpecimenId: number | null) => {
      window.clearTimeout(contextTimer.current);
      contextTimer.current = window.setTimeout(() => {
        void putContext(identity.key, { lastSpecimenId, filters: toServerFilters(nextFilters) }).catch(() => {});
      }, 300);
    },
    [identity.key],
  );

  const selectById = useCallback(
    (id: number) => {
      selectedIdRef.current = id;
      setSelectedId(id);
      setMobileShowList(false);
      setPanelOpen(false);
      void loadDetail(id);
      queueContext(filtersRef.current, id);
    },
    [loadDetail, queueContext],
  );

  const listReqRef = useRef(0);
  const reloadList = useCallback(
    async (nextFilters: Filters) => {
      const req = ++listReqRef.current;
      setListLoading(true);
      setListError(null);
      try {
        const page = await listSpecimens(identity.key, nextFilters, null, 24);
        if (req !== listReqRef.current) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
        setLoadedOnce(true);
      } catch (error) {
        if (req === listReqRef.current) {
          setListError(errorText(error));
          setItems([]);
          setNextCursor(null);
          setLoadedOnce(true);
        }
      } finally {
        if (req === listReqRef.current) setListLoading(false);
      }
    },
    [identity.key],
  );

  const loadMore = useCallback(async () => {
    const cursor = nextCursor;
    if (!cursor) return;
    const req = ++listReqRef.current;
    setListLoading(true);
    try {
      const page = await listSpecimens(identity.key, filtersRef.current, cursor, 24);
      if (req !== listReqRef.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(page.nextCursor);
    } catch (error) {
      pushToast(errorText(error), "error");
    } finally {
      if (req === listReqRef.current) setListLoading(false);
    }
  }, [identity.key, nextCursor, pushToast]);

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

  const replayRef = useRef<() => Promise<void>>(async () => {});
  const replayInFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setPendingOps(readOutbox());
      let restoredFilters: Filters = EMPTY_FILTERS;
      let restoreId: number | null = null;
      try {
        const context = await getContext(identity.key);
        if (cancelled) return;
        restoredFilters = filtersFromServer(context.filters);
        restoreId = context.lastSpecimenId ?? null;
      } catch {
        restoredFilters = EMPTY_FILTERS;
      }
      if (cancelled) return;
      filtersRef.current = restoredFilters;
      setFilters(restoredFilters);
      await reloadList(restoredFilters);
      if (cancelled) return;
      const queued = readOutbox();
      setPendingOps(queued);
      if (restoreId !== null) {
        selectedIdRef.current = restoreId;
        setSelectedId(restoreId);
        void loadDetail(restoreId, true);
      }
      if (queued.length > 0 && navigator.onLine) void replayRef.current();
    })();
    return () => {
      cancelled = true;
    };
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

  useEffect(() => () => window.clearTimeout(contextTimer.current), []);

  const enqueueOffline = useCallback((entry: OutboxEntry) => {
    setPendingOps(enqueueEntry(entry));
  }, []);

  const openConflict = useCallback(
    (next: DraftConflict) => {
      setConflict(next);
      pushToast("检测到草稿冲突，请逐字段合并后再暂存", "warn");
    },
    [pushToast],
  );

  const replay = useCallback(async () => {
    if (replayInFlight.current) return;
    if (!navigator.onLine) return;
    if (readOutbox().length === 0) {
      setPendingOps([]);
      return;
    }
    replayInFlight.current = true;
    try {
      for (const entry of readOutbox()) {
        if (entry.kind === "draft") {
          try {
            const result = await saveDraft(identity.key, entry.specimenId, entry.fields, entry.ifMatch);
            removeEntry(entry.id);
            setPendingOps(readOutbox());
            applySaved(result.specimen, result.etag);
            clearEdit(entry.specimenId);
            pushToast("离线草稿已同步");
          } catch (error) {
            if (error instanceof NetworkError) break;
            if (error instanceof ApiError && error.code === "DRAFT_CONFLICT") {
              removeEntry(entry.id);
              removeEntriesFor(entry.specimenId, "approve");
              setPendingOps(readOutbox());
              setConflict(draftConflictFrom(error, entry.specimenId, entry.fields));
              pushToast("离线草稿与服务器版本冲突，请逐字段合并", "warn");
              break;
            }
            if (error instanceof ApiError && error.code === "ALREADY_APPROVED") {
              removeEntry(entry.id);
              removeEntriesFor(entry.specimenId, "approve");
              setPendingOps(readOutbox());
              pushToast("该标本已通过审核，离线草稿未写入", "warn");
              continue;
            }
            removeEntry(entry.id);
            setPendingOps(readOutbox());
            pushToast(errorText(error), "error");
          }
        } else {
          try {
            const result = await approveSpecimen(identity.key, entry.specimenId, entry.commandId);
            removeEntry(entry.id);
            setPendingOps(readOutbox());
            applyReceipt(result.receipt, result.etag);
            clearEdit(entry.specimenId);
            pushToast("离线送审已同步");
          } catch (error) {
            if (error instanceof NetworkError) break;
            removeEntry(entry.id);
            setPendingOps(readOutbox());
            if (error instanceof ApiError && error.code === "ALREADY_APPROVED") pushToast("该标本已通过审核", "warn");
            else pushToast(errorText(error), "error");
          }
        }
      }
    } finally {
      replayInFlight.current = false;
      setPendingOps(readOutbox());
    }
  }, [identity.key, applySaved, applyReceipt, clearEdit, pushToast]);
  replayRef.current = replay;

  useEffect(() => {
    const onOnline = () => {
      void replayRef.current();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  const selectedSpecimen = selectedId !== null && detail && detail.id === selectedId ? detail : null;
  const form: SpecimenFields | null =
    selectedId === null ? null : edits[selectedId] ?? (selectedSpecimen ? fieldsOf(selectedSpecimen) : null);
  const canEdit = canWrite && selectedSpecimen !== null && selectedSpecimen.status !== "approved";

  function applyFilter(patch: Partial<Filters>) {
    const next = { ...filtersRef.current, ...patch };
    filtersRef.current = next;
    setFilters(next);
    void reloadList(next);
    queueContext(next, selectedIdRef.current);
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
      const result = await saveDraft(identity.key, id, local, etagRef.current);
      applySaved(result.specimen, result.etag);
      clearEdit(id);
      pushToast("草稿已保存");
    } catch (error) {
      if (error instanceof NetworkError) {
        enqueueOffline({ id: newEntryId(), kind: "draft", specimenId: id, fields: local, ifMatch: etagRef.current, createdAt: Date.now() });
        pushToast("网络不可用，草稿已排队，恢复后自动重放", "warn");
      } else if (error instanceof ApiError && error.code === "DRAFT_CONFLICT") {
        openConflict(draftConflictFrom(error, id, local));
      } else if (error instanceof ApiError && error.code === "ALREADY_APPROVED") {
        pushToast("该标本已通过审核，著录锁定", "warn");
        void loadDetail(id, true);
      } else {
        pushToast(errorText(error), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    const id = selectedIdRef.current;
    const current = detailRef.current;
    const local = id === null ? null : editsRef.current[id] ?? (current && current.id === id ? fieldsOf(current) : null);
    if (!canWrite || id === null || !local || !current || current.id !== id) return;
    if (current.status === "approved") {
      pushToast("该标本已通过审核", "warn");
      return;
    }
    setBusy(true);
    const commandId = newCommandId();
    try {
      if (!sameFields(local, fieldsOf(current))) {
        try {
          const saved = await saveDraft(identity.key, id, local, etagRef.current);
          applySaved(saved.specimen, saved.etag);
          clearEdit(id);
        } catch (error) {
          if (error instanceof NetworkError) {
            enqueueOffline({ id: newEntryId(), kind: "draft", specimenId: id, fields: local, ifMatch: etagRef.current, createdAt: Date.now() });
            enqueueOffline({ id: newEntryId(), kind: "approve", specimenId: id, commandId, createdAt: Date.now() });
            pushToast("网络不可用，暂存与送审已排队，恢复后自动重放", "warn");
            return;
          }
          if (error instanceof ApiError && error.code === "DRAFT_CONFLICT") {
            openConflict(draftConflictFrom(error, id, local));
            return;
          }
          if (error instanceof ApiError && error.code === "ALREADY_APPROVED") {
            pushToast("该标本已通过审核，著录锁定", "warn");
            void loadDetail(id, true);
            return;
          }
          throw error;
        }
      }
      try {
        const result = await approveSpecimen(identity.key, id, commandId);
        applyReceipt(result.receipt, result.etag);
        clearEdit(id);
        pushToast("已送审通过");
      } catch (error) {
        if (error instanceof NetworkError) {
          enqueueOffline({ id: newEntryId(), kind: "approve", specimenId: id, commandId, createdAt: Date.now() });
          pushToast("网络不可用，送审已排队，恢复后自动重放", "warn");
        } else if (error instanceof ApiError && error.code === "ALREADY_APPROVED") {
          pushToast("该标本已通过审核", "warn");
          void loadDetail(id, true);
        } else {
          pushToast(errorText(error), "error");
        }
      }
    } catch (error) {
      pushToast(errorText(error), "error");
    } finally {
      setBusy(false);
    }
  }

  async function submitMerge(merged: SpecimenFields) {
    if (!conflict) return;
    const target = conflict;
    setBusy(true);
    try {
      const result = await saveDraft(identity.key, target.specimenId, merged, target.etag);
      setConflict(null);
      applySaved(result.specimen, result.etag);
      clearEdit(target.specimenId);
      pushToast("已合并并暂存");
    } catch (error) {
      if (error instanceof NetworkError) {
        enqueueOffline({ id: newEntryId(), kind: "draft", specimenId: target.specimenId, fields: merged, ifMatch: target.etag, createdAt: Date.now() });
        setConflict(null);
        pushToast("网络不可用，合并后的草稿已排队", "warn");
      } else if (error instanceof ApiError && error.code === "DRAFT_CONFLICT") {
        setConflict(draftConflictFrom(error, target.specimenId, merged));
        pushToast("合并期间又出现新版本，请再次确认冲突字段", "warn");
      } else if (error instanceof ApiError && error.code === "ALREADY_APPROVED") {
        setConflict(null);
        pushToast("该标本已通过审核，著录锁定", "warn");
        void loadDetail(target.specimenId, true);
      } else {
        pushToast(errorText(error), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  function discardConflict() {
    if (!conflict) return;
    const target = conflict;
    clearEdit(target.specimenId);
    if (selectedIdRef.current === target.specimenId) {
      setDetail(target.latest);
      setEtag(target.etag);
    }
    setConflict(null);
    pushToast("已放弃本地修改，显示最新版本");
  }

  const workspaceClass = `workspace${selectedId !== null ? " has-selection" : ""}${mobileShowList ? " show-list" : ""}`;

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
          {pendingOps.length > 0 && (
            <button type="button" className="outbox-badge" data-role="outbox" onClick={() => void replayRef.current()}>
              待重放 {pendingOps.length}
            </button>
          )}
          <span className="identity-chip">{role === "reviewer" ? "馆员" : "助理"} · {identity.name}</span>
          <button type="button" className="ghost" onClick={onLogout}>切换身份</button>
        </div>
      </header>

      <main className={workspaceClass}>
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
          {nextCursor && (
            <button type="button" className="load-more" onClick={() => void loadMore()} disabled={listLoading}>
              {listLoading ? "加载中…" : "加载更多"}
            </button>
          )}
        </nav>

        <section className="pane pane-detail" aria-label="著录详情" data-status={selectedSpecimen ? selectedSpecimen.status : "none"}>
          {selectedSpecimen ? (
            <>
              <div className="detail-head">
                <div className="detail-title-wrap">
                  <button type="button" className="ghost back-button" onClick={() => setMobileShowList(true)}>返回列表</button>
                  <div>
                    <p className="eyebrow">著录详情</p>
                    <h2 className="detail-acc">{selectedSpecimen.accessionNo}</h2>
                  </div>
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
                <p className="locked-note">已通过审核，著录锁定；该标本不再接受草稿修改或再次送审。</p>
              )}
              <div className="detail-actions desktop-actions">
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
          {selectedSpecimen ? <Plate specimen={selectedSpecimen} /> : <div className="plate-empty">选择标本后显示图版</div>}
        </section>
      </main>

      {selectedId !== null && !mobileShowList && (
        <button type="button" className="action-fab" onClick={() => setPanelOpen(true)}>操作</button>
      )}

      {panelOpen && selectedSpecimen && (
        <div className="action-panel" role="dialog" aria-modal="true" aria-label="操作面板">
          <div className="action-panel-head">
            <div>
              <p className="eyebrow">当前标本</p>
              <h2 className="detail-acc">{selectedSpecimen.accessionNo}</h2>
            </div>
            <button type="button" className="ghost" onClick={() => setPanelOpen(false)}>关闭</button>
          </div>
          <p className="muted">
            {STATUS_LABELS[selectedSpecimen.status]} · 版本 v{selectedSpecimen.version}
            {!canWrite ? " · 助理身份只读" : ""}
          </p>
          <div className="action-panel-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setPanelOpen(false);
                void handleSaveDraft();
              }}
              disabled={!canEdit || busy}
            >
              保存草稿
            </button>
            <button
              type="button"
              className="accent"
              onClick={() => {
                setPanelOpen(false);
                void handleApprove();
              }}
              disabled={!canEdit || busy}
            >
              送审通过
            </button>
          </div>
        </div>
      )}

      {conflict && (
        <ConflictDialog conflict={conflict} busy={busy} onMerge={(merged) => void submitMerge(merged)} onDiscard={discardConflict} />
      )}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.tone}`} data-role="toast">{toast.text}</div>
        ))}
      </div>
    </div>
  );
}

function Plate({ specimen }: { specimen: Specimen }) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [bucket, setBucket] = useState<number>(() => pickPlateWidth(320, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1));

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const measure = () => {
      const rect = img.getBoundingClientRect();
      if (rect.width <= 0) return;
      const next = pickPlateWidth(rect.width, window.devicePixelRatio || 1);
      setBucket((prev) => (prev === next ? prev : next));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(img);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [specimen.id]);

  return (
    <figure className="plate">
      <div className="plate-frame">
        <img
          ref={imgRef}
          src={imageUrl(specimen.id, bucket)}
          data-width={bucket}
          width={bucket}
          height={Math.round((bucket * 3) / 4)}
          alt={`标本图版 ${specimen.accessionNo}`}
          draggable={false}
        />
      </div>
      <figcaption className="plate-caption">
        <span>{specimen.accessionNo} · {specimen.family}</span>
        <span className="plate-dims">{bucket} 宽 · 容器宽×DPR 选档</span>
      </figcaption>
    </figure>
  );
}

function ConflictDialog({
  conflict,
  busy,
  onMerge,
  onDiscard,
}: {
  conflict: DraftConflict;
  busy: boolean;
  onMerge: (merged: SpecimenFields) => void;
  onDiscard: () => void;
}) {
  const latestFields = fieldsOf(conflict.latest);
  const [choices, setChoices] = useState<Record<string, MergeChoice>>(() => defaultChoices(conflict.conflictFields));
  useEffect(() => {
    setChoices(defaultChoices(conflict.conflictFields));
  }, [conflict.conflictFields, conflict.etag, conflict.specimenId]);
  const merged = mergeConflictFields(conflict.local, latestFields, conflict.conflictFields, choices);

  return (
    <div className="dialog-backdrop">
      <div className="conflict-dialog" role="alertdialog" aria-modal="true" aria-label="草稿冲突" aria-describedby="conflict-desc">
        <h2 className="dialog-title">草稿冲突</h2>
        <p id="conflict-desc" className="dialog-desc">
          服务器当前版本为 v{conflict.latest.version}，你的草稿基于更早的版本。请逐字段选择保留你的值或采用最新值，再合并暂存；未列入冲突的本地修改会保留。
        </p>
        <div className="conflict-rows">
          {conflict.conflictFields.map((field) => {
            const choice = choices[field] ?? "mine";
            return (
              <div className="conflict-row" key={field} data-field={field}>
                <div className="conflict-row-head">
                  <span className="conflict-field">{FIELD_LABELS[field]}</span>
                  <span className="conflict-choice">{choice === "latest" ? "采用最新值" : "保留我的"}</span>
                </div>
                <div className="conflict-values">
                  <div className="conflict-value">
                    <span className="value-kind">我的</span>
                    <span className="value-text">{conflict.local[field]}</span>
                  </div>
                  <div className="conflict-value">
                    <span className="value-kind">最新</span>
                    <span className="value-text">{latestFields[field]}</span>
                  </div>
                </div>
                <div className="conflict-actions">
                  <button
                    type="button"
                    className={choice === "mine" ? "seg is-active" : "seg"}
                    aria-pressed={choice === "mine"}
                    aria-label={`保留我的${FIELD_LABELS[field]}`}
                    onClick={() => setChoices((prev) => ({ ...prev, [field]: "mine" }))}
                  >
                    保留我的
                  </button>
                  <button
                    type="button"
                    className={choice === "latest" ? "seg is-active" : "seg"}
                    aria-pressed={choice === "latest"}
                    aria-label={`采用最新值${FIELD_LABELS[field]}`}
                    onClick={() => setChoices((prev) => ({ ...prev, [field]: "latest" }))}
                  >
                    采用最新值
                  </button>
                </div>
              </div>
            );
          })}
          {conflict.conflictFields.length === 0 && (
            <p className="muted">服务器版本已变化，但没有字段值与本地的差异；可直接用最新版本覆盖或放弃本地修改。</p>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onDiscard} disabled={busy}>放弃我的修改</button>
          <button type="button" className="primary" onClick={() => onMerge(merged)} disabled={busy}>合并并暂存</button>
        </div>
      </div>
    </div>
  );
}
