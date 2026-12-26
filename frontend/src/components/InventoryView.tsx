import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PackagePlus, Plus, Search } from 'lucide-react';
import { DealerDatabase, RepairCategoryId, StockMovementType, UserRole } from '../types/dealer';
import { dealerApi } from '../services/api';
import { formatCurrency, formatDateTimeLocal } from '../services/dealerStore';
import { Modal } from './ui/Modal';

interface InventoryViewProps {
  db: DealerDatabase;
  role: UserRole;
  stockModalOpen: boolean;
  onSetStockModalOpen: (open: boolean) => void;
  onWorkspaceRefresh?: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error') => void;
  onCreatePart: (input: {
    partNumber: string;
    name: string;
    category: RepairCategoryId | 'general_service';
    compatibleModelIds: string[];
    quantityAvailable: number;
    reorderThreshold: number;
    unitPrice: number;
    actorRole: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onAdjustStock: (input: {
    partId: string;
    movementType: Exclude<StockMovementType, 'SERVICE_DEDUCTION'>;
    quantityDelta: number;
    reason: string;
    actorRole: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export function InventoryView({
  db,
  role,
  stockModalOpen,
  onSetStockModalOpen,
  onWorkspaceRefresh,
  onToast,
  onCreatePart,
  onAdjustStock,
}: InventoryViewProps) {
  const [tab, setTab] = useState<'CATALOGUE' | 'REQUESTS' | 'MOVEMENTS'>('CATALOGUE');
  const [dashMetrics, setDashMetrics] = useState<{
    totalParts: number;
    availableStock: number;
    reservedStock: number;
    consumedStock: number;
    lowStockParts: number;
    outOfStockParts: number;
    pendingRequests: number;
  } | null>(null);
  const [partsRequests, setPartsRequests] = useState<Array<{
    id: string;
    part_id: string;
    part_number: string;
    part_name: string;
    available_qty?: number;
    service_order_id: string;
    task_id: string | null;
    technician_name?: string;
    vehicle_reg?: string;
    quantity: number;
    status: string;
    rejection_reason?: string | null;
    created_at: string;
  }>>([]);
  const [rejectDraft, setRejectDraft] = useState<Record<string, string>>({});
  const [editPartId, setEditPartId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPrice, setEditPrice] = useState(0);
  const [editThreshold, setEditThreshold] = useState(5);
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [loadingRequests, setLoadingRequests] = useState(false);

  const loadInventoryMeta = useCallback(async () => {
    setLoadingRequests(true);
    const [reqRes, dashRes] = await Promise.all([
      dealerApi.listPartsRequests(),
      dealerApi.getInventoryDashboard(),
    ]);
    setLoadingRequests(false);
    if (reqRes.ok && reqRes.data) setPartsRequests(reqRes.data);
    if (dashRes.ok && dashRes.data) setDashMetrics(dashRes.data);
  }, []);

  useEffect(() => {
    void loadInventoryMeta();
  }, [loadInventoryMeta, db.parts.length, db.stockMovements.length]);
  const [search, setSearch] = useState('');
  const [modelFilter, setModelFilter] = useState('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Add Part modal state
  const [addPartOpen, setAddPartOpen] = useState(false);
  const [partNumber, setPartNumber] = useState('');
  const [partName, setPartName] = useState('');
  const [partCategory, setPartCategory] = useState<RepairCategoryId | 'general_service'>('general_service');
  const [compatIds, setCompatIds] = useState<string[]>(db.vehicleModels.map((m) => m.id));
  const [initialQty, setInitialQty] = useState(0);
  const [reorderThreshold, setReorderThreshold] = useState(5);
  const [unitPrice, setUnitPrice] = useState(0);
  const [addPartError, setAddPartError] = useState<string | null>(null);
  const [savingPart, setSavingPart] = useState(false);

  // Stock adjustment form
  const [selectedPartId, setSelectedPartId] = useState(db.parts[0]?.id ?? '');
  const [movementType, setMovementType] = useState<'RECEIPT' | 'ADJUSTMENT'>('RECEIPT');
  const [qtyDelta, setQtyDelta] = useState(5);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingStock, setSavingStock] = useState(false);

  const effectivePartId = db.parts.some((p) => p.id === selectedPartId)
    ? selectedPartId
    : db.parts[0]?.id ?? '';

  const filteredParts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.parts.filter((p) => {
      if (modelFilter !== 'ALL' && !p.compatibleModelIds.includes(modelFilter)) return false;
      if (lowStockOnly && p.quantityAvailable > p.reorderThreshold) return false;
      if (!q) return true;
      return (
        p.partNumber.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [db.parts, search, modelFilter, lowStockOnly]);

  const lowStockCount = db.parts.filter((p) => p.quantityAvailable <= p.reorderThreshold).length;

  const handleOpenAdjustForPart = (partId: string) => {
    setSelectedPartId(partId);
    setMovementType('RECEIPT');
    setQtyDelta(5);
    setReason('');
    setFormError(null);
    onSetStockModalOpen(true);
  };

  const handleAddPartSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPart) return;
    setAddPartError(null);
    setSavingPart(true);
    const res = await onCreatePart({
      partNumber,
      name: partName,
      category: partCategory,
      compatibleModelIds: compatIds,
      quantityAvailable: initialQty,
      reorderThreshold,
      unitPrice,
      actorRole: role === 'INVENTORY_MANAGER' ? 'Inventory Manager' : 'Service Staff',
    });
    setSavingPart(false);
    if (!res.ok) {
      setAddPartError(res.error ?? 'Failed to add part.');
      return;
    }
    setPartNumber('');
    setPartName('');
    setInitialQty(0);
    setUnitPrice(0);
    setAddPartOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingStock) return;
    setFormError(null);
    if (!effectivePartId) {
      setFormError('Add a part to the catalogue before adjusting stock.');
      return;
    }
    setSavingStock(true);
    const res = await onAdjustStock({
      partId: effectivePartId,
      movementType,
      quantityDelta: qtyDelta,
      reason,
      actorRole: role === 'INVENTORY_MANAGER' ? 'Inventory Manager' : 'Service Staff',
    });
    setSavingStock(false);
    if (!res.ok) {
      setFormError(res.error ?? 'Failed to update stock.');
      return;
    }
    setReason('');
    onSetStockModalOpen(false);
  };

  const toggleCompat = (modelId: string) => {
    setCompatIds((prev) =>
      prev.includes(modelId) ? prev.filter((id) => id !== modelId) : [...prev, modelId],
    );
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-[#b7b2b3]/60 border-t-2 border-t-[#0d416b] rounded-xl px-4 py-3.5 shadow-xs">
          <p className="text-[12px] font-medium text-[#8c8c8c]">Total Parts</p>
          <p className="mt-1 font-display text-[24px] font-semibold tabular-nums text-[#232527]">
            {dashMetrics?.totalParts ?? db.parts.length}
          </p>
        </div>
        <div className="bg-white border border-[#b7b2b3]/60 border-t-2 border-t-[#00aae7] rounded-xl px-4 py-3.5 shadow-xs">
          <p className="text-[12px] font-medium text-[#8c8c8c]">Available Stock</p>
          <p className="mt-1 font-display text-[24px] font-semibold tabular-nums text-[#0d416b]">
            {dashMetrics?.availableStock ?? db.parts.reduce((a, p) => a + p.quantityAvailable, 0)}
          </p>
        </div>
        <div className="bg-white border border-[#b7b2b3]/60 border-t-2 border-t-[#0d416b] rounded-xl px-4 py-3.5 shadow-xs">
          <p className="text-[12px] font-medium text-[#8c8c8c]">Reserved Stock</p>
          <p className="mt-1 font-display text-[24px] font-semibold tabular-nums text-[#0d416b]">
            {dashMetrics?.reservedStock ?? 0}
          </p>
        </div>
        <div className="bg-white border border-[#b7b2b3]/60 border-t-2 border-t-[#00aae7] rounded-xl px-4 py-3.5 shadow-xs">
          <p className="text-[12px] font-medium text-[#8c8c8c]">Low-Stock Parts</p>
          <p className={`mt-1 font-display text-[24px] font-semibold tabular-nums ${(dashMetrics?.lowStockParts ?? lowStockCount) > 0 ? 'text-[#0d416b]' : 'text-[#232527]'}`}>
            {dashMetrics?.lowStockParts ?? lowStockCount}
          </p>
        </div>
        <div className="bg-white border border-[#b7b2b3]/60 border-t-2 border-t-[#ef4048] rounded-xl px-4 py-3.5 shadow-xs">
          <p className="text-[12px] font-medium text-[#8c8c8c]">Out of Stock</p>
          <p className={`mt-1 font-display text-[24px] font-semibold tabular-nums ${(dashMetrics?.outOfStockParts ?? 0) > 0 ? 'text-[#ef4048]' : 'text-[#232527]'}`}>
            {dashMetrics?.outOfStockParts ?? db.parts.filter((p) => p.quantityAvailable === 0).length}
          </p>
        </div>
        <div className="bg-white border border-[#b7b2b3]/60 border-t-2 border-t-[#0d416b] rounded-xl px-4 py-3.5 shadow-xs">
          <p className="text-[12px] font-medium text-[#8c8c8c]">Pending Requests</p>
          <p className="mt-1 font-display text-[24px] font-semibold tabular-nums text-[#0d416b]">
            {dashMetrics?.pendingRequests ?? partsRequests.filter((r) => r.status === 'PENDING').length}
          </p>
        </div>
      </div>

      <section className="bg-white border border-[#b7b2b3]/60 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 sm:px-6 py-4 border-b border-[#b7b2b3]/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex max-w-full items-center gap-1 overflow-x-auto p-1 bg-[#f5f6f7] border border-[#b7b2b3]/45 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('CATALOGUE')}
              className={`px-3 py-1.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'CATALOGUE' ? 'bg-[#0d416b] text-white shadow-xs' : 'text-[#232527]/80 hover:text-[#232527]'
              }`}
            >
              Parts Catalogue
            </button>
            <button
              type="button"
              onClick={() => setTab('REQUESTS')}
              className={`px-3 py-1.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'REQUESTS' ? 'bg-[#0d416b] text-white shadow-xs' : 'text-[#232527]/80 hover:text-[#232527]'
              }`}
            >
              Parts Requests ({partsRequests.filter((r) => r.status === 'PENDING').length})
            </button>
            <button
              type="button"
              onClick={() => setTab('MOVEMENTS')}
              className={`px-3 py-1.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'MOVEMENTS' ? 'bg-[#0d416b] text-white shadow-xs' : 'text-[#232527]/80 hover:text-[#232527]'
              }`}
            >
              Stock Movement History
            </button>
          </div>

          {tab === 'CATALOGUE' && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-none min-w-[180px]">
                <Search className="w-4 h-4 text-[#8c8c8c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search part # or name..."
                  className="w-full pl-9 pr-3 py-2 text-[13.5px] bg-[#f5f6f7] border border-[#b7b2b3]/60 rounded-lg focus:bg-white"
                />
              </div>
              <select
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                className="px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg text-[#232527]/80"
              >
                <option value="ALL">All Ford Models</option>
                {db.vehicleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setLowStockOnly((v) => !v)}
                className={`px-3 py-2 text-[13.5px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  lowStockOnly
                    ? 'bg-[#00aae7]/10 border-[#00aae7]/40 text-[#0d416b]'
                    : 'bg-white border-[#b7b2b3]/60 text-[#232527]/80 hover:bg-[#00aae7]/8'
                }`}
              >
                Low Stock Only ({lowStockCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddPartError(null);
                  setAddPartOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-[13.5px] font-medium text-[#0d416b] bg-[#00aae7]/10 hover:bg-[#d2eef9] rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Part
              </button>
            </div>
          )}
        </div>

        {tab === 'CATALOGUE' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[13.5px] text-[#8c8c8c] border-b border-[#b7b2b3]/60 bg-[#f5f6f7]/70">
                <tr>
                  <th className="py-2.5 px-4 sm:px-6 font-medium">Part #</th>
                  <th className="py-2.5 px-4 font-medium">Name & Compatibility</th>
                  <th className="py-2.5 px-4 font-medium text-right">Unit Price</th>
                  <th className="py-2.5 px-4 font-medium text-right">On Hand</th>
                  <th className="py-2.5 px-4 font-medium text-right">Threshold</th>
                  <th className="py-2.5 px-4 font-medium">State</th>
                  <th className="py-2.5 px-4 sm:px-6 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#b7b2b3]/30">
                {filteredParts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-6 text-center text-sm text-[#8c8c8c]">
                      {db.parts.length === 0 ? (
                        <div className="space-y-2.5">
                          <p>No parts added to the catalogue yet.</p>
                          <button
                            type="button"
                            onClick={() => setAddPartOpen(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-md hover:bg-[#232527] transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add First Part
                          </button>
                        </div>
                      ) : (
                        'No parts match your filters.'
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredParts.map((part) => {
                    const compatLabels = part.compatibleModelIds
                      .map((id) => db.vehicleModels.find((m) => m.id === id)?.name.replace('Ford ', '') ?? id)
                      .join(', ');
                    const state =
                      part.quantityAvailable === 0
                        ? { label: 'Out of Stock', cls: 'text-[#ef4048] font-medium' }
                        : part.quantityAvailable <= part.reorderThreshold
                          ? { label: 'Low Stock', cls: 'text-[#0d416b] font-medium' }
                          : { label: 'Available', cls: 'text-[#0d416b] font-medium' };

                    return (
                      <tr key={part.id} className="hover:bg-[#00aae7]/6">
                        <td className="py-3 px-4 sm:px-6 font-mono text-[13.5px] font-medium text-[#232527] whitespace-nowrap">
                          {part.partNumber}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[13.5px] font-medium text-[#232527]">{part.name}</div>
                          <div className="text-[12.5px] text-[#8c8c8c] mt-0.5">
                            Fits: {compatLabels || 'No models mapped'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-right text-[#232527]/80 whitespace-nowrap">
                          {formatCurrency(part.unitPrice)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-right font-semibold text-[#232527]">
                          {part.quantityAvailable}
                          <div className="text-[11px] font-normal text-[#8c8c8c]">
                            Res {part.reservedQty ?? 0} · Used {part.consumedQty ?? 0}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-right text-[#8c8c8c]">
                          {part.reorderThreshold}
                        </td>
                        <td className="py-3 px-4 text-[13.5px] whitespace-nowrap">
                          <span className={state.cls}>{state.label}</span>
                          {part.isActive === false && (
                            <span className="ml-1.5 text-[11px] text-[#8c8c8c]">(Inactive)</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-right whitespace-nowrap space-x-3">
                          {role === 'INVENTORY_MANAGER' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditPartId(part.id);
                                setEditName(part.name);
                                setEditDesc(part.description ?? '');
                                setEditPrice(part.unitPrice);
                                setEditThreshold(part.reorderThreshold);
                                setEditActive(part.isActive !== false);
                                setEditError(null);
                              }}
                              className="text-[13.5px] font-medium text-[#232527]/80 hover:underline"
                            >
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenAdjustForPart(part.id)}
                            className="text-[13.5px] font-medium text-[#0d416b] hover:underline"
                          >
                            Adjust Stock
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'REQUESTS' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[13.5px] text-[#8c8c8c] border-b border-[#b7b2b3]/60 bg-[#f5f6f7]/70">
                <tr>
                  <th className="py-2.5 px-4 sm:px-6 font-medium">Requested</th>
                  <th className="py-2.5 px-4 font-medium">Technician & Vehicle</th>
                  <th className="py-2.5 px-4 font-medium">Part</th>
                  <th className="py-2.5 px-4 font-medium text-right">Req / Avail</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 sm:px-6 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#b7b2b3]/30">
                {loadingRequests ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-6 text-center text-sm text-[#8c8c8c]">
                      Loading parts requests…
                    </td>
                  </tr>
                ) : partsRequests.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-6 text-center text-sm text-[#8c8c8c]">
                      No technician parts requests submitted yet.
                    </td>
                  </tr>
                ) : (
                  partsRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-[#00aae7]/6">
                      <td className="py-3 px-4 sm:px-6 font-mono text-xs text-[#8c8c8c] whitespace-nowrap">
                        {formatDateTimeLocal(req.created_at)}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-medium text-[#232527]">{req.technician_name ?? 'Technician'}</div>
                        <div className="text-[#8c8c8c] font-mono">{req.vehicle_reg ?? '—'}</div>
                      </td>
                      <td className="py-3 px-4 text-sm">
                        <span className="font-mono font-medium text-[#232527]">{req.part_number}</span> · {req.part_name}
                      </td>
                      <td className="py-3 px-4 font-mono text-sm text-right whitespace-nowrap">
                        {req.quantity} / {req.available_qty ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <div>{req.status}</div>
                        {req.rejection_reason && (
                          <div className="font-normal text-rose-700 mt-0.5">{req.rejection_reason}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 sm:px-6 text-right">
                        {req.status === 'PENDING' && role === 'INVENTORY_MANAGER' ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void dealerApi.reviewPartsRequest(req.id, 'APPROVE').then(async (r) => {
                                  if (!r.ok) onToast?.(r.error ?? 'Failed to approve parts request.', 'error');
                                  else {
                                    onToast?.('Parts request approved and stock reserved.');
                                    await loadInventoryMeta();
                                    await onWorkspaceRefresh?.();
                                  }
                                });
                              }}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-[#0d416b] hover:bg-[#232527] rounded"
                            >
                              Approve
                            </button>
                            <input
                              type="text"
                              value={rejectDraft[req.id] ?? ''}
                              onChange={(e) => setRejectDraft((p) => ({ ...p, [req.id]: e.target.value }))}
                              placeholder="Rejection reason..."
                              className="px-2 py-1 text-xs border border-[#b7b2b3]/60 rounded w-32"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const reasonText = (rejectDraft[req.id] ?? '').trim();
                                if (!reasonText) {
                                  onToast?.('Enter a rejection reason before rejecting.', 'error');
                                  return;
                                }
                                void dealerApi.reviewPartsRequest(req.id, 'REJECT', reasonText).then(async (r) => {
                                  if (!r.ok) onToast?.(r.error ?? 'Failed to reject parts request.', 'error');
                                  else {
                                    onToast?.('Parts request rejected.');
                                    await loadInventoryMeta();
                                  }
                                });
                              }}
                              className="px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#8c8c8c]">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[13.5px] text-[#8c8c8c] border-b border-[#b7b2b3]/60 bg-[#f5f6f7]/70">
                <tr>
                  <th className="py-2.5 px-4 sm:px-6 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Part</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Reason</th>
                  <th className="py-2.5 px-4 font-medium text-right">Delta</th>
                  <th className="py-2.5 px-4 sm:px-6 font-medium text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#b7b2b3]/30">
                {db.stockMovements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-6 text-center text-sm text-[#8c8c8c]">
                      No stock movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  db.stockMovements.map((sm) => {
                    const pt = db.parts.find((p) => p.id === sm.partId);
                    return (
                      <tr key={sm.id} className="hover:bg-[#00aae7]/6">
                        <td className="py-3 px-4 sm:px-6 font-mono text-[13.5px] text-[#8c8c8c] whitespace-nowrap">
                          {formatDateTimeLocal(sm.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-[13.5px]">
                          <span className="font-mono font-medium text-[#232527]">{pt?.partNumber ?? sm.partId}</span>
                          <span className="text-[#8c8c8c] ml-1.5">{pt?.name}</span>
                        </td>
                        <td className="py-3 px-4 text-[13.5px] text-[#232527]/80 whitespace-nowrap">
                          {sm.movementType === 'SERVICE_DEDUCTION'
                            ? 'Service Deduction'
                            : sm.movementType === 'RECEIPT'
                              ? 'Receipt'
                              : 'Adjustment'}
                        </td>
                        <td className="py-3 px-4 text-[13.5px] text-[#232527]/80">
                          {sm.reason} · <span className="text-[#8c8c8c]">{sm.actorRole}</span>
                        </td>
                        <td className={`py-3 px-4 font-mono tabular-nums text-[13.5px] text-right font-semibold whitespace-nowrap ${sm.quantityDelta >= 0 ? 'text-[#0d416b]' : 'text-[#ef4048]'}`}>
                          {sm.quantityDelta >= 0 ? `+${sm.quantityDelta}` : sm.quantityDelta}
                        </td>
                        <td className="py-3 px-4 sm:px-6 font-mono tabular-nums text-[13.5px] text-right text-[#232527] whitespace-nowrap">
                          {sm.balanceAfter}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add Part Modal */}
      <Modal
        open={addPartOpen}
        onClose={() => {
          setAddPartError(null);
          setAddPartOpen(false);
        }}
        title="Add Part to Catalogue"
        subtitle="Define part metadata, supported Ford models, reorder threshold, and opening stock."
      >
        <form onSubmit={handleAddPartSubmit} className="space-y-4">
          {addPartError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{addPartError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Part Number</span>
              <input
                type="text"
                value={partNumber}
                onChange={(e) => setPartNumber(e.target.value)}
                placeholder="e.g., PART-1001"
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono uppercase"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Category</span>
              <select
                value={partCategory}
                onChange={(e) => setPartCategory(e.target.value as RepairCategoryId | 'general_service')}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              >
                <option value="general_service">General Service</option>
                {db.repairCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Part Name</span>
            <input
              type="text"
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
              placeholder="e.g., Oil Filter"
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              required
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Opening Stock</span>
              <input
                type="number"
                min={0}
                value={initialQty}
                onChange={(e) => setInitialQty(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Reorder At</span>
              <input
                type="number"
                min={0}
                value={reorderThreshold}
                onChange={(e) => setReorderThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Unit Price ($)</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={unitPrice}
                onChange={(e) => setUnitPrice(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              />
            </label>
          </div>
          <div className="space-y-1.5">
            <span className="text-[13.5px] font-medium text-[#232527]/80 block">Compatible Ford Models</span>
            <div className="flex flex-wrap gap-2">
              {db.vehicleModels.map((m) => (
                <label
                  key={m.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13.5px] bg-[#f5f6f7] border border-[#b7b2b3]/60 rounded-md cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={compatIds.includes(m.id)}
                    onChange={() => toggleCompat(m.id)}
                    className="rounded border-slate-300 text-[#0d416b]"
                  />
                  <span>{m.name.replace('Ford ', '')}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setAddPartOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-md hover:bg-[#00aae7]/8"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingPart}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-md hover:bg-[#232527]"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Part
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Receipt / Adjustment Modal */}
      <Modal
        open={stockModalOpen}
        onClose={() => {
          setFormError(null);
          onSetStockModalOpen(false);
        }}
        title="Receive or Adjust Stock"
        subtitle="Every stock change creates an auditable movement entry."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{formError}</div>
          )}
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Part</span>
            <select
              value={effectivePartId}
              onChange={(e) => setSelectedPartId(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
            >
              {db.parts.length === 0 ? (
                <option value="">No parts in catalogue yet</option>
              ) : (
                db.parts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.partNumber} · {p.name} (On hand: {p.quantityAvailable})
                  </option>
                ))
              )}
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Movement Type</span>
              <select
                value={movementType}
                onChange={(e) => setMovementType(e.target.value as 'RECEIPT' | 'ADJUSTMENT')}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              >
                <option value="RECEIPT">Stock Receipt (+)</option>
                <option value="ADJUSTMENT">Manual Adjustment (+/-)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Quantity Change</span>
              <input
                type="number"
                value={qtyDelta}
                onChange={(e) => setQtyDelta(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
                required
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Reason / Purchase Order</span>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., PO replenishment shipment"
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              required
            />
          </label>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => onSetStockModalOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg hover:bg-[#00aae7]/8"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingStock || !effectivePartId}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-lg hover:bg-[#232527] disabled:opacity-50"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              Save Stock Update
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editPartId)}
        onClose={() => setEditPartId(null)}
        title="Edit Spare Part"
        subtitle="Update part details, pricing, threshold, or active status"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editPartId) return;
            setEditError(null);
            void dealerApi
              .updatePart(editPartId, {
                name: editName,
                description: editDesc,
                unit_price: editPrice,
                reorder_level: editThreshold,
                is_active: editActive,
              })
              .then(async (r) => {
                if (!r.ok) {
                  setEditError(r.error ?? 'Failed to update part.');
                  return;
                }
                setEditPartId(null);
                onToast?.('Part updated.');
                await loadInventoryMeta();
                await onWorkspaceRefresh?.();
              });
          }}
          className="space-y-4"
        >
          {editError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{editError}</div>
          )}
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Part Name</span>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              required
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Description</span>
            <input
              type="text"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Unit Price (INR)</span>
              <input
                type="number"
                min={0}
                value={editPrice}
                onChange={(e) => setEditPrice(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Reorder Threshold</span>
              <input
                type="number"
                min={0}
                value={editThreshold}
                onChange={(e) => setEditThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-[13.5px] text-[#232527]/80">
            <input
              type="checkbox"
              checked={editActive}
              onChange={(e) => setEditActive(e.target.checked)}
            />
            Part is Active in Catalogue
          </label>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditPartId(null)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-lg hover:bg-[#232527]"
            >
              Save Part
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
